package com.cogra.feature.auth

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.crypto.ActorKey
import com.cogra.crypto.RecoveryCode
import com.cogra.crypto.sealKeyBackup
import com.cogra.domain.AuthTokens
import com.cogra.domain.CograLog
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.identity.ActorRestorer
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.repo.AccountRepository
import com.cogra.domain.repo.DeviceLockRepository
import com.cogra.domain.repo.IssuedLock
import com.cogra.domain.store.HeldLock
import com.cogra.domain.store.LockCustodyStore
import com.cogra.domain.store.LockHold
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.SECRET_FAULT_WORDS
import com.cogra.domain.testing.ThrowingAccountRepository
import com.google.common.truth.Truth.assertThat
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.IOException

/**
 * Restore.md:37 on the screen with its real view model: a ticked restore holds
 * its device lock before anything of the backup is read, or does not run.
 */
@RunWith(RobolectricTestRunner::class)
class RestoreLockTest {

    @get:Rule
    val compose = createComposeRule()

    private val identity = FakeIdentityStore()
    private val tokens = FakeTokenStore()
    private val custody = FakeLockCustodyStore()
    private val locks = FakeDeviceLockRepository()
    private val seed = ActorKey.generate().seed()
    private val code = RecoveryCode.generate()
    private var backupReads = 0

    private val account = object : ThrowingAccountRepository() {
        override suspend fun keyBackup(): Outcome<ByteArray?> {
            backupReads++
            return Outcome.Success(sealKeyBackup(seed, code))
        }
    }

    @Before
    fun signedIn() {
        tokens.tokens.value = AuthTokens("access", "refresh", ACCOUNT)
        locks.sessionAccount = ACCOUNT
    }

    private fun viewModel(
        store: LockCustodyStore = custody,
        repository: DeviceLockRepository = locks,
        backup: AccountRepository = account,
    ): RestoreViewModel {
        val deviceLock = DeviceLock(store, tokens, repository)
        return RestoreViewModel(ActorRestorer(identity, backup, tokens, deviceLock), deviceLock, tokens)
    }

    private fun show(vm: RestoreViewModel, typed: String = code.display(), ticked: Boolean = true): RestoreViewModel {
        compose.setContent { RestoreRoute(onRestored = {}, onBack = {}, viewModel = vm) }
        vm.onCodeChange(typed)
        vm.onForgetOnSignOutChange(ticked)
        compose.waitForIdle()
        return vm
    }

    private fun press() {
        compose.onNodeWithTag("restore_submit.action").performScrollTo().performClick()
        compose.waitForIdle()
    }

    private fun assertLine(line: String) {
        compose.onNodeWithTag("restore_fault").assertTextEquals(line)
        compose.onNodeWithTag("restore_submit.action").assertIsEnabled().assertTextEquals("Restore the key")
        compose.onNode(hasText("Retry"), useUnmergedTree = true).assertDoesNotExist()
    }

    /** Nothing of the restore ran: no backup read, no key, no flag, and the field as typed. */
    private fun assertNothingRestored(vm: RestoreViewModel) {
        assertThat(backupReads).isEqualTo(0)
        assertThat(identity.seed == null).isTrue()
        assertThat(identity.forgetOnSignOut).isFalse()
        assertThat(vm.state.value.restored).isFalse()
        assertThat(vm.state.value.code == code.display()).isTrue()
        assertThat(vm.state.value.forgetOnSignOut).isTrue()
    }

    @Test
    fun aTickedRestoreHoldsItsLockBeforeTheBackupIsRead() {
        var heldAtTheRead = false
        val watched = object : ThrowingAccountRepository() {
            override suspend fun keyBackup(): Outcome<ByteArray?> {
                heldAtTheRead = custody.heldLock(ACCOUNT) != null
                return account.keyBackup()
            }
        }
        val vm = show(viewModel(backup = watched))
        press()
        assertThat(heldAtTheRead).isTrue()
        assertThat(vm.state.value.restored).isTrue()
        assertThat(identity.seed.contentEquals(seed)).isTrue()
        assertThat(identity.forgetOnSignOut).isTrue()
        assertThat(locks.issues).isEqualTo(1)
    }

    @Test
    fun aLimitedLockStopsTheRestoreWithTheLimitLine() {
        locks.issueRefusal = ErrorCode.RATE_LIMITED
        val vm = show(viewModel())
        press()
        assertLine("Limit reached for now. Try again in a little while.")
        assertNothingRestored(vm)
    }

