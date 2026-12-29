package com.cogra.feature.profile

import com.cogra.domain.AuthTokens
import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.CompletableDeferred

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
