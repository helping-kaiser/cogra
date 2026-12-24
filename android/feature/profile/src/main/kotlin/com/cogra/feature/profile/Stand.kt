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

    /** The read itself got no answer. */
    Unread,
}

/**
 * This read of an attempt already found approved, or sent with no answer: landing
 * once the server took it, else still without a word.
 */
internal fun Stand.ofApproved(): Stand = if (this == Stand.Taken) Stand.Taken else Stand.Unheard

/** One read of [ids], each once: what the server holds of the change. */
internal suspend fun WriteRepository.standOf(ids: List<String>): Stand {
    val states = ids.map { id ->
        val read = try {
            stagedWrite(id)
        } catch (e: IOException) {
            logUnanswered("a change's write was not read", e)
            return Stand.Unread
        }
        if (read !is Outcome.Success<StagedWriteView?>) return Stand.Unread
        read.value?.state
    }
    return when {
        states.isEmpty() -> Stand.NotTaken
        states.any { it == WriteState.APPROVAL_UNCONFIRMED || it == WriteState.UNKNOWN } -> Stand.Unheard
        states.all { it == WriteState.RELAYING || it == WriteState.LANDED } -> Stand.Taken
        states.any { it == null || it == WriteState.EXPIRED } -> Stand.Gone
        else -> Stand.NotTaken
    }
}

/**
 * What a signing of [ids] that ended as [results] came to. A leg that got no answer,
 * or a fault that decides nothing, may have been the approval, so the writes are
 * read once before it is worded (NetworkError.md:11, DidntSign.md:65). One [unheard]
 * before — its approval may still land — is read whatever this asking was answered:
 * the line stands until the server says taken or not (NetworkError.md:15-:17).
 */
internal suspend fun WriteRepository.whatBecameOf(
    ids: List<String>,
    results: List<WriteResult>,
    unheard: Boolean,
): ProfileChangeOutcome {
    if (results.all { it is WriteResult.Done }) return ProfileChangeOutcome.Taken
    val answered = outcomeOfUntaken(results)
    if (answered == ProfileChangeOutcome.NoWordBack || answered == ProfileChangeOutcome.Expired) return answered
    val silent = results.any { it is WriteResult.Failed }
    if (!unheard && !silent) return answered
    return when (standOf(ids)) {
        Stand.Taken -> ProfileChangeOutcome.Taken
        // The read got no answer either: this device cannot know the approval did not leave.
        Stand.Unheard, Stand.Unread -> ProfileChangeOutcome.NoWordBack
        Stand.Gone -> ProfileChangeOutcome.Expired
        Stand.NotTaken -> answered
    }
}

/**
 * A Retry over no word back with the key gone from this device: asking the server
 * needs none, so it is asked first, and the key's notice stands only once a
 * signing is owed. Nothing is sent.
 */
internal suspend fun WriteRepository.askedWithoutTheKey(ids: List<String>): ProfileChangeOutcome =
    when (standOf(ids)) {
        Stand.Taken -> ProfileChangeOutcome.Taken
        Stand.Unheard, Stand.Unread -> ProfileChangeOutcome.NoWordBack
        Stand.Gone -> ProfileChangeOutcome.Expired
        Stand.NotTaken -> ProfileChangeOutcome.KeyAbsent
    }
