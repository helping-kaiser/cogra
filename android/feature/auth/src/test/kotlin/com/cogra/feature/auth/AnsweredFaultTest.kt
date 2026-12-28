// The signed-out forms answered by a server fault (NetworkError.md:5): the
// fault is an answer, so the form reads `That didn't go through. Try again.`,
// never the no-answer line.

package com.cogra.feature.auth

import com.cogra.domain.ErrorCode
import com.cogra.domain.LoginGrant
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.LogIn
import com.cogra.domain.identity.SecurityNotices
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingSessionRepository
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
class AnsweredFaultTest {

    private val dispatcher = StandardTestDispatcher()
    private val fault = Outcome.Failed(ServerFaultException(listOf("boom")))

    private val account = object : ThrowingAccountRepository() {
        override suspend fun requestPasswordReset(email: String): Outcome<Unit> = fault

        override suspend fun confirmPasswordReset(resetToken: String, newPassword: String): Outcome<Unit> = fault
    }

    private val sessions = object : ThrowingSessionRepository() {
        override suspend fun logIn(email: String, password: String, deviceLabel: String?): Outcome<LoginGrant> = fault
    }

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun idle() = dispatcher.scheduler.advanceUntilIdle()

    // SignIn.md:77.
    @Test
    fun signInAnsweredByAFaultReadsAsTheServersRefusal() = runTest(dispatcher) {
        val tokens = FakeTokenStore()
        val identity = FakeIdentityStore()
        val lock = DeviceLock(FakeLockCustodyStore(), tokens, FakeDeviceLockRepository())
        val vm = LoginViewModel(LogIn(sessions, tokens, identity, SecurityNotices(identity, tokens), lock))
        vm.onEmailChange("user@example.com")
        vm.onPasswordChange("a strong password")
        vm.onSubmit()
        idle()
        assertThat(vm.state.value.transportFailed).isFalse()
        assertThat(vm.state.value.error).isEqualTo(ErrorCode.INTERNAL)
        assertThat(tokens.current()).isNull()
    }

    // Reset.md:21.
    @Test
    fun aResetRequestAnsweredByAFaultDidNotGoThrough() = runTest(dispatcher) {
        val vm = PasswordResetViewModel(account)
        vm.onEmailChange("user@example.com")
        vm.onRequest()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.reset_not_through)
    }

    // ResetNew.md:47.
    @Test
    fun aNewPasswordAnsweredByAFaultDidNotGoThrough() = runTest(dispatcher) {
        val vm = ResetNewViewModel(account)
        vm.onPasswordChange("a strong password")
        vm.onConfirmChange("a strong password")
        vm.onSubmit("token")
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.reset_new_not_through)
        assertThat(vm.state.value.done).isFalse()
    }
}
