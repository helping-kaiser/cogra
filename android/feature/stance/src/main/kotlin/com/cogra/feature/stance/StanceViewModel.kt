// The stance control's state holder (roadmap "Slice 2.2"; design.md §8).
//
// One holder serves every control on a destination — a feed is a list of
// them — so the state is a map keyed by target rather than a single
// control's worth of fields. Each entry carries what its pad shows: the
// pick under the thumb, the standing the fold reports, where that pick
// leaves the bundle, and the severance prompt when one is open.
//
// The raw-edge rule lives here: a commit sends the picked pair and
// nothing else. This class never derives a delta against the bundle —
// the record carries what was picked (design.md §8.1, api-spec.md
// "Stance prepares write the picked values").
//
// The standing is READ from the repository. The landing is FOLDED here,
// from the raw sums that read carries, because a round trip per pick
// left the second number arriving about a second after the first and
// the two stopped reading as one control. That fold is display only:
// it clips a sum for the reader's eyes, it never changes what is
// written, and the backend's answer remains the authority once a record
// is signed (design.md §8.3).

package com.cogra.feature.stance

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.AccountState
import com.cogra.domain.Outcome
import com.cogra.domain.ReaderStanding
import com.cogra.domain.faultAsAnswer
import com.cogra.domain.repo.AccountRepository
import com.cogra.domain.repo.BorrowedStanceRepository
import com.cogra.domain.repo.StanceRepository
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.SameSigning
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.answeredNo
import com.cogra.domain.signing.severance
import com.cogra.domain.signing.stanceRecord
import com.cogra.domain.stance.BorrowedStance
import com.cogra.domain.stance.KeptFamily
import com.cogra.domain.stance.KeptPick
import com.cogra.domain.stance.KeptPickStore
import com.cogra.domain.stance.SeveranceQuote
import com.cogra.domain.stance.StanceAttempts
import com.cogra.domain.stance.StanceInputMode
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceProjection
import com.cogra.domain.stance.StanceSignals
import com.cogra.domain.stance.StanceSlot
import com.cogra.domain.stance.StanceStanding
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.stance.WRITE_RULE_CODES
import com.cogra.domain.stance.exactSum
import com.cogra.domain.stance.isEmptySign
import com.cogra.domain.stance.keptFor
import com.cogra.domain.stance.localLanding
import com.cogra.domain.stance.severanceIntent
import com.cogra.domain.stance.stanceIntent
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.TokenStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Where one control's pad is (mirrors the design system's own mode). */
enum class PadMode { CLOSED, STICKY, ALTERNATES }

/** One target's control, as the screen renders it. */
data class TargetStance(
    val pick: StancePair = StancePair.Origin,
    val pad: PadMode = PadMode.CLOSED,
    /**
     * The fold's answer, or null when the reader has authored nothing
     * toward this target — which is what the resting target renders as
     * the labelled affordance rather than a folded pair (design.md §8.3).
     * A bundle folding to the origin is NOT nothing: [standingRecords] is
     * what tells the two apart, and [standingSevered] which zero it is.
     */
    val standing: StancePair? = null,
    /**
     * The bundle is walked back to nothing (`StanceBundle.severed`). A
     * standing at the origin that is not severed is an empty sign's.
     */
    val standingSevered: Boolean = false,
    /**
     * The raw sums behind [standing], before the clip. The landing is
     * folded from THESE, locally and instantly; folding the clipped
     * standing would be wrong for any bundle already past `±1`.
     * Null until the fold has answered once.
     */
    val standingRaw: StancePair? = null,
    val standingRecords: Int = 0,
    /**
     * The fold has answered, and no signing was taken on another screen since; a
     * failed read has not. False, a pick reads the standing before it signs.
     */
    val standingRead: Boolean = false,
    /** The shown standing counts a record still being signed. */
    val standingPending: Boolean = false,
    /** Where [pick] leaves the bundle; null while the fold is in flight. */
    val landing: StanceProjection? = null,
    /**
     * What [landing] read as, an empty sign or not, when its pick was taken; null
     * before. The sums move with the signature and the pad closes only once the kept
     * pick's landing is stored: the line stays the one that was signed meanwhile,
     * never read against sums that already count it.
     */
    val landedEmpty: Boolean? = null,
    val busy: Boolean = false,
    val failed: Boolean = false,
    /** The failure was an answer, a refusal or a server fault: `That didn't go through.` (NetworkError.md:5). */
    val refused: Boolean = false,
    /** The failure is a husk device, not a fault: the key has to come back. */
    val needsKey: Boolean = false,
    /**
     * What failed is the walk-back's own quote, read before its dialog can open
     * (SeveranceConfirm.md:5): nothing was signed, and Retry asks the walk-back
     * again, never the pick beside it. Only ever true with [failed].
     */
    val walkBackUnread: Boolean = false,
    /**
     * The pick moved since that quote failed, so the PAD's Retry signs the pick it
     * shows (PadFailed.md:15). The row's Retry stays the walk-back's: a pick that
     * was moved and cancelled was never pressed. Only ever true with [walkBackUnread].
     */
    val pickMoved: Boolean = false,
    val severance: SeveranceState? = null,
    /** The empty sign's ask, open over the parked pad (`EmptySignConfirm`). */
    val emptySign: EmptySignState? = null,
    /**
     * A stance just signed, as the standing it left the reader at. A
     * one-shot: the screen shows it once and calls
     * [StanceViewModel.onConfirmationShown] (design.md §8.3).
     */
    val confirmation: StancePair? = null,
    /**
     * A walk-back just taken, as the number of things it signed — the same
     * one-shot as [confirmation] (`Signed 3 things, still settling. You've
     * walked … back to nothing.`).
     */
    val walkedBack: Int? = null,
    /**
     * A signing on this target was just taken — by Set or by the hold. A
     * one-shot for a host that routes on it (the vouch-back's ceremony,
     * VouchBackPad.md:33); consumed by [StanceViewModel.onTakenShown].
     */
    val taken: Boolean = false,
    /**
     * The write rule refused the last signing (PadWriteRule.md): a notice,
     * not a fault — nothing staged, signed or spent.
     */
    val writeRule: Boolean = false,
    /**
     * The last pick asked to be signed, whether or not its reads let the signing
     * start, so the row's Retry asks that act again (the master's `sent`; round
     * 21, ask 16).
     */
    val sent: StancePair? = null,
    /**
     * What a pick kept here signs as (KeptPicksReview.md:9): a vouch-back's pad
     * keeps a vouch-back, every other control a plain pick. Set by the route.
     */
    val family: KeptFamily = KeptFamily.OPINION,
)

/**
 * Where [pick] leaves this bundle, folded locally — or null while the
 * raw sums are still unknown, which is the one case the pad has nothing
 * honest to show yet.
 */
private fun TargetStance.landingFor(pick: StancePair): StanceProjection? =
    standingRaw?.let { localLanding(it, pick) }

/** The same fold against freshly read sums, for a pad that is open; a pick already taken keeps its own. */
private fun TargetStance.landingForRaw(raw: StancePair): StanceProjection? = when {
    pad == PadMode.CLOSED -> null
    landedEmpty != null -> landing
    else -> localLanding(raw, pick)
}

/** The sums with [pick] on top, as its taken signature leaves them. */
private fun TargetStance.withPending(pick: StancePair): TargetStance {
    val raw = standingRaw ?: return this
    // Added as the decimals they denote, as the server adds them (Exact.kt): in
    // doubles 0.10 + 0.20 - 0.30 is not nothing, and would sign with no dialog.
    val sum = StancePair(
        exactSum(listOf(raw.pDirected, pick.pDirected)),
        exactSum(listOf(raw.pInterest, pick.pInterest)),
    )
    val landed = localLanding(sum, StancePair.Origin)
    return copy(
        standing = landed.net,
        standingRaw = sum,
        standingRecords = standingRecords + 1,
        // `StanceBundle.severed`'s own rule: at (0, 0), and the newest
        // record — this pick — said something. An empty sign never severs.
        standingSevered = landed.severance && !(pick.pDirected == 0.0 && pick.pInterest == 0.0),
        standingPending = true,
    )
}

