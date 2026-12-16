// The credential subpages' ViewModels as JVM tests, named after the
// packet's §8.2 behavior lines (settings-surface).

package com.cogra.feature.settings

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.settings.AccountEmail
import com.cogra.domain.settings.EmailChangeLinkCheck
import com.cogra.domain.settings.EmailChangeLinkState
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
import java.io.IOException
import com.cogra.core.designsystem.R as DesignR

private fun refused(code: ErrorCode) = Outcome.Refused(listOf(UserError(code, code.name)))

@OptIn(ExperimentalCoroutinesApi::class)
class CredentialSubpagesTest {

    private val dispatcher = StandardTestDispatcher()
    private val settings = ScriptedSettings()

    private val account = object : ThrowingAccountRepository() {
        var password: Outcome<Unit> = Outcome.Success(Unit)
        var handle: Outcome<Unit> = Outcome.Success(Unit)
        val handles = mutableListOf<String>()
        var passwordChanges = 0

        override suspend fun changePassword(currentPassword: String, newPassword: String): Outcome<Unit> {
            passwordChanges++
            return password
        }

        override suspend fun changeHandle(handle: String): Outcome<Unit> {
            handles += handle
            return this.handle
        }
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

    // ---------------------------------------------------- ChangePassword

    private fun password() = ChangePasswordViewModel(account, settings).also { idle() }

    @Test
    fun `change_password_waits_for_all_three_fields`() = runTest(dispatcher) {
        val vm = password()
        assertThat(vm.state.value.waiting).isTrue()
        vm.onCurrent("saltmarsh-tide")
        assertThat(vm.state.value.waiting).isTrue()
        vm.onNew("x")
        assertThat(vm.state.value.waiting).isTrue()
        // ChangePassword.md:45-47 — Repeat password is the third.
        vm.onConfirm("x")
        assertThat(vm.state.value.waiting).isFalse()
    }

    @Test
    fun `form_opens_unmarked_and_typing_never_marks`() = runTest(dispatcher) {
        val vm = password()
        vm.onCurrent("a")
        vm.onNew("short")
        assertThat(vm.state.value.newError).isNull()
        assertThat(vm.state.value.currentError).isNull()
    }

    @Test
    fun `short_or_long_new_password_rechecks_live`() = runTest(dispatcher) {
        val vm = password()
        vm.onCurrent("saltmarsh-tide")
        vm.onNew("short")
        vm.onConfirm("short")
        vm.onCommit()
        assertThat(vm.state.value.newError).isEqualTo(R.string.password_too_short)
        vm.onNew("x".repeat(129))
        assertThat(vm.state.value.newError).isEqualTo(R.string.password_too_long)
        vm.onNew("long-enough-now")
        assertThat(vm.state.value.newError).isNull()
    }

    @Test
    fun `wrong_current_password_reads_on_its_field_until_the_next_press`() = runTest(dispatcher) {
        account.password = refused(ErrorCode.INVALID_CREDENTIALS)
        val vm = password()
        vm.onCurrent("wrong-password")
        vm.onNew("a-new-long-password")
        vm.onConfirm("a-new-long-password")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.currentError).isEqualTo(R.string.wrong_password)
        vm.onCurrent("wrong-passwor")
        assertThat(vm.state.value.currentError).isEqualTo(R.string.wrong_password)
    }

