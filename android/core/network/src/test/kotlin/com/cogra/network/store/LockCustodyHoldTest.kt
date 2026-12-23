// A SIGN-IN UNDER A LEGAL HOLD (AccountFrozenHold.md: "a device lock made before
// the hold stays shut until the hold ends"): the domain engine over the real
// stores, in `LockCustodyWorld`. The server refuses the release of a lock made
// before the hold; the sealed set is the account's only copy here, so nothing of
// it may move until that same lock opens it again.

package com.cogra.network.store

import com.cogra.domain.compose.ComposeDraft
import com.cogra.domain.compose.DraftBodyKind
import com.cogra.domain.identity.SignInLeg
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

private val SIGNED_IN = SignInLeg(ready = true, lockLost = false)

class LockCustodyHoldTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    @After
    fun tearDown() {
        scope.cancel()
    }

    /** [A]'s key sealed under a lock made before the hold, and the hold on. */
    private class Held(val world: LockCustodyWorld, val seed: ByteArray, val lock: String) {
        fun endHold() = world.server.heldShut.clear()
    }

    private suspend fun held(): Held {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        val seed = w.forgetAccount(A)
        val lock = checkNotNull(w.custody.lockId(A))
        w.engine.lock(A)
        w.server.heldShut += lock
        return Held(w, seed, lock)
    }

    /** Every value of the account the device holds, by name, as it is sealed on disk. */
    private suspend fun LockCustodyWorld.everythingOf(account: String): Map<String, List<Byte>?> =
        encrypted.names("").filter { account in it }.associateWith { encrypted.get(it)?.toList() }

    @Test
    fun `a held sign-in completes with the set and its lock id exactly as they were`() = runTest {
        for (forget in listOf(true, false)) {
            val h = held()
            val before = h.world.everythingOf(A)
            val issues = h.world.server.issues

            val leg = h.world.engine.signIn(A, PASSWORD, "token-$A", forget)

            assertThat(leg).isEqualTo(SIGNED_IN)
            assertWithMessage("don't remember: %s", forget).that(h.world.everythingOf(A)).isEqualTo(before)
            assertThat(h.world.custody.isLocked(A)).isTrue()
            assertThat(h.world.custody.lockId(A)).isEqualTo(h.lock)
            // No new lock was asked for, and the old one was not given up.
            assertThat(h.world.server.issues).isEqualTo(issues)
            assertThat(h.world.server.discards).isEqualTo(0)
            assertThat(h.world.server.rows).containsKey(h.lock)
        }
    }

    @Test
    fun `signing in again and again under the hold changes nothing either`() = runTest {
        val h = held()
        val before = h.world.encrypted.names("locked:$A:")
        repeat(3) { assertThat(h.world.engine.signIn(A, PASSWORD, "token-$A", true)).isEqualTo(SIGNED_IN) }
        assertThat(h.world.encrypted.names("locked:$A:")).isEqualTo(before)
        assertThat(h.world.custody.lockId(A)).isEqualTo(h.lock)
    }

    @Test
    fun `after the hold the next sign-in releases the old lock and opens the key`() = runTest {
        val h = held()
        assertThat(h.world.signInAgain(A, forget = true)).isEqualTo(SIGNED_IN)
        assertThat(h.world.identity.actorSeed()).isNull()
        h.world.tokens.clear()
        h.endHold()

        assertThat(h.world.signInAgain(A, forget = true)).isEqualTo(SIGNED_IN)

        assertThat(h.world.custody.isLocked(A)).isFalse()
        assertThat(h.world.identity.actorSeed()).isEqualTo(h.seed)
        assertThat(h.world.custody.heldLock(A)?.id).isEqualTo(h.lock)
        assertThat(h.world.drafts.draft()?.body).isEqualTo("half a thought")
    }

    @Test
    fun `the start-time duties of a held session leave the set and its lock`() = runTest {
        val h = held()
        h.world.signInAgain(A, forget = true)
        h.world.engine.recover()
        h.world.engine.retryHoldOnStart()
        h.world.engine.followForgetSwitch(on = false)
        h.world.engine.followForgetSwitch(on = true)
        assertThat(h.world.custody.isLocked(A)).isTrue()
        assertThat(h.world.custody.lockId(A)).isEqualTo(h.lock)
        h.endHold()
        h.world.tokens.clear()
        h.world.signInAgain(A, forget = true)
        assertThat(h.world.identity.actorSeed()).isEqualTo(h.seed)
    }

    @Test
    fun `an account with no sealed set obtains its lock under a hold as ever`() = runTest {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true)).isEqualTo(SIGNED_IN)
        assertThat(w.custody.heldLock(A)).isNotNull()
    }

    @Test
    fun `a discard refused under the hold costs the unsealed set nothing`() = runTest {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        val seed = w.forgetAccount(A)
        w.server.heldShut += checkNotNull(w.custody.lockId(A))
        w.engine.discard(A)
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
        assertThat(w.drafts.draft()).isNotNull()
    }

    @Test
    fun `under a hold a wrong password still settles nothing`() = runTest {
        val h = held()
        val leg = h.world.engine.signIn(A, "not it", "token-$A", true)
        assertThat(leg).isEqualTo(SignInLeg(ready = false, lockLost = false))
        assertThat(h.world.custody.isLocked(A)).isTrue()
    }

    @Test
    fun `a lock the server does not know is still a dead lock`() = runTest {
        val h = held()
        h.endHold()
        h.world.server.rows.remove(h.lock)
        assertThat(h.world.engine.signIn(A, PASSWORD, "token-$A", true))
            .isEqualTo(SignInLeg(ready = true, lockLost = true))
        assertThat(h.world.encrypted.names("locked:$A:")).isEmpty()
    }

    @Test
    fun `another account signs in beside the sealed set`() = runTest {
        val h = held()
        val before = h.world.encrypted.names("locked:$A:")
        assertThat(h.world.signInAgain(B, forget = true).ready).isTrue()
        h.world.drafts.save(ComposeDraft(bodyKind = DraftBodyKind.Words, body = "B's draft"))
        assertThat(h.world.encrypted.names("locked:$A:")).isEqualTo(before)
        assertThat(h.world.custody.lockId(A)).isEqualTo(h.lock)
    }
}
