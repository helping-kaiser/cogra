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

/** Join.md's date of birth, held to the form's ViewModel. */
@OptIn(ExperimentalCoroutinesApi::class)
class JoinDateOfBirthViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val onboarding = ScriptedOnboarding()
    private val tokens = FakeTokenStore()
    private val draft = JoinDraft()
    private val link = "0d9e4a71-2f4b-4a1e-9c53-8d54f0a3b2c1"

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun joinViewModel(): JoinViewModel = JoinViewModel(Register(onboarding, tokens), draft)

    private fun JoinViewModel.fill(born: BirthDate = BirthDate("07", "11", "1996")) {
        onHandleChange("joiner")
        onEmailChange("joiner@example.com")
        onPasswordChange("a strong password")
        onConfirmChange("a strong password")
        onBirthDateChange(born)
    }

    private fun refuse(code: ErrorCode, field: String) {
        onboarding.registerOutcome = Outcome.Refused(listOf(UserError(code, "no", listOf(field))))
    }

    @Test
    fun theDateGoesOutZeroPadded() = runTest(dispatcher) {
        val vm = joinViewModel().apply { fill(born = BirthDate("7", "1", "1996")) }
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(onboarding.lastRegisteredDateOfBirth).isEqualTo("1996-01-07")
    }

    @Test
    fun createAccountWaitsUntilAllSevenFieldsHoldACharacter() {
        // Join.md — Handle, Email, Password, Repeat password, Day, Month, Year.
        val vm = joinViewModel()
        assertThat(vm.state.value.waiting).isTrue()
        vm.onHandleChange("a")
        vm.onEmailChange("b")
        vm.onPasswordChange("c")
        vm.onConfirmChange("c")
        assertThat(vm.state.value.waiting).isTrue()
        vm.onBirthDateChange(BirthDate(day = "1"))
        vm.onBirthDateChange(BirthDate(day = "1", month = "1"))
        assertThat(vm.state.value.waiting).isTrue()
        vm.onBirthDateChange(BirthDate(day = "1", month = "1", year = "1"))
        assertThat(vm.state.value.waiting).isFalse()
    }

    @Test
    fun anUnderageRefusalIsSaidOnTheDateWhichKeepsWhatWasTyped() = runTest(dispatcher) {
        // Join.md — refused under the age: the line under the three fields, what
        // was typed kept and correctable, no account made.
        refuse(ErrorCode.UNDERAGE, "dateOfBirth")
        val born = BirthDate("1", "2", "2015")
        val vm = joinViewModel().apply { fill(born = born) }
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.dateLine).isEqualTo(JoinLine.DATE_UNDERAGE)
        assertThat(vm.state.value.birthDate).isEqualTo(born)
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.created).isFalse()
        assertThat(tokens.current()).isNull()
        // A line the server answered stands until the next press.
        vm.onBirthDateChange(born.copy(year = "1990"))
        assertThat(vm.state.value.dateLine).isEqualTo(JoinLine.DATE_UNDERAGE)
        // No hold: the next press goes out at once.
        onboarding.registerOutcome = Outcome.Success(AuthTokens("access", "refresh", "u1"))
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.dateLine).isNull()
        assertThat(vm.state.value.created).isTrue()
    }

    @Test
    fun aDateThatDoesNotExistStopsThePressAndRechecksAsTyped() = runTest(dispatcher) {
        val vm = joinViewModel().apply { fill(born = BirthDate("31", "2", "1996")) }
        assertThat(vm.state.value.dateLine).isNull()
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.dateLine).isEqualTo(JoinLine.DATE_NONEXISTENT)
        assertThat(onboarding.registrations).isEqualTo(0)
        vm.onBirthDateChange(BirthDate("28", "2", "1996"))
        assertThat(vm.state.value.dateLine).isNull()
    }

    @Test
    fun aDateMoreThanAHundredAndTwentyYearsBackStopsThePressLikeNoDate() = runTest(dispatcher) {
        // Join.md:143.
        val vm = joinViewModel().apply { fill(born = BirthDate("7", "11", "1800")) }
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.dateLine).isEqualTo(JoinLine.DATE_NONEXISTENT)
        assertThat(onboarding.registrations).isEqualTo(0)
    }

    @Test
    fun aBadInputOnTheDateIsSaidOnTheDate() = runTest(dispatcher) {
        refuse(ErrorCode.BAD_INPUT, "dateOfBirth")
        val vm = joinViewModel().apply { fill() }
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.dateLine).isEqualTo(JoinLine.DATE_NONEXISTENT)
        assertThat(vm.state.value.fault).isNull()
    }

    @Test
    fun leavingBySignInEmptiesTheDateOfBirthAndItsLine() = runTest(dispatcher) {
        // Join.md (E4) — the date fields are empty on the way back, as the passwords are.
        refuse(ErrorCode.UNDERAGE, "dateOfBirth")
        val vm = joinViewModel().apply { fill() }
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onLeave()
        assertThat(vm.state.value.birthDate).isEqualTo(BirthDate())
        assertThat(vm.state.value.dateLine).isNull()
        // Nothing of it travels to the next Join either.
        assertThat(joinViewModel().state.value.birthDate).isEqualTo(BirthDate())
    }
}
