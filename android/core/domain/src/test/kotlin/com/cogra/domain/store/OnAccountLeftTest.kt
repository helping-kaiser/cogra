package com.cogra.domain.store

import com.cogra.domain.AuthTokens
import com.cogra.domain.testing.FakeTokenStore
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test

/** When the account in session has left, and when it has not. */
@OptIn(ExperimentalCoroutinesApi::class)
class OnAccountLeftTest {

    private val session = FakeTokenStore()
    private var forgotten = 0

    private fun TestScope.watching(account: String?) {
        session.tokens.value = account?.let { AuthTokens("a", "r", it) }
        backgroundScope.onAccountLeft(session) { forgotten += 1 }
        runCurrent()
    }

    private suspend fun TestScope.sessionOf(account: String) {
        session.save(AuthTokens("a2", "r2", account))
        runCurrent()
    }

    @Test
    fun aSessionThatEndsForgetsOnceAndTheNextSignInForgetsNothingMore() = runTest {
        watching("u1")
        assertThat(forgotten).isEqualTo(0)

        session.clear()
        runCurrent()
        assertThat(forgotten).isEqualTo(1)

        sessionOf("u1")
        assertThat(forgotten).isEqualTo(1)
    }

    @Test
    fun anotherAccountInItsPlaceForgetsEachTime() = runTest {
        watching("u1")
        sessionOf("u2")
        assertThat(forgotten).isEqualTo(1)
        sessionOf("u1")
        assertThat(forgotten).isEqualTo(2)
    }

    @Test
    fun aTokenRefreshKeepsTheAccountAndForgetsNothing() = runTest {
        watching("u1")
        sessionOf("u1")
        assertThat(forgotten).isEqualTo(0)
    }

    @Test
    fun signingInFromNoSessionForgetsNothing() = runTest {
        watching(null)
        sessionOf("u1")
        assertThat(forgotten).isEqualTo(0)
    }
}
