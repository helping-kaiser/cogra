package com.cogra.feature.profile

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.didntsign.DidntSignFeeder
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.RetryAnswer
import com.cogra.domain.didntsign.RetryDeps
import com.cogra.domain.didntsign.retryDidntSignRow
import com.cogra.domain.signing.WriteSigner
import java.io.IOException

/** The answer to a second profile update beside one held signed (api-spec.md `PrepareProfileUpdateInput`). */
internal fun inFlight(): Outcome<List<PreparedWriteView>> =
    Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "in flight", listOf("input"))))

/** What the row's own Retry on `Didn't sign` comes to. */
internal suspend fun DidntSignFeeder.retried(row: DidntSignRow, account: String, signer: WriteSigner): RetryAnswer =
    retryDidntSignRow(
        row,
        setOf(this),
        RetryDeps(account, signer::signAgain, { Outcome.Failed(IOException("not asked")) }, { _, _ -> }),
    )
