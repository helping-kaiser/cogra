// EVERY SIGNED STANCE GESTURE GOES THROUGH ITS KIND'S SLOT (`StanceAttempts`):
// a target's pick slot, its walk-back slot, or the kept picks' batch. web's
// twin is `slotted` / `stageAndSign` / `pressedAs` in
// `web/src/lib/stance/apollo-stance-data.ts` (#676, #681, #693, #700, #702).
//
// - A GESTURE WHOSE SIGNING HAS NOT ANSWERED DONE IS ASKED AGAIN, never staged
//   beside (SigningAfterClose.md:27 "AND NEVER anything else is signed"): the
//   same gesture re-signs the first attempt from where it stands; a changed one
//   finds it landing, or retires it before the new one is staged
//   (`SameSigning`).
// - A GESTURE WHILE ANOTHER IN THE SLOT IS STILL ASKING IS NOT A RETRY: it is an
//   act of its own, staged and signed as any is, and the first attempt's memory
//   and material are left alone.
// - A RETRY ASKS THE ATTEMPT ITS OWN FAULT STANDS FOR (PadFailed.md:57 "AND NEVER
//   a second pick is signed"). Several holders press one target's slot, and the
//   slot remembers one attempt; so each holder also keeps its own (`Own`), asks
//   that first, and stages anew only once it can no longer land.
// - THE GESTURE IS THE PRESSING ACCOUNT'S (auth.md "Multi-account device
//   custody"): it takes the account at the press, asks whether that account is
//   still the active one before every leg, and remembers, reads and settles only
//   that account's attempts. A change stops it there, with nothing settled under
//   the other account.
//
// It is the stance holders' collaborator, as `PostSealSigning` is the post
// seal's: the view models own the state, this owns the attempt and the order
// of the legs.

package com.cogra.feature.stance

import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.faultAsAnswer
import com.cogra.domain.signing.AskedAgain
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.NoActorKeyException
import com.cogra.domain.signing.SameSigning
import com.cogra.domain.signing.SigningAttempt
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.stance.KeptPick
import com.cogra.domain.stance.StanceAttempt
import com.cogra.domain.stance.StanceAttempts
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceSlot
import com.cogra.domain.store.TokenStore

/** One gesture's batch as its prepare staged it, or why it did not. */
internal sealed interface Staging {
    data class Staged(
        val node: String,
        val writes: List<PreparedWriteView>,
        val expected: Expectation,
        /** The kept picks a batch staged, remembered with its attempt. */
        val entries: List<KeptPick>? = null,
    ) : Staging

    /** A read or a prepare was refused; its codes say whether the write rule said no. */
    data class Refused(val errors: List<UserError>) : Staging

    /** A read or a prepare did not answer. */
    data object Unreachable : Staging

    /** The pressing account is no longer the active one. */
    data object Stood : Staging
}

/**
 * What a read or a prepare answered, or [stop] with why nothing was staged: a
 * server fault is an answer, never a missing one (NetworkError.md:5).
 */
internal inline fun <T> Outcome<T>.orStop(stop: (Staging) -> Nothing): T = when (val told = faultAsAnswer()) {
    is Outcome.Success -> told.value
    is Outcome.Refused -> stop(Staging.Refused(told.errors))
    is Outcome.Failed -> stop(Staging.Unreachable)
}

/** What a slotted gesture came to. */
internal sealed interface Slotted {
    /** A signing pass ran — fresh, or the first attempt asked again — and answered these. */
    data class Answered(val results: List<WriteResult>) : Slotted

    /** A prepare, or a Retry's state read, was refused. Nothing signed. */
    data class Refused(val errors: List<UserError>) : Slotted

    /** No answer reached the device before anything was signed. */
    data object Unreachable : Slotted

    /**
     * A changed gesture found the first attempt approved: it is what lands
     * ([first]), and nothing else is signed (SigningAfterClose.md:27).
     */
    data class Landing(val first: StanceAttempt) : Slotted

    /** The pressing account is not the active one (or there is none): nothing ran, nothing settles here. */
    data object Stood : Slotted

    /** No signing key on this device. */
    data object NoKey : Slotted
}

/** One press: the account it was pressed as, and whether that account is still the active one. */
internal class StancePress(
    val owner: String,
    /** The press is the Retry of the fault its holder shows for the slot. */
    val retrying: Boolean,
    val holds: suspend () -> Boolean,
)

