package com.cogra.feature.profile

import com.cogra.domain.AuthTokens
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
import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.CompletableDeferred
import java.io.IOException

/** The session, one read of which can be held open: whoever asked stays suspended until the test lets it on. */
internal class HeldSession(private val session: TokenStore) : TokenStore by session {
    private var skip = 0
    private var gate: CompletableDeferred<Unit>? = null

    /** Holds the read that comes after the next [after] ones; every other passes. */
    fun holdOne(after: Int = 0): CompletableDeferred<Unit> {
        skip = after
        return CompletableDeferred<Unit>().also { gate = it }
    }

    override suspend fun current(): AuthTokens? {
        val held = gate
        if (held != null && skip == 0) {
            gate = null
            held.await()
        } else if (held != null) {
            skip -= 1
        }
        return session.current()
    }
}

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
