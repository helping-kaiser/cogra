// THE DEAD LOCK NOTICE'S WORDS FOLLOW THE ACCOUNT'S RECOVERY CODE
// (FeedLockLost.md:9-15): read, never guessed; an unanswered read draws no
// words and the notice stays kept; `Got it` puts it away for good (:19).
// Fakes only: no lock is made or lost here.

package com.cogra.feature.home

import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.identity.SecurityNotices
import com.cogra.domain.settings.SettingsAccount
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingSettingsRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.time.Instant

@OptIn(ExperimentalCoroutinesApi::class)
class LockLostNoticeViewModelTest {

    private val tokens = FakeTokenStore()
    private val identity = FakeIdentityStore()

    private class Settings(var backup: Instant?, var fails: Boolean = false) : ThrowingSettingsRepository() {
        override suspend fun settingsAccount(): Outcome<SettingsAccount?> =
            if (fails) {
                Outcome.Failed(IOException("offline"))
            } else {
                Outcome.Success(
                    SettingsAccount(
                        id = "u1",
                        handle = "sol",
                        email = null,
                        emailVerified = true,
                        accountState = AccountState.MEMBER,
                        actorPubkey = null,
                        passwordChangedAt = null,
                        keyBackupCreatedAt = backup,
                        pendingEmailChange = null,
                        defaultLicense = null,
                        sessions = emptyList(),
                    ),
                )
            }
    }

    @Before
    fun main() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun reset() = Dispatchers.resetMain()

    private suspend fun viewModel(settings: Settings): Pair<LockLostNoticeViewModel, SecurityNotices> {
        val notices = SecurityNotices(identity, tokens)
        notices.postLockLost("u1")
        tokens.save(AuthTokens("a", "r", "u1"))
        return LockLostNoticeViewModel(notices, settings) to notices
    }

    @Test
    fun anAccountWithNoCodeReadsTheNoCodeWords() = runTest {
        val (vm, _) = viewModel(Settings(backup = null))
        vm.code.launchIn(backgroundScope)
        assertThat(vm.code.first { it != null }).isEqualTo(LockLostCode.NONE)
    }

    @Test
    fun anAccountWithACodeReadsTheMadeWords() = runTest {
        val (vm, _) = viewModel(Settings(backup = Instant.parse("2026-11-01T10:00:00Z")))
        vm.code.launchIn(backgroundScope)
        assertThat(vm.code.first { it != null }).isEqualTo(LockLostCode.MADE)
    }

    @Test
    fun anUnansweredReadGuessesNoWordsAndTheNoticeStaysKept() = runTest {
        val (vm, notices) = viewModel(Settings(backup = null, fails = true))
        vm.code.launchIn(backgroundScope)
        assertThat(vm.code.value).isNull()
        assertThat(notices.lockLost.first()).isTrue()
    }

    @Test
    fun gotItPutsTheNoticeAwayForGood() = runTest {
        val (vm, notices) = viewModel(Settings(backup = null))
        vm.code.launchIn(backgroundScope)
        // The button stands once the words are known.
        vm.code.first { it != null }
        vm.onGotIt()
        assertThat(notices.lockLost.first()).isFalse()
        assertThat(vm.code.value).isNull()
        // FeedLockLost.md:41: Your key says it from now on.
        assertThat(notices.keyGone.first()).isTrue()
    }

    // :15: with a recovery code the key can come back, so nothing is kept of it.
    @Test
    fun gotItUnderARecoveryCodeKeepsNoLostKey() = runTest {
        val (vm, notices) = viewModel(Settings(backup = Instant.parse("2026-11-01T10:00:00Z")))
        vm.code.launchIn(backgroundScope)
        // The button stands once the words are known.
        vm.code.first { it != null }
        vm.onGotIt()
        assertThat(notices.lockLost.first()).isFalse()
        assertThat(notices.keyGone.first()).isFalse()
    }
}
