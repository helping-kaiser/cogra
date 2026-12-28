package com.cogra.feature.content.edit

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.repo.WriteRepository
import kotlinx.coroutines.CompletableDeferred

/**
 * [host] with its first signing leg under the test's hand: a submit waits for
 * [gate], a signing still working, and is then refused with [refuseSubmits]
 * where one is set, the staged write staying as [host] holds it.
 */
internal class HeldSubmitHost(private val host: WriteRepository) : WriteRepository by host {
    var gate: CompletableDeferred<Unit>? = null
    var refuseSubmits: ErrorCode? = null

    override suspend fun submitProposal(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView> {
        gate?.await()
        refuseSubmits?.let { return Outcome.Refused(listOf(UserError(it, "no"))) }
        return host.submitProposal(stagedWriteId, signatureBase64)
    }
}
