package com.cogra.feature.settings

import com.cogra.crypto.ActorKey
import com.cogra.crypto.RecoveryCode
import com.cogra.crypto.openKeyBackup
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.identity.BackupManager
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingAccountRepository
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
import java.io.IOException
import java.time.Instant

/** The interim backup's code screen against RecoveryCode.md and SettingsBackup.md. */
@OptIn(ExperimentalCoroutinesApi::class)
class BackupViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val identity = FakeIdentityStore().apply { seed = ActorKey.generate().seed() }
    private val tokens = FakeTokenStore()
    private val settings = ScriptedSettings()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private suspend fun signedIn() = tokens.save(AuthTokens("a", "r", "u1"))

    private fun idle() = dispatcher.scheduler.advanceUntilIdle()

    private class BackupAccount : ThrowingAccountRepository() {
        var uploaded: ByteArray? = null
        var uploads = 0
        var failUpload = false
        var refuseUpload = false
        var refusal = ErrorCode.SIGNATURE_INVALID

        override suspend fun keyBackupChallenge(): Outcome<ByteArray> = Outcome.Success(ByteArray(32) { 0x71 })

        override suspend fun uploadKeyBackup(
            blob: ByteArray,
            challenge: ByteArray,
            signature: ByteArray,
        ): Outcome<Unit> {
            uploads += 1
            if (failUpload) return Outcome.Failed(IOException("upload lost"))
            if (refuseUpload) return Outcome.Refused(listOf(UserError(refusal, "refused", null)))
            uploaded = blob
            return Outcome.Success(Unit)
        }
    }

    /**
     * Road 5 (facts-63 A9): SettingsBackup.md:35, RecoveryCode.md:49 — the
     * new code shows with nothing sent, so leaving it (a kill: a fresh
     * ViewModel) keeps the old backup and the old code exactly as they were.
     */
    @Test
    fun aNewCodeOnScreenSendsNothing() = runTest(dispatcher) {
        signedIn()
        val account = BackupAccount()
        val vm = BackupViewModel(BackupManager(identity, account), identity, settings)
        idle()
        assertThat(vm.state.value.actorPresent).isTrue()
        vm.onCreateBackup()
        idle()
        assertThat(vm.state.value.newBackupCode).isNotNull()
        assertThat(account.uploads).isEqualTo(0)
        assertThat(identity.keyBacked).isFalse()

        val reopened = BackupViewModel(BackupManager(identity, account), identity, settings)
        idle()
        assertThat(reopened.state.value.newBackupCode).isNull()
        assertThat(account.uploads).isEqualTo(0)
    }

    /** RecoveryCode.md:35 — the typed-back press uploads a blob the new code opens; Settings opens. */
    @Test
    fun theTypedBackPressUploadsTheNewCode() = runTest(dispatcher) {
        signedIn()
        val account = BackupAccount()
        val vm = BackupViewModel(BackupManager(identity, account), identity, settings)
        idle()
        vm.onCreateBackup()
        idle()
        val code = checkNotNull(vm.state.value.newBackupCode)
        vm.onBackupCodeSaved()
        idle()
        assertThat(openKeyBackup(checkNotNull(account.uploaded), RecoveryCode.fromInput(code))).isEqualTo(identity.seed)
        assertThat(identity.keyBacked).isTrue()
        assertThat(vm.state.value.backedUp).isTrue()
    }

    /**
     * Road 5 (facts-63 A8): RecoveryCode.md:39 — no answer keeps the code on
     * screen with the retry line, claims nothing, and the press again lands.
     */
    @Test
    fun aPressWithoutAnswerKeepsTheCodeAndRetries() = runTest(dispatcher) {
        signedIn()
        val account = BackupAccount().apply { failUpload = true }
        val vm = BackupViewModel(BackupManager(identity, account), identity, settings)
        idle()
        vm.onCreateBackup()
        idle()
        val code = vm.state.value.newBackupCode
        vm.onBackupCodeSaved()
        idle()
        assertThat(vm.state.value.newBackupCode).isEqualTo(code)
        assertThat(vm.state.value.notSent).isTrue()
        assertThat(vm.state.value.backedUp).isFalse()
        assertThat(identity.keyBacked).isFalse()

        account.failUpload = false
        vm.onBackupCodeSaved()
        idle()
        assertThat(vm.state.value.backedUp).isTrue()
        assertThat(vm.state.value.notSent).isFalse()
    }

    /** RecoveryCode.md:41, :45 — a refusal keeps the code with its own line; the press again signs anew and lands. */
    @Test
    fun aRefusedPressIsNotThroughAndRetries() = runTest(dispatcher) {
        signedIn()
        val account = BackupAccount().apply { refuseUpload = true }
        val vm = BackupViewModel(BackupManager(identity, account), identity, settings)
        idle()
        vm.onCreateBackup()
        idle()
        vm.onBackupCodeSaved()
        idle()
        assertThat(vm.state.value.newBackupCode).isNotNull()
        assertThat(vm.state.value.notThrough).isTrue()
        assertThat(vm.state.value.notSent).isFalse()
        assertThat(identity.keyBacked).isFalse()

        account.refuseUpload = false
        vm.onBackupCodeSaved()
        idle()
        assertThat(vm.state.value.backedUp).isTrue()
        assertThat(vm.state.value.notThrough).isFalse()
    }

    /** RecoveryCode.md:67 (jakob 2026-12-16, point 28): RATE_LIMITED is the limit line, the code staying. */
    @Test
    fun aRateLimitedPressReadsTheLimitLineNeverNotThrough() = runTest(dispatcher) {
        signedIn()
        val account = BackupAccount().apply {
            refuseUpload = true
            refusal = ErrorCode.RATE_LIMITED
        }
        val vm = BackupViewModel(BackupManager(identity, account), identity, settings)
        idle()
        vm.onCreateBackup()
        idle()
        vm.onBackupCodeSaved()
        idle()
        assertThat(vm.state.value.newBackupCode).isNotNull()
        assertThat(vm.state.value.limited).isTrue()
        assertThat(vm.state.value.notThrough).isFalse()
        assertThat(identity.keyBacked).isFalse()
    }

    /** RecoveryCode.md:31 — a second press while the first runs is refused: one upload. */
    @Test
    fun aSecondPressWhileTheFirstRunsIsRefused() = runTest(dispatcher) {
        signedIn()
        val account = BackupAccount()
        val vm = BackupViewModel(BackupManager(identity, account), identity, settings)
        idle()
        vm.onCreateBackup()
        idle()
        vm.onBackupCodeSaved()
        vm.onBackupCodeSaved()
        idle()
        assertThat(account.uploads).isEqualTo(1)
    }

    /** SettingsBackup's body names the current code's day: the account read carries it. */
    @Test
    fun theReplaceScreenReadsWhenTheCurrentCodeWasMade() = runTest(dispatcher) {
        signedIn()
        val vm = BackupViewModel(BackupManager(identity, BackupAccount()), identity, settings)
        assertThat(vm.state.value.loaded).isFalse()
        idle()
        assertThat(vm.state.value.loaded).isTrue()
        assertThat(vm.state.value.backupMadeAt).isEqualTo(Instant.parse("2026-08-12T09:00:00Z"))
        assertThat(vm.state.value.replacing).isTrue()
    }

    /** No code made, or an account read that failed: the interim offer, which claims no code. */
    @Test
    fun noKnownCodeIsNoReplaceScreen() = runTest(dispatcher) {
        signedIn()
        settings.read = Outcome.Success(account(keyBackupCreatedAt = null))
        val none = BackupViewModel(BackupManager(identity, BackupAccount()), identity, settings)
        idle()
        assertThat(none.state.value.replacing).isFalse()

        settings.read = Outcome.Failed(IOException("offline"))
        val unread = BackupViewModel(BackupManager(identity, BackupAccount()), identity, settings)
        idle()
        assertThat(unread.state.value.loaded).isTrue()
        assertThat(unread.state.value.replacing).isFalse()
    }

    /** No key on this device: never the replace screen, whatever the account holds. */
    @Test
    fun noKeyHereIsNoReplaceScreen() = runTest(dispatcher) {
        signedIn()
        identity.seed = null
        val vm = BackupViewModel(BackupManager(identity, BackupAccount()), identity, settings)
        idle()
        assertThat(vm.state.value.replacing).isFalse()
    }
}
