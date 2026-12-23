// The foreground's read of how the account stands: every start but the first,
// and only with a session. What the answer records is AccountFreezeInterceptor's.

package com.cogra.app.ui

import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.UserProfile
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingAccountRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class AccountFreezeKeeperViewModelTest {

    private class CountingAccount : ThrowingAccountRepository() {
        var reads = 0

        override suspend fun me(): Outcome<UserProfile?> {
            reads++
            return Outcome.Failed(IOException("offline"))
        }
    }

    private val dispatcher = StandardTestDispatcher()
    private val account = CountingAccount()
    private val tokens = FakeTokenStore()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    @Test
    fun `each return to the front reads the account again, a failed read too`() = runTest(dispatcher) {
        tokens.save(AuthTokens("a", "r", "u1"))
        val keeper = AccountFreezeKeeperViewModel(account, tokens)
        keeper.onForeground()
        testScheduler.advanceUntilIdle()
        assertThat(account.reads).isEqualTo(0)

        keeper.onForeground()
        keeper.onForeground()
        testScheduler.advanceUntilIdle()
        assertThat(account.reads).isEqualTo(2)
        assertThat(tokens.current()).isNotNull()
    }

    @Test
    fun `signed out there is nothing to ask`() = runTest(dispatcher) {
        val keeper = AccountFreezeKeeperViewModel(account, tokens)
        keeper.onForeground()
        keeper.onForeground()
        testScheduler.advanceUntilIdle()
        assertThat(account.reads).isEqualTo(0)
    }
}
