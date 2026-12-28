// What a press of `Sign the edit` does with the signing it already started, on
// both edit screens. web's twin is `web/src/lib/compose/edit-attempt.ts`.
//
// EditCompose.md:81 "the same signing is asked again", :89 "the server is asked
// what became of the attempt before anything is signed AND NEVER a second edit
// is signed"; NetworkError.md:11, :25 rule the comment's edit the same way. A
// fresh prepare beside an attempt whose approval may be out signs the edit
// twice, so one runs only once the server says nothing of the first can land.
//
// WHAT COUNTS AS NO WORD BACK. api-spec.md `approveActs`: an answer of
// APPROVAL_OUTCOME_UNKNOWN means the act may land, and "No answer at all is the
// same unknown: read stagedWrite before anything else". So a leg that did not
// answer is followed by one read, which signs nothing: taken closes the edit,
// not taken reads as a signing that did not work, and no answer to it either is
// no word back.

package com.cogra.feature.content.edit

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.WriteState
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.AskedAgain
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.NoActorKeyException
import com.cogra.domain.signing.NotReadWholeException
import com.cogra.domain.signing.SameSigning
import com.cogra.domain.signing.SigningAttempt
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.TokenStore

/** An edit's batch as the server staged it, and what this device expects it to be. */
internal class PreparedEdit(val writes: List<PreparedWriteView>, val expected: Expectation)

/** What one press of `Sign the edit` came to. */
internal sealed interface EditAnswer {
    /** Every write of the edit is approved: the edit closes as signed. */
    data object Taken : EditAnswer

    /** The approval may have gone through, and nothing says whether it did. */
    data object NoWordBack : EditAnswer

    /** Not all of the edit is approved, and it is not to be staged anew: Retry signs only what is left of it. */
    data object RestUnsigned : EditAnswer

    /** The signing did not go through, for what [results] say. */
    data class NotSigned(val results: List<WriteResult>) : EditAnswer

    /** The prepare did not come; its own refusal is already said. */
    data object NotPrepared : EditAnswer

    /** Another account is active, or none: nothing ran, and any attempt waits for its own. */
    data object Stood : EditAnswer
}