/** A signing on this target is waiting for its answer, by the pad, the row or a dialog over it. */
private val TargetStance.signing: Boolean
    get() = busy || severance?.working == true || emptySign?.working == true

/** The pick that signs right now, on the pad, the row or in a dialog; null for none, or a walk-back's batch. */
private val TargetStance.signingPick: StancePair?
    get() = sent.takeIf { busy }
        ?: emptySign?.takeIf { it.working }?.pick
        ?: severance?.takeIf { it.working }?.pick

/** A dialog of this target stands open, working or not. */
private val TargetStance.asking: Boolean
    get() = severance != null || emptySign != null

/** A pick's fault stands: a press of it is its Retry; over an unread walk-back's it is a new act. */
private val TargetStance.pickFailed: Boolean
    get() = failed && !walkBackUnread

/**
 * Whether a press of [pick] is that fault's Retry, on the pad with whatever pick it shows
 * or on the row with the pick that was sent (RowSigning.md:41 "the same hold"). A hold
 * over another pick's fault is an act of its own.
 */
private fun TargetStance.retries(pick: StancePair): Boolean =
    pickFailed && (pad != PadMode.CLOSED || pick == (sent ?: StancePair.TapDefault))

private fun Outcome<*>.saidNo(): Boolean = faultAsAnswer() is Outcome.Refused

/** The write rule refused this result (`WRITE_RULE_CODES`): a notice, not a fault. */
private fun WriteResult.rateLimited(): Boolean =
    this is WriteResult.Refused && errors.any { it.code in WRITE_RULE_CODES }

/** What a press is still reading for before its dialog can open. */
private enum class AskKind { WALK_BACK, PICK_AT_ZERO }

/**
 * One press's read, by identity: only the target's latest one may still be
 * answered. [before] is the control as that press found it.
 */
private class Ask(val kind: AskKind, val before: TargetStance)

/** The control with the fault, and the act its Retry repeats, that stood at [before]. */
private fun TargetStance.faultOf(before: TargetStance): TargetStance = copy(
    failed = before.failed,
    refused = before.refused,
    needsKey = before.needsKey,
    walkBackUnread = before.walkBackUnread,
    pickMoved = before.pickMoved,
    sent = before.sent,
)

/**
 * WHICH ANSWER ABOUT A TARGET'S SUMS IS THE NEWEST. Every read asked, every answer
 * taken in and every signing gets the next tick of one clock, so an answer that
 * was overtaken is told by when it was ASKED.
 */
private class SumsClock {
    private var now = 0L

    /** The last signing announced from another screen; it names no target, so it is every target's. */
    private var elsewhere = 0L

    /** Per target, the newest change to its sums: the asking of the read they came from, or a signing here. */
    private val changed = mutableMapOf<StanceTarget, Long>()

    /** Per target, when its last answer was taken in. */
    private val answered = mutableMapOf<StanceTarget, Long>()

    /** The targets with a signing running, since when: the server may count it before this device hears. */
    private val signing = mutableMapOf<StanceTarget, Long>()

    /** The targets whose answer came while they signed, and was dropped. */
    private val missed = mutableSetOf<StanceTarget>()

    /** Per target, the start of its first signing that did not land; the server may still count that one. */
    private val unlanded = mutableMapOf<StanceTarget, Long>()

    fun ask(): Long = ++now

    fun signedElsewhere() {
        elsewhere = ++now
    }

    /** Whether the answer to the read asked at [asked] may replace [target]'s sums. */
    fun takes(target: StanceTarget, asked: Long): Boolean {
        if (target in signing) missed += target
        if (target in signing || asked < (changed[target] ?: 0L)) return false
        changed[target] = asked
        answered[target] = ++now
        return true
    }

    /** Whether the read asked at [asked] counts every signing announced from another screen. */
    fun current(asked: Long): Boolean = asked > elsewhere

    fun signs(target: StanceTarget) {
        signing[target] = ++now
    }

    /** [target]'s signing ended; true where its sums have to be read again for an answer dropped meanwhile. */
    fun signed(target: StanceTarget, landed: Boolean): Boolean {
        val since = signing.remove(target) ?: ++now
        if (!landed) unlanded.putIfAbsent(target, since)
        return missed.remove(target) && !landed
    }

    /** This device moved [target]'s sums itself: a read asked before now no longer speaks for them. */
    fun moved(target: StanceTarget) {
        changed[target] = ++now
    }

    /** A pick of [target] landed: whether its sums may have counted it already, as a signing that seemed to fail. */
    fun maybeCounted(target: StanceTarget): Boolean {
        val since = unlanded.remove(target) ?: return false
        return (answered[target] ?: 0L) > since
    }
}

/** An open severance confirmation and how it was reached. */
data class SeveranceState(
    val quote: SeveranceQuote,
    /** Reached by an ordinary pick landing on zero rather than by the route. */
    val fromPick: Boolean,
    /**
     * The pick that asked, shown in the dialog and signed by its confirm and its
     * Retry, whatever the pad's pick became since; null on the route.
     */
    val pick: StancePair? = null,
    /**
     * The press that asked was the Retry of a pick's fault, and so is this dialog's
     * confirm: the attempt that fault stands for is asked first (PadFailed.md:57).
     */
    val retries: Boolean = false,
    val working: Boolean = false,
    val failed: Boolean = false,
    /** The failure was an answer, a refusal or a server fault: `That didn't go through.` (NetworkError.md:5). */
    val refused: Boolean = false,
    /** The write rule refused the walk-back: a notice, not a fault (round 21, ask 15). */
    val writeRule: Boolean = false,
)

/** An open empty-sign ask and its one signing's progress. */
data class EmptySignState(
    /** The empty pick that asked: what `Set it anyway` and its Retry sign, as [SeveranceState.pick]. */
    val pick: StancePair = StancePair.Origin,
    /** Asked by the Retry of a pick's fault, as [SeveranceState.retries]. */
    val retries: Boolean = false,
    val working: Boolean = false,
    val failed: Boolean = false,
    /** The failure was an answer, a refusal or a server fault: `That didn't go through.` (NetworkError.md:5). */
    val refused: Boolean = false,
    /** The write rule refused the empty sign — [SeveranceState.writeRule]'s state. */
    val writeRule: Boolean = false,
)

data class StanceUiState(
    val targets: Map<StanceTarget, TargetStance> = emptyMap(),
    /**
     * The control whose open pad is the account's first-ever pad open,
     * and so says `Nothing is signed until Set.` (VouchBackPad.md:15).
     * Cleared the moment that pad closes: the line closes with it.
     */
    val coachingTarget: StanceTarget? = null,
    /** The reader's chosen input surface, the same on every control (design.md §8.6). */
    val inputMode: StanceInputMode = StanceInputMode.Default,
    /**
     * The reader still borrows a view (the master's `borrowed`; jakob
     * 2026-10-20, seam 240): no outgoing opinion with neither number at zero
     * yet. Read afresh on every open, so an unreachable or severed landing
     * can warn that the pick would keep the borrowed view.
     */
    val borrowed: Boolean = false,
    /**
     * The signing key is not in this app (PadKeyAbsent.md): the pad opens
     * anyway, carrying the key notice in place of its actions.
     */
    val keyAbsent: Boolean = false,
    /** The account's kept picks, every family, oldest first (PadPending.md). */
    val kept: List<KeptPick> = emptyList(),
    /**
     * A kept pick's face was tapped or held with the key here: the kept picks'
     * review opens (PadPendingReview.md:11). A one-shot naming the control that
     * asked, so of every control the screen holds only that one routes;
     * consumed by [StanceViewModel.onReviewOpened].
     */
    val reviewFrom: StanceTarget? = null,
    /** The kept picks just signed, until their records are ordered (PadPendingReview.md:21). */
    val settling: Set<StanceTarget> = emptySet(),
    /**
     * The reader is an applicant (`ReaderStanding`): every plain face is
     * locked — its tap and its hold answer in place and nothing blooms, is
     * signed or is kept (ApplicantFeed.md:45-47, ProfileOther.md:45-49). The
     * vouch flow's own pads are not plain faces and stay open.
     */
    val applicant: Boolean = false,
)

