// A PROFILE CHANGE WHOSE APPROVAL GOT NO WORD BACK (NetworkError.md:11-:23): what
// the server holds of its staged writes, read before anything is worded, signed or
// prepared beside it. Both of the profile's seals read it here.

package com.cogra.feature.profile

import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.WriteResult
import java.io.IOException

/** Where a change's staged writes stand on the server. */
internal enum class Stand {
    /** Every write is approved: the change is landing. */
    Taken,

    /** An approval left and the server has no answer for it, or a state this build does not know: it may land. */
    Unheard,

    /** Collected unlanded: nothing of it can land any more. */
    Gone,

    /** No approval of it was taken: the same signing may be asked again. */
    NotTaken,

    /** Nothing was learned: the read got no answer, or was not the owner's to ask. */
    Unread,
}

/**
 * This read of an attempt already found approved, or sent with no answer: landing
 * once the server took it, else still without a word.
 */
internal fun Stand.ofApproved(): Stand = if (this == Stand.Taken) Stand.Taken else Stand.Unheard

/**
 * One read of [ids], each once: what the server holds of the change, as its owner
 * reads it. The server answers a write with null to anyone but its owner, a guest
 * included, so a read is believed only where the press still held around it
 * ([pressing]: the account that pressed is active and has its session). Else
 * nothing was learned, unless a state came back: only the owner is told one, and
 * a change it took is taken whoever is active now.
 */
internal suspend fun WriteRepository.standOf(ids: List<String>, pressing: StillPressing): Stand {
    if (!pressing.holds()) return Stand.Unread
    val states = statesOf(ids) ?: return Stand.Unread
    val stand = standOfStates(states)
    return if (stand == Stand.Taken || pressing.holds()) stand else Stand.Unread
}

/**
 * Whether the server holds no pre-signature of any of [ids], as their owner reads them:
 * each still awaits it, or ran out. Only a state proves it, since only the owner is told
 * one. False on any doubt: a read with no answer, a state this build does not know, an
 * owner no longer active around it ([owners]), or null, which the server also answers to a
 * session it ended while the token's own expiry was still good.
 */
internal suspend fun WriteRepository.holdsUnsigned(ids: List<String>, owners: StillPressing): Boolean {
    if (!owners.holds()) return false
    val states = statesOf(ids) ?: return false
    return owners.holds() && states.all { it in UNSIGNED }
}

private val UNSIGNED = setOf(WriteState.AWAITING_PRE_SIGN, WriteState.EXPIRED)

/** The state of each of [ids], null for a write that is gone; null altogether where one read got no answer. */
private suspend fun WriteRepository.statesOf(ids: List<String>): List<WriteState?>? = ids.map { id ->
    val read = try {
        stagedWrite(id)
    } catch (e: IOException) {
        logUnanswered("a change's write was not read", e)
        return null
    }
    if (read !is Outcome.Success<StagedWriteView?>) return null
    read.value?.state
}

private fun standOfStates(states: List<WriteState?>): Stand = when {
    states.isEmpty() -> Stand.NotTaken
    states.any { it == WriteState.APPROVAL_UNCONFIRMED || it == WriteState.UNKNOWN } -> Stand.Unheard
    states.all { it == WriteState.RELAYING || it == WriteState.LANDED } -> Stand.Taken
    states.any { it == null || it == WriteState.EXPIRED } -> Stand.Gone
    else -> Stand.NotTaken
}

/**
 * The reads that decide whether an attempt may be let go: [stand] is what the last
 * of them said, null while none was made. Read once; a retirement asked twice is
 * answered from it.
 */
internal class AttemptReading(
    private val writes: WriteRepository,
    private val ids: List<String>,
    private val pressing: StillPressing,
) {
    var stand: Stand? = null
        private set

    /** Whether the server holds nothing of the attempt that may land. */
    suspend fun nothingMayLand(): Boolean {
        val found = stand ?: writes.standOf(ids, pressing).also { stand = it }
        return found == Stand.NotTaken || found == Stand.Gone
    }
}

