// An answered server fault is an answer (NetworkError.md:5): the settings
// forms read it as `That didn't go through. Try again.`, never as no answer.
// The network layer hands the fault over as a failure (`ServerFaultException`),
// so every case here scripts that, not a refusal.

package com.cogra.feature.settings

import com.cogra.crypto.ActorKey
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.identity.BackupManager
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ThrowingAccountRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AnsweredFaultLinesTest {

    private val dispatcher = StandardTestDispatcher()
    private val settings = ScriptedSettings()
    private val fault = Outcome.Failed(ServerFaultException(listOf("boom")))

    private val account = object : ThrowingAccountRepository() {
        var handle: Outcome<Unit> = fault

        override suspend fun changePassword(currentPassword: String, newPassword: String): Outcome<Unit> = fault

        override suspend fun changeHandle(handle: String): Outcome<Unit> = this.handle

        override suspend fun keyBackupChallenge(): Outcome<ByteArray> = Outcome.Success(ByteArray(32) { 0x71 })

        override suspend fun uploadKeyBackup(
            blob: ByteArray,
            challenge: ByteArray,
            signature: ByteArray,
        ): Outcome<Unit> = fault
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

    private fun confirm(): ChangeEmailConfirmViewModel {
        settings.read = Outcome.Success(account(pendingEmailChange = pending()))
        return ChangeEmailConfirmViewModel(settings).also {
            it.refresh()
            idle()
        }
    }

    // ChangeEmailConfirm.md:36.
    @Test
    fun `confirm_the_code_answered_by_a_fault_did_not_go_through`() = runTest(dispatcher) {
        settings.confirm = fault
        val vm = confirm()
        vm.onCode("123456")
        vm.onConfirm()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.settings_not_through)
        assertThat(vm.state.value.code).isEqualTo("123456")
    }

    // ChangeEmailConfirm.md:50 names no answer alone; NetworkError.md:5 words the answered fault.
    @Test
    fun `resend_answered_by_a_fault_did_not_go_through`() = runTest(dispatcher) {
        settings.resend = fault
        val vm = confirm()
        vm.onResend()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.settings_not_through)
    }

    // ChangeEmailConfirm.md:58: the line, the change kept, never the snackbar.
    @Test
    fun `cancel_the_change_answered_by_a_fault_stands_the_line_and_keeps_the_change`() = runTest(dispatcher) {
        settings.cancel = fault
        val vm = confirm()
        val events = mutableListOf<ConfirmEmailEvent>()
        val collecting = launch { vm.events.toList(events) }
        vm.onCancel()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.settings_not_through)
        assertThat(vm.state.value.pending).isNotNull()
        assertThat(events).isEmpty()
        collecting.cancel()
    }

    // ChangeEmail.md:25.
    @Test
    fun `change_email_answered_by_a_fault_did_not_go_through`() = runTest(dispatcher) {
        settings.request = fault
        val vm = ChangeEmailViewModel(settings)
        idle()
        vm.onNewEmail("sol@ferreira.studio")
        vm.onPassword("saltmarsh-tides")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.settings_not_through)
        assertThat(vm.state.value.newEmail).isEqualTo("sol@ferreira.studio")
    }

    // ChangePassword.md:39.
    @Test
    fun `change_password_answered_by_a_fault_did_not_go_through`() = runTest(dispatcher) {
        val vm = ChangePasswordViewModel(account, settings)
        idle()
        vm.onCurrent("saltmarsh-tide")
        vm.onNew("saltmarsh-tides")
        vm.onConfirm("saltmarsh-tides")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.settings_not_through)
    }

    private fun changeIt(): ChangeHandleViewModel {
        val vm = ChangeHandleViewModel(account, settings)
        idle()
        vm.onHandle("solferreira")
        vm.onCommit()
        vm.onChangeIt()
        idle()
        return vm
    }

    // ChangeHandleConfirm.md:41: the dialog stays up with the answered refusal's line.
    @Test
    fun `change_it_answered_by_a_fault_keeps_the_dialog_with_the_refusals_line`() = runTest(dispatcher) {
        val vm = changeIt()
        assertThat(vm.state.value.dialogOpen).isTrue()
        assertThat(vm.state.value.dialogRefused).isTrue()
    }

    // ChangeHandleConfirm.md:41: FORBIDDEN and a BAD_INPUT naming no field read alike.
    @Test
    fun `change_it_refused_for_the_whole_act_reads_the_refusals_line_in_the_dialog`() = runTest(dispatcher) {
        for (code in listOf(ErrorCode.INTERNAL, ErrorCode.FORBIDDEN, ErrorCode.BAD_INPUT)) {
            account.handle = Outcome.Refused(listOf(UserError(code, "no")))
            val vm = changeIt()
            assertThat(vm.state.value.dialogOpen).isTrue()
            assertThat(vm.state.value.dialogRefused).isTrue()
        }
    }

    // RecoveryCode.md:45.
    @Test
    fun `the_backup_upload_answered_by_a_fault_did_not_go_through`() = runTest(dispatcher) {
        val identity = FakeIdentityStore().apply { seed = ActorKey.generate().seed() }
        val vm = BackupViewModel(BackupManager(identity, account), identity, settings)
        idle()
        vm.onCreateBackup()
        idle()
        vm.onBackupCodeSaved()
        idle()
        assertThat(vm.state.value.newBackupCode).isNotNull()
        assertThat(vm.state.value.notThrough).isTrue()
        assertThat(vm.state.value.notSent).isFalse()
    }
}
