// The login's notice holder: the reuse notice is kept in the identity store
// for the sign-in's account and dismissed there; so is the dead lock's
// notice, kept for the account whose lock it was, said only to that account
// (auth.md "Multi-account device custody") and standing across an app restart
// until `Got it` (FeedLockLost.md:5).

package com.cogra.domain.identity

import com.cogra.domain.AuthTokens
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException
import java.time.Instant

class SecurityNoticesTest {

    private val identity = FakeIdentityStore()
    private val tokens = FakeTokenStore()
    private val notices = SecurityNotices(identity, tokens)
    private val detectedAt = Instant.parse("2026-11-25T09:30:00Z")

    /** The dead-lock notice kept per account, as the real store keeps it in each account's own slot. */
    private val slots = MutableStateFlow<Set<String>>(emptySet())
    private val scoped = object : IdentityStore by identity {
        override val lockLostNotice: Flow<Boolean> =
            combine(slots, tokens.tokens) { kept, pair -> pair?.accountId?.let { it in kept } == true }

        override suspend fun keepLockLostNotice(account: String) = slots.update { it + account }

        override suspend fun dropLockLostNotice() {
            val active = tokens.current()?.accountId ?: return
            slots.update { it - active }
        }
    }
    private val lockNotices = SecurityNotices(scoped, tokens)

    private fun activate(account: String) {
        tokens.tokens.value = AuthTokens("a-$account", "r-$account", account)
    }

    @Test
    fun theReuseNoticeIsKeptForTheSignInsAccountUntilGotIt() = runTest {
        notices.post(detectedAt, "u1")
        assertThat(identity.securityNoticeAccount).isEqualTo("u1")
        activate("u1")
        assertThat(notices.reuseDetectedAt.first()).isEqualTo(detectedAt)

        notices.dismiss()
        assertThat(notices.reuseDetectedAt.first()).isNull()
    }

    @Test
    fun theDeadLocksNoticeIsKeptForTheAccountWhoseLockItWas() = runTest {
        notices.postLockLost("u1")
        assertThat(identity.lockLostAccount).isEqualTo("u1")
    }

    @Test
    fun theDeadLocksNoticeIsSaidOnlyToItsOwnAccount() = runTest {
        lockNotices.postLockLost("u1")
        activate("u2")
        assertThat(lockNotices.lockLost.first()).isFalse()

        // `Got it` under another account leaves it kept for its own.
        lockNotices.dismissLockLost()
        activate("u1")
        assertThat(lockNotices.lockLost.first()).isTrue()

        lockNotices.dismissLockLost()
        assertThat(lockNotices.lockLost.first()).isFalse()
    }

    @Test
    fun twoAccountsWhoseLocksDiedAreEachToldOnce() = runTest {
        // auth.md "Device lock": each account "is told so once" — a second
        // dead lock never erases the first account's notice.
        lockNotices.postLockLost("u1")
        lockNotices.postLockLost("u2")
        activate("u2")
        assertThat(lockNotices.lockLost.first()).isTrue()
        lockNotices.dismissLockLost()
        assertThat(lockNotices.lockLost.first()).isFalse()

        activate("u1")
        assertThat(lockNotices.lockLost.first()).isTrue()
    }

    // FeedLockLost.md:5: the notice stands until `Got it`, across an app
    // restart — a new holder over the same store still says it.
    @Test
    fun theDeadLocksNoticeOutlivesARestartUntilGotIt() = runTest {
        lockNotices.postLockLost("u1")
        activate("u1")
        val restarted = SecurityNotices(scoped, tokens)
        assertThat(restarted.lockLost.first()).isTrue()

        restarted.dismissLockLost()
        assertThat(SecurityNotices(scoped, tokens).lockLost.first()).isFalse()
    }

    @Test
    fun aStoreThatCannotWriteNeitherBlocksTheSignInNorLosesTheNotice() = runTest {
        // The write throws (a DataStore I/O fault): the sign-in's path goes on,
        // and the notice stands for the session's life instead.
        val broken = object : IdentityStore by identity {
            override suspend fun keepSecurityNotice(account: String, detectedAt: Instant) =
                throw IOException("disk full")

            override suspend fun dropSecurityNotice() = throw IOException("disk full")
        }
        val held = SecurityNotices(broken, tokens)

        held.post(detectedAt, "u1")
        activate("u1")
        assertThat(held.reuseDetectedAt.first()).isEqualTo(detectedAt)

        held.dismiss()
        assertThat(held.reuseDetectedAt.first()).isNull()
    }

    @Test
    fun aStoreThatCannotKeepTheDeadLocksNoticeStillSaysItForTheSession() = runTest {
        val broken = object : IdentityStore by identity {
            override suspend fun keepLockLostNotice(account: String) = throw IOException("disk full")

            override suspend fun dropLockLostNotice() = throw IOException("disk full")
        }
        val held = SecurityNotices(broken, tokens)

        held.postLockLost("u1")
        activate("u1")
        assertThat(held.lockLost.first()).isTrue()

        held.dismissLockLost()
        assertThat(held.lockLost.first()).isFalse()
    }

    // FeedLockLost.md:41: that one fact stays, over a restart, for its own account alone.
    @Test
    fun thatTheOnlyKeyIsGoneStaysKnownOnceItsNoticeIsPutAway() = runTest {
        activate("u1")
        notices.postLockLost("u1")
        assertThat(notices.keyGone.first()).isFalse()
        notices.dismissLockLost(onlyKeyGone = true)
        assertThat(notices.lockLost.first()).isFalse()
        assertThat(notices.keyGone.first()).isTrue()
        assertThat(SecurityNotices(identity, tokens).keyGone.first()).isTrue()
    }

    // The notice of an account with a recovery code speaks of no lost key (:15).
    @Test
    fun aNoticeThatNamesNoLostKeyLeavesNothingBehind() = runTest {
        activate("u1")
        notices.postLockLost("u1")
        notices.dismissLockLost()
        assertThat(notices.keyGone.first()).isFalse()
    }

    @Test
    fun aStoreThatCannotKeepTheLostKeyStillKnowsItForTheSession() = runTest {
        val broken = object : IdentityStore by identity {
            override suspend fun keepKeyGone() = throw IOException("disk full")
        }
        val held = SecurityNotices(broken, tokens)
        activate("u1")
        held.postLockLost("u1")
        held.dismissLockLost(onlyKeyGone = true)
        assertThat(held.lockLost.first()).isFalse()
        assertThat(held.keyGone.first()).isTrue()
        activate("u2")
        assertThat(held.keyGone.first()).isFalse()
    }

    @Test
    fun signedOutNoLockNoticeShows() = runTest {
        lockNotices.postLockLost("u1")
        assertThat(lockNotices.lockLost.first()).isFalse()
    }
}
