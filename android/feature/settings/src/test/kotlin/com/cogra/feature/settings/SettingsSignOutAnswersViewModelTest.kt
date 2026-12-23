// The two sign-out asks' answers through the ViewModel: `Sign out and clear
// this app?` for a backed key (Settings.md:191, SignOutClear.md) and `Sign
// out, keep them locked` in `Sign out without a backup?` (SignOutConfirm.md:19,
// :25, :27, :29, :31).

package com.cogra.feature.settings

import com.cogra.crypto.ActorKey
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.feed.ReaderDefaults
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.LockFault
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
class SettingsSignOutAnswersViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val identity = FakeIdentityStore().apply {
        seed = ActorKey.generate().seed()
        forgetOnSignOut = true
    }
    private val tokens = FakeTokenStore()
    private val device = FakeDevicePreferences()
    private val settings = ScriptedSettings()
    private val sessions = ScriptedSessions()
    private val deviceData = FakeDeviceData(tokens, identity, device)
    private val locks = FakeDeviceLockRepository().apply { sessionAccount = "u1" }
    private val custody = FakeLockCustodyStore().apply { forget += "u1" }
    private val deviceLock = DeviceLock(custody, tokens, locks)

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
        SignOut(sessions, identity, tokens, deviceData, deviceLock, FakeExploreDeviceStore(), ReportWords(), custody),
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

    // ------------------------------------------------------------ SignOutClear

    /** Settings.md:191, SignOutClear.md:3 — a backed key asks first; nothing ends, nothing is cleared. */
    @Test
    fun aBackedKeysForgetOnSignOutAsksToClearFirst() = runTest(dispatcher) {
        signedIn()
        val vm = viewModel()
        idle()

        vm.onSignOut()
        idle()

        assertThat(vm.state.value.signOutClearOpen).isTrue()
        assertThat(vm.state.value.signOutConfirmOpen).isFalse()
        assertThat(tokens.current()).isNotNull()
        assertThat(identity.seed).isNotNull()
        assertThat(identity.custodyPurges).isEqualTo(0)
    }

    // -------------------------------------------- a stored key that will not open

    private suspend fun assertNothingEndedAndNothingCleared() {
        assertThat(tokens.current()).isNotNull()
        assertThat(identity.seed != null).isTrue()
        assertThat(identity.custodyPurges).isEqualTo(0)
        assertThat(sessions.revoked).isEmpty()
    }

    /** SignOutConfirm.md:67 has its line for this key in the dialog, so the dialog opens for it. */
    @Test
    fun aKeyThatWillNotOpenWithoutABackupAsksFirst() = runTest(dispatcher) {
        signedIn()
        identity.seedUnreadable = true
        settings.read = Outcome.Success(account(keyBackupCreatedAt = null))
        val vm = viewModel()
        idle()

        vm.onSignOut()
        idle()

        assertThat(vm.state.value.signOutConfirmOpen).isTrue()
        assertThat(vm.state.value.signOutClearOpen).isFalse()
        assertNothingEndedAndNothingCleared()
    }

    /** An account read that never answered is no known backup. */
    @Test
    fun aKeyThatWillNotOpenWithAnUnknownBackupAsksFirst() = runTest(dispatcher) {
        signedIn()
        identity.seedUnreadable = true
        settings.read = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        idle()

        vm.onSignOut()
        idle()

        assertThat(vm.state.value.signOutConfirmOpen).isTrue()
        assertNothingEndedAndNothingCleared()
    }

    @Test
    fun aBackedKeyThatWillNotOpenAsksToClearFirst() = runTest(dispatcher) {
        signedIn()
        identity.seedUnreadable = true
        val vm = viewModel()
        idle()

        vm.onSignOut()
        idle()

        assertThat(vm.state.value.signOutClearOpen).isTrue()
        assertThat(vm.state.value.signOutConfirmOpen).isFalse()
        assertNothingEndedAndNothingCleared()
    }

    /** SignOutClear.md:7: no key here, no dialog. */
    @Test
    fun noKeyHereStillClearsWithoutAsking() = runTest(dispatcher) {
        signedIn()
        identity.seed = null
        val vm = viewModel()
        idle()

        vm.onSignOut()
        idle()

        assertThat(vm.state.value.signOutClearOpen).isFalse()
        assertThat(vm.state.value.signOutConfirmOpen).isFalse()
        assertThat(identity.custodyPurges).isEqualTo(1)
        assertThat(tokens.current()).isNull()
    }

    /** SignOutClear.md:5 — every such sign-out, never only the first time. */
    @Test
    fun theClearAsksAgainAtTheNextSignOut() = runTest(dispatcher) {
        signedIn()
        val vm = viewModel()
        idle()
        vm.onSignOut()
        idle()
        vm.onDismissSignOutClear()
        idle()

        vm.onSignOut()
        idle()

        assertThat(vm.state.value.signOutClearOpen).isTrue()
    }

    /** SignOutClear.md:15 — `Sign out` clears and ends the session; a second press is no second sign-out. */
    @Test
    fun theClearsSignOutPurgesAndEndsTheSession() = runTest(dispatcher) {
        signedIn()
        val vm = viewModel()
        idle()
        vm.onSignOut()
        idle()

        vm.onSignOutClear()
        idle()
        vm.onSignOutClear()
        idle()

        assertThat(sessions.revoked).hasSize(1)
        assertThat(identity.custodyPurges).isEqualTo(1)
        assertThat(identity.seed).isNull()
        assertThat(tokens.current()).isNull()
    }

    /** SignOutClear.md:19-23 — Cancel, the scrim or Back: still signed in, nothing cleared, focus on Sign out. */
    @Test
    fun theClearsCancelKeepsEverythingAndFocusesSignOut() = runTest(dispatcher) {
        signedIn()
        val vm = viewModel()
        idle()
        val events = mutableListOf<SettingsEvent>()
        val collecting = launch { vm.events.toList(events) }
        vm.onSignOut()
        idle()

        vm.onDismissSignOutClear()
        idle()

        assertThat(vm.state.value.signOutClearOpen).isFalse()
        assertThat(tokens.current()).isNotNull()
        assertThat(identity.custodyPurges).isEqualTo(0)
        assertThat(events).contains(SettingsEvent.FocusSignOut)
        collecting.cancel()
    }

    // ------------------------------------------------- a set still sealed

    /**
     * A sign-in under a legal hold left the set sealed and the hold ended with
     * the session open: no key here, and still the only copy. No dialog, and
     * neither the set nor the lock id that opens it is purged.
     */
    @Test
    fun aSignOutOverASealedSetPurgesNothing() = runTest(dispatcher) {
        signedIn()
        custody.custodyOf("u1")["seed"] = byteArrayOf(1)
        deviceLock.hold("u1")
        val lock = custody.lockId("u1")
        custody.lock("u1")
        identity.seed = null
        val vm = viewModel()
        idle()

        vm.onSignOut()
        idle()

        assertThat(tokens.current()).isNull()
        assertThat(sessions.revoked).hasSize(1)
        assertThat(identity.custodyPurges).isEqualTo(0)
        assertThat(custody.isLocked("u1")).isTrue()
        assertThat(custody.lockId("u1")).isEqualTo(lock)
    }

    /** No key and nothing sealed: the set is cleared with no dialog, as ever (Settings.md:189). */
    @Test
    fun aSignOutWithNoKeyAndNothingSealedStillClears() = runTest(dispatcher) {
        signedIn()
        identity.seed = null
        val vm = viewModel()
        idle()
        vm.onSignOut()
        idle()
        assertThat(identity.custodyPurges).isEqualTo(1)
        assertThat(tokens.current()).isNull()
    }

    // ------------------------------------------------------ keep them locked

    private suspend fun askedWithNoBackup(): SettingsViewModel {
        signedIn()
        settings.read = Outcome.Success(account(keyBackupCreatedAt = null))
        val vm = viewModel()
        idle()
        vm.onSignOut()
        idle()
        assertThat(vm.state.value.signOutConfirmOpen).isTrue()
        return vm
    }

    /** SignOutConfirm.md:19 — sealed and signed out; nothing purged. */
    @Test
    fun keepThemLockedSealsAndSignsOut() = runTest(dispatcher) {
        val vm = askedWithNoBackup()
        custody.custodyOf("u1")["seed"] = byteArrayOf(1)

        vm.onSignOutKeepLocked()
        idle()

        assertThat(custody.isLocked("u1")).isTrue()
        assertThat(tokens.current()).isNull()
        assertThat(identity.custodyPurges).isEqualTo(0)
    }

    /** SignOutConfirm.md:25 — only the pressed answer waits. */
    @Test
    fun keepThemLockedMarksItselfAsThePressedAnswer() = runTest(dispatcher) {
        val vm = askedWithNoBackup()
        locks.online = false

        vm.onSignOutKeepLocked()

        assertThat(vm.state.value.signOutPressed).isEqualTo(SignOutAnswer.LOCK)
        assertThat(vm.state.value.signingOut).isTrue()
        idle()
    }

    /** SignOutConfirm.md:27 — no answer: the dialog stays with its line, still signed in. */
    @Test
    fun noAnswerKeepsTheDialogWithItsLine() = runTest(dispatcher) {
        val vm = askedWithNoBackup()
        locks.online = false

        vm.onSignOutKeepLocked()
        idle()

        assertThat(vm.state.value.lockFault).isEqualTo(LockFault.NO_ANSWER)
        assertThat(vm.state.value.signOutConfirmOpen).isTrue()
        assertThat(vm.state.value.signingOut).isFalse()
        assertThat(vm.state.value.signOutPressed).isNull()
        assertThat(tokens.current()).isNotNull()
    }

    /** SignOutConfirm.md:29, :31 — the refusal and the limit read apart. */
    @Test
    fun aRefusalAndTheLimitReadApart() = runTest(dispatcher) {
        val vm = askedWithNoBackup()
        locks.issueRefusal = ErrorCode.UNAUTHENTICATED
        vm.onSignOutKeepLocked()
        idle()
        assertThat(vm.state.value.lockFault).isEqualTo(LockFault.REFUSED)

        locks.issueRefusal = ErrorCode.RATE_LIMITED
        vm.onSignOutKeepLocked()
        idle()
        assertThat(vm.state.value.lockFault).isEqualTo(LockFault.LIMITED)
        assertThat(tokens.current()).isNotNull()
    }

    /** SignOutConfirm.md:33, :35 — the scrim or Back clears the line with the dialog. */
    @Test
    fun dismissingClearsTheFault() = runTest(dispatcher) {
        val vm = askedWithNoBackup()
        locks.online = false
        vm.onSignOutKeepLocked()
        idle()

        vm.onDismissSignOutConfirm()
        idle()

        assertThat(vm.state.value.lockFault).isNull()
        assertThat(vm.state.value.signOutConfirmOpen).isFalse()
    }

    /** SignOutConfirm.md:25 — the erase marks itself as the pressed answer. */
    @Test
    fun theEraseMarksItselfAsThePressedAnswer() = runTest(dispatcher) {
        val vm = askedWithNoBackup()

        vm.onEraseAndSignOut()

        assertThat(vm.state.value.signOutPressed).isEqualTo(SignOutAnswer.ERASE)
        idle()
    }
}