/**
 * What a signing of [ids] that ended as [results] came to. A leg that got no answer,
 * or a fault that decides nothing, may have been the approval, so the writes are
 * read once before it is worded (NetworkError.md:11, DidntSign.md:65). A change that
 * [lostBefore] an answer may have an approval out, so it is read whatever this asking
 * was answered, a refusal too: the refusal is of this asking, not of that approval
 * (NetworkError.md:11, :15-:17).
 * Signed out, or another account active by the time it answered ([pressing]): what
 * was heard may be a guest's answer, so only a taken change is worded.
 *
 * AN APPROVAL THIS DEVICE KNOWS NEVER LEFT ([approvalNeverLeft]) did not work: where
 * no read says otherwise it is worded so, and nothing stays locked under it
 * (NetworkError.md:11). A read that does answer is believed all the same, since another
 * pass of this app may have approved the write meanwhile.
 *
 * Over no word back a Retry that lost an answer and then reads that nothing was taken
 * asks the same signing again, in the same press (NetworkError.md:21): [askAgain],
 * null for any other press, and once only.
 */
internal suspend fun WriteRepository.whatBecameOf(
    ids: List<String>,
    results: List<WriteResult>,
    lostBefore: Boolean,
    pressing: StillPressing,
    askAgain: (suspend () -> List<WriteResult>)? = null,
): ProfileChangeOutcome {
    if (results.all { it is WriteResult.Done }) return ProfileChangeOutcome.Taken
    val answered = outcomeOfUntaken(results)
    val unread = results.withoutAWord()
    if (!pressing.holds()) return unread
    if (answered == ProfileChangeOutcome.NoWordBack || answered == ProfileChangeOutcome.Expired) return answered
    val silent = results.any { it is WriteResult.Failed }
    if (!lostBefore && !silent) return answered
    return when (standOf(ids, pressing)) {
        Stand.Taken -> ProfileChangeOutcome.Taken
        Stand.Unheard -> ProfileChangeOutcome.NoWordBack
        Stand.Unread -> unread
        Stand.Gone -> ProfileChangeOutcome.Expired
        Stand.NotTaken ->
            if (askAgain == null || !silent) answered else whatBecameOf(ids, askAgain(), lostBefore = true, pressing)
    }
}

/** Whether every write of this signing failed with its approval known never to have left this device. */
internal fun List<WriteResult>.approvalNeverLeft(): Boolean =
    isNotEmpty() && all { it is WriteResult.Failed && it.approvalNeverLeft }

/** What stands where the server says nothing this device may believe: only its own knowledge decides. */
private fun List<WriteResult>.withoutAWord(): ProfileChangeOutcome =
    if (approvalNeverLeft()) outcomeOfUntaken(this) else ProfileChangeOutcome.NoWordBack

/** Whether an approval of this signing may have left with no word back: silent, or answered as unknown. */
internal fun List<WriteResult>.approvalMayHaveLeft(): Boolean =
    any { it is WriteResult.Failed && !it.approvalNeverLeft } ||
        outcomeOfUntaken(this) == ProfileChangeOutcome.NoWordBack

/** Whether some answer of this signing was lost, so an approval of it may be out, or arrive late. */
internal fun List<WriteResult>.lostAnAnswer(): Boolean =
    any { it is WriteResult.Failed } || outcomeOfUntaken(this) == ProfileChangeOutcome.NoWordBack

/**
 * A Retry over no word back with the key gone from this device: asking the server
 * needs none, so it is asked first, and the key's notice stands only once a
 * signing is owed. Nothing is sent.
 */
internal suspend fun WriteRepository.askedWithoutTheKey(
    ids: List<String>,
    pressing: StillPressing,
): ProfileChangeOutcome = when (standOf(ids, pressing)) {
    Stand.Taken -> ProfileChangeOutcome.Taken
    Stand.Unheard, Stand.Unread -> ProfileChangeOutcome.NoWordBack
    Stand.Gone -> ProfileChangeOutcome.Expired
    Stand.NotTaken -> ProfileChangeOutcome.KeyAbsent
}