    @Test
    fun anyOtherRefusalStopsTheRestoreWithTheLimitLine() {
        locks.issueRefusal = ErrorCode.INTERNAL
        val vm = show(viewModel())
        press()
        assertLine("Limit reached for now. Try again in a little while.")
        assertNothingRestored(vm)
    }

    @Test
    fun aLockWithNoAnswerStopsTheRestoreWithTheLimitLine() {
        locks.online = false
        val vm = show(viewModel())
        press()
        assertLine("Limit reached for now. Try again in a little while.")
        assertNothingRestored(vm)
    }

    @Test
    fun aStoreThatCannotTakeTheLockStopsTheRestoreAndNeverCrashes() {
        val broken = object : LockCustodyStore by custody {
            override suspend fun holdLock(account: String, lock: HeldLock): LockHold = throw IOException("disk")
        }
        val vm = show(viewModel(store = broken))
        press()
        assertLine("That didn't go through. Try again.")
        assertNothingRestored(vm)
    }

    @Test
    fun aStoreThatCannotTakeTheLockIsWrittenDownByItsClassAlone() {
        val broken = object : LockCustodyStore by custody {
            override suspend fun holdLock(account: String, lock: HeldLock): LockHold =
                throw IOException(SECRET_FAULT_WORDS)
        }
        val lines = mutableListOf<String>()
        CograLog.install { _, message, cause -> lines += message + (cause?.toString() ?: "") }
        try {
            show(viewModel(store = broken))
            press()
        } finally {
            CograLog.uninstall()
        }
        assertThat(lines).containsExactly("the device's store did not take the lock: IOException")
    }

    @Test
    fun aRestoreWithNoSignedInAccountNeverRunsTicked() {
        tokens.tokens.value = null
        val vm = show(viewModel())
        press()
        assertLine("That didn't go through. Try again.")
        assertNothingRestored(vm)
        assertThat(locks.issues).isEqualTo(0)
    }

    @Test
    fun aLockHeldForAnAccountNoLongerSignedInRestoresNothing() {
        val switching = object : DeviceLockRepository by locks {
            override suspend fun issue(accessToken: String?): Outcome<IssuedLock> =
                locks.issue(accessToken).also { tokens.tokens.value = AuthTokens("access", "refresh", "other") }
        }
        val vm = show(viewModel(repository = switching))
        press()
        assertLine("That didn't go through. Try again.")
        assertNothingRestored(vm)
    }

    // Restore.md:27 — the length is the device's own check: it spends no lock.
    @Test
    fun aTickedCodeOfTheWrongLengthAsksForNoLock() {
        val vm = show(viewModel(), typed = "7K3M")
        press()
        compose.onNodeWithTag("restore_code_error", useUnmergedTree = true)
            .assertTextEquals("A recovery code is 26 characters.")
        compose.onNodeWithTag("restore_fault").assertDoesNotExist()
        assertThat(locks.issues).isEqualTo(0)
        assertThat(backupReads).isEqualTo(0)
        assertThat(vm.state.value.inProgress).isFalse()
    }

    @Test
    fun anUntickedRestoreNeverAsksForALock() {
        locks.issueRefusal = ErrorCode.RATE_LIMITED
        val vm = show(viewModel(), ticked = false)
        press()
        assertThat(vm.state.value.restored).isTrue()
        assertThat(locks.issues).isEqualTo(0)
        assertThat(identity.forgetOnSignOut).isFalse()
    }

    // Restore.md:45 — the line stands through typing; the next press clears it and asks again.
    @Test
    fun theLineStandsWhileTypingAndTheNextPressAsksAgain() {
        locks.issueRefusal = ErrorCode.RATE_LIMITED
        val vm = show(viewModel())
        press()
        vm.onCodeChange("7K3M")
        vm.onCodeChange(code.display())
        assertLine("Limit reached for now. Try again in a little while.")
        locks.issueRefusal = null
        press()
        compose.onNodeWithTag("restore_fault").assertDoesNotExist()
        assertThat(locks.issues).isEqualTo(2)
        assertThat(vm.state.value.restored).isTrue()
    }

    @Test
    fun aWrongCodeKeepsItsLockAndTheNextPressIssuesNoSecond() {
        val vm = show(viewModel(), typed = RecoveryCode.generate().display())
        press()
        compose.onNodeWithTag("restore_code_error", useUnmergedTree = true)
            .assertTextEquals("That code doesn't check out.")
        assertThat(custody.held.containsKey(ACCOUNT)).isTrue()
        vm.onCodeChange(code.display())
        press()
        assertThat(vm.state.value.restored).isTrue()
        assertThat(locks.issues).isEqualTo(1)
    }

    private companion object {
        const val ACCOUNT = "ada"
    }
}
