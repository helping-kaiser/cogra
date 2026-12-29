// A PROFILE CHANGE THAT IS STILL SIGNING AFTER ITS SEAL WAS CLOSED, and what
// became of it — the one place the profile's own head reads its wait from.
// web's twin is `web/src/lib/profile/profile-change.ts`.
//
// "WHEN press Close, the header back arrow, the header X or the system's Back
// GIVEN Sign the change was pressed and has not answered -> the seal closes AND
// the change goes on AND NEVER the act is cancelled" (ProfileEditSeal.md:77).
// The seal's ViewModel dies with the edit's back-stack entry, so the signing
// cannot run in its scope: it runs HERE, on the application scope, and the seal
// and the profile are only two readers of it. While the seal is open it owns the
// answer — its own fault states, its own landing — and nothing is written down
// (DidntSign.md:19); once the seal has closed, the head carries the wait
// (Profile.md:121) and a change taken confirms on the profile's snackbar.
//
// A CLOSED CHANGE THAT DOES NOT GO THROUGH IS A `Didn't sign` ROW, never a line
// on the head (ProfileEditSeal.md:81-83; AvatarSeal.md:73-77; Profile.md:131;
// SigningAfterClose.md:51-55). So at Close the change is written down at once
// as an in-flight entry (`DidntSignRows.markInFlight`, seam 650 point 1) — its
// write ids and what rebuilds their expectation once the prepare answered,
// else what a fresh signing needs — and when the signing ends the entry goes
// (taken; or expired, the feed's `Your profile change didn't land`,
// ProfileEditSeal.md:87) or becomes the row: `One picture didn't upload.` with
// no Retry where the picture was refused (AvatarSeal.md:77), the change with
// its Retry otherwise. A seal closed over an approval that got no word back
// writes the row that reads so (NetworkError.md:13). A process that dies while it
// signs leaves the entry for the next start to ask after once
// (`DidntSignReopen`); nothing re-sends by itself.
//
// A NEWER CHANGE TAKES THE OLDER ROWS WITH IT (jakob 2026-12-15; DidntSign.md
// drew it for the refused picture): a profile change row's Retry signs the
// change it kept, so one standing past a newer change would sign the old
// picture or text over the new one. At the PRESS of a change every older
// profile change of its account leaves — rows of every state and Retry, and
// entries still in flight — and from that press on none of them can sign: the
// newest press is kept with the rows (`DidntSignRows.supersede`) and, for this
// process, at once in memory; a row's Retry stops before it starts and before
// its prepare and its signature (`ProfileChangeFeeder`), an older change
// still signing never becomes a row, and the feed's sweep takes a straggler
// with no card. The press is the moment, not the landing: from the press on
// the newer change is in flight, and an older fresh prepare would supersede
// it on the server (api-spec.md `PrepareProfileUpdateInput`: one update per
// author in flight) and land in its place. web's twin is
// `profileChangeSuperseded`.
//
// ONE CHANGE AT A TIME: a profile is one record, and the seal's commit refuses a
// second press while one signs (ProfileEditSeal.md:33). A later signing takes
// the head's slot; an earlier one answering late says nothing on the head, but
// still settles its own entry.
//
// THE CHANGE IS THE CHANGING ACCOUNT'S (auth.md "Multi-account device
// custody"): the wait is bound to the account active at the press and stands
// only under that account's head, and its row is written under that account
// alone (SignOutConfirm.md:41). The act outlives the screen, so it also never
// prepares or signs for another account: it asks [StillPressing] before the
// prepare and before the signing; stopped there, a closed change is the owner's
// row.

package com.cogra.feature.profile

import com.cogra.domain.CograLog
import com.cogra.domain.Outcome
import com.cogra.domain.ProfileView
import com.cogra.domain.di.ApplicationScope
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.InFlightDidntSign
import com.cogra.domain.didntsign.InFlightVerdict
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.didntsign.closedOfflineVerdict
import com.cogra.domain.faultClasses
import com.cogra.domain.repo.ProfileRepository
import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

