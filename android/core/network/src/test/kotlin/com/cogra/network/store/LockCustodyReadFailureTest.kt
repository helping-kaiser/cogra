// The device lock's limit on a dead lock (facts-key A1): a locked set is
// dead only on proof — the store read every record and one refuses the
// server's own secret. A store that cannot read its own set (the Keystore,
// the disk) proves nothing: the set is kept whole and a later unlock opens it.

package com.cogra.network.store

import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.cogra.domain.identity.SignInLeg
import com.cogra.domain.identity.ensureHeld
import com.cogra.domain.store.LockOpening
import com.cogra.domain.store.StoredLockId
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.util.Base64

class LockCustodyReadFailureTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    @After
    fun tearDown() {
        scope.cancel()
    }

    private fun world() = LockCustodyWorld(scope, tmp.newFolder())

    @Test
    fun `a_set_that_refuses_the_servers_own_secret_is_dead_deleted_and_reported_once`() = runTest {
        // The proof the store can give: every record read whole, and the
        // released secret is not the one it was locked under (GCM tag refuses).
        val w = world()
        w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        w.engine.lock(A)
        w.server.rows[id] = A to ByteArray(32) { 0x42 }
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true)).isEqualTo(SignInLeg(ready = true, lockLost = true))
        assertThat(w.encrypted.names("locked:$A:")).isEmpty()
    }

    // ------------------------------- a store that cannot read its set (A1)

    @Test
    fun `a_keystore_fault_at_unlock_deletes_nothing_and_a_later_unlock_opens`() = runTest {
        val w = world()
        val seed = w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        w.engine.lock(A)
        val locked = w.encrypted.names("locked:$A:")
        w.cipher.failing = true
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true)).isEqualTo(SignInLeg(ready = false, lockLost = false))
        // Nothing deleted: the set, its id and the server's row are all still there.
        assertThat(w.encrypted.names("locked:$A:")).isEqualTo(locked)
        assertThat(w.encrypted.names("acct:$A:device_lock_id")).isNotEmpty()
        assertThat(w.server.rows).containsKey(id)

        w.cipher.failing = false
        assertThat(w.signInAgain(A, forget = true)).isEqualTo(SignInLeg(ready = true, lockLost = false))
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
        assertThat(w.drafts.draft()?.body).isEqualTo("half a thought")
    }

    @Test
    fun `one_locked_record_the_store_cannot_open_is_unreadable_not_dead`() = runTest {
        val w = world()
        val seed = w.forgetAccount(A)
        val secret = w.server.rows.getValue(w.custody.lockId(A)!!).second
        w.engine.lock(A)
        // The outer layer refuses the seed's record alone (a value the store
        // holds but its cipher will not open); the id still reads.
        val name = stringPreferencesKey("locked:$A:acct:$A:actor_seed")
        val sealed = w.counter.data.first()[name]!!
        w.counter.edit { it[name] = Base64.getEncoder().encodeToString(byteArrayOf(0x00, 0x01)) }
        assertThat(w.custody.unlock(A, secret)).isEqualTo(LockOpening.UNREADABLE)
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true)).isEqualTo(SignInLeg(ready = false, lockLost = false))
        assertThat(w.custody.isLocked(A)).isTrue()

        // The fault passes: the very same set opens whole.
        w.counter.edit { it[name] = sealed }
        assertThat(w.signInAgain(A, forget = true)).isEqualTo(SignInLeg(ready = true, lockLost = false))
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
    }

    @Test
    fun `a_disk_fault_at_unlock_is_unreadable_and_changes_nothing`() = runTest {
        val w = world()
        w.forgetAccount(A)
        val secret = w.server.rows.getValue(w.custody.lockId(A)!!).second
        w.engine.lock(A)
        val locked = w.encrypted.names("locked:$A:")
        w.edits.diskFails = true
        assertThat(w.custody.unlock(A, secret)).isEqualTo(LockOpening.UNREADABLE)
        w.edits.diskFails = false
        assertThat(w.encrypted.names("locked:$A:")).isEqualTo(locked)
        assertThat(w.custody.unlock(A, secret)).isEqualTo(LockOpening.OPENED)
    }

    @Test
    fun `an_unlock_that_finds_the_set_already_opened_reports_no_loss_and_holds_the_lock`() = runTest {
        // Two presses of one sign-in: the slow one's release answers after the
        // fast one opened the set. An empty set is no dead lock — nothing was
        // lost — and the released lock is the slot's own lock, held again.
        val w = world()
        val seed = w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        val secret = w.server.rows.getValue(id).second
        w.engine.lock(A)
        w.issues.releaseHold.holdNext()
        val slow = async { w.engine.signIn(A, PASSWORD, "token-$A", true) }
        w.issues.releaseHold.reached.await()
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true)).isEqualTo(SignInLeg(ready = true, lockLost = false))
        w.issues.releaseHold.release()
        assertThat(slow.await()).isEqualTo(SignInLeg(ready = true, lockLost = false))
        assertThat(w.custody.lockId(A)).isEqualTo(id)
        assertThat(w.custody.heldLock(A)?.secret).isEqualTo(secret)
        assertThat(w.server.rows.keys).containsExactly(id)
        assertThat(w.encrypted.get("acct:$A:actor_seed")).isEqualTo(seed)
        // At the store: an empty set opens vacuously and changes nothing.
        assertThat(w.custody.unlock(B, secret)).isEqualTo(LockOpening.OPENED)
    }

    @Test
    fun `an_unreadable_lock_id_is_not_an_absent_one`() = runTest {
        val w = world()
        w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        w.engine.lock(A)
        w.cipher.failing = true
        assertThat(w.custody.readLockId(A)).isEqualTo(StoredLockId.Unreadable)
        w.cipher.failing = false
        assertThat(w.custody.readLockId(A)).isEqualTo(StoredLockId.Present(id))
        w.encrypted.remove("acct:$A:device_lock_id")
        assertThat(w.custody.readLockId(A)).isEqualTo(StoredLockId.Absent)
    }

    @Test
    fun `a locked slot's lock is never discarded`() = runTest {
        val w = world()
        w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        w.engine.lock(A)
        w.engine.discard(A)
        assertThat(w.server.rows).containsKey(id)
        assertThat(w.custody.lockId(A)).isEqualTo(id)
        assertThat(w.engine.ensureHeld(A)).isFalse()
    }
}
