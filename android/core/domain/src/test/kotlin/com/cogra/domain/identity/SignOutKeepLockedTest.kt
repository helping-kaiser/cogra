package com.cogra.domain.identity

import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.report.ReportWords
import com.cogra.domain.store.HeldLock
import com.cogra.domain.testing.FakeDeviceData
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeExploreDeviceStore
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingSessionRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

/**
 * `Sign out, keep them locked` (SignOutConfirm.md:19): the lock held first,
 * and on any fault the reader stays with NOTHING touched (`:27`, `:29`, `:31`);
 * then the recent searches, the revoke (best effort), the lock, and the seen
 * record. The Report words stay as they were (`:21`).
 */
class SignOutKeepLockedTest {

    private val tokens = FakeTokenStore()
    private val custody = FakeLockCustodyStore()
    private val locks = FakeDeviceLockRepository().apply { sessionAccount = ACCOUNT }
    private val explore = FakeExploreDeviceStore()
    private val words = ReportWords()
    private val steps = mutableListOf<String>()
    private val sessions = object : ThrowingSessionRepository() {
        override suspend fun revokeSession(id: String?): Outcome<Unit> {
            steps += if (tokens.current() != null) "revoke" else "revoke-without-session"
            return revokeAnswer
        }
    }
    private var revokeAnswer: Outcome<Unit> = Outcome.Success(Unit)

    private val deviceLock = DeviceLock(custody, tokens, locks)
    private val signOut = SignOut(
        sessions,
        FakeIdentityStore(),
        tokens,
        FakeDeviceData(),
        deviceLock,
        explore,
        words,
        custody,
    )

    private suspend fun forgetOnSignedIn() {
        tokens.save(AuthTokens("a", "r", ACCOUNT))
        custody.forget += ACCOUNT
        custody.custodyOf(ACCOUNT)["seed"] = byteArrayOf(1)
        custody.custodyOf(ACCOUNT)["draft"] = byteArrayOf(2)
        explore.rememberSearch(ACCOUNT, "salt")
        words.keep(ACCOUNT, "The seal said no.")
    }

    /** `:19` — a lock already held: revoked while the session still names it, then sealed, then the seen record. */
    @Test
    fun aHeldLockSealsTheSetAndEndsTheSession() = runTest {
        forgetOnSignedIn()
        custody.held[ACCOUNT] = HeldLock("lock-held", ByteArray(32) { 1 })
        custody.lockIds[ACCOUNT] = "lock-held"

        val out = signOut.signOutKeepingLocked()

        assertThat(out).isEqualTo(LockedSignOut.SignedOut)
        assertThat(steps).containsExactly("revoke")
        assertThat(custody.isLocked(ACCOUNT)).isTrue()
        assertThat(custody.locked.getValue(ACCOUNT).second.keys).containsExactly("seed", "draft")
        assertThat(tokens.current()).isNull()
        assertThat(custody.seenForgotten).containsExactly(ACCOUNT)
        assertThat(explore.recentsNow(ACCOUNT)).isEmpty()
        assertThat(locks.issues).isEqualTo(0)
    }

    /** `:19` — no lock held yet: one is obtained now, then the same sealing. */
    @Test
    fun withNoLockHeldOneIsObtainedFirst() = runTest {
        forgetOnSignedIn()

        assertThat(signOut.signOutKeepingLocked()).isEqualTo(LockedSignOut.SignedOut)
        assertThat(locks.issues).isEqualTo(1)
        assertThat(custody.isLocked(ACCOUNT)).isTrue()
    }

    /** `:21` — the words typed into Report a problem stay, unsealed, as they were. */
    @Test
    fun theReportWordsStayAsTheyWere() = runTest {
        forgetOnSignedIn()

        signOut.signOutKeepingLocked()

        assertThat(words.of(ACCOUNT)).isEqualTo("The seal said no.")
    }

    /** `:27` — no answer to the hold: still signed in, NOTHING touched. */
    @Test
    fun noAnswerLeavesEverythingAsItWas() = runTest {
        forgetOnSignedIn()
        locks.online = false

        assertThat(signOut.signOutKeepingLocked()).isEqualTo(LockedSignOut.Stayed(LockFault.NO_ANSWER))
        assertUntouched()
    }

    /** `:29` — the server refuses the hold: still signed in, NOTHING touched. */
    @Test
    fun aRefusalLeavesEverythingAsItWas() = runTest {
        forgetOnSignedIn()
        locks.issueRefusal = ErrorCode.UNAUTHENTICATED

        assertThat(signOut.signOutKeepingLocked()).isEqualTo(LockedSignOut.Stayed(LockFault.REFUSED))
        assertUntouched()
    }

    /** `:31` — the server's limit: its own reading, NOTHING touched. */
    @Test
    fun theLimitLeavesEverythingAsItWas() = runTest {
        forgetOnSignedIn()
        locks.issueRefusal = ErrorCode.RATE_LIMITED

        assertThat(signOut.signOutKeepingLocked()).isEqualTo(LockedSignOut.Stayed(LockFault.LIMITED))
        assertUntouched()
    }

    /** A revoke with no answer never stops the sign-out (auth.md "Sign-out", best effort). */
    @Test
    fun aRevokeWithNoAnswerStillSealsAndSignsOut() = runTest {
        forgetOnSignedIn()
        revokeAnswer = Outcome.Failed(IOException("offline"))

        assertThat(signOut.signOutKeepingLocked()).isEqualTo(LockedSignOut.SignedOut)
        assertThat(custody.isLocked(ACCOUNT)).isTrue()
        assertThat(tokens.current()).isNull()
    }

    /** `ensureHeld` answers as it did before the typed hold: true once held, false otherwise. */
    @Test
    fun ensureHeldStillAnswersABoolean() = runTest {
        tokens.save(AuthTokens("a", "r", ACCOUNT))
        locks.online = false
        assertThat(deviceLock.ensureHeld(ACCOUNT)).isFalse()
        locks.online = true
        assertThat(deviceLock.ensureHeld(ACCOUNT)).isTrue()
    }

    /** A locked slot is never re-keyed: the hold reads as a refusal. */
    @Test
    fun aLockedSlotsHoldIsARefusal() = runTest {
        custody.locked[ACCOUNT] = Pair(ByteArray(32), emptyMap())

        assertThat(deviceLock.hold(ACCOUNT)).isEqualTo(HoldAnswer.NotHeld(HoldAnswer.Reason.REFUSED))
        assertThat(locks.issues).isEqualTo(0)
    }

    private suspend fun assertUntouched() {
        assertThat(steps).isEmpty()
        assertThat(tokens.current()).isNotNull()
        assertThat(custody.isLocked(ACCOUNT)).isFalse()
        assertThat(custody.custodyOf(ACCOUNT).keys).containsExactly("seed", "draft")
        assertThat(custody.seenForgotten).isEmpty()
        assertThat(explore.recentsNow(ACCOUNT)).containsExactly("salt")
        assertThat(words.of(ACCOUNT)).isEqualTo("The seal said no.")
    }

    private companion object {
        const val ACCOUNT = "11111111-1111-1111-1111-111111111111"
    }
}
