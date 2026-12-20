// THE MARKS A LOCK LEAVES AS THEY WERE (SignOutConfirm.md:21): the input mode
// and the security notice stay on this device, unsealed, through `Sign out,
// keep them locked` (and the remote end, which runs the same lock); a dead
// lock therefore loses neither; a set an older build sealed them into opens
// without loss, a plaintext value written after that lock winning. Over the
// real stores (`LockCustodyWorld`); plan a-seal section 5, T1 to T4.

package com.cogra.network.store

import com.cogra.crypto.DeviceLockBinding
import com.cogra.crypto.sealDeviceLockRecord
import com.cogra.domain.stance.StanceInputMode
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.time.Instant
import java.util.UUID

class LockUnsealedMarksTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    @After
    fun tearDown() {
        scope.cancel()
    }

    private fun world() = LockCustodyWorld(scope, tmp.newFolder())

    private val t1 = Instant.parse("2026-12-01T08:00:00Z")
    private val t2 = Instant.parse("2026-12-02T08:00:00Z")

    private val mode = "acct:$A:stance_input_mode"
    private val notice = "acct:$A:security_notice"

    private suspend fun LockCustodyWorld.withMarks() {
        forgetAccount(A)
        identity.setStanceInputMode(StanceInputMode.SLIDERS)
        identity.keepSecurityNotice(A, t1)
    }

    /** T1 — kept in plaintext through the lock, readable as the account while the key stays sealed. */
    @Test
    fun `keep_them_locked_leaves_the_input_mode_and_the_security_notice_unsealed`() = runTest {
        val w = world()
        w.withMarks()

        w.engine.lock(A)

        assertThat(w.plaintextCustody(A)).containsAtLeast(mode, notice)
        assertThat(w.encrypted.names("locked:$A:").filter { it.endsWith(mode) || it.endsWith(notice) }).isEmpty()
        w.signIn(A)
        assertThat(w.identity.stanceInputMode.first()).isEqualTo(StanceInputMode.SLIDERS)
        assertThat(w.identity.securityNotice.first()).isEqualTo(t1)
        assertThat(w.identity.actorSeed()).isNull()

        w.tokens.clear()
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(w.identity.stanceInputMode.first()).isEqualTo(StanceInputMode.SLIDERS)
        assertThat(w.identity.securityNotice.first()).isEqualTo(t1)
    }

    /** T2 — a dead lock deletes the sealed set, and the two marks were never in it. */
    @Test
    fun `a_dead_lock_keeps_the_input_mode_and_the_security_notice`() = runTest {
        val w = world()
        w.withMarks()
        val id = w.custody.lockId(A)!!
        w.engine.lock(A)
        w.server.rows.remove(id)

        assertThat(w.signInAgain(A, forget = true).lockLost).isTrue()

        assertThat(w.identity.stanceInputMode.first()).isEqualTo(StanceInputMode.SLIDERS)
        assertThat(w.identity.securityNotice.first()).isEqualTo(t1)
        assertThat(w.encrypted.names("locked:$A:")).isEmpty()
    }

    /** T3 — over an older build's set, a value written while locked is the newer one and survives the unlock. */
    @Test
    fun `a_value_written_while_locked_survives_the_unlock`() = runTest {
        val w = world()
        w.oldFormatSet()

        w.identity.keepSecurityNotice(A, t2)
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()

        assertThat(w.identity.securityNotice.first()).isEqualTo(t2)
        assertThat(w.encrypted.names("locked:$A:")).isEmpty()
    }

    /** T4 — a set an older build sealed the marks into opens without loss. */
    @Test
    fun `an_old_format_set_with_the_marks_sealed_unlocks_without_loss`() = runTest {
        val w = world()
        val seed = w.oldFormatSet()
        assertThat(w.encrypted.names("acct:$A:")).containsNoneOf(mode, notice)
        assertThat(w.encrypted.names("locked:$A:")).containsAtLeast("locked:$A:$mode", "locked:$A:$notice")

        assertThat(w.signInAgain(A, forget = true).ready).isTrue()

        assertThat(w.identity.stanceInputMode.first()).isEqualTo(StanceInputMode.SLIDERS)
        assertThat(w.identity.securityNotice.first()).isEqualTo(t1)
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
        assertThat(w.identity.pendingBackupBlob()).isEqualTo(byteArrayOf(9))
        assertThat(w.identity.handshakeIds()).containsExactly("w1")
        assertThat(w.drafts.draft()?.body).isEqualTo("half a thought")
        assertThat(w.encrypted.names("locked:$A:")).isEmpty()
    }

    /**
     * A set as the old code left it, built without old code: the new lock,
     * then the two marks sealed under the same secret and binding the old
     * lock would have used, their plaintext removed. The secret is test-only
     * and never printed.
     */
    private suspend fun LockCustodyWorld.oldFormatSet(): ByteArray {
        val seed = forgetAccount(A)
        identity.setStanceInputMode(StanceInputMode.SLIDERS)
        identity.keepSecurityNotice(A, t1)
        val secret = custody.heldLock(A)!!.secret
        engine.lock(A)
        for (name in listOf(mode, notice)) {
            val plain = encrypted.get(name)!!
            encrypted.put(
                "locked:$A:$name",
                sealDeviceLockRecord(secret, DeviceLockBinding(UUID.fromString(A), "identity", name), plain),
            )
            encrypted.remove(name)
        }
        return seed
    }
}
