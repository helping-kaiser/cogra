package com.cogra.feature.content.edit

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.testing.AnswerLosingWriteRepository

/**
 * [host] with the approval's third answer (api-spec.md `approveActs`): while
 * [unheardApproves] is above zero the server answers APPROVAL_OUTCOME_UNKNOWN
 * and the write reads APPROVAL_UNCONFIRMED; [refuseApproves] then refuses a
 * re-sent approval with that code, the write staying as it reads.
 */
internal class UnheardApprovalHost(private val host: AnswerLosingWriteRepository) : WriteRepository by host {
    var unheardApproves = 0
    var refuseApproves: ErrorCode? = null

    /** Every approval sent, by its staged write. */
    val sent = mutableListOf<String>()

    override suspend fun approveAct(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView> {
        sent += stagedWriteId
        if (unheardApproves > 0) {
            unheardApproves -= 1
            host.hostSays(stagedWriteId, WriteState.APPROVAL_UNCONFIRMED)
            return Outcome.Refused(listOf(UserError(ErrorCode.APPROVAL_OUTCOME_UNKNOWN, "unknown")))
        }
        refuseApproves?.let { return Outcome.Refused(listOf(UserError(it, "no"))) }
        return host.approveAct(stagedWriteId, signatureBase64)
    }
}