/** One gesture on a slot: what [sign][SlottedSigning.sign] was asked. */
private class Gesture(
    val slot: StanceSlot,
    val intent: String,
    val press: StancePress,
    val pick: StancePair?,
    val stage: suspend () -> Staging,
) {
    val key = press.owner to slot

    /** The kept picks' batch is its one review's, whose Retry is the slot's; it keeps no [Own]. */
    val keepsOwn = slot != StanceSlot.KeptBatch
}

/**
 * The attempt this holder signed last in a slot and has no done answer for.
 * [alone]: it was staged beside another holder's that was still asking, so the
 * slot does not remember it and no other holder can ask it.
 */
private class Own(val attempt: StanceAttempt, val alone: Boolean)

/** The gesture came to its end: nothing of it is left to ask again. */
private fun Slotted.over(): Boolean =
    this is Slotted.Landing || (this is Slotted.Answered && WriteResult.allDone(results))

/** What asking [attempt] again came to, or null once it is retired and a fresh prepare may run. */
private fun AskedAgain.slotted(attempt: StanceAttempt): Slotted? = when (this) {
    AskedAgain.Foreign -> Slotted.Stood
    // The remembered expectation is always built; never reached.
    AskedAgain.Unchecked -> Slotted.Unreachable
    // Nothing decided, nothing signed: the read's own fault stands, and the
    // next Retry asks again.
    is AskedAgain.Unread -> when (val read = outcome.faultAsAnswer()) {
        is Outcome.Refused -> Slotted.Refused(read.errors)
        else -> Slotted.Unreachable
    }
    AskedAgain.Landing -> Slotted.Landing(attempt)
    is AskedAgain.Signed -> Slotted.Answered(results)
    AskedAgain.Fresh -> null
}