/** One edit screen's signing, its attempt kept between presses. */
internal class EditSigning(
    private val signer: WriteSigner,
    private val stagedWrites: WriteRepository,
    identity: IdentityStore,
    private val tokens: TokenStore,
) {
    private val sameSigning = SameSigning(signer, stagedWrites, identity)

    private var kept: Kept? = null

    /** The gesture whose press got no word back; while it stands a press asks about that one. */
    private var unheard: String? = null

    /** The batch a press started, with the expectation it was checked against. */
    private class Kept(val attempt: SigningAttempt, val expected: Expectation)

    /**
     * Signs the edit [intent] names on [node]: an attempt still kept is asked
     * again first, and [prepare] runs only when none is, or once the server
     * says nothing of it can land. Throws [NoActorKeyException] when the key is
     * not on this device, save over an approval with no word back.
     */
    suspend fun press(node: String, intent: String, prepare: suspend () -> PreparedEdit?): EditAnswer {
        val owner = tokens.current()?.accountId ?: return EditAnswer.Stood
        val holds: suspend () -> Boolean = { tokens.current()?.accountId == owner }
        kept?.let { standing ->
            if (standing.attempt.owner != owner) return EditAnswer.Stood
            askAgain(standing, unheard ?: intent, holds)?.let { return it }
        }
        val prepared = prepare() ?: return EditAnswer.NotPrepared
        val attempt = SigningAttempt(owner, node, prepared.writes.map { it.id }, intent)
        // Kept BEFORE anything is signed: whatever comes of it, the next press asks this one.
        kept = Kept(attempt, prepared.expected)
        if (!holds()) return EditAnswer.Stood
        val results = signer.sign(prepared.writes, prepared.expected)
        return if (holds()) read(results, intent) else EditAnswer.Stood
    }

    /** Asks [standing] again; null once nothing of it can land and a fresh prepare may run. */
    private suspend fun askAgain(standing: Kept, intent: String, holds: suspend () -> Boolean): EditAnswer? {
        val writes = standing.attempt.writes
        val asked = try {
            sameSigning.askAgain(standing.attempt, intent, { standing.expected }, holds)
        } catch (absent: NoActorKeyException) {
            // The key's absence is no word about an approval already out.
            if (unheard == null) throw absent
            return if (standOf(writes) == Stand.TAKEN) taken() else EditAnswer.NoWordBack
        }
        return when (asked) {
            AskedAgain.Foreign, AskedAgain.Unchecked -> EditAnswer.Stood
            is AskedAgain.Unread -> noWordBack(intent)
            is AskedAgain.Signed -> read(asked.results, intent)
            // Neither says what became of an approval that went out unanswered: the
            // refusal of a re-sent one ends the attempt on this device alone.
            AskedAgain.Landing, AskedAgain.Fresh -> when (standOf(writes)) {
                Stand.TAKEN -> taken()
                Stand.UNHEARD -> noWordBack(intent)
                Stand.PART_TAKEN -> restUnsigned()
                // Only a retired attempt frees a fresh prepare: this device still holds
                // the material of a landing one, and could approve it later.
                Stand.NOT_TAKEN -> if (asked == AskedAgain.Fresh) null.also { forget() } else restUnsigned()
            }
        }
    }

    /** Reads what a signing pass answered, asking the server once for what it left unsaid. */
    private suspend fun read(results: List<WriteResult>, intent: String): EditAnswer {
        val open = results.filterNot { it is WriteResult.Done }
        return when {
            WriteResult.allDone(results) -> taken()
            open.any { it.outcomeUnknown() } -> noWordBack(intent)
            unheard == null && open.none { it.unanswered() } -> EditAnswer.NotSigned(results)
            else -> when (standOf(open.map { it.stagedWriteId })) {
                Stand.TAKEN -> taken()
                Stand.UNHEARD -> noWordBack(intent)
                Stand.PART_TAKEN, Stand.NOT_TAKEN -> EditAnswer.NotSigned(results).also { unheard = null }
            }
        }
    }

    private fun taken(): EditAnswer = EditAnswer.Taken.also { forget() }

    private fun noWordBack(intent: String): EditAnswer = EditAnswer.NoWordBack.also { unheard = intent }

    private fun restUnsigned(): EditAnswer = EditAnswer.RestUnsigned.also { unheard = null }

    private fun forget() {
        kept = null
        unheard = null
    }

    private enum class Stand { TAKEN, PART_TAKEN, NOT_TAKEN, UNHEARD }

    /** Where the server says [writes] stand: one read each, stopped at the first that does not say. */
    private suspend fun standOf(writes: List<String>): Stand {
        val approved = writes.map { id ->
            val outcome = stagedWrites.stagedWrite(id)
            if (outcome !is Outcome.Success) return Stand.UNHEARD
            when (outcome.value?.state) {
                WriteState.RELAYING, WriteState.LANDED -> true
                WriteState.APPROVAL_UNCONFIRMED, WriteState.UNKNOWN -> return Stand.UNHEARD
                else -> false
            }
        }
        return when {
            approved.all { it } -> Stand.TAKEN
            approved.any { it } -> Stand.PART_TAKEN
            else -> Stand.NOT_TAKEN
        }
    }
}

/** The server does not know what became of the approval (APPROVAL_OUTCOME_UNKNOWN): the act may land. */
private fun WriteResult.outcomeUnknown(): Boolean =
    this is WriteResult.Refused && errors.any { it.code == ErrorCode.APPROVAL_OUTCOME_UNKNOWN }

/** A leg of this write went out and nothing came back about it. */
private fun WriteResult.unanswered(): Boolean = this is WriteResult.Failed && cause !is NotReadWholeException