/**
 * WHAT A GUEST'S FACES WEAR (FeedBare.md:7, GuestGate.md:11): the borrowed
 * view's handle and its own stance toward each target a guest's control drew.
 *
 * Kept APART from [StanceUiState] on purpose: nothing in this holder that
 * signs, projects, severs or keeps a pick reads it, and it never enters a
 * [TargetStance]. A reader with a session never asks for it, and the first
 * read of their own standing clears it.
 */
data class GuestFaces(
    /** The borrowed view's handle, once its read named one; until then the faces stay hollow. */
    val vantage: String? = null,
    /** Per target, the view's stance — null where it holds none (the hollow face). */
    val faces: Map<StanceTarget, BorrowedStance?> = emptyMap(),
)

@HiltViewModel
class StanceViewModel @Inject constructor(
    private val stances: StanceRepository,
    private val signer: WriteSigner,
    private val identity: IdentityStore,
    /** Every signing taken here is announced, for the borrowed-view band. */
    private val signals: StanceSignals,
    /** Whether the reader still borrows a view — `borrowedView`, the band's own read. */
    private val account: AccountRepository,
    /** The picks kept on this device while the key was elsewhere (PadKeyAbsent.md:27). */
    private val keptPicks: KeptPickStore,
    /** The reader's own account state: an applicant's faces are locked. */
    private val standing: ReaderStanding,
    /** A guest's faces: the borrowed view's own stance, display only ([GuestFaces]). */
    private val borrowed: BorrowedStanceRepository,
    /** Whose press it is: a signing runs only for the account that pressed. */
    tokens: TokenStore,
    /** The staged writes' states, read when a Retry asks the same signing again. */
    stagedWrites: WriteRepository,
    /** Every stance gesture's attempt on this device, per account (`StanceAttempts`). */
    attempts: StanceAttempts,
) : ViewModel() {

    /** Each gesture's slot: a Retry asks the same signing again (`SlottedSigning`). */
    private val signing = SlottedSigning(signer, SameSigning(signer, stagedWrites, identity), attempts, tokens)

    private val _state = MutableStateFlow(StanceUiState())
    val state = _state.asStateFlow()

    /** Targets whose standing read is in flight; a feed asks once, not per frame. */
    private val reading = mutableSetOf<StanceTarget>()

    private val _guest = MutableStateFlow(GuestFaces())

    /** A guest's faces — display only; see [GuestFaces]. */
    val guest = _guest.asStateFlow()

    /** Targets whose borrowed read is in flight. */
    private val lending = mutableSetOf<StanceTarget>()

    /**
     * The reader's own standing has been asked here — they have a session. A
     * destination's holder does not outlive a sign-in (the stack is cleared),
     * but should one, it never borrows again.
     */
    private var ownView = false

    /**
     * Whether the account's first-ever pad open has happened on this
     * device; null until the store answers. That open says
     * `Nothing is signed until Set.`, and no later one does
     * (VouchBackPad.md:15).
     */
    private var taught: Boolean? = null

    /**
     * AN ANSWER BELONGS TO THE ASK THAT MADE IT: the one read each target still
     * waits on. A newer ask, a signing, a pad opened or closed, or a moved pick
     * takes it away ([dropAsk]), and its answer is then dropped whole: no dialog,
     * no fault, and what stood before its press stands again. A pick waiting on its
     * standing is none of these: it is signing, and nothing cancels it (PadFailed.md:35).
     */
    private val asks = mutableMapOf<StanceTarget, Ask>()

    /** This holder's own signings whose announcement has not come back to it yet ([announce]). */
    private var ownAnnounced = 0

    /** Which answer about a target's sums is the newest; asked by every read and told of every signing. */
    private val sums = SumsClock()

    /**
     * How many acts of each target were taken here. ONLY THE NEWEST ACT'S LINE IS
     * SAID: the snackbar's words are where the reader stands, or that nothing does,
     * and an older act whose read answers late no longer knows (SeveranceConfirm.md:31).
     */
    private val acts = mutableMapOf<StanceTarget, Long>()

    /** The settling targets this holder has already re-read. */
    private val settled = mutableSetOf<StanceTarget>()

    init {
        // Collected, not read once: choosing an alternate in Settings has
        // to reach controls already composed here (design.md §8.6).
        viewModelScope.launch {
            identity.stanceInputMode.collect { mode ->
                _state.update { it.copy(inputMode = mode) }
            }
        }
        // Collected, so a pick kept, dropped or signed anywhere reaches every
        // anchor already composed (PadPending.md:3; KeptPicksReview.md:19).
        viewModelScope.launch {
            keptPicks.watch().collect { kept -> _state.update { it.copy(kept = kept) } }
        }
        // Collected, so a landing watched live unlocks the faces already
        // composed, without a restart.
        viewModelScope.launch {
            standing.state.collect { s -> _state.update { it.copy(applicant = s == AccountState.APPLICANT) } }
        }
        viewModelScope.launch {
            signals.settling.collect { settling ->
                _state.update { it.copy(settling = settling) }
                settling.filter { it in _state.value.targets && settled.add(it) }.forEach(::settle)
            }
        }
        // A signing taken on another screen may have moved any standing read here
        // (the announcement names no target): each is read again when its control
        // comes back into view, or by the next pick before it signs.
        viewModelScope.launch {
            signals.signed.collect {
                if (ownAnnounced > 0) {
                    ownAnnounced--
                } else {
                    sums.signedElsewhere()
                    _state.update { state ->
                        state.copy(targets = state.targets.mapValues { (_, it) -> it.copy(standingRead = false) })
                    }
                }
            }
        }
    }

    /** Announces a signing taken here, whose targets this holder has already moved itself. */
    private fun announce() {
        ownAnnounced++
        signals.announceSigned()
    }

    /**
     * A KEPT PICK JUST SIGNED FROM THE SEAL (PadPendingReview.md:21): the
     * standing is read again, counting the record still being signed, and
     * one ordered read then says whether it is in the order yet — `Still
     * settling` stands until then. One read, not a poll (the web's own reading,
     * named in its PR as a deviation candidate).
     */
    private fun settle(target: StanceTarget) {
        viewModelScope.launch {
            val read = (readStanding(target) as? Outcome.Success)?.value?.records
            val pending = read ?: _state.value.targets[target]?.standingRecords ?: return@launch
            val ordered = stances.standing(target, includePending = false)
            if (ordered is Outcome.Success && ordered.value.records >= pending) signals.settled(target)
        }
    }

    /**
     * The destination came back (ON_RESUME): whether the key is here is read
     * again, so a restore taken on its own screen reaches every anchor — a kept
     * pick's line turns from `Waiting for your key` to `Waiting for your review`
     * (PadPending.md:15), and back should the key go (PadPendingReview.md:19).
     */
    fun onResume() {
        viewModelScope.launch {
            val keyHere = identity.actorSeed() != null
            _state.update { it.copy(keyAbsent = !keyHere) }
        }
    }

    /** The pick [target]'s control keeps, in its own family; null where none waits. */
    private fun keptFor(target: StanceTarget): KeptPick? {
        val family = _state.value.targets[target]?.family ?: KeptFamily.OPINION
        return _state.value.kept.keptFor(target, family)
    }

    /**
     * A KEPT PLAIN PICK WITH THE KEY HERE waits on the reader, not the key: its
     * face's tap and its hold both open the kept picks' review, never the key
     * notice and never a pad (PadPendingReview.md:11, :13). A kept vouch-back or
     * approval signs through its own pad instead (VouchBackPad.md:49).
     */
    private fun opensReview(target: StanceTarget): Boolean {
        val kept = keptFor(target) ?: return false
        return kept.family == KeptFamily.OPINION && !_state.value.keyAbsent
    }

    /** The route has opened the review the one-shot asked for. */
    fun onReviewOpened() = _state.update { it.copy(reviewFrom = null) }

    /**
     * `Keep it pending, restore later` (PadKeyAbsent.md:27, :21): the pad or the
     * alternates close, and the pick waits on this device — replacing whatever
     * was kept on the target (:41). Nothing is staged or signed.
     */
    fun onKeepPending(target: StanceTarget) {
        val entry = _state.value.targets[target] ?: return
        // A second tap in the closing fade would keep the reset pick in the kept one's
        // place, and a pick already signing would be kept to be signed once more.
        if (entry.pad == PadMode.CLOSED || entry.signing || entry.asking) return
        val pick = entry.pick
        dropAsk(target)
        update(target) { it.copy(pad = PadMode.CLOSED, pick = StancePair.Origin, landing = null) }
        viewModelScope.launch { keptPicks.keep(target, pick, entry.family, stances.kindOf(target)) }
    }

    /** What a pick kept on [target] signs as — set once by the route, before anything is kept. */
    fun setFamily(target: StanceTarget, family: KeptFamily) {
        if ((_state.value.targets[target]?.family ?: KeptFamily.OPINION) == family) return
        update(target) { it.copy(family = family) }
    }

    /**
     * Registers a control and reads the standing behind it. A read that
     * ANSWERED is not asked again until a signing is taken on another
     * screen, but one that failed is, the next time the control comes
     * back into view. Otherwise a single transport blip leaves that card
     * a mystery button for the rest of the session.
     */
    fun observe(target: StanceTarget) {
        // A reader reading their own standing has a session: no borrowed
        // face may stand beside it, now or from a read still in flight
        // ("only a nobody borrows stances").
        ownView = true
        if (_guest.value != GuestFaces()) _guest.value = GuestFaces()
        if (_state.value.targets[target]?.standingRead == true) return
        if (!reading.add(target)) return
        _state.update { state ->
            if (state.targets.containsKey(target)) {
                state
            } else {
                state.copy(targets = state.targets + (target to TargetStance()))
            }
        }
        viewModelScope.launch {
            if (taught == null) taught = identity.stancePadTaught()
            // Whether the key is here decides what a hold does (PadKeyAbsent.md:5).
            val keyHere = identity.actorSeed() != null
            _state.update { it.copy(keyAbsent = !keyHere) }
            readStanding(target)
            reading.remove(target)
            if (target in _state.value.settling && settled.add(target)) settle(target)
        }
    }

    /**
     * A GUEST'S CONTROL: reads the borrowed view's handle (once it has
     * answered) and its stance toward [target], into [guest] and nowhere
     * else — no standing, no key, no kept pick, no node id. A read that
     * answered is not asked again; one that failed leaves the hollow face and
     * is asked again the next time the control comes into view.
     */
    fun observeAsGuest(target: StanceTarget) {
        if (ownView || target in _guest.value.faces || !lending.add(target)) return
        viewModelScope.launch {
            if (_guest.value.vantage == null) {
                val lender = (account.borrowedView() as? Outcome.Success)?.value
                // A read that lands after the reader's own standing was asked
                // is a guest's no longer: it is dropped, never shown.
                if (lender != null && !ownView) _guest.update { it.copy(vantage = lender.handle) }
            }
            val read = borrowed.borrowedStance(target)
            if (read is Outcome.Success && !ownView) {
                _guest.update { it.copy(faces = it.faces + (target to read.value)) }
            }
            lending.remove(target)
        }
    }

    /**
     * The press-and-hold: commits the modest positive default outright,
     * without opening anything (design/guidelines/stance-control.md "The
     * gesture" — the shortcut that signs takes a held finger).
     */
    fun onHoldDefault(target: StanceTarget) {
        if (locked(target)) return
        signFromRow(target, StancePair.TapDefault)
    }

    /**
     * An applicant's plain face: the gestures that would bloom, sign or keep
     * do nothing here — the control answers with the line instead. The
     * vouch-back's pad (the [KeptFamily.VOUCH_BACK] family) is the vouch
     * flow's own and stays open.
     */
    fun locked(target: StanceTarget): Boolean =
        _state.value.applicant && _state.value.targets[target]?.family != KeptFamily.VOUCH_BACK

    /**
     * THE ROW'S RETRY ASKS THE ACT THAT WAS SENT (round 21, seam 245 ask 16;
     * PadFailed.md): the hold's default after a hold, the pick after a Set
     * whose pad was cancelled while it signed — never the hold's +0.10 /
     * +0.10 in a cancelled pick's place. A walk-back whose quote was never read
     * is asked again as the walk-back, and signs nothing.
     *
     * IT ANSWERS A STANDING FAULT ONLY: a press whose fault is gone (a second
     * tap, the stream's snackbar left up while the pad opened and closed) or
     * whose act is already being asked signs and asks nothing.
     */
    fun onRetrySigning(target: StanceTarget) {
        val entry = _state.value.targets[target] ?: return
        if (!entry.failed || occupied(target, entry)) return
        val waits = opensReview(target) || _state.value.keyAbsent
        if (entry.walkBackUnread && !waits) return askWalkBackAgain(target)
        signFromRow(target, entry.sent ?: StancePair.TapDefault)
    }

    /** A signing the target's row sends — the hold, or its Retry — checked like Set. */
    private fun signFromRow(target: StanceTarget, pick: StancePair) {
        // A kept plain pick with the key here: the hold opens the review, as
        // the tap does, and never signs (PadPendingReview.md:13).
        if (opensReview(target)) return askForReview(target)
        // With the key elsewhere a hold opens the pad carrying the key
        // notice, as a tap does, and signs nothing (PadKeyAbsent.md:5).
        if (_state.value.keyAbsent) return onOpenPad(target)
        // THE HOLD IS CHECKED LIKE SET (the master's `commitChecked(TAP_DEFAULT)`),
        // the standing it is checked against read first where no read has answered.
        val entry = _state.value.targets[target] ?: TargetStance()
        // The anchor refuses a hold beside an act that signs (RowSigning.md:3), a dialog's too.
        if (entry.signing || entry.asking) return
        dropAsk(target)
        if (!entry.standingRead) return commitOnceRead(target, pick)
        signChecked(target, pick)
    }

    /**
     * Signs [pick], unless it nets the bundle to (0, 0): that asks before it signs.
     * [before] is the control as the press found it, where a read came first.
     */
    private fun signChecked(target: StanceTarget, pick: StancePair, before: TargetStance? = null) {
        val landed = _state.value.targets[target]?.landingFor(pick)
        if (landed?.severance == true) {
            // An open pad holds its own pick: this one, or that of a pad opened since.
            update(target) { if (it.pad == PadMode.CLOSED) it.copy(pick = pick, landing = landed) else it }
            return askAtZero(target, pick, landed, before)
        }
        commit(target, pick, before)
    }

    /**
     * The tap: blooms the pad parked open, and stages nothing. It opens
     * AT the default, +0.10 / +0.10, so Set on a pick never moved signs
     * exactly what the hold would (stance-control.md "The gesture",
     * jakob 2026-10-05).
     *
     * The account's first-ever open carries its one line. The flag
     * is written HERE, at the open, rather than on close: its meaning is
     * "the teaching open has happened", and a flag written later would
     * let a restart teach twice.
     */
    fun onOpenPad(target: StanceTarget) {
        if (locked(target)) return
        if (opensReview(target)) return askForReview(target)
        // A reader who chose sliders or typed values meets the alternates
        // wherever the pad would bloom: the choice replaces the pad
        // everywhere (stance-control.md *Alternate and accessible inputs*).
        if (_state.value.inputMode != StanceInputMode.PAD) return onOpenAlternates(target)
        open(target, PadMode.STICKY)
        when (taught) {
            true -> Unit
            false -> teach(target)
            // The store has not answered yet: the pad opens at once, and
            // the coaching joins it when the answer arrives — but only if
            // that same pad is still the one standing open.
            null -> viewModelScope.launch {
                taught = identity.stancePadTaught()
                if (taught == false && _state.value.targets[target]?.pad == PadMode.STICKY) {
                    teach(target)
                }
            }
        }
    }

    /**
     * The pick under the thumb. The landing moves with it: the fold is
     * local arithmetic on the raw sums the surface was already served,
     * so there is no round trip to wait for and nothing to debounce
     * (design.md §8.3).
     *
     * While an act of the target signs, its wait for the standing included,
     * nothing of it is free to change (NetworkError.md:11): the pick stays the
     * pressed one, and the alternates' inputs take nothing.
     */
    fun onPick(target: StanceTarget, pick: StancePair) {
        val entry = _state.value.targets[target] ?: return
        if (entry.pad == PadMode.CLOSED || entry.signing) return
        val moved = entry.pick != pick
        if (moved && asks[target]?.kind == AskKind.PICK_AT_ZERO) dropAsk(target)
        update(target) {
            it.copy(pick = pick, landing = it.landingFor(pick), pickMoved = it.pickMoved || moved)
        }
    }

    /**
     * Shuts the pad and stages nothing. Called on the way out of a
     * screen as well as by Cancel, so a shut pad is left strictly alone
     * — a feed asks this of every control it holds, and a dismissal that
     * touched state would churn the whole map for nothing.
     */
    fun onDismissPad(target: StanceTarget) {
        val entry = _state.value.targets[target] ?: return
        dropAsk(target)
        if (entry.pad == PadMode.CLOSED && entry.emptySign == null && entry.severance == null) return
        update(target) {
            // The asks sit over the parked pad and leave with it; one whose
            // signature is in flight is left to answer (as its own dismissal does).
            it.copy(
                pad = PadMode.CLOSED,
                pick = StancePair.Origin,
                landing = null,
                writeRule = false,
                emptySign = it.emptySign?.takeIf { ask -> ask.working },
                severance = it.severance?.takeIf { ask -> ask.working },
            )
        }
    }

    /**
     * The non-drag door, `Choose your opinion on …` (StanceControl.jsx
     * :601-614): the alternates, at the same default the pad opens at. It
     * spends the teaching as the master's does — a reader who has found the
     * considered route has met the gesture — without drawing the lines.
     */
    fun onOpenAlternates(target: StanceTarget) {
        if (locked(target)) return
        if (opensReview(target)) return askForReview(target)
        open(target, PadMode.ALTERNATES)
        if (taught != true) {
            taught = true
            viewModelScope.launch { identity.markStancePadTaught() }
        }
    }

    private fun askForReview(target: StanceTarget) = _state.update { it.copy(reviewFrom = target) }

    /**
     * Opens [target]'s considered route at the default — or HOLDING THE KEPT
     * PICK where one waits (PadKeyAbsent.md:29, VouchBack.md:40) — and asks
     * whether the reader still borrows a view. Over an act of the target that is
     * signing it holds that act's pick: it is the one that signs, and the one the
     * Retry signs if it does not go through (PadFailed.md:15).
     */
    private fun open(target: StanceTarget, mode: PadMode) {
        val at = _state.value.targets[target]?.signingPick
            ?: keptFor(target)?.pick
            ?: StancePair.TapDefault
        dropAsk(target)
        update(target) {
            it.copy(
                pad = mode,
                pick = at,
                landing = it.landingFor(at),
                landedEmpty = null,
                failed = false,
                refused = false,
                writeRule = false,
            )
        }
        viewModelScope.launch {
            val borrowing = (account.borrowedView() as? Outcome.Success)?.value != null
            val keyHere = identity.actorSeed() != null
            _state.update { it.copy(borrowed = borrowing, keyAbsent = !keyHere) }
        }
    }

    /**
     * Commits the pick — unless it lands at (0, 0), which is asked about
     * rather than refused (design.md §8.2, §8.5): over anything standing
     * through the walk-back's own confirmation, over nothing through the
     * empty sign's ask.
     *
     * It is the pad's Retry too, which repeats the act that failed: over a
     * walk-back whose quote was never read it asks the walk-back again, until a
     * drag makes it the pick's (PadFailed.md:15).
     *
     * A PAD ALREADY CLOSED TAKES NO ACT: its buttons are still drawn, and live, for
     * the closing fade, and its pick is the reset one, which nobody chose. Set,
     * the pad's Retry and the alternates' `Sign it` are all pressed on an open one;
     * the row signs through [signFromRow]. And Set signs nothing beside a dialog of
     * its target, open or on its way: until that window is drawn the button is live.
     */
    fun onCommit(target: StanceTarget) {
        val entry = _state.value.targets[target] ?: return
        if (entry.pad == PadMode.CLOSED || occupied(target, entry)) return
        if (entry.walkBackUnread && !entry.pickMoved) return askWalkBackAgain(target)
        // A Set pressed before the standing has loaded, or over one another
        // screen may have moved, has no landing to check yet; it waits for the
        // read rather than skipping the (0, 0) ask, and a read that fails signs
        // nothing (StanceControl.jsx `commitChecked` always holds the bundle).
        if (!entry.standingRead) return commitOnceRead(target, entry.pick)
        signChecked(target, entry.pick)
    }

    /**
     * [pick], pressed on the pad or the row before its standing was read: read, then
     * checked and signed. THE PRESS IS THE ACT: a pad closed meanwhile leaves it to
     * the row (PadFailed.md:41, :45), a dialog over (0, 0) included.
     *
     * AN ANSWER ANOTHER SCREEN'S SIGNING OVERTOOK IS ASKED AGAIN, never signed on;
     * each further round needs one more such signing, so the reads end.
     */
    private fun commitOnceRead(target: StanceTarget, pick: StancePair) {
        val before = _state.value.targets[target] ?: TargetStance()
        update(target) { it.copy(busy = true, failed = false, refused = false, sent = pick) }
        pressed {
            val press = signing.press()
            var answer: Outcome<*>
            var held: Boolean
            do {
                answer = readStanding(target)
                held = press?.holds?.invoke() == true
                // Another read of it may have answered beside this one.
                val current = _state.value.targets[target]?.standingRead == true
            } while (held && !current && answer is Outcome.Success)
            update(target) { it.copy(busy = false) }
            when {
                // Another account is active: nothing ran, the control stands as it was.
                !held -> update(target) { it.faultOf(before) }
                _state.value.targets[target]?.standingRead != true -> {
                    if (!before.retries(pick)) signing.forget(StanceSlot.Pick(target))
                    fail(target, Signed.Failed(refused = answer.saidNo()))
                }
                else -> signChecked(target, pick, before)
            }
        }
    }

    /** An act of [target] is signing, stands in a dialog, or is on its way to one: Set and Retry wait for it. */
    private fun occupied(target: StanceTarget, entry: TargetStance): Boolean =
        entry.signing || entry.asking || target in asks

    /** A press's read begins. An older one is dropped by the press itself, before it changes anything. */
    private fun ask(target: StanceTarget, kind: AskKind, before: TargetStance?): Ask =
        Ask(kind, before ?: _state.value.targets[target] ?: TargetStance()).also { asks[target] = it }

    /** [ask]'s answer is in: whether it is still the one waited on. Taken once. */
    private fun stillAsked(target: StanceTarget, ask: Ask): Boolean =
        (asks[target] === ask).also { if (it) asks.remove(target) }

    /** The read [target] waits on is answered by nothing: its press might not have been. */
    private fun dropAsk(target: StanceTarget) {
        val dropped = asks.remove(target) ?: return
        update(target) { it.faultOf(dropped.before) }
    }

    /**
     * THE TRIGGER SPLIT (jakob 2026-10-21, seam 242; StanceControl.jsx
     * `commitChecked`): a landing at (0, 0) while nothing stands — no record,
     * or a bundle already walked back — is an empty sign and asks
     * `EmptySignConfirm`; over anything standing, an empty sign's standing
     * included, it is severance and asks `SeveranceConfirm`. Never a block.
     */
    private fun askAtZero(
        target: StanceTarget,
        pick: StancePair,
        landing: StanceProjection,
        before: TargetStance?,
    ) {
        val entry = _state.value.targets[target] ?: return
        if (isEmptySign(landing, entry.standingRecords, entry.standingSevered)) {
            update(target) { it.copy(emptySign = EmptySignState(pick, retries = (before ?: entry).retries(pick))) }
        } else {
            openSeverance(target, pick, before)
        }
    }

    /** `Keep it`, the scrim or Back on the empty sign's ask: the pad keeps its pick. */
    fun onDismissEmptySign(target: StanceTarget) = update(target) {
        if (it.emptySign?.working == true) it else it.copy(emptySign = null)
    }

    /**
     * `Set it anyway`: signs the one empty record like any Set — it counts,
     * the fold stays at (0, 0) and is not severed, and the ordinary
     * confirmation answers (jakob 2026-10-21). The ask stays up until that
     * one signature answers, and a signing that did not go through keeps it
     * up with the fault and `Retry`.
     */
    fun onConfirmEmptySign(target: StanceTarget) {
        val open = _state.value.targets[target]?.emptySign ?: return
        if (open.working || open.writeRule) return
        update(target) { it.copy(emptySign = open.copy(working = true, failed = false, refused = false)) }
        // The empty sign is a pick: its Retry asks the pick slot's attempt
        // (EmptySignConfirm.md:35 "Set it anyway reads Retry").
        pressed {
            when (val signed = sign(target, open.pick, retrying = open.failed || open.retries)) {
                Signed.Done -> taken(target, open.pick)
                is Signed.Landed -> taken(target, signed.first)
                // The write rule's no is a notice (EmptySignConfirm.md, round 21):
                // the act dims and no Retry is offered.
                Signed.WriteRule -> update(target) {
                    it.copy(emptySign = open.copy(failed = false, refused = false, writeRule = true))
                }
                is Signed.Failed -> update(target) {
                    it.copy(emptySign = open.copy(failed = true, refused = signed.refused))
                }
                Signed.Stood -> update(target) { it.copy(emptySign = it.emptySign?.let { open }) }
            }
        }
    }

    /**
     * Runs a signing gesture from the press itself, with no dispatch between
     * (kotlinx.coroutines `CoroutineStart.UNDISPATCHED`, as the reply and
     * profile seals start, #680/#704): the account it is pressed as is read
     * at the press.
     */
    private fun pressed(block: suspend () -> Unit) {
        viewModelScope.launch(start = CoroutineStart.UNDISPATCHED) { block() }
    }

    /**
     * `Walk it back` on the open pad: the route for the reader who came to sever
     * (design.md §8.5). It asks nothing while an act of the target signs
     * (NetworkError.md:11), nor over a dialog already open: its quote would answer
     * for a standing that act is moving.
     */
    fun onOpenSeverance(target: StanceTarget) {
        val entry = _state.value.targets[target] ?: return
        if (entry.pad == PadMode.CLOSED || entry.signing || entry.asking) return
        dropAsk(target)
        // Pressed again after a drag, the walk-back is the last act once more.
        update(target) { it.copy(pickMoved = false) }
        openSeverance(target, pick = null)
    }

    /**
     * `Keep it`, the scrim or Back on the walk-back: the pad keeps its pick —
     * and, like `Keep it`, it waits while the dialog's act signs
     * (SeveranceConfirm.md; the master's Escape lock, round 21).
     */
    fun onDismissSeverance(target: StanceTarget) = update(target) {
        if (it.severance?.working == true) it else it.copy(severance = null)
    }

    fun onConfirmSeverance(target: StanceTarget) {
        val open = _state.value.targets[target]?.severance ?: return
        if (open.working || open.writeRule) return
        update(target) { it.copy(severance = open.copy(working = true, failed = false, refused = false)) }
        // THE PICK ROUTE SIGNS EXACTLY ONE RECORD — the pick itself (jakob
        // 2026-10-05, P5; StanceControl.jsx `commitChecked`): it nets the
        // bundle to (0, 0) as an ordinary opinion would, and the dialog stays
        // up until that one signature answers.
        if (open.pick != null) {
            confirmPickAtZero(target, open.pick, open)
            return
        }
        // The explicit walk-back keeps its own slot: its Retry asks the
        // walk-back's batch again (SeveranceConfirm.md:33 "Walk it back reads Retry").
        pressed {
            val quote = open.quote
            when (val signed = signWalkBack(target, quote, retrying = open.failed)) {
                Signed.WriteRule -> severanceWriteRule(target)
                is Signed.Failed -> failSeverance(target, signed.refused)
                Signed.Done, is Signed.Landed -> walkedBackAll(target, quote)
                Signed.Stood -> standSeverance(target, open)
            }
        }
    }

    /** The walk-back dialog reached by a pick signs that one pick, through the pick's slot. */
    private fun confirmPickAtZero(target: StanceTarget, pick: StancePair, open: SeveranceState) = pressed {
        when (val signed = sign(target, pick, retrying = open.failed || open.retries)) {
            Signed.Done -> taken(target, pick)
            is Signed.Landed -> taken(target, signed.first)
            Signed.WriteRule -> severanceWriteRule(target)
            is Signed.Failed -> failSeverance(target, signed.refused)
            Signed.Stood -> standSeverance(target, open)
        }
    }

    /** The press stopped before it ran a leg: the dialog stands as it was before the press. */
    private fun standSeverance(target: StanceTarget, open: SeveranceState) = update(target) {
        it.copy(severance = it.severance?.let { open })
    }

    /** The explicit walk-back taken: the pad closes, and the snackbar counts what it signed. */
    private suspend fun walkedBackAll(target: StanceTarget, quote: SeveranceQuote) {
        announce()
        newestAct(target)
        showPendingWalkBack(target, quote)
        update(target) {
            it.copy(
                severance = null,
                pad = PadMode.CLOSED,
                pick = StancePair.Origin,
                landing = null,
                // `Signed 3 things, still settling. You've walked …
                // back to nothing.` (SeveranceConfirm.md).
                walkedBack = quote.records,
                // A pick's line still waiting to be said was true before this act only.
                confirmation = null,
            )
        }
        readStanding(target)
    }

    /**
     * The raw sums go to nothing with the walk-back's signature, as a pick's move
     * with its own ([showPendingStanding]): the next pick is checked against them,
     * and the read after it may never answer. A standing never read goes there too:
     * the walk-back netted whatever stood (SeveranceConfirm.md:31).
     */
    private fun showPendingWalkBack(target: StanceTarget, quote: SeveranceQuote) {
        sums.moved(target)
        val records = quote.bundleRecords + quote.records
        update(target) {
            it.copy(
                standing = StancePair.Origin.takeIf { _ -> records > 0 },
                standingRaw = StancePair.Origin,
                standingRecords = records,
                // `StanceBundle.severed`'s own rule: one (0, 0) record over a standing that
                // already said nothing walks nothing back (open-questions.md Q60).
                standingSevered = quote.alreadySevered || quote.raw.pDirected != 0.0 || quote.raw.pInterest != 0.0,
                standingPending = true,
            )
        }
    }

    /**
     * Signs the explicit walk-back's batch, checked against the quote the
     * reader confirmed: toward the node the read named, netting exactly the
     * raw sums shown, in exactly the records its cost stated. The write rule
     * refuses at staging as well as at the signer — a notice, not a fault.
     */
    private suspend fun signWalkBack(target: StanceTarget, quote: SeveranceQuote, retrying: Boolean): Signed {
        val press = signing.press(retrying) ?: return Signed.Stood
        sums.signs(target)
        val slotted = signing.sign(StanceSlot.WalkBack(target), severanceIntent(target), press) {
            val graphId = stances.targetGraphId(target).orStop { return@sign it }
            val expected = Expectation(
                writes = emptyList(),
                netting = listOf(severance(graphId, quote.raw.pDirected, quote.raw.pInterest, quote.records)),
            )
            if (!press.holds()) return@sign Staging.Stood
            Staging.Staged(graphId, stances.prepareSeverance(target).orStop { return@sign it }, expected)
        }
        val signed = when (slotted) {
            is Slotted.Answered -> when {
                slotted.results.any { it.rateLimited() } -> Signed.WriteRule
                WriteResult.allDone(slotted.results) -> Signed.Done
                else -> Signed.Failed(refused = slotted.results.answeredNo())
            }
            is Slotted.Landing -> Signed.Done
            else -> signedOf(slotted, needsKey = false)
        }
        return signed.also { ended(target, it) }
    }

    /** What a gesture that ran no signing pass to its answer came to. */
    private fun signedOf(slotted: Slotted, needsKey: Boolean): Signed = when (slotted) {
        // The write rule refuses at staging as well as at the signer.
        is Slotted.Refused -> if (slotted.errors.any { it.code in WRITE_RULE_CODES }) {
            Signed.WriteRule
        } else {
            Signed.Failed(refused = true)
        }
        Slotted.NoKey -> Signed.Failed(needsKey = needsKey)
        Slotted.Stood -> Signed.Stood
        Slotted.Unreachable, is Slotted.Answered, is Slotted.Landing -> Signed.Failed()
    }

    /** Puts the first-ever open's line on [target]'s open pad and spends it. */
    private fun teach(target: StanceTarget) {
        taught = true
        _state.update { it.copy(coachingTarget = target) }
        viewModelScope.launch { identity.markStancePadTaught() }
    }

    /**
     * The Retry of a walk-back whose quote was never read: the quote again, and
     * nothing else. On an open pad the fault stands until it answers, so a second
     * press never finds Set in Retry's place; on a closed pad's row the line
     * goes with the press (RowSigning.md:39).
     */
    private fun askWalkBackAgain(target: StanceTarget) {
        val before = _state.value.targets[target]
        update(target) { if (it.pad == PadMode.CLOSED) it.copy(failed = false) else it }
        openSeverance(target, pick = null, before)
    }

    /**
     * Reads the walk-back's quote and opens its dialog: for the [pick] that nets to
     * zero, or for the route (null). [before] is the control as the press found it,
     * where the press has changed it already.
     */
    private fun openSeverance(target: StanceTarget, pick: StancePair?, before: TargetStance? = null) {
        val ask = ask(target, if (pick != null) AskKind.PICK_AT_ZERO else AskKind.WALK_BACK, before)
        viewModelScope.launch {
            val outcome = stances.severanceQuote(target)
            if (!stillAsked(target, ask)) return@launch
            val retries = pick != null && ask.before.retries(pick)
            if (pick != null && !retries && outcome !is Outcome.Success) signing.forget(StanceSlot.Pick(target))
            when (outcome) {
                is Outcome.Success -> update(target) {
                    // The unread quote's fault is answered; a pick's own stands under
                    // the dialog, untouched (PadFailed.md:27).
                    it.copy(
                        severance = SeveranceState(outcome.value, pick != null, pick, retries),
                        failed = it.failed && !it.walkBackUnread,
                    )
                }
                // The quote only opens the dialog (SeveranceConfirm.md:5): a read, whose
                // two answers read alike (ResetNew.md:11), never an act the server refused.
                else -> update(target) {
                    when {
                        pick != null -> it.copy(failed = true, refused = false, walkBackUnread = false, sent = pick)
                        // A failed pick keeps its own fault and its own Retry (PadFailed.md:27).
                        it.failed && !it.walkBackUnread -> it
                        else -> it.copy(failed = true, refused = false, walkBackUnread = true)
                    }
                }
            }
        }
    }

    /** Consumes the one-shot confirmation once the screen has shown it. */
    fun onConfirmationShown(target: StanceTarget) = update(target) { it.copy(confirmation = null, walkedBack = null) }

    /** Consumes the one-shot [TargetStance.taken] once the host has routed on it. */
    fun onTakenShown(target: StanceTarget) = update(target) { it.copy(taken = false) }

    /** Signs [pick]. [before] is the control as the press found it, where a read came first and took its fault down. */
    private fun commit(target: StanceTarget, pick: StancePair, before: TargetStance?) {
        val entry = _state.value.targets[target] ?: TargetStance()
        if (entry.busy) return
        val found = before ?: entry
        // A press while the pick's fault stands is its Retry (PadFailed.md:3, RowSigning.md:41).
        val retrying = found.pickFailed
        if (!found.retries(pick)) signing.forget(StanceSlot.Pick(target))
        // The act sent, kept for the row's Retry once its pad is gone.
        update(target) { it.copy(busy = true, failed = false, refused = false, needsKey = false, sent = pick) }
        pressed {
            when (val signed = sign(target, pick, retrying)) {
                Signed.Done -> taken(target, pick)
                // The pick moved after a first signing the server had already
                // approved: that first pick is what lands. Undrawn, the web's
                // behaviour (#676); PadFailed.md:15 says Retry signs the pick
                // the pad shows, which a landing first pick cannot.
                is Signed.Landed -> taken(target, signed.first)
                is Signed.Failed -> fail(target, signed)
                Signed.WriteRule -> update(target) { it.copy(busy = false, writeRule = true) }
                // Another account is active: nothing ran, the control stands as it was.
                Signed.Stood -> update(target) {
                    it.faultOf(found).copy(busy = false, needsKey = false, sent = pick)
                }
            }
        }
    }

    /** How one signing of a pick ended. */
    private sealed interface Signed {
        data object Done : Signed

        /** A changed pick found the first one approved: [first] is what lands. */
        data class Landed(val first: StancePair) : Signed

        /** [refused]: the server or the signer on this device answered no (PadFailed.md:73). */
        data class Failed(val needsKey: Boolean = false, val refused: Boolean = false) : Signed

        /** The write rule refused it — a notice, not a fault. */
        data object WriteRule : Signed

        /** The pressing account is not the active one: nothing ran, nothing is said. */
        data object Stood : Signed
    }

    /**
     * Signs [pick] as one stance record toward [target] — the record carries
     * the pick verbatim — through the target's pick slot: after a signing that
     * did not answer done, the same pick asks that signing again
     * (PadFailed.md:51, RowSigning.md:23). [retrying] is a press of the
     * standing fault's Retry, which only that fault's account may press.
     */
    private suspend fun sign(target: StanceTarget, pick: StancePair, retrying: Boolean): Signed {
        val press = signing.press(retrying) ?: return Signed.Stood
        sums.signs(target)
        val slotted = signing.sign(StanceSlot.Pick(target), stanceIntent(target, pick), press, pick) {
            stagePick(target, pick, press)
        }
        val signed = when (slotted) {
            is Slotted.Answered -> when {
                WriteResult.allDone(slotted.results) -> Signed.Done
                slotted.results.any { it.rateLimited() } -> Signed.WriteRule
                else -> Signed.Failed(refused = slotted.results.answeredNo())
            }
            is Slotted.Landing -> slotted.first.pick?.let { Signed.Landed(it) } ?: Signed.Done
            // A husk device: the write waits on the reader restoring the key,
            // not on time passing.
            else -> signedOf(slotted, needsKey = true)
        }
        return signed.also { ended(target, it) }
    }

    /** One signing of [target] is over: an answer dropped while it ran is asked for again, as a landing does itself. */
    private fun ended(target: StanceTarget, signed: Signed) {
        val landed = signed == Signed.Done || signed is Signed.Landed
        if (sums.signed(target, landed)) viewModelScope.launch { readStanding(target) }
    }

    /**
     * The pick's one record, staged: it must come back as exactly the pick,
     * toward the node the standing read named (Intent.kt).
     */
    private suspend fun stagePick(target: StanceTarget, pick: StancePair, press: StancePress): Staging {
        val graphId = stances.targetGraphId(target).orStop { return it }
        val expected = Expectation(listOf(stanceRecord(graphId, pick.pDirected, pick.pInterest)))
        if (!press.holds()) return Staging.Stood
        return Staging.Staged(graphId, stances.prepareStance(target, pick).orStop { return it }, expected)
    }

    /**
     * THE SIGNATURE IS TAKEN — and only now does the opinion move (the
     * failure pack: signed acts are pessimistic; StanceControl.jsx "The
     * resting target moves to the new opinion when the signature is
     * taken"). The pad closes back where it bloomed, the pending-inclusive
     * fold shows at once, and the snackbar says where the reader now
     * stands — not what they picked: the pick is one edge, the standing is
     * what it left them at.
     */
    private suspend fun taken(target: StanceTarget, pick: StancePair) {
        announce()
        val act = newestAct(target)
        // Before anything suspends: a read asked from here on counts the pick itself.
        showPendingStanding(target, pick)
        // A kept vouch-back signed through its own pad is kept no longer
        // (VouchBackPad.md:49): what waited has been said.
        keptFor(target)?.let { keptPicks.drop(listOf(target), it.family) }
        update(target) {
            it.copy(
                busy = false,
                // A fault is answered by a pick that signed, through its dialog too.
                failed = false,
                refused = false,
                needsKey = false,
                // An older act's line that is still waiting to be said was true before this one only.
                confirmation = null,
                walkedBack = null,
                taken = true,
                pad = PadMode.CLOSED,
                pick = StancePair.Origin,
                landing = null,
                landedEmpty = null,
                severance = null,
                emptySign = null,
            )
        }
        readStanding(target)
        // A pick that walked the bundle back confirms as the walk-back it was,
        // one thing signed; everything else — an empty sign's (0, 0) included
        // — is the ordinary `Current opinion` line. A later act taken while the read
        // was out has said, or will say, its own.
        if (acts[target] != act) return
        update(target) {
            if (it.standingSevered) {
                it.copy(walkedBack = 1, confirmation = null)
            } else {
                it.copy(confirmation = it.standing ?: pick, walkedBack = null)
            }
        }
    }

    /** One more act of [target] was taken: its number, the newest until the next ([acts]). */
    private fun newestAct(target: StanceTarget): Long = ((acts[target] ?: 0L) + 1).also { acts[target] = it }

    /**
     * Shows where [pick] leaves the bundle as the standing, the moment its
     * signature is taken (design.md §8.3) — before the read that confirms
     * it lands. The same local fold the landing line uses, so the answer
     * the reader was looking at when they pressed Set is the answer they
     * get.
     *
     * The raw sums move with it: a second pick before the read lands
     * must fold onto the first, not onto the history that preceded it.
     *
     * Sums read since a signing of this target seemed to fail may count [pick]
     * already. They still show, but the next pick reads the standing first.
     */
    private fun showPendingStanding(target: StanceTarget, pick: StancePair) {
        sums.moved(target)
        val counted = sums.maybeCounted(target)
        update(target) {
            it.withPending(pick).copy(
                standingRead = it.standingRead && !counted,
                landedEmpty = it.landing?.let { line -> isEmptySign(line, it.standingRecords, it.standingSevered) },
            )
        }
    }

    /**
     * The pending-inclusive fold: a stance still settling is one the
     * author already made, so it counts (design.md §9). A bundle with no
     * records is no standing at all, which is the difference between the
     * labelled affordance and a folded pair on the target.
     *
     * ONLY THE NEWEST ANSWER IS TAKEN IN ([SumsClock]): one asked before a later
     * read that answered, or before a signing here that landed, is dropped, and so
     * is one that comes while the target signs, which may count that signing already.
     */
    private suspend fun readStanding(target: StanceTarget): Outcome<StanceStanding> {
        val asked = sums.ask()
        val outcome = stances.standing(target)
        // A missing standing is not a failure the reader has to act
        // on: the control still works, it simply says less. It is
        // asked again when the control next comes into view.
        if (outcome is Outcome.Success && sums.takes(target, asked)) {
            update(target) {
                it.copy(
                    standing = outcome.value.net.takeIf { _ -> outcome.value.records > 0 },
                    standingRaw = outcome.value.raw,
                    standingRecords = outcome.value.records,
                    standingSevered = outcome.value.severed,
                    // An answer asked before another screen's signing may not count it.
                    standingRead = sums.current(asked),
                    standingPending = false,
                    // The pick standing on an open pad now folds onto a
                    // newer history, so the landing it shows has to
                    // follow the numbers it was folded from.
                    landing = it.landingForRaw(outcome.value.raw),
                )
            }
        }
        return outcome
    }

    // The pad is left where it was: a hold that failed must not conjure a
    // pad the reader never asked for, and an open pad keeps its place.
    // A pending standing does not survive it — the write did not keep
    // the promise the pending answer made, so the fold is asked again.
    private fun fail(target: StanceTarget, signed: Signed.Failed) {
        val pending = _state.value.targets[target]?.standingPending == true
        update(target) {
            // The pick's own fault, whatever a walk-back's quote answered while it signed.
            it.copy(
                busy = false,
                failed = true,
                refused = signed.refused,
                needsKey = signed.needsKey,
                walkBackUnread = false,
            )
        }
        if (signed.needsKey) _state.update { it.copy(keyAbsent = true) }
        if (pending) viewModelScope.launch { readStanding(target) }
    }

    private fun failSeverance(target: StanceTarget, refused: Boolean) = update(target) {
        it.copy(severance = it.severance?.copy(working = false, failed = true, refused = refused))
    }

    /** The write rule's no on the walk-back: the dialog stays, the act dims, no Retry (round 21, ask 15). */
    private fun severanceWriteRule(target: StanceTarget) = update(target) {
        it.copy(severance = it.severance?.copy(working = false, failed = false, refused = false, writeRule = true))
    }

    private fun update(target: StanceTarget, block: (TargetStance) -> TargetStance) {
        _state.update { state ->
            // An unread walk-back is a fault's own word: it goes wherever the fault goes.
            val entry = block(state.targets[target] ?: TargetStance())
                .let { it.copy(walkBackUnread = it.walkBackUnread && it.failed) }
                .let { it.copy(pickMoved = it.pickMoved && it.walkBackUnread) }
            // The first open's line closes with the pad that carried it, and
            // never shows again (stance-control.md "Teaching it").
            val closed = state.coachingTarget == target && entry.pad == PadMode.CLOSED
            state.copy(
                targets = state.targets + (target to entry),
                coachingTarget = if (closed) null else state.coachingTarget,
            )
        }
    }
}
