// The sign-outs that clear no custody, over the real stores: under a legal hold
// everything of the account stays, whatever the don't-remember switch says
// (AccountFrozenHold.md, `frozen.leave`), each thing beside the proof that the
// ordinary don't-remember sign-out does clear it; and a set still sealed after a
// hold outlives the ordinary sign-out.

package com.cogra.network.store

import com.cogra.domain.Outcome
import com.cogra.domain.freeze.SignOutKeepingEverything
import com.cogra.domain.freeze.SignOutOverSealedSet
import com.cogra.domain.identity.SignOut
import com.cogra.domain.report.ReportWords
import com.cogra.domain.testing.ThrowingSessionRepository
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.IOException

private class RevokingSessions(private val online: Boolean = true) : ThrowingSessionRepository() {
    val revoked = mutableListOf<String?>()

    override suspend fun revokeSession(id: String?): Outcome<Unit> {
        revoked += id
        return if (online) Outcome.Success(Unit) else Outcome.Failed(IOException("offline"))
    }
}

class SignOutKeepingTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    @After
    fun tearDown() {
        scope.cancel()
    }

    /** What stays, by its reader's name, as the names it is stored under. */
    private val kept = mapOf(
        "the key" to "acct:$A:actor_seed",
        "the don't-remember choice" to "acct:$A:forget_on_sign_out",
        "the device lock" to "acct:$A:device_lock_id",
        "the draft" to composeDraftKey(A),
        "the did-not-land card" to composeSealedPrefix(A) + "write-1",
        "the picks kept pending" to keptPicksKey(A),
        "the rows on DidntSign" to didntSignKey(A),
        "the seen record" to seenRecordKey(A),
        "the recent searches" to "explore_recents:$A",
    )

    private val words = ReportWords()

    /** [A] signed in on the don't-remember switch, with one of everything. */
    private suspend fun full(): LockCustodyWorld {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        w.forgetAccount(A)
        listOf(keptPicksKey(A), didntSignKey(A), seenRecordKey(A)).forEach { w.encrypted.put(it, byteArrayOf(1)) }
        ExploreDeviceStoreImpl(w.encrypted).rememberSearch(A, "sourdough")
        words.keep(A, "half a report")
        return w
    }

    private suspend fun LockCustodyWorld.values(): Map<String, List<Byte>?> =
        encrypted.names("").filterNot { it in SESSION }.associateWith { encrypted.get(it)?.toList() }

    private fun LockCustodyWorld.keeping(sessions: RevokingSessions) = SignOutKeepingEverything(sessions, tokens)

    @Test
    fun `under a hold the sign-out ends the session and clears nothing at all`() = runTest {
        for (online in listOf(true, false)) {
            val w = full()
            val before = w.values()
            val sessions = RevokingSessions(online)

            w.keeping(sessions)()

            assertThat(w.tokens.current()).isNull()
            assertThat(sessions.revoked).containsExactly(null)
            for ((what, name) in kept) {
                assertWithMessage("%s stays (online: %s)", what, online).that(w.encrypted.get(name)).isNotNull()
            }
            assertThat(words.of(A)).isEqualTo("half a report")
            assertThat(w.values()).isEqualTo(before)
            assertThat(w.server.discards).isEqualTo(0)
        }
    }

    /** The other half of the proof: each of those things is one the ordinary sign-out takes. */
    @Test
    fun `the ordinary don't-remember sign-out clears every one of them`() = runTest {
        val w = full()
        for ((what, name) in kept) {
            assertWithMessage("%s is there to begin with", what).that(w.encrypted.get(name)).isNotNull()
        }
        SignOut(
            RevokingSessions(),
            w.identity,
            w.tokens,
            DeviceDataImpl(w.encrypted),
            w.engine,
            ExploreDeviceStoreImpl(w.encrypted),
            words,
            w.custody,
        ).signOut()
        for ((what, name) in kept) {
            assertWithMessage("%s goes", what).that(w.encrypted.get(name)).isNull()
        }
        assertThat(words.of(A)).isEmpty()
        assertThat(w.tokens.current()).isNull()
    }

    /** A hold that ended live leaves the set sealed in an open session; its sign-out must not orphan it. */
    @Test
    fun `signing out over a set still sealed keeps it and the lock that opens it`() = runTest {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        val seed = w.forgetAccount(A)
        val lock = checkNotNull(w.custody.lockId(A))
        w.engine.lock(A)
        w.server.heldShut += lock
        w.signInAgain(A, forget = true)
        w.server.heldShut.clear()
        val explore = ExploreDeviceStoreImpl(w.encrypted)
        explore.rememberSearch(A, "sourdough")
        w.encrypted.put(seenRecordKey(A), byteArrayOf(1))
        val overSealed = SignOutOverSealedSet(w.custody, explore, w.tokens, w.keeping(RevokingSessions()))

        assertThat(overSealed.applies()).isTrue()
        overSealed()

        assertThat(w.tokens.current()).isNull()
        assertThat(w.custody.isLocked(A)).isTrue()
        assertThat(w.custody.lockId(A)).isEqualTo(lock)
        // What `Sign out, keep them locked` drops goes here too.
        assertThat(w.encrypted.names("explore_recents:$A")).isEmpty()
        assertThat(w.encrypted.names(seenRecordKey(A))).isEmpty()
        w.signInAgain(A, forget = true)
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
        assertThat(overSealed.applies()).isFalse()
    }

    private companion object {
        /** The session's own names: the one thing every sign-out ends. */
        val SESSION = setOf("session_tokens")
    }
}