/** What one signing of a profile change came to (the failure pack's readings). */
enum class ProfileChangeOutcome {
    /** Every write taken: the profile shows the change. */
    Taken,

    /** No answer reached the seal — the fault line and Retry. */
    Offline,

    /**
     * No answer either, and this device knows no approval of the change left it:
     * nothing was staged, or the signing failed before its approval. It did not
     * work, so nothing is locked (NetworkError.md:11), and with no network at all
     * the line says so (:93).
     */
    NotSent,

    /**
     * No word back on the approval: it may or may not have been taken, so the
     * seal reads the may-or-may-not line and stays locked (NetworkError.md:11).
     */
    NoWordBack,

    /**
     * `That didn't go through. Try again.` — the server refused the whole act or
     * faulted (ProfileEditSeal.md:59, AvatarSeal.md:49), or the signer on this
     * device refused it, which reads the same (copy-voice, *One rule for a refused
     * or failed act*).
     */
    NotThrough,

    /** `Verify your email first — the link is in your inbox.` (NetworkError.md:43). */
    UnverifiedEmail,

    /** `You've reached the signing limit` — the write rule's refusal. */
    WriteRule,

    /** `This shouldn't have happened` — any other refusal. */
    Bug,

    /**
     * Refused at `input`: one change is in flight, or the update changes nothing
     * (api-spec.md `PrepareProfileUpdateInput`). A read of the standing profile
     * tells which; never the bug notice while the last change settles
     * (ProfileEditSeal.md:91, Profile.md:133).
     */
    RefusedAtInput,

    /** CoGra reserves the display name: the edit's own field line, back on the form. */
    NameReserved,

    /** The signing key is not on this device: nothing was signed (ProfileEditSeal.md:61). */
    KeyAbsent,

    /**
     * The new picture never reached CoGra while the press waited on it: the
     * held press drops and nothing is signed (AvatarSeal.md:21).
     */
    UploadFailed,

    /**
     * The server stopped the new picture's upload with RATE_LIMITED past the
     * bounded re-sends while the press waited on it: the press drops, nothing is
     * signed; after a Close the row reads `Limit reached for now.` with Retry
     * (DidntSign.md:77, AvatarSeal.md:91).
     */
    UploadLimited,

    /**
     * The new picture was refused — by the server, or before it left — while
     * the press waited on it: nothing is signed, and asking again cannot change
     * the answer (AvatarSeal.md:17, :77).
     */
    PictureRefused,

    /**
     * Every write of the staged change was collected unlanded before its
     * signing was taken (ProfileEditSeal.md:85-87): after Close, the feed's
     * `Your profile change didn't land`, never a row.
     */
    Expired,

    /**
     * The active account is no longer the one that pressed: the act stopped
     * before it prepared or signed anything, and it ends silently — nothing
     * laid, nothing drawn under the other account's head (auth.md
     * "Multi-account device custody").
     */
    Foreign,
}

/**
 * What an act asks before it prepares and again before it signs: whether the
 * account that pressed is still the active one.
 */
fun interface StillPressing {
    suspend fun holds(): Boolean
}

/** What the profile's head reads under itself; null where nothing stands. */
sealed interface ProfileChangeLine {
    /** `Signing…`: a change closed on while it signs (Profile.md:121). */
    data object Signing : ProfileChangeLine
}

/** What a closed change's row names: the reader's own name and circle (DidntSign.md:7). */
data class ProfileChangeSeed(val name: String, val mark: DidntSignMark.Person)

/** The profile as it stands, as a closed change's row names it: its name, else its handle, and its circle. */
internal fun ProfileView.seed(): ProfileChangeSeed =
    ProfileChangeSeed(displayName.value ?: handle, DidntSignMark.Person(handle, avatar?.url))

/**
 * The reader's own profile, read now to name a closed change's row. A read
 * that does not answer names it with nothing: the row still stands, with its
 * kind and age (`Profile change · now`).
 */
