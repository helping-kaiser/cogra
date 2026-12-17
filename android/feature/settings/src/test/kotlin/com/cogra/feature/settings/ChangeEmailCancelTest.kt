// Cancel the change on the confirmation page (ChangeEmailConfirm.md:54, :56,
// :58): every answer but taken stands as the line above Confirm the code and
// keeps the change, never a snackbar. Split from `CredentialSubpagesTest`,
// which had passed detekt's class budget.

package com.cogra.feature.settings

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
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

@OptIn(ExperimentalCoroutinesApi::class)
class ChangeEmailCancelTest {

    private val dispatcher = StandardTestDispatcher()
    private val settings = ScriptedSettings()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun idle() = dispatcher.scheduler.advanceUntilIdle()

    private fun refused(code: ErrorCode) = Outcome.Refused(listOf(UserError(code, code.name)))

    private fun confirm() = ChangeEmailConfirmViewModel(settings).also { it.refresh() }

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
    // A refusal whose change is already gone (applied, canceled or run out elsewhere):
    // the page reads the account again and returns to settings, never a stale line.
    @Test
    fun `cancel_refused_for_a_change_already_gone_returns_to_settings`() = runTest(dispatcher) {
        settings.read = Outcome.Success(account(pendingEmailChange = pending()))
        settings.cancel = refused(ErrorCode.NOT_FOUND)
        val vm = confirm()
        idle()
        val events = mutableListOf<ConfirmEmailEvent>()
        val collecting = launch { vm.events.toList(events) }
        settings.read = Outcome.Success(account(pendingEmailChange = null))
        vm.onCancel()
        idle()
        assertThat(events).contains(ConfirmEmailEvent.Exit(ConfirmEmailExit.Ended))
        collecting.cancel()
    }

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
}