    @Test
    fun `breached_password_line_stands_until_the_next_press`() = runTest(dispatcher) {
        account.password = refused(ErrorCode.WEAK_PASSWORD)
        val vm = password()
        vm.onCurrent("saltmarsh-tide")
        vm.onNew("password123456")
        vm.onConfirm("password123456")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.newError).isEqualTo(R.string.password_breached)
        vm.onNew("password1234567")
        assertThat(vm.state.value.newError).isEqualTo(R.string.password_breached)
    }

    @Test
    fun `offline_press_answers_in_slot_and_keeps_both_fields`() = runTest(dispatcher) {
        account.password = Outcome.Failed(IOException("offline"))
        val vm = password()
        vm.onCurrent("saltmarsh-tide")
        vm.onNew("a-new-long-password")
        vm.onConfirm("a-new-long-password")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.network_error)
        assertThat(vm.state.value.current).isEqualTo("saltmarsh-tide")
        assertThat(vm.state.value.newPassword).isEqualTo("a-new-long-password")
    }

    @Test
    fun aTrippedReauthRateLimitReadsB7sLineAboveTheCommit() = runTest(dispatcher) {
        account.password = refused(ErrorCode.RATE_LIMITED)
        val vm = password()
        vm.onCurrent("saltmarsh-tide")
        vm.onNew("a-new-long-password")
        vm.onConfirm("a-new-long-password")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.rate_limited)
    }

    @Test
    fun `success_returns_to_settings_with_the_snackbar_and_new_age`() = runTest(dispatcher) {
        val vm = password()
        vm.onCurrent("saltmarsh-tide")
        vm.onNew("a-new-long-password")
        vm.onConfirm("a-new-long-password")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.done).isTrue()
    }

    @Test
    fun aMismatchReadsOnRepeatPasswordAndThePasswordNeverChanges() = runTest(dispatcher) {
        // ChangePassword.md:31.
        val vm = password()
        vm.onCurrent("saltmarsh-tide")
        vm.onNew("a-new-long-password")
        vm.onConfirm("a-new-long-passwort")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.confirmError).isEqualTo(R.string.passwords_differ)
        assertThat(vm.state.value.newError).isNull()
        assertThat(vm.state.value.inFlight).isFalse()
        assertThat(account.passwordChanges).isEqualTo(0)
    }

    @Test
    fun aShortPasswordAndAMismatchAreEachSaidOnTheirOwnField() = runTest(dispatcher) {
        // ChangePassword.md:27, 31 — each local line on its own field at one press.
        val vm = password()
        vm.onCurrent("saltmarsh-tide")
        vm.onNew("short")
        vm.onConfirm("shorter")
        vm.onCommit()
        assertThat(vm.state.value.newError).isEqualTo(R.string.password_too_short)
        assertThat(vm.state.value.confirmError).isEqualTo(R.string.passwords_differ)
        assertThat(account.passwordChanges).isEqualTo(0)
    }

    @Test
    fun theMismatchLineReChecksAsEitherNewPasswordChangesAndGoesOnceTheyMatch() = runTest(dispatcher) {
        // ChangePassword.md:33.
        val vm = password()
        vm.onCurrent("saltmarsh-tide")
        vm.onNew("a-new-long-password")
        vm.onConfirm("a-new-long")
        vm.onCommit()
        vm.onConfirm("a-new-long-passwor")
        assertThat(vm.state.value.confirmError).isEqualTo(R.string.passwords_differ)
        vm.onConfirm("a-new-long-password")
        assertThat(vm.state.value.confirmError).isNull()
        // Raised again by the next press, then taken away by changing New password to meet it.
        vm.onConfirm("a-new-long-passwordX")
        vm.onCommit()
        assertThat(vm.state.value.confirmError).isEqualTo(R.string.passwords_differ)
        vm.onNew("a-new-long-passwordX")
        assertThat(vm.state.value.confirmError).isNull()
        assertThat(account.passwordChanges).isEqualTo(0)
    }

    @Test
    fun typingTheTwoApartNeverMarksRepeatPasswordBeforeThePress() = runTest(dispatcher) {
        // ChangePassword.md:9.
        val vm = password()
        vm.onNew("a-new-long-password")
        vm.onConfirm("something else")
        assertThat(vm.state.value.confirmError).isNull()
    }

    @Test
    fun `current_password_names_the_account_by_hidden_username`() = runTest(dispatcher) {
        val vm = password()
        assertThat(vm.state.value.account).isEqualTo("sol@solferreira.art")
    }

    // ------------------------------------------------------ ChangeHandle

    private fun handle() = ChangeHandleViewModel(account, settings).also { idle() }

    @Test
    fun `change_handle_waits_for_a_character`() = runTest(dispatcher) {
        val vm = handle()
        assertThat(vm.state.value.waiting).isTrue()
        vm.onHandle("S")
        assertThat(vm.state.value.handle).isEqualTo("s")
        assertThat(vm.state.value.waiting).isFalse()
    }

    @Test
    fun `malformed_handle_reads_the_format_line_and_never_opens_the_dialog`() = runTest(dispatcher) {
        val vm = handle()
        vm.onHandle("so")
        vm.onCommit()
        assertThat(vm.state.value.error).isEqualTo(R.string.change_handle_malformed)
        assertThat(vm.state.value.dialogOpen).isFalse()
    }

    @Test
    fun `format_line_rechecks_live`() = runTest(dispatcher) {
        val vm = handle()
        vm.onHandle("so")
        vm.onCommit()
        vm.onHandle("sol_f")
        assertThat(vm.state.value.error).isNull()
    }

    @Test
    fun `well_formed_handle_opens_the_dialog_naming_it`() = runTest(dispatcher) {
        val vm = handle()
        vm.onHandle("solferreira")
        vm.onCommit()
        assertThat(vm.state.value.dialogOpen).isTrue()
        assertThat(vm.state.value.current).isEqualTo("sol")
    }

    @Test
    fun `taken_handle_closes_the_dialog_onto_the_field_line`() = runTest(dispatcher) {
        account.handle = refused(ErrorCode.HANDLE_TAKEN)
        val vm = handle()
        vm.onHandle("solferreira")
        vm.onCommit()
        vm.onChangeIt()
        idle()
        assertThat(vm.state.value.dialogOpen).isFalse()
        assertThat(vm.state.value.error).isEqualTo(R.string.change_handle_taken)
        assertThat(vm.state.value.changedTo).isNull()
    }

    @Test
    fun `offline_change_it_reads_retry_with_the_line_in_the_dialog`() = runTest(dispatcher) {
        account.handle = Outcome.Failed(IOException("offline"))
        val vm = handle()
        vm.onHandle("solferreira")
        vm.onCommit()
        vm.onChangeIt()
        idle()
        assertThat(vm.state.value.dialogOpen).isTrue()
        assertThat(vm.state.value.dialogFault).isTrue()
    }

    @Test
    fun `keep_it_scrim_back_escape_are_locked_in_flight`() = runTest(dispatcher) {
        val vm = handle()
        vm.onHandle("solferreira")
        vm.onCommit()
        vm.onChangeIt()
        // In flight: Keep it is refused, and a second Change it is too.
        vm.onKeep()
        vm.onChangeIt()
        assertThat(vm.state.value.dialogOpen).isTrue()
        idle()
        assertThat(account.handles).containsExactly("solferreira")
    }

    @Test
    fun `keep_it_closes_onto_the_form_with_the_handle_still_typed`() = runTest(dispatcher) {
        val vm = handle()
        vm.onHandle("solferreira")
        vm.onCommit()
        vm.onKeep()
        assertThat(vm.state.value.dialogOpen).isFalse()
        assertThat(vm.state.value.handle).isEqualTo("solferreira")
        assertThat(account.handles).isEmpty()
    }

    @Test
    fun `success_returns_with_your_handle_is_now_snackbar`() = runTest(dispatcher) {
        val vm = handle()
        vm.onHandle("solferreira")
        vm.onCommit()
        vm.onChangeIt()
        idle()
        assertThat(vm.state.value.changedTo).isEqualTo("solferreira")
    }

    // ------------------------------------------------------- ChangeEmail

    private fun email() = ChangeEmailViewModel(settings).also { idle() }

    @Test
    fun `change_email_waits_for_both_fields`() = runTest(dispatcher) {
        val vm = email()
        vm.onNewEmail("sol@ferreira.studio")
        assertThat(vm.state.value.waiting).isTrue()
        vm.onPassword("x")
        assertThat(vm.state.value.waiting).isFalse()
    }

    @Test
    fun `malformed_address_reads_on_the_press_then_rechecks_live`() = runTest(dispatcher) {
        val vm = email()
        vm.onNewEmail("sol@ferreira.")
        vm.onPassword("saltmarsh-tides")
        assertThat(vm.state.value.malformed).isFalse()
        vm.onCommit()
        assertThat(vm.state.value.chip).isEqualTo(EmailFault.MALFORMED)
        vm.onNewEmail("sol@ferreira.studio")
        assertThat(vm.state.value.malformed).isFalse()
    }

    @Test
    fun `wrong_password_reads_on_the_field_and_sends_nothing`() = runTest(dispatcher) {
        settings.request = refused(ErrorCode.INVALID_CREDENTIALS)
        val vm = email()
        vm.onNewEmail("sol@ferreira.studio")
        vm.onPassword("wrong")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.chip).isEqualTo(EmailFault.PASSWORD)
        assertThat(vm.state.value.sentTo).isNull()
    }

    @Test
    fun `mail_rate_limit_line_stands_above_change_email`() = runTest(dispatcher) {
        settings.request = refused(ErrorCode.RATE_LIMITED)
        val vm = email()
        vm.onNewEmail("sol@ferreira.studio")
        vm.onPassword("saltmarsh-tides")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(DesignR.string.limit_reached_for_now)
    }

    @Test
    fun `offline_press_answers_in_slot`() = runTest(dispatcher) {
        settings.request = Outcome.Failed(IOException("offline"))
        val vm = email()
        vm.onNewEmail("sol@ferreira.studio")
        vm.onPassword("saltmarsh-tides")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.network_error)
        assertThat(vm.state.value.newEmail).isEqualTo("sol@ferreira.studio")
    }

    @Test
    fun `success_opens_the_confirmation_and_row_reads_change_pending`() = runTest(dispatcher) {
        val vm = email()
        vm.onNewEmail("sol@ferreira.studio")
        vm.onPassword("saltmarsh-tides")
        vm.onCommit()
        idle()
        assertThat(vm.state.value.sentTo).isEqualTo("sol@ferreira.studio")
    }

    // ------------------------------------------------ ChangeEmailConfirm

    /** The page as the route opens it: its first ON_RESUME is the arrival's read. */
    private fun confirm() = ChangeEmailConfirmViewModel(settings).also { it.refresh() }

    @Test
    fun `coming_back_with_the_change_open_reads_each_side_as_it_stands`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending()))
        val vm = confirm()
        idle()
        // The link's side landed in the browser while the page was away.
        settings.read = Outcome.Success(account(pendingEmailChange = pending(linkConfirmed = true)))
        vm.refresh()
        idle()
        assertThat(vm.state.value.pending?.linkConfirmed).isTrue()
        assertThat(vm.state.value.codeOwed).isTrue()
    }

    @Test
    fun `coming_back_after_the_link_finished_the_change_returns_to_settings_once`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending(codeConfirmed = true)))
        val vm = confirm()
        idle()
        val events = mutableListOf<ConfirmEmailEvent>()
        val collecting = launch { vm.events.toList(events) }
        // Applied elsewhere: nothing pending, the new address on the account.
        settings.read = Outcome.Success(account().copy(email = "sol@ferreira.studio"))
        vm.refresh()
        vm.refresh()
        idle()
        vm.refresh()
        idle()
        // Seam 132: a return that finds the change applied is silent — one
        // exit, no snackbar event; the Email row's state speaks.
        assertThat(events).containsExactly(ConfirmEmailEvent.Exit(ConfirmEmailExit.Ended))
        collecting.cancel()
    }

    @Test
    fun `coming_back_after_the_change_ran_out_returns_to_settings`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending()))
        val vm = confirm()
        idle()
        val events = mutableListOf<ConfirmEmailEvent>()
        val collecting = launch { vm.events.toList(events) }
        // Ran out: the API answers no pending change, the address as it was.
        settings.read = Outcome.Success(account())
        vm.refresh()
        idle()
        assertThat(events).containsExactly(ConfirmEmailEvent.Exit(ConfirmEmailExit.Ended))
        collecting.cancel()
    }

    @Test
    fun `a_return_mid_confirm_leaves_the_answer_to_the_confirm`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending(linkConfirmed = true)))
        settings.confirm = Outcome.Success(AccountEmail("sol@ferreira.studio", null))
        val vm = confirm()
        idle()
        val events = mutableListOf<ConfirmEmailEvent>()
        val collecting = launch { vm.events.toList(events) }
        val before = settings.reads
        vm.onCode("123456")
        vm.onConfirm()
        // A resume while the confirm is out reads nothing, so it cannot route
        // to settings ahead of the confirm's own `Email changed to` exit.
        vm.refresh()
        idle()
        assertThat(settings.reads).isEqualTo(before)
        assertThat(events).containsExactly(ConfirmEmailEvent.Exit(ConfirmEmailExit.Applied("sol@ferreira.studio")))
        collecting.cancel()
    }

    @Test
    fun `reopen_lands_on_the_owed_side`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending(linkConfirmed = true)))
        val vm = confirm()
        idle()
        assertThat(vm.state.value.codeOwed).isTrue()
        assertThat(vm.state.value.pending?.linkConfirmed).isTrue()
    }

    @Test
    fun codeConfirmedTakesTheFieldAndCommitAway() = runTest(dispatcher) {
        // G3 ruled: once the code's side is confirmed the field and commit go.
        settings.read = Outcome.Success(account(pendingEmailChange = pending(codeConfirmed = true)))
        val vm = confirm()
        idle()
        assertThat(vm.state.value.codeOwed).isFalse()
    }

    @Test
    fun `right_code_with_link_done_moves_the_address_with_snackbar`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending(linkConfirmed = true)))
        settings.confirm = Outcome.Success(AccountEmail("sol@ferreira.studio", null))
        val vm = confirm()
        idle()
        val events = mutableListOf<ConfirmEmailEvent>()
        val collecting = launch { vm.events.toList(events) }
        vm.onCode("123456")
        vm.onConfirm()
        idle()
        assertThat(events).contains(ConfirmEmailEvent.Exit(ConfirmEmailExit.Applied("sol@ferreira.studio")))
        collecting.cancel()
    }

    @Test
    fun `wrong_code_reads_that_code_doesnt_check_out`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending()))
        settings.confirm = refused(ErrorCode.VERIFICATION_TOKEN_INVALID)
        val vm = confirm()
        idle()
        vm.onCode("123456")
        vm.onConfirm()
        idle()
        assertThat(vm.state.value.codeError).isEqualTo(R.string.confirm_email_wrong_code)
    }

    @Test
    fun `disabled_code_line_stands_until_a_fresh_code_is_sent`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending()))
        settings.confirm = refused(ErrorCode.EMAIL_CHANGE_CODE_DISABLED)
        val vm = confirm()
        idle()
        vm.onCode("123456")
        vm.onConfirm()
        idle()
        assertThat(vm.state.value.codeError).isEqualTo(R.string.confirm_email_code_disabled)
        vm.onCode("12345")
        assertThat(vm.state.value.codeError).isEqualTo(R.string.confirm_email_code_disabled)
        vm.onResend()
        idle()
        assertThat(vm.state.value.codeError).isNull()
    }

    @Test
    fun `ran_out_fault_line_above_the_commit`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending()))
        settings.confirm = refused(ErrorCode.EMAIL_CHANGE_EXPIRED)
        val vm = confirm()
        idle()
        vm.onCode("123456")
        vm.onConfirm()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.confirm_email_ran_out)
    }

    @Test
    fun `taken_fault_line_and_retry_applies_when_freed`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending(linkConfirmed = true)))
        settings.confirm = refused(ErrorCode.EMAIL_IN_USE)
        val vm = confirm()
        idle()
        val events = mutableListOf<ConfirmEmailEvent>()
        val collecting = launch { vm.events.toList(events) }
        vm.onCode("123456")
        vm.onConfirm()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.confirm_email_taken)
        settings.confirm = Outcome.Success(AccountEmail("sol@ferreira.studio", null))
        vm.onConfirm()
        idle()
        assertThat(events).contains(ConfirmEmailEvent.Exit(ConfirmEmailExit.Applied("sol@ferreira.studio")))
        collecting.cancel()
    }

    /** The confirm page [resendSnackbar] last pressed Resend on. */
    private lateinit var lastConfirm: ChangeEmailConfirmViewModel

    private suspend fun resendSnackbar(owed: com.cogra.domain.settings.PendingEmailChange): ConfirmEmailEvent? {
        settings.read = Outcome.Success(account(pendingEmailChange = owed))
        val vm = confirm().also { lastConfirm = it }
        idle()
        val events = mutableListOf<ConfirmEmailEvent>()
        val collecting = kotlinx.coroutines.CoroutineScope(dispatcher).launch { vm.events.toList(events) }
        vm.onResend()
        idle()
        collecting.cancel()
        return events.firstOrNull()
    }

    @Test
    fun `resend_both_waiting_snackbar`() = runTest(dispatcher) {
        assertThat(resendSnackbar(pending())).isEqualTo(ConfirmEmailEvent.Snackbar(R.string.confirm_email_resent_both))
    }

    @Test
    fun `resend_link_confirmed_mails_only_the_code`() = runTest(dispatcher) {
        assertThat(resendSnackbar(pending(linkConfirmed = true)))
            .isEqualTo(ConfirmEmailEvent.Snackbar(R.string.confirm_email_resent_code, "sol@solferreira.art"))
    }

    @Test
    fun `resend_code_confirmed_mails_only_the_link`() = runTest(dispatcher) {
        assertThat(resendSnackbar(pending(codeConfirmed = true)))
            .isEqualTo(ConfirmEmailEvent.Snackbar(R.string.confirm_email_resent_link, "sol@ferreira.studio"))
    }

    @Test
    fun `resend_rate_limit_spent_line_and_no_snackbar`() = runTest(dispatcher) {
        settings.resend = refused(ErrorCode.RATE_LIMITED)
        assertThat(resendSnackbar(pending())).isNull()
        assertThat(lastConfirm.state.value.fault).isEqualTo(DesignR.string.limit_reached_for_now)
    }

    // ChangeEmailConfirm.md:50 (round 87): offline, the line above Confirm the code, never a snackbar.
    @Test
    fun `resend_offline_stands_the_line_and_no_snackbar`() = runTest(dispatcher) {
        settings.resend = Outcome.Failed(IOException("offline"))
        assertThat(resendSnackbar(pending())).isNull()
        assertThat(lastConfirm.state.value.fault).isEqualTo(R.string.network_error)
    }

    @Test
    fun `cancel_returns_with_change_canceled_snackbar`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending()))
        val vm = confirm()
        idle()
        val events = mutableListOf<ConfirmEmailEvent>()
        val collecting = launch { vm.events.toList(events) }
        vm.onCancel()
        idle()
        assertThat(events).contains(ConfirmEmailEvent.Exit(ConfirmEmailExit.Canceled("sol@solferreira.art")))
        collecting.cancel()
    }

    // ChangeEmailConfirm.md:54 (jakob 2026-12-15): offline, the change stands and
    // the line stands above Confirm the code, where Resend's does; never a snackbar.
    @Test
    fun `cancel_offline_keeps_the_change_and_stands_the_line_not_a_snackbar`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending()))
        settings.cancel = Outcome.Failed(IOException("offline"))
        val vm = confirm()
        idle()
        val events = mutableListOf<ConfirmEmailEvent>()
        val collecting = launch { vm.events.toList(events) }
        vm.onCancel()
        idle()
        assertThat(events).isEmpty()
        assertThat(vm.state.value.fault).isEqualTo(R.string.network_error)
        assertThat(vm.state.value.pending).isNotNull()
        collecting.cancel()
    }

    // ChangeEmailConfirm.md:56, :58 (jakob 2026-12-16, point 8): a refused Cancel the
    // change stands its line above Confirm the code, the change kept, never a snackbar:
    // RATE_LIMITED the limit sentence, any other refusal That didn't go through.
    @Test
    fun `cancel_refused_stands_the_limit_or_the_not_through_line_never_a_snackbar`() = runTest(dispatcher) {
        for ((code, line) in listOf(
            ErrorCode.RATE_LIMITED to DesignR.string.limit_reached_for_now,
            ErrorCode.NOT_FOUND to R.string.confirm_email_cancel_refused,
            ErrorCode.INTERNAL to R.string.confirm_email_cancel_refused,
        )) {
            settings.read = Outcome.Success(account(pendingEmailChange = pending()))
            settings.cancel = refused(code)
            val vm = confirm()
            idle()
            val events = mutableListOf<ConfirmEmailEvent>()
            val collecting = launch { vm.events.toList(events) }
            vm.onCancel()
            idle()
            assertThat(events).isEmpty()
            assertThat(vm.state.value.fault).isEqualTo(line)
            assertThat(vm.state.value.pending).isNotNull()
            collecting.cancel()
        }
    }

    @Test
    fun `confirm_ip_rate_limited_line`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending()))
        settings.confirm = refused(ErrorCode.RATE_LIMITED)
        val vm = confirm()
        idle()
        vm.onCode("123456")
        vm.onConfirm()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.rate_limited)
    }

    // ------------------------------------------- ChangeEmailLinked(+SignedOut)

    private fun linked(signedIn: Boolean) = ChangeEmailLinkedViewModel(settings).also {
        it.start("tok", signedIn)
        idle()
    }

    @Test
    fun `first_side_reads_new_address_confirmed_and_enter_the_code`() = runTest(dispatcher) {
        settings.confirm = Outcome.Success(AccountEmail("sol@solferreira.art", pending(linkConfirmed = true)))
        assertThat(linked(true).state.value).isEqualTo(LinkedLanding.First("sol@solferreira.art"))
    }

    @Test
    fun `last_side_reads_email_changed_and_back_to_settings`() = runTest(dispatcher) {
        settings.confirm = Outcome.Success(AccountEmail("sol@ferreira.studio", null))
        assertThat(linked(true).state.value).isEqualTo(LinkedLanding.Last("sol@ferreira.studio"))
    }

    @Test
    fun `canceled_link_landing`() = runTest(dispatcher) {
        settings.confirm = refused(ErrorCode.EMAIL_CHANGE_CANCELED)
        assertThat(linked(true).state.value).isEqualTo(LinkedLanding.Canceled("sol@solferreira.art"))
    }

    @Test
    fun `applied_again_landing`() = runTest(dispatcher) {
        settings.confirm = refused(ErrorCode.EMAIL_CHANGE_ALREADY_APPLIED)
        assertThat(linked(true).state.value).isEqualTo(LinkedLanding.AppliedAgain("sol@solferreira.art"))
    }

    @Test
    fun `ran_out_landing`() = runTest(dispatcher) {
        settings.confirm = refused(ErrorCode.EMAIL_CHANGE_EXPIRED)
        assertThat(linked(true).state.value).isEqualTo(LinkedLanding.RanOut("sol@solferreira.art"))
    }

    @Test
    fun takenLanding() = runTest(dispatcher) {
        settings.confirm = refused(ErrorCode.EMAIL_IN_USE)
        assertThat(linked(true).state.value).isEqualTo(LinkedLanding.Taken)
    }

    @Test
    fun `other_account_landing_never_switches`() = runTest(dispatcher) {
        settings.confirm = refused(ErrorCode.EMAIL_CHANGE_OTHER_ACCOUNT)
        assertThat(linked(true).state.value).isEqualTo(LinkedLanding.OtherAccount)
    }

    @Test
    fun `signed_in_landing_never_calls_the_check`() = runTest(dispatcher) {
        settings.confirm = Outcome.Success(AccountEmail("sol@ferreira.studio", null))
        linked(true)
        assertThat(settings.checks).isEqualTo(0)
        assertThat(settings.confirmed).containsExactly("tok")
    }

    @Test
    fun `signed_out_landing_names_the_new_address_from_the_check`() = runTest(dispatcher) {
        settings.check = Outcome.Success(EmailChangeLinkCheck("sol@ferreira.studio", EmailChangeLinkState.PENDING))
        val vm = linked(false)
        assertThat(vm.state.value).isEqualTo(LinkedLanding.SignedOut("sol@ferreira.studio"))
        // Nothing applies before sign-in.
        assertThat(settings.confirmed).isEmpty()
    }

    @Test
    fun `signed_out_landing_never_prints_the_current_address`() = runTest(dispatcher) {
        settings.check = Outcome.Success(EmailChangeLinkCheck("sol@ferreira.studio", EmailChangeLinkState.APPLIED))
        assertThat(linked(false).state.value).isEqualTo(LinkedLanding.Dead(signedIn = false))
        settings.check = Outcome.Success(null)
        assertThat(linked(false).state.value).isEqualTo(LinkedLanding.Dead(signedIn = false))
    }
}
