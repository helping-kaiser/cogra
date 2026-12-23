// The report's kept words through Settings' sign-out answers (seam 504 D2):
// they are the typing account's, so a remembered sign-out keeps them, hidden
// until the account is back, and `Erase them and sign out` erases them with
// the draft (SignOutConfirm.md:23) — the leaving account's, no one else's.

package com.cogra.feature.settings

import com.cogra.crypto.ActorKey
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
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
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class SettingsSignOutReportWordsTest {

    private val dispatcher = StandardTestDispatcher()
    private val identity = FakeIdentityStore().apply { seed = ActorKey.generate().seed() }
    private val tokens = FakeTokenStore()
    private val device = FakeDevicePreferences()
    private val settings = ScriptedSettings()
    private val sessions = ScriptedSessions()
    private val deviceData = FakeDeviceData(tokens, identity, device)
    private val locks = FakeDeviceLockRepository().apply { sessionAccount = "u1" }
    private val custody = FakeLockCustodyStore()
    private val deviceLock = DeviceLock(custody, tokens, locks)
    private val reportWords = ReportWords().apply {
        keep("u1", "The seal said no.")
        keep("u2", "Another account's.")
    }

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private suspend fun signedIn() = tokens.save(AuthTokens("a", "r", "u1"))

    private fun viewModel() = SettingsViewModel(
        settings,
        sessions,
        SignOut(sessions, identity, tokens, deviceData, deviceLock, FakeExploreDeviceStore(), reportWords, custody),
        identity,
        device,
        SensitiveContentChoice(),
        AccountDeletionState(ScriptedAccountDeletionRepository()),
        deviceLock,
        ReaderDefaults(InMemoryReaderDefaultStore(), tokens),
        InMemoryKeptPickStore(),
        sealedSetOver(custody, tokens, sessions),
    ).also { it.refresh() }

    private fun idle() = dispatcher.scheduler.advanceUntilIdle()

    @Test
    fun aRememberedSignOutKeepsTheReportWords() = runTest(dispatcher) {
        signedIn()
        val vm = viewModel()
        idle()
        vm.onSignOut()
        idle()
        assertThat(tokens.current()).isNull()
        assertThat(reportWords.of("u1")).isEqualTo("The seal said no.")
        assertThat(reportWords.of("u2")).isEqualTo("Another account's.")
    }

    @Test
    fun eraseThemAndSignOutErasesTheLeavingAccountsReportWords() = runTest(dispatcher) {
        signedIn()
        identity.forgetOnSignOut = true
        settings.read = Outcome.Success(account(keyBackupCreatedAt = null))
        val vm = viewModel()
        idle()
        vm.onSignOut()
        idle()
        assertThat(vm.state.value.signOutConfirmOpen).isTrue()
        vm.onEraseAndSignOut()
        idle()
        assertThat(tokens.current()).isNull()
        assertThat(reportWords.of("u1")).isEmpty()
        assertThat(reportWords.of("u2")).isEqualTo("Another account's.")
    }
}