internal class SlottedSigning(
    private val signer: WriteSigner,
    private val sameSigning: SameSigning,
    private val attempts: StanceAttempts,
    private val tokens: TokenStore,
) {
    /** The press, taken as the active account; null with no session — nothing is signed for nobody. */
    suspend fun press(retrying: Boolean = false): StancePress? {
        val owner = tokens.current()?.accountId ?: return null
        return StancePress(owner, retrying) { tokens.current()?.accountId == owner }
    }

    /**
     * The account each slot's standing fault was answered for. THE FAULT'S
     * RETRY IS ITS ACCOUNT'S (#704's reply seal, #680): pressed while another
     * account is active it does nothing, and the attempt waits for its own.
     */
    private val faultOwners = mutableMapOf<StanceSlot, String>()

    /** This holder's own undecided attempts, each under the account that pressed. */
    private val owns = mutableMapOf<Pair<String, StanceSlot>, Own>()

    /**
     * Signs [slot]'s gesture [intent] for [press]: asks the slot's answered
     * attempt again, or stages anew with [stage]. [pick] is what a pick's
     * attempt signs, kept for a landing.
     */
    suspend fun sign(
        slot: StanceSlot,
        intent: String,
        press: StancePress,
        pick: StancePair? = null,
        stage: suspend () -> Staging,
    ): Slotted {
        if (press.retrying && faultOwners[slot]?.let { it != press.owner } == true) return Slotted.Stood
        val gesture = Gesture(slot, intent, press, pick, stage)
        val slotted = try {
            askOwn(gesture) ?: signInSlot(gesture)
        } catch (_: NoActorKeyException) {
            Slotted.NoKey
        } finally {
            // On cancellation too: a holder that is cleared leaves its attempt to the next.
            shareOwn(gesture)
        }
        when {
            slotted == Slotted.Stood -> Unit
            slotted.over() -> faultOwners.remove(slot)
            else -> faultOwners[slot] = press.owner
        }
        return slotted
    }

    /**
     * Asks this holder's own attempt where the slot would not: null when there is
     * none, when the slot remembers it, or once it can no longer land.
     */
    private suspend fun askOwn(gesture: Gesture): Slotted? {
        val own = owns[gesture.key] ?: return null
        if (own.alone) return askOwn(gesture, own, gesture.intent)
        val press = gesture.press
        val mine = attempts.of(press.owner)
        if (mine.answered(gesture.slot)?.attempt == own.attempt.attempt) return null
        if (!press.retrying) {
            owns.remove(gesture.key)
            return null
        }
        // Another holder is asking in the slot, this very attempt perhaps: read now, it
        // could be retired under that signing. The fault stands, and Retry asks later.
        if (mine.asking(gesture.slot)) return Slotted.Stood
        // Another holder asked it to its end: landed, retired, or its approval sent and not
        // confirmed, which `SameSigning` reads as landed. Which one is only read, as a changed
        // gesture's is: signed again, a retired one would never answer done.
        return askOwn(gesture, own, READ_ONLY)
    }

    /**
     * The fault standing here is no longer the one this holder's attempt in [slot] stands
     * for: its Retry is another act's, and must not be answered with that attempt. The slot
     * remembers it, or another holder brought it to its end. One nobody else remembers
     * ([Own.alone]) may still land, and is kept to be asked first.
     */
    fun forget(slot: StanceSlot) {
        owns.entries.removeAll { it.key.second == slot && !it.value.alone }
    }

    private suspend fun askOwn(gesture: Gesture, own: Own, intent: String): Slotted? {
        val told = sameSigning
            .askAgain(own.attempt.attempt, intent, { own.attempt.expected }, gesture.press.holds)
            .slotted(own.attempt)
        if (told == null || told.over()) owns.remove(gesture.key)
        return told
    }

    /** An attempt no other holder can ask is remembered like any other, once the slot is free. */
    private fun shareOwn(gesture: Gesture) {
        val own = owns[gesture.key]?.takeIf { it.alone } ?: return
        val mine = attempts.of(gesture.press.owner)
        if (mine.asking(gesture.slot) || mine.answered(gesture.slot) != null) return
        mine.begin(gesture.slot)
        mine.remember(gesture.slot, own.attempt)
        mine.settle(gesture.slot)
        owns[gesture.key] = Own(own.attempt, alone = false)
    }

    private suspend fun signInSlot(gesture: Gesture): Slotted {
        val slot = gesture.slot
        val mine = attempts.of(gesture.press.owner)
        if (mine.asking(slot)) return stageAndSign(gesture, held = false)
        val remembered = mine.answered(slot)
        // Held from here, before anything suspends, so a gesture that arrives
        // meanwhile finds this one asking.
        mine.begin(slot)
        try {
            if (remembered != null) {
                keepOwn(gesture, remembered, alone = false)
                // The first attempt is checked against what it was staged
                // against: a walk-back's gesture is the same whatever it nets.
                val told = sameSigning
                    .askAgain(remembered.attempt, gesture.intent, { remembered.expected }, gesture.press.holds)
                    .slotted(remembered)
                if (told == null || told.over()) {
                    mine.forget(slot)
                    owns.remove(gesture.key)
                }
                if (told != null) return told
                // Retired: the slot stays held for the fresh prepare.
                mine.begin(slot)
            }
            return stageAndSign(gesture, held = true)
        } finally {
            // Not done: the attempt, if one was staged, waits for a Retry. Runs
            // on cancellation too, so a holder that is cleared mid-signing
            // never leaves the slot asking for good.
            mine.settle(slot)
        }
    }

    private fun keepOwn(gesture: Gesture, attempt: StanceAttempt, alone: Boolean) {
        if (gesture.keepsOwn) owns[gesture.key] = Own(attempt, alone)
    }

    /**
     * One gesture's batch, staged and signed. A gesture that has the slot [held]
     * has its batch remembered there; one beside another still asking touches no
     * shared memory, and its holder alone remembers it. Either way before the
     * first pre-signature — so a Retry after any answer, or none, finds it — and
     * forgotten once it signs.
     */
    private suspend fun stageAndSign(gesture: Gesture, held: Boolean): Slotted {
        val slot = gesture.slot
        val press = gesture.press
        if (!press.holds()) return Slotted.Stood
        val staged = when (val staging = gesture.stage()) {
            is Staging.Staged -> staging
            is Staging.Refused -> return Slotted.Refused(staging.errors)
            Staging.Unreachable -> return Slotted.Unreachable
            Staging.Stood -> return Slotted.Stood
        }
        val mine = attempts.of(press.owner)
        val attempt = StanceAttempt(
            SigningAttempt(press.owner, staged.node, staged.writes.map { it.id }, gesture.intent),
            staged.expected,
            gesture.pick,
            staged.entries,
        )
        if (held) mine.remember(slot, attempt)
        keepOwn(gesture, attempt, alone = !held)
        // Staged under the account that pressed, signed only under it.
        if (!press.holds()) return Slotted.Stood
        val results = signer.sign(staged.writes, staged.expected)
        if (WriteResult.allDone(results)) {
            if (held) mine.forget(slot)
            owns.remove(gesture.key)
        }
        // Answered after a switch: nothing of it is settled under the other
        // account; an attempt not done waits for its own account's Retry.
        if (!press.holds()) return Slotted.Stood
        return Slotted.Answered(results)
    }

    private companion object {
        /** No gesture's intent: `SameSigning` then reads what became of the attempt and signs nothing. */
        const val READ_ONLY = ""
    }
}
