package com.cogra.feature.profile

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import java.io.IOException

/** The sentence a seal reads once its approval got no word back (NetworkError.md:11). */
internal const val NO_WORD_BACK = "Can't reach the server — this may or may not have gone through."

/**
 * How an approval leg ends (api-spec.md `approveActs`): what the server
 * [holds] of the write afterwards, null where it stays as it was, and the
 * [answer] this device hears.
 */
class ScriptedApproval(val holds: WriteState?, val answer: Outcome<StagedWriteView>) {
    companion object {
        /** The server itself does not know: APPROVAL_OUTCOME_UNKNOWN, the write unconfirmed. */
        val Unheard = ScriptedApproval(
            WriteState.APPROVAL_UNCONFIRMED,
            Outcome.Refused(listOf(UserError(ErrorCode.APPROVAL_OUTCOME_UNKNOWN, "unknown"))),
        )

        /** No answer reaches this device at all; the server holds the write as [holds]. */
        fun lost(holds: WriteState) = ScriptedApproval(holds, Outcome.Failed(IOException("the answer was lost")))

        /** The re-sent approval is refused with [code]; the write reads as it did. */
        fun refused(code: ErrorCode) = ScriptedApproval(null, Outcome.Refused(listOf(UserError(code, "no"))))
    }
}
