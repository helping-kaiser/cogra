// The row-level faults of Settings (Settings.md:57, :111, :113): a revoke or
// an unveil write that does not go through keeps its row with
// `That didn't go through.` and Retry, never the snackbar.

package com.cogra.feature.settings

import com.cogra.crypto.ActorKey
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.feed.ReaderDefaults
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.SignOut
import com.cogra.domain.report.ReportWords
import com.cogra.domain.settings.SensitiveContentChoice
import com.cogra.domain.testing.FakeDeviceData
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeDevicePreferences
import com.cogra.domain.testing.FakeExploreDeviceStore
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryKeptPickStore
import com.cogra.domain.testing.InMemoryReaderDefaultStore
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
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

@OptIn(ExperimentalCoroutinesApi::class)
class SettingsRowFaultsViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val identity = FakeIdentityStore().apply { seed = ActorKey.generate().seed() }
    private val tokens = FakeTokenStore()
    private val device = FakeDevicePreferences()
    private val settings = ScriptedSettings()
    private val sessions = ScriptedSessions()
    private val sensitive = SensitiveContentChoice()
    private val deviceData = FakeDeviceData(tokens, identity, device)
    private val locks = FakeDeviceLockRepository().apply { sessionAccount = "u1" }
    private val custody = FakeLockCustodyStore()
    private val deviceLock = DeviceLock(custody, tokens, locks)

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun viewModel() = SettingsViewModel(
        settings,
        sessions,
        SignOut(sessions, identity, tokens, deviceData, deviceLock, FakeExploreDeviceStore(), ReportWords(), custody),
        identity,
        device,
        sensitive,
        AccountDeletionState(ScriptedAccountDeletionRepository()),
        deviceLock,
        ReaderDefaults(InMemoryReaderDefaultStore(), tokens),
        InMemoryKeptPickStore(),
        sealedSetOver(custody, tokens, sessions),
    ).also {
        it.clock = { NOW }
        it.refresh()
    }

    private fun idle() = dispatcher.scheduler.advanceUntilIdle()

    // ------------------------------------------------- sensitive content

    /** Settings.md:57 — no answer: the switch goes back and its row keeps the failure, never the snackbar. */
    @Test
    fun `unveil_save_without_an_answer_reverts_and_keeps_the_failure_on_the_row`() = runTest(dispatcher) {
        settings.saveUnveil = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        idle()
        val events = mutableListOf<SettingsEvent>()
        val collecting = launch { vm.events.toList(events) }
        vm.onAlwaysUnveil()
        vm.onTurnOnUnveil()
        assertThat(sensitive.alwaysUnveil.value).isTrue()
        idle()
        assertThat(vm.state.value.alwaysUnveil).isFalse()
        assertThat(sensitive.level.value).isNull()
        assertThat(vm.state.value.unveilFailed).isTrue()
        assertThat(events).containsExactly(SettingsEvent.FocusUnveil)
        collecting.cancel()
    }

    /** Settings.md:57 — an answered refusal reads alike. */
    @Test
    fun `a_refused_unveil_save_reverts_and_keeps_the_failure_on_the_row`() = runTest(dispatcher) {
        settings.saveUnveil = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "no")))
        val vm = viewModel()
        idle()
        vm.onAlwaysUnveil()
        vm.onTurnOnUnveil()
        idle()
        assertThat(vm.state.value.alwaysUnveil).isFalse()
        assertThat(vm.state.value.unveilFailed).isTrue()
    }

    /** The failed row's Retry asks the same write again; gone through, the failure clears. */
    @Test
    fun `unveil_retry_asks_the_same_write_again`() = runTest(dispatcher) {
        settings.saveUnveil = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        idle()
        vm.onAlwaysUnveil()
        vm.onTurnOnUnveil()
        idle()
        settings.saveUnveil = null
        vm.onRetryUnveil()
        assertThat(vm.state.value.unveilConfirmOpen).isFalse()
        assertThat(vm.state.value.unveilFailed).isNull()
        idle()
        assertThat(settings.unveilSaves).containsExactly(true, true).inOrder()
        assertThat(vm.state.value.alwaysUnveil).isTrue()
        assertThat(vm.state.value.unveilFailed).isNull()
    }

    // ---------------------------------------------------------- sessions

    /** Settings.md:111 — no answer: the row stays with its failure, never the snackbar. */
    @Test
    fun `revoke_offline_keeps_the_row_with_its_failure_and_no_snackbar`() = runTest(dispatcher) {
        sessions.offline = true
        val vm = viewModel()
        idle()
        val events = mutableListOf<SettingsEvent>()
        val collecting = launch { vm.events.toList(events) }
        vm.onRevokeSession("s2")
        idle()
        assertThat(vm.state.value.sessions.map { it.id }).contains("s2")
        assertThat(vm.state.value.revokingSessionId).isNull()
        assertThat(vm.state.value.revokeFailed).containsExactly("s2")
        assertThat(events.filterIsInstance<SettingsEvent.Snackbar>()).isEmpty()
        collecting.cancel()
    }

    /** Settings.md:111 — an answered refusal reads alike: the row stays with its failure. */
    @Test
    fun `a_refused_revoke_keeps_the_row_with_its_failure`() = runTest(dispatcher) {
        sessions.refuseNext = Outcome.Refused(listOf(UserError(ErrorCode.NOT_FOUND, "gone")))
        val vm = viewModel()
        idle()
        val events = mutableListOf<SettingsEvent>()
        val collecting = launch { vm.events.toList(events) }
        vm.onRevokeSession("s2")
        idle()
        assertThat(vm.state.value.sessions.map { it.id }).contains("s2")
        assertThat(vm.state.value.revokeFailed).containsExactly("s2")
        assertThat(events.filterIsInstance<SettingsEvent.Snackbar>()).isEmpty()
        collecting.cancel()
    }

    /** Settings.md:113 — Retry asks the same revoke again; gone through, the row goes. */
    @Test
    fun `retry_asks_the_same_revoke_again_and_clears_the_failure`() = runTest(dispatcher) {
        sessions.offline = true
        val vm = viewModel()
        idle()
        vm.onRevokeSession("s2")
        idle()
        sessions.offline = false
        vm.onRevokeSession("s2")
        assertThat(vm.state.value.revokeFailed).isEmpty()
        assertThat(vm.state.value.revokingSessionId).isEqualTo("s2")
        idle()
        assertThat(sessions.revoked).containsExactly("s2")
        assertThat(vm.state.value.sessions.map { it.id }).doesNotContain("s2")
    }
}
