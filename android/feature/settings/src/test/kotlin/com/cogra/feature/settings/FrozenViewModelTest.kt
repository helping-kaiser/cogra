// Which frozen screen stands and the legal hold's sign-out, over the in-memory
// stores: one assertion for each thing the ordinary don't-remember sign-out
// clears (the real stores' half is core:network's SignOutKeepingTest).

package com.cogra.feature.settings

import com.cogra.crypto.ActorKey
import com.cogra.domain.AuthTokens
import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.freeze.SignOutKeepingEverything
import com.cogra.domain.freeze.WatchReaderFreeze
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryAccountFreezeStore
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

@OptIn(ExperimentalCoroutinesApi::class)
class FrozenViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val tokens = FakeTokenStore()
    private val freezes = InMemoryAccountFreezeStore()
    private val sessions = ScriptedSessions()
    private val identity = FakeIdentityStore().apply {
        seed = ActorKey.generate().seed()
        forgetOnSignOut = true
    }

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun idle() = dispatcher.scheduler.advanceUntilIdle()

    private suspend fun frozen(kind: AccountFreeze): FrozenViewModel {
        tokens.save(AuthTokens("a", "r", "u1"))
        freezes.record("u1", kind)
        return FrozenViewModel(WatchReaderFreeze(tokens, freezes), SignOutKeepingEverything(sessions, tokens))
            .also { idle() }
    }

    @Test
    fun `the screen follows the freeze's kind both ways`() = runTest(dispatcher) {
        val vm = frozen(AccountFreeze.ORDINARY)
        assertThat(vm.state.value.freeze).isEqualTo(AccountFreeze.ORDINARY)
        freezes.record("u1", AccountFreeze.HOLD)
        idle()
        assertThat(vm.state.value.freeze).isEqualTo(AccountFreeze.HOLD)
        freezes.record("u1", AccountFreeze.ORDINARY)
        idle()
        assertThat(vm.state.value.freeze).isEqualTo(AccountFreeze.ORDINARY)
        assertThat(tokens.current()).isNotNull()
    }

    /** Between the freeze's end and the shell's turn, the screen that stood stands: never the other kind's. */
    @Test
    fun `an ended freeze leaves the screen as it stood`() = runTest(dispatcher) {
        val vm = frozen(AccountFreeze.HOLD)
        freezes.record("u1", null)
        idle()
        assertThat(vm.state.value.freeze).isEqualTo(AccountFreeze.HOLD)
    }

    @Test
    fun `the held sign-out ends the session once and purges nothing`() = runTest(dispatcher) {
        val vm = frozen(AccountFreeze.HOLD)
        vm.onSignOutHeld()
        vm.onSignOutHeld()
        assertThat(vm.state.value.signingOut).isTrue()
        idle()

        assertThat(sessions.revoked).containsExactly(null)
        assertThat(tokens.current()).isNull()
        assertThat(identity.seed).isNotNull()
        assertThat(identity.custodyPurges).isEqualTo(0)
        // The next sign-in here still knows of the hold until it is told otherwise.
        assertThat(freezes.known.value).containsExactly("u1", AccountFreeze.HOLD)
    }

    @Test
    fun `a dead network does not trap the reader signed in`() = runTest(dispatcher) {
        sessions.offline = true
        val vm = frozen(AccountFreeze.HOLD)
        vm.onSignOutHeld()
        idle()
        assertThat(tokens.current()).isNull()
    }
}
