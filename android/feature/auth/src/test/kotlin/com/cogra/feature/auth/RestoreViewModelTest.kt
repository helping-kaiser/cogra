package com.cogra.feature.auth

import com.cogra.crypto.ActorKey
import com.cogra.crypto.RecoveryCode
import com.cogra.crypto.sealKeyBackup
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.identity.ActorRestorer
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.RestoreResult
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingAccountRepository
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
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
class RestoreViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val identity = FakeIdentityStore()
    private val seed = ActorKey.generate().seed()
    private val code = RecoveryCode.generate()

    private var answer: Outcome<ByteArray?> = Outcome.Success(sealKeyBackup(seed, code))

    private val account = object : ThrowingAccountRepository() {
        override suspend fun keyBackup(): Outcome<ByteArray?> = answer
    }

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        tokens.tokens.value = AuthTokens("access", "refresh", "ada")
        locks.sessionAccount = "ada"
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private val tokens = FakeTokenStore()

    private val locks = FakeDeviceLockRepository()

    private val deviceLock = DeviceLock(FakeLockCustodyStore(), tokens, locks)

    private fun viewModel() = RestoreViewModel(ActorRestorer(identity, account, tokens, deviceLock), deviceLock, tokens)

    @Test
    fun aRestoredCodeLandsTheSeedWithoutAnOptIn() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onCodeChange(code.display())
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.restored).isTrue()
        assertThat(identity.seed).isEqualTo(seed)
        assertThat(identity.forgetOnSignOut).isFalse()
    }

    @Test
    fun theCheckedOptInFlagsTheAccountAtRestore() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onCodeChange(code.display())
        vm.onForgetOnSignOutChange(true)
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.restored).isTrue()
        assertThat(identity.forgetOnSignOut).isTrue()
    }

    @Test
    fun aWrongCodeSurfacesAndFlagsNothing() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onCodeChange(RecoveryCode.generate().display())
        vm.onForgetOnSignOutChange(true)
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.result).isEqualTo(RestoreResult.WrongCode)
        assertThat(identity.forgetOnSignOut).isFalse()
    }

    private fun press(vm: RestoreViewModel) {
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
    }

    // Restore.md:27, 57 — a space wakes the button, and the press answers with the length line.
    @Test
    fun aCodeOfSpacesIsPressedAndAnswersWithTheLengthLine() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onCodeChange("  ")
        press(vm)
        assertThat(vm.state.value.result).isInstanceOf(RestoreResult.MalformedCode::class.java)
        assertThat(vm.state.value.code).isEqualTo("  ")
    }

    @Test
    fun anEmptyFieldIsNeverPressed() = runTest(dispatcher) {
        val vm = viewModel()
        press(vm)
        assertThat(vm.state.value.result).isNull()
    }

    // Restore.md:45 — the length line re-checks as the reader types and goes at 26, read folded.
    @Test
    fun theLengthLineStandsUntilTheCodeIsTwentySixCharacters() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onCodeChange("7K3M")
        press(vm)
        vm.onCodeChange(code.display().dropLast(1))
        assertThat(vm.state.value.result).isInstanceOf(RestoreResult.MalformedCode::class.java)
        vm.onCodeChange(code.display().lowercase())
        assertThat(vm.state.value.result).isNull()
        // Restore.md:15 — gone, it never comes back before the next press.
        vm.onCodeChange("7K3M")
        assertThat(vm.state.value.result).isNull()
    }

    // Restore.md:45.
    @Test
    fun aWrongCodesLineStandsWhileTheReaderTypesAndGoesAtTheNextPress() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onCodeChange(RecoveryCode.generate().display())
        press(vm)
        vm.onCodeChange(code.display())
        assertThat(vm.state.value.result).isEqualTo(RestoreResult.WrongCode)
        vm.onSubmit()
        assertThat(vm.state.value.result).isNull()
        assertThat(vm.state.value.inProgress).isTrue()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.restored).isTrue()
    }

    // Restore.md:59: nothing is restored, and the field keeps what was typed.
    @Test
    fun withNoBackupToOpenNothingIsRestoredAndTheCodeStays() = runTest(dispatcher) {
        answer = Outcome.Success(null)
        val vm = viewModel()
        vm.onCodeChange(code.display())
        press(vm)
        assertThat(vm.state.value.result).isEqualTo(RestoreResult.NoBackup)
        assertWithMessage("the field as typed").that(vm.state.value.code == code.display()).isTrue()
        assertThat(vm.state.value.restored).isFalse()
        assertWithMessage("a kept key").that(identity.seed == null).isTrue()
    }

    // Restore.md:33, 45.
    @Test
    fun anUnansweredRestoresLineStandsWhileTheReaderTypes() = runTest(dispatcher) {
        answer = Outcome.Failed(Exception("offline"))
        val vm = viewModel()
        vm.onCodeChange(code.display())
        press(vm)
        vm.onCodeChange(code.display().lowercase())
        assertThat(vm.state.value.result).isInstanceOf(RestoreResult.Failed::class.java)
    }
}
