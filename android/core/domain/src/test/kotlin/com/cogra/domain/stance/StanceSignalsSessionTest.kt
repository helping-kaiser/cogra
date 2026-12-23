// The kept picks just signed are one account's: they stop settling with it,
// however its session ends.

package com.cogra.domain.stance

import com.cogra.domain.AuthTokens
import com.cogra.domain.testing.FakeTokenStore
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class StanceSignalsSessionTest {

    private val session = FakeTokenStore()

    /** The app's one store, [account] signed in and one pick of it settling. */
    private fun TestScope.signedBy(account: String): StanceSignals {
        session.tokens.value = AuthTokens("a", "r", account)
        return StanceSignals(session, backgroundScope).also {
            runCurrent()
            it.markSettling(listOf(TARGET))
        }
    }

    @Test
    fun nothingSettlesOnceTheSessionEnded() = runTest {
        val signals = signedBy("u1")

        session.clear()
        runCurrent()

        assertThat(signals.settling.value).isEmpty()
    }

    @Test
    fun nothingSettlesForTheNextAccount() = runTest {
        val signals = signedBy("u1")

        session.save(AuthTokens("a2", "r2", "u2"))
        runCurrent()

        assertThat(signals.settling.value).isEmpty()
    }

    /** A refresh rotates the pair and keeps the account: the same session. */
    @Test
    fun aTokenRefreshKeepsWhatSettles() = runTest {
        val signals = signedBy("u1")

        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertThat(signals.settling.value).containsExactly(TARGET)
    }

    private companion object {
        val TARGET = StanceTarget.Node("p1")
    }
}
