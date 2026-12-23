// A held trace is one account's own paths: it goes with that account, however
// its session ends.

package com.cogra.domain.score

import com.cogra.domain.AuthTokens
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.TraceCast
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class TraceSessionSessionTest {

    private val session = FakeTokenStore()

    /** The app's one store, [account] signed in and "p1" held from its read. */
    private fun TestScope.filledBy(account: String): TraceSession {
        session.tokens.value = AuthTokens("a", "r", account)
        return TraceSession(session, backgroundScope).also {
            runCurrent()
            it.hold("p1", ANSWER)
        }
    }

    @Test
    fun aGuestFindsNothingOnceTheSessionEnded() = runTest {
        val store = filledBy("u1")

        session.clear()
        runCurrent()

        assertThat(store.heldFor("p1")).isNull()
    }

    @Test
    fun theNextAccountFindsNothing() = runTest {
        val store = filledBy("u1")

        session.save(AuthTokens("a2", "r2", "u2"))
        runCurrent()

        assertThat(store.heldFor("p1")).isNull()
    }

    @Test
    fun theSameAccountStartsItsNextSessionEmpty() = runTest {
        val store = filledBy("u1")

        session.clear()
        runCurrent()
        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertThat(store.heldFor("p1")).isNull()
    }

    /** A refresh rotates the pair and keeps the account: the same session. */
    @Test
    fun aTokenRefreshKeepsWhatIsHeld() = runTest {
        val store = filledBy("u1")

        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertThat(store.heldFor("p1")).isNotNull()
    }

    @Test
    fun signingInKeepsWhatIsHeld() = runTest {
        val store = TraceSession(session, backgroundScope)
        runCurrent()
        store.hold("p1", ANSWER)

        session.save(AuthTokens("a", "r", "u1"))
        runCurrent()

        assertThat(store.heldFor("p1")).isNotNull()
    }

    private companion object {
        val ANSWER = TraceHeld("u1", TraceCast.ownAnswer(), emptyMap())
    }
}