internal suspend fun ProfileRepository.standingSeed(): ProfileChangeSeed =
    (myProfile() as? Outcome.Success)?.value?.seed() ?: ProfileChangeSeed("", DidntSignMark.Person("", null))

/**
 * What a signing tells the store as it goes, so a change closed on is written
 * down as it stands (seam 650 point 2).
 */
interface ProfileChangeProgress {
    /** What a fresh signing would need now: the row keeps it while nothing is staged. */
    suspend fun kept(kept: ProfileChangeKept)

    /**
     * The prepare answered: called BEFORE the first signature. From then on the
     * row's Retry asks this same signing again and never signs afresh.
     */
    suspend fun staged(writeIds: List<String>, kept: ProfileChangeKept)

    /**
     * This device retires the staged writes: nothing of them can be signed any
     * more, so the row keeps what a fresh signing needs in their place. Called
     * BEFORE their material is let go, which only an answer of true allows: while
     * this waited, another account may have become the active one, whose custody
     * the material would be sought in. The row then keeps asking the staged writes.
     */
    suspend fun retired(kept: ProfileChangeKept): Boolean {
        kept(kept)
        return true
    }
}

@Singleton
class ProfileChanges @Inject constructor(
    private val tokens: TokenStore,
    @ApplicationScope private val scope: CoroutineScope,
    private val rows: DidntSignRows,
) {
    private class Held(val owner: String?, val line: ProfileChangeLine)

    /** An act signs only for [owner], the account that pressed. */
    private inner class Owner(val owner: String?) : StillPressing {
        override suspend fun holds(): Boolean = owner != null && tokens.current()?.accountId == owner
    }

    private val lock = Any()
    private var signings = 0L
    private var latest: Signing? = null

    /**
     * The open seal's signing whose approval got no word back: over for the head,
     * but its change may still land, so closing the seal writes it down
     * (NetworkError.md:13). One at a time: a newer press supersedes it.
     */
    private var unheard: Signing? = null

    /** This process's last press: every press is strictly later, so two in one millisecond still order. */
    private var lastPressAt = 0L

    /** Each account's newest press in this process, known before its persisted mark is written. */
    private val newestPress = mutableMapOf<String, Long>()
    private val held = MutableStateFlow<Held?>(null)
    private val _landed = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /**
     * The line under the active account's head, or null. The wait is BOUND to
     * the account that pressed: hidden while another account is active, it
     * stands again under its own head until the change answers.
     */
    val line: Flow<ProfileChangeLine?> =
        combine(held, tokens.tokens.map { it?.accountId }) { now, account ->
            now?.takeIf { it.owner == account }?.line
        }

    /** One event per change taken after its seal closed: the profile's cue for the snackbar. */
    val landed: SharedFlow<Unit> = _landed.asSharedFlow()

    /**
     * Runs one signing of a profile change on the application scope and answers
     * what it came to. The caller may stop waiting — its seal closed — and the
     * signing goes on: its answer is then the head's and the row's. [act] is
     * handed the pressing account's guard, which it asks before it prepares and
     * before it signs, and the progress it reports as it goes; [seed] names the
     * row, read only if the seal is closed.
     */
    suspend fun sign(
        seed: suspend () -> ProfileChangeSeed,
        act: suspend (StillPressing, ProfileChangeProgress) -> ProfileChangeOutcome,
    ): ProfileChangeOutcome = start(tokens.current()?.accountId, seed, act).await()

    /**
     * Whether a press may be asked under the account active now: a change whose
     * approval got no word back is asked after only by the account that pressed it
     * (auth.md "Multi-account device custody"). With none standing any press may.
     */
    suspend fun mayAskAgain(): Boolean {
        val standing = synchronized(lock) { unheard } ?: return true
        return standing.owner == active()
    }

    /**
     * The account active now: the one a Save's preparation is made for, so its
     * signing can refuse to run under any other.
     */
    suspend fun active(): String? = tokens.current()?.accountId

    private fun start(
        owner: String?,
        seed: suspend () -> ProfileChangeSeed,
        act: suspend (StillPressing, ProfileChangeProgress) -> ProfileChangeOutcome,
    ): Deferred<ProfileChangeOutcome> {
        val (mine, signing) = synchronized(lock) {
            val at = maxOf(System.currentTimeMillis(), lastPressAt + 1).also { lastPressAt = it }
            val signing = Signing(owner, at, seed)
            // EVERY OLDER PROFILE CHANGE OF THE ACCOUNT IS SUPERSEDED AT THIS
            // PRESS: known at once in this process, kept with the rows below.
            if (owner != null) newestPress[owner] = at
            latest = signing
            held.value = Held(owner, ProfileChangeLine.Signing)
            ++signings to signing
        }
        if (owner != null) scope.launch { supersedeOlder(owner, signing.pressedAt) }
        // UNDISPATCHED (kotlinx.coroutines `CoroutineStart`): the act starts at the
        // press itself, so its owner check sees the account that pressed with no
        // dispatch between; it continues on the application scope from its first
        // suspension and outlives the seal.
        return scope.async(start = CoroutineStart.UNDISPATCHED) {
            val outcome = act(Owner(owner), signing.progress)
            settle(mine, signing, afterNoAnswer(signing, outcome))
            outcome
        }
    }

    /**
     * A CLOSED CHANGE WHOSE SIGNING ENDED WITH NO ANSWER (DidntSign.md:39, :57,
     * :65; round 88, jakob 2026-12-11): its staged writes are asked after once
     * ([closedOfflineVerdict]). Every write taken is the change landing; any
     * expired, its card; an approval with no word back, the row reading so;
     * anything else, a read that did not answer included, the plain row. With
     * nothing staged no approval left, so it stays a plain failure unasked. An
     * approval answered by a fault decides nothing either, so
     * [ProfileChangeOutcome.NotThrough] asks the same. Nothing is signed or sent
     * here. The writes are the owner's to ask: signed out, or another account active,
     * the server answers null, which is not an expiry, and the row reads no word back,
     * save where this device knows itself that no approval left ([ProfileChangeOutcome.NotSent]).
     */
    private suspend fun afterNoAnswer(signing: Signing, outcome: ProfileChangeOutcome): ProfileChangeOutcome {
        if (outcome !in UNDECIDED || !signing.closed) return outcome
        val ids = signing.stagedIds()
        if (ids.isEmpty()) return outcome
        val unread = if (outcome == ProfileChangeOutcome.NotSent) outcome else ProfileChangeOutcome.NoWordBack
        if (!signing.pressing.holds()) return unread
        val fates = try {
            rows.fates(ids)
        } catch (e: IOException) {
            logUnanswered("a closed change's writes were not asked after", e)
            return outcome
        }
        val verdict = closedOfflineVerdict(fates)
        if (verdict != InFlightVerdict.TAKEN && !signing.pressing.holds()) return unread
        return when (verdict) {
            InFlightVerdict.TAKEN -> ProfileChangeOutcome.Taken
            InFlightVerdict.EXPIRED -> ProfileChangeOutcome.Expired
            InFlightVerdict.NO_WORD_BACK -> outcome.also { signing.noWordBack = true }
            InFlightVerdict.FAILED -> outcome
        }
    }

    private suspend fun settle(mine: Long, signing: Signing, outcome: ProfileChangeOutcome) {
        val owner = signing.owner
        val stillOwners = owner != null && tokens.current()?.accountId == owner
        val (land, closed) = synchronized(lock) {
            // A later change was pressed meanwhile: the head's slot is that change's.
            if (mine != signings) return@synchronized false to signing.closed
            held.value = null
            // The open seal keeps the line; its Close, its X or its clearing writes the row.
            unheard = signing.takeIf { !it.closed && outcome == ProfileChangeOutcome.NoWordBack }
            // Taken after Close: the snackbar confirms only to the owner.
            // Read here, once: a Close from now on finds [unheard] and settles it itself.
            val closed = signing.closed
            (closed && outcome == ProfileChangeOutcome.Taken && stillOwners) to closed
        }
        if (land) _landed.tryEmit(Unit)
        // TAKEN, the older rows go once more: one written after the press (an
        // older change's runner settling late) leaves with the rest.
        if (outcome == ProfileChangeOutcome.Taken && owner != null) supersedeOlder(owner, signing.pressedAt)
        // THE CLOSED CHANGE'S ENTRY, whichever change holds the head's slot now.
        signing.settle(outcome, closed)
    }

    /**
     * Whether a newer profile change of [account] was pressed after [pressedAt]
     * — in this process, or an earlier one: the older change can no longer
     * sign, and its row leaves. A store that does not answer supersedes nothing.
     */
    suspend fun superseded(account: String, pressedAt: Long): Boolean {
        val known = synchronized(lock) { newestPress[account] }
        if (known != null && pressedAt < known) return true
        return try {
            rows.superseded(account, DidntSignKind.PROFILE_CHANGE, pressedAt)
        } catch (e: IOException) {
            logUnanswered("a newer change's press was not read", e)
            false
        }
    }

    private suspend fun supersedeOlder(account: String, at: Long) {
        try {
            rows.supersede(account, DidntSignKind.PROFILE_CHANGE, at)
        } catch (e: IOException) {
            // The device's own store did not answer: this process still knows the press.
            logUnanswered("the older changes' rows stay", e)
        }
    }

    /**
     * The seal closed while its change signs: the head takes the wait, and the
     * change is written down at once, so neither a failure nor a process death
     * loses it.
     *
     * Closed over no word back, the change is written down as the row that reads
     * so, with the Retry that asks its staged writes (DidntSign.md:65). Asked
     * twice (Close, then the seal's clearing) it writes the one row. Answers whether
     * it closed a change: false where none signs and none waits for a word.
     */
    fun close(): Boolean {
        val (signing, answered) = synchronized(lock) {
            val running = latest?.takeIf { held.value?.line == ProfileChangeLine.Signing && !it.closed }
            val closing = running ?: unheard ?: return false
            unheard = null
            closing.closed = true
            closing to (running == null)
        }
        scope.launch {
            if (answered) signing.settle(ProfileChangeOutcome.NoWordBack, closed = true) else signing.writeDown()
        }
        return true
    }

    /** One signing of a change, and what is known of it for its row. */
    private inner class Signing(
        val owner: String?,
        val pressedAt: Long,
        private val seed: suspend () -> ProfileChangeSeed,
    ) {
        @Volatile var closed = false

        /** The approval left and got no word back ([afterNoAnswer]): the row reads so. */
        @Volatile var noWordBack = false

        /** The entry's writes, one at a time, in the order they were asked for. */
        private val ops = Mutex()
        private var retry: DidntSignRetry = DidntSignRetry.None
        private var entry: InFlightDidntSign? = null
        private var written = false
        val pressing: StillPressing = Owner(owner)

        val progress = object : ProfileChangeProgress {
            override suspend fun kept(kept: ProfileChangeKept) =
                keep(afresh(kept))

            override suspend fun staged(writeIds: List<String>, kept: ProfileChangeKept) =
                keep(DidntSignRetry.Staged(writeIds, kept.content()))

            override suspend fun retired(kept: ProfileChangeKept): Boolean = ops.withLock {
                val asked = retry
                if (!pressing.holds()) return@withLock false
                replace(afresh(kept))
                // Writing the row down is a wait too: read last, right before the material goes.
                pressing.holds().also { holds -> if (!holds) replace(asked) }
            }
        }

        private fun afresh(kept: ProfileChangeKept): DidntSignRetry =
            if (kept.signable) DidntSignRetry.Unstaged(kept.content()) else DidntSignRetry.None

        private suspend fun keep(next: DidntSignRetry) = ops.withLock {
            // ONCE STAGED, ALWAYS ASKED AGAIN: nothing later turns the row back
            // into a fresh signing beside writes the server holds. Only the
            // device retiring them does ([ProfileChangeProgress.retired]).
            if (retry is DidntSignRetry.Staged && next !is DidntSignRetry.Staged) return@withLock
            replace(next)
        }

        private suspend fun replace(next: DidntSignRetry) {
            retry = next
            entry?.update(next)
        }

        /** The writes the change staged, none before its prepare answered. */
        suspend fun stagedIds(): List<String> = ops.withLock { (retry as? DidntSignRetry.Staged)?.writeIds.orEmpty() }

        /** Writes the closed change down at once, as far as it has come. */
        suspend fun writeDown() {
            ops.withLock { entryOrNull() }
        }

        private suspend fun entryOrNull(): InFlightDidntSign? {
            if (written) return entry
            written = true
            val account = owner ?: return null
            val named = seed()
            entry = try {
                rows.markInFlight(
                    account,
                    NewDidntSignRow(DidntSignKind.PROFILE_CHANGE, named.name, named.mark, pressedAt, retry),
                )
            } catch (e: IOException) {
                // The device's own store did not answer: nothing to write down into.
                logUnanswered("a closed change was not written down", e)
                null
            }
            return entry
        }

        /** Taken or expired, the entry goes; anything else, it becomes the change's row. */
        suspend fun settle(outcome: ProfileChangeOutcome, closed: Boolean) = ops.withLock {
            if (!closed) {
                // ON THE OPEN SEAL TOO an expiry is the feed's card, for the account that
                // pressed, never a row and never the bug notice (ProfileEditSeal.md:87).
                if (outcome == ProfileChangeOutcome.Expired) raiseOpenSealCard()
                return@withLock
            }
            val entry = entryOrNull() ?: return@withLock
            try {
                when (outcome) {
                    ProfileChangeOutcome.Taken -> entry.taken()
                    // The feed's card for the signing account, never a row (ProfileEditSeal.md:87):
                    // the entry, written under the account that pressed, leaves and its card
                    // arrives in ONE edit (ComposeExpired.md:23), so no death comes between.
                    ProfileChangeOutcome.Expired -> entry.expired()
                    else -> becomeRow(outcome, entry)
                }
            } catch (e: IOException) {
                // Left as an in-flight entry: the next start asks after it once.
                logUnanswered("a closed change's entry was not settled", e)
            }
        }

        /** The open seal's expiry: the card, under [owner] alone; a store that did not answer keeps none. */
        private suspend fun raiseOpenSealCard() {
            val account = owner ?: return
            try {
                // The profile change's card names nothing (ComposeExpired.md:13), so no seed is read for it.
                rows.raiseCard(account, DidntSignKind.PROFILE_CHANGE, name = "")
            } catch (e: IOException) {
                // no card to keep; nothing was signed
                logUnanswered("an expired change raised no card", e)
            }
        }

        /**
         * Not through: the change's row — unless a newer change was pressed
         * while this one signed; then it never becomes a row, whose Retry
         * would sign it over the newer one.
         */
        private suspend fun becomeRow(outcome: ProfileChangeOutcome, entry: InFlightDidntSign) = when {
            owner != null && superseded(owner, pressedAt) -> entry.taken()
            outcome == ProfileChangeOutcome.PictureRefused ->
                entry.failed(DidntSignState.PICTURE_REFUSED, DidntSignRetry.None)
            // DidntSign.md:77: the limit's line, and its Retry kept.
            outcome == ProfileChangeOutcome.UploadLimited -> entry.failed(DidntSignState.UPLOAD_LIMITED, retry)
            noWordBack || outcome == ProfileChangeOutcome.NoWordBack ->
                entry.failed(DidntSignState.NO_WORD_BACK, retry)
            else -> entry.failed(DidntSignState.FAILED, retry)
        }
    }
}

/** What leaves staged writes unsettled: the server may still have taken them. */
private val UNDECIDED =
    setOf(ProfileChangeOutcome.Offline, ProfileChangeOutcome.NotSent, ProfileChangeOutcome.NotThrough)

/** What a swallowed fault left undone: its classes only, never its words. */
internal fun logUnanswered(undone: String, fault: IOException) =
    CograLog.w("ProfileChanges") { "$undone: ${fault.faultClasses()}" }
