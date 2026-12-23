package com.cogra.feature.onboarding

import com.cogra.domain.AuthTokens
import com.cogra.domain.BirthDate
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.identity.Register
import com.cogra.domain.testing.FakeTokenStore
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

/** What a press of Create account leaves standing of the server's earlier refusals (JoinErrors.md:5-11). */
@OptIn(ExperimentalCoroutinesApi::class)
class JoinRefusedAgainViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val onboarding = ScriptedOnboarding()
    private val link = "0d9e4a71-2f4b-4a1e-9c53-8d54f0a3b2c1"

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun joinViewModel(): JoinViewModel = JoinViewModel(Register(onboarding, FakeTokenStore()), JoinDraft())

    private fun JoinViewModel.fill(handle: String = "joiner") {
        onHandleChange(handle)
        onEmailChange("joiner@example.com")
        onPasswordChange("a strong password")
        onConfirmChange("a strong password")
        onBirthDateChange(BirthDate("07", "11", "1996"))
    }

    private fun refuse(code: ErrorCode, field: String) {
        onboarding.registerOutcome = Outcome.Refused(listOf(UserError(code, "no", listOf("input", field))))
    }

    @Test
    fun aLocalRefusalNeverStandsWithATakenHandleAndTheEmailNeverChanges() = runTest(dispatcher) {
        // JoinErrors.md:5, 9, 11 — the press clears the server's line and stops at the local refusals.
        refuse(ErrorCode.HANDLE_TAKEN, "handle")
        val vm = joinViewModel()
        vm.fill(handle = "noor")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onPasswordChange("fieldday")
        vm.onConfirmChange("fielday")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        val state = vm.state.value
        assertThat(state.handleLine).isNull()
        assertThat(state.passwordLine).isEqualTo(JoinLine.PASSWORD_SHORT)
        assertThat(state.confirmLine).isEqualTo(JoinLine.PASSWORDS_DIFFER)
        assertThat(state.emailLine).isNull()
        assertThat(state.email).isEqualTo("joiner@example.com")
        assertThat(onboarding.registrations).isEqualTo(1)

        // Put right, the next press asks the server again, and its answer stands alone.
        vm.onPasswordChange("a strong password")
        vm.onConfirmChange("a strong password")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.handleLine).isEqualTo(JoinLine.HANDLE_TAKEN)
        assertThat(vm.state.value.passwordLine).isNull()
        assertThat(vm.state.value.confirmLine).isNull()
        assertThat(onboarding.registrations).isEqualTo(2)
    }

    @Test
    fun aPressWithTheRefusedHandleOrEmailUnchangedAsksTheServerAgain() = runTest(dispatcher) {
        // JoinErrors.md:7, 11 — the line goes on the press, and what stands is the new answer.
        val cases = listOf(ErrorCode.HANDLE_TAKEN to "handle", ErrorCode.EMAIL_IN_USE to "email")
        for ((code, field) in cases) {
            val before = onboarding.registrations
            refuse(code, field)
            val vm = joinViewModel()
            vm.fill()
            vm.onSubmit(link)
            dispatcher.scheduler.advanceUntilIdle()
            assertThat(listOfNotNull(vm.state.value.handleLine, vm.state.value.emailLine)).hasSize(1)

            onboarding.registerOutcome = Outcome.Success(AuthTokens("access", "refresh", "u1"))
            vm.onSubmit(link)
            assertThat(vm.state.value.handleLine).isNull()
            assertThat(vm.state.value.emailLine).isNull()
            dispatcher.scheduler.advanceUntilIdle()
            assertThat(vm.state.value.created).isTrue()
            assertThat(onboarding.registrations).isEqualTo(before + 2)
        }
    }

    @Test
    fun aSecondRefusalOfAnotherFieldNeverBringsTheFirstBack() = runTest(dispatcher) {
        // JoinErrors.md:11 — only the new press's answers stand.
        refuse(ErrorCode.HANDLE_TAKEN, "handle")
        val vm = joinViewModel()
        vm.fill(handle = "noor")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        refuse(ErrorCode.EMAIL_IN_USE, "email")
        vm.onHandleChange("noor2")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        // Back to the refused handle, with an email that no longer reads as one.
        vm.onHandleChange("noor")
        vm.onEmailChange("joiner@")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.handleLine).isNull()
        assertThat(vm.state.value.emailLine).isEqualTo(JoinLine.EMAIL_SHAPE)
        assertThat(onboarding.registrations).isEqualTo(2)
    }
}
