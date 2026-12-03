// The device lock end to end on Android (sign-out-custody slice L2): the
// domain engine ([DeviceLock], [EndLocalSession]) over the REAL stores on a
// JVM Preferences DataStore with a fake cipher, against an in-memory server
// that plays issue / release / discard as `crates/api` does.
//
// The two ruled branches of seam 179 item 3 are pinned by name:
// - PR-61: `a_remote_end_without_a_held_lock_keeps_everything_and_never_destroys_it`
//   (the residual) and `a_forget_on_sign_in_is_not_ready_until_a_lock_is_held`;
// - PR-62: `a_dead_lock_completes_the_sign_in_deletes_the_ciphertext_and_reports_it_once`,
//   and its limit (facts-key A1): `a_keystore_fault_at_unlock_deletes_nothing_and_a_later_unlock_opens`.

package com.cogra.network.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.cogra.crypto.ActorKey
import com.cogra.crypto.Family
import com.cogra.crypto.NodeId
import com.cogra.crypto.Proposal
import com.cogra.crypto.StructuralBody
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.compose.ComposeDraft
import com.cogra.domain.compose.DraftBodyKind
import com.cogra.domain.history.SeenWatermark
import com.cogra.domain.history.StoredSeenRecord
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.identity.LocalSessionEnd
import com.cogra.domain.identity.SignInLeg
import com.cogra.domain.repo.DeviceLockRepository
import com.cogra.domain.repo.IssuedLock
import com.cogra.domain.stance.KeptFamily
import com.cogra.domain.stance.StanceKind
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.store.HeldLock
import com.cogra.domain.store.LockOpening
import com.cogra.domain.store.StoredLockId
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException
import java.security.GeneralSecurityException
import java.time.Instant
import java.util.Base64

private const val A = "11111111-1111-4111-8111-111111111111"
private const val B = "22222222-2222-4222-8222-222222222222"
private const val PASSWORD = "correct horse battery"

/**
 * Invertible and visibly not a no-op, as `StoresTest`'s — and failing as
 * Tink's `Aead.decrypt` does (GeneralSecurityException) for bytes it did not
 * seal, and for everything while [failing] (a Keystore fault).
 */
private class MarkingCipher : StoreCipher {
    var failing = false

    override fun seal(plaintext: ByteArray): ByteArray =
        byteArrayOf(0x5A) + plaintext.map { (it.toInt() xor 0x55).toByte() }.toByteArray()

    override fun open(sealed: ByteArray): ByteArray {
        if (failing) throw GeneralSecurityException("keystore unavailable")
        if (sealed[0] != 0x5A.toByte()) throw GeneralSecurityException("not sealed by this cipher")
        return sealed.drop(1).map { (it.toInt() xor 0x55).toByte() }.toByteArray()
    }
}

/** Counts the transactions a store commits — `edit` is `updateData`. */
private class EditCounter(private val inner: DataStore<Preferences>) : DataStore<Preferences> {
    var edits = 0

    override val data: Flow<Preferences> get() = inner.data

    override suspend fun updateData(transform: suspend (t: Preferences) -> Preferences): Preferences {
        edits++
        return inner.updateData(transform)
    }
}

/**
 * One call that waits where a real one can: armed by [holdNext], the next
 * call says [reached] and goes on only at [release] — so a test runs another
 * writer exactly inside that window, the same way on every run.
 */
private class HeldBack {
    private var armed = false
    private val answer = CompletableDeferred<Unit>()
    val reached = CompletableDeferred<Unit>()

    fun holdNext() {
        armed = true
    }

    fun release() {
        answer.complete(Unit)
    }

    suspend fun pass() {
        if (!armed) return
        armed = false
        reached.complete(Unit)
        answer.await()
    }
}

/** The server with an issue or a release answer that can be held back (a slow network). */
private class HeldBackIssue(private val inner: FakeDeviceLockRepository) : DeviceLockRepository by inner {
    val hold = HeldBack()
    val releaseHold = HeldBack()

    override suspend fun issue(accessToken: String?): Outcome<IssuedLock> {
        hold.pass()
        return inner.issue(accessToken)
    }

    override suspend fun release(lock: String, password: String, accessToken: String?): Outcome<ByteArray> {
        releaseHold.pass()
        return inner.release(lock, password, accessToken)
    }
}

/**
 * A store whose next transaction can be held back before it reads anything,
 * and whose disk can fail (`updateData` throws IOException, as DataStore
 * documents for a read or write fault).
 */
private class HeldBackEdit(private val inner: DataStore<Preferences>) : DataStore<Preferences> {
    val hold = HeldBack()
    var diskFails = false

    override val data: Flow<Preferences> get() = inner.data

    override suspend fun updateData(transform: suspend (t: Preferences) -> Preferences): Preferences {
        hold.pass()
        if (diskFails) throw IOException("disk read failed")
        return inner.updateData(transform)
    }
}

class LockCustodyStoreTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    @After
    fun tearDown() {
        scope.cancel()
    }

    private inner class World {
        val counter = EditCounter(
            PreferenceDataStoreFactory.create(scope = scope) { File(tmp.newFolder(), "test.preferences_pb") },
        )
        val edits = HeldBackEdit(counter)
        val cipher = MarkingCipher()
        val encrypted = EncryptedStore(edits, cipher)
        val tokens = TokenStoreImpl(encrypted)
        val identity = IdentityStoreImpl(encrypted, tokens)
        val custody = LockCustodyStoreImpl(encrypted)
        val drafts = ComposeDraftStoreImpl(encrypted, tokens)
        val seals = SealedDraftStoreImpl(encrypted, tokens)
        val server = FakeDeviceLockRepository().apply {
            passwords[A] = PASSWORD
            passwords[B] = PASSWORD
        }
        val issues = HeldBackIssue(server)
        val engine = DeviceLock(custody, tokens, issues)
        val endLocal = EndLocalSession(custody, tokens)

        suspend fun signIn(account: String) {
            tokens.save(AuthTokens("token-$account", "r-$account", account))
            server.sessionAccount = account
        }

        /** The sign-in's leg, then the pair stored when it is ready — LogIn's order. */
        suspend fun signInAgain(account: String, forget: Boolean, password: String = PASSWORD): SignInLeg {
            val leg = engine.signIn(account, password, "token-$account", forget)
            if (leg.ready) signIn(account)
            return leg
        }
    }

    private fun proposalOf(actor: ActorKey) = Proposal(
        body = StructuralBody(
            author = actor.address(),
            seq = 1u,
            family = Family.OPINION,
            middle = null,
            target = NodeId.parse("prof:bob"),
            pD = 0.5,
            pI = 0.1,
            settlementRef = null,
            license = null,
            assertedParents = emptyList(),
        ),
        payload = ByteArray(0),
        deps = emptyList(),
    )

    /**
     * A signed-in "don't remember" account with its whole custody set: a key
     * (backed or not), a pending blob, a handshake, a flag, a sealed copy and
     * a working draft — and, unless told otherwise, a held lock.
     */
    private suspend fun World.forgetAccount(
        account: String,
        backed: Boolean = false,
        holdLock: Boolean = true,
    ): ByteArray {
        signIn(account)
        val actor = ActorKey.generate()
        identity.saveActorSeed(actor.seed())
        identity.setKeyBacked(backed)
        identity.savePendingBackupBlob(byteArrayOf(9))
        identity.saveHandshake("w1", actor.preSign(proposalOf(actor)))
        identity.markStancePadTaught()
        identity.setForgetOnSignOut(true)
        seals.seal(ComposeDraft(bodyKind = DraftBodyKind.Words, body = "sealed post"), "node-1", listOf("write-1"))
        drafts.save(ComposeDraft(bodyKind = DraftBodyKind.Words, body = "half a thought"))
        if (holdLock) assertThat(engine.ensureHeld(account)).isTrue()
        return actor.seed()
    }

    /** Every plaintext name of the account's custody set, as the store holds them. */
    private suspend fun World.plaintextCustody(account: String): Set<String> =
        encrypted.names("acct:$account:") + encrypted.names("compose_draft:$account") +
            encrypted.names("compose_sealed:$account:")

    // ------------------------------------------------------- holding (§3.4)

    @Test
    fun `forget_on_sign_in_obtains_a_device_lock`() = runTest {
        val w = World()
        assertThat(w.signInAgain(A, forget = true)).isEqualTo(SignInLeg(ready = true, lockLost = false))
        val held = w.custody.heldLock(A)
        assertThat(held).isNotNull()
        assertThat(w.server.rows.getValue(held!!.id).first).isEqualTo(A)
    }

    @Test
    fun `forget_switch_on_obtains_a_lock_and_off_discards_it`() = runTest {
        val w = World()
        w.signIn(A)
        assertThat(w.engine.ensureHeld(A)).isTrue()
        val id = w.custody.lockId(A)!!
        assertThat(w.server.rows).containsKey(id)
        w.engine.discard(A)
        assertThat(w.custody.heldLock(A)).isNull()
        assertThat(w.custody.lockId(A)).isNull()
        assertThat(w.server.rows).doesNotContainKey(id)
    }

    @Test
    fun `a_missing_lock_is_retried_on_signed_in_start`() = runTest {
        val w = World()
        w.signIn(A)
        w.server.online = false
        assertThat(w.engine.ensureHeld(A)).isFalse()
        w.server.online = true
        assertThat(w.engine.ensureHeld(A)).isTrue()
        assertThat(w.server.issues).isEqualTo(2)
        // Held now: the next start asks for nothing.
        w.engine.ensureHeld(A)
        assertThat(w.server.issues).isEqualTo(2)
    }

    // ---------------------------------------------------------- LOCK (§3.5)

    @Test
    fun `keep_them_locked_seals_until_online_reauth`() = runTest {
        val w = World()
        val seed = w.forgetAccount(A)
        assertThat(w.engine.lock(A)).isTrue()
        assertThat(w.tokens.current()).isNull()
        assertThat(w.custody.isLocked(A)).isTrue()

        assertThat(w.signInAgain(A, forget = true)).isEqualTo(SignInLeg(ready = true, lockLost = false))
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
        assertThat(w.identity.pendingBackupBlob()).isEqualTo(byteArrayOf(9))
        assertThat(w.identity.handshakeIds()).containsExactly("w1")
        assertThat(w.identity.stancePadTaught()).isTrue()
        assertThat(w.drafts.draft()?.body).isEqualTo("half a thought")
        assertThat(w.seals.sealed().map { it.draft.body }).containsExactly("sealed post")
        assertThat(w.custody.isLocked(A)).isFalse()
        // The released lock is held again — no new one was minted.
        assertThat(w.server.issues).isEqualTo(1)
        assertThat(w.custody.heldLock(A)).isNotNull()
    }

    @Test
    fun `keep_them_locked_leaves_no_usable_key_draft_or_pick`() = runTest {
        val w = World()
        val seed = w.forgetAccount(A)
        w.engine.lock(A)
        // What is left in plaintext is the lock's own bookkeeping, nothing else.
        assertThat(w.plaintextCustody(A))
            .containsExactly("acct:$A:forget_on_sign_out", "acct:$A:device_lock_id")
        // Even read as the account, nothing opens.
        w.signIn(A)
        assertThat(w.identity.actorSeed()).isNull()
        assertThat(w.identity.pendingBackupBlob()).isNull()
        assertThat(w.identity.handshakeIds()).isEmpty()
        assertThat(w.drafts.draft()).isNull()
        assertThat(w.seals.sealed()).isEmpty()
        assertThat(w.custody.heldLock(A)).isNull()
        // Each locked record is ciphertext: the seed's bytes appear in none.
        for (name in w.encrypted.names("locked:$A:")) {
            val record = w.encrypted.get(name)!!
            assertThat(record.toList().windowed(seed.size).none { it == seed.toList() }).isTrue()
        }
    }

    @Test
    fun `keep_them_locked_works_offline_when_a_lock_is_held`() = runTest {
        val w = World()
        w.forgetAccount(A)
        w.server.online = false
        val calls = Triple(w.server.issues, w.server.releases, w.server.discards)
        assertThat(w.engine.lock(A)).isTrue()
        assertThat(Triple(w.server.issues, w.server.releases, w.server.discards)).isEqualTo(calls)
        assertThat(w.custody.isLocked(A)).isTrue()
    }

    @Test
    fun `purge_and_lock_are_one_datastore_edit`() = runTest {
        val w = World()
        w.forgetAccount(A)
        w.counter.edits = 0
        assertThat(w.custody.lock(A)).isTrue()
        // Every name of the slot, the draft and the sealed copy, locked in one
        // transaction: a process death leaves the account before or after.
        assertThat(w.counter.edits).isEqualTo(1)
        // The unlock is one edit too.
        val secret = w.server.rows.getValue(w.custody.lockId(A)!!).second
        w.counter.edits = 0
        assertThat(w.custody.unlock(A, secret)).isEqualTo(LockOpening.OPENED)
        assertThat(w.counter.edits).isEqualTo(1)
    }

    @Test
    fun `the_draft_is_in_the_custody_set`() = runTest {
        val w = World()
        w.forgetAccount(A)
        w.engine.lock(A)
        val locked = w.encrypted.names("locked:$A:")
        assertThat(locked).contains("locked:$A:compose_draft:$A")
        assertThat(locked).contains("locked:$A:compose_sealed:$A:write-1")
        assertThat(w.encrypted.get("compose_draft:$A")).isNull()
    }

    @Test
    fun `a second lock racing the first never overwrites the locked set`() = runTest {
        val w = World()
        w.forgetAccount(A)
        w.engine.lock(A)
        val first = w.encrypted.names("locked:$A:")
        assertThat(w.custody.lock(A)).isFalse()
        assertThat(w.encrypted.names("locked:$A:")).isEqualTo(first)
    }

    @Test
    fun `an_interrupted_lock_completes_on_next_start`() = runTest {
        val w = World()
        w.forgetAccount(A)
        // A process death right after step 2: pending marked, tokens gone.
        w.custody.setLockPending(A, true)
        w.tokens.clear()
        assertThat(w.custody.isLocked(A)).isFalse()
        w.engine.recover()
        assertThat(w.custody.isLocked(A)).isTrue()
        assertThat(w.custody.isLockPending(A)).isFalse()
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(w.drafts.draft()?.body).isEqualTo("half a thought")
    }

    @Test
    fun `a_locked_slot_with_a_leftover_plaintext_draft_deletes_it_on_start`() = runTest {
        val w = World()
        w.forgetAccount(A)
        w.engine.lock(A)
        // A draft write that landed after the lock (a save begun before it).
        w.encrypted.put("compose_draft:$A", "{\"bodyKind\":\"Words\",\"body\":\"late\"}".encodeToByteArray())
        w.engine.recover()
        assertThat(w.encrypted.get("compose_draft:$A")).isNull()
        // The locked set is untouched and unlocks to the draft it locked.
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(w.drafts.draft()?.body).isEqualTo("half a thought")
    }

    @Test
    fun `a locked record never opens in another account's slot`() = runTest {
        val w = World()
        w.forgetAccount(A)
        val secret = w.server.rows.getValue(w.custody.lockId(A)!!).second
        w.engine.lock(A)
        // Move A's locked records under B's prefix, as an attacker with the
        // app's storage could: the binding names A, so B's unlock refuses.
        w.encrypted.edit {
            for (name in names("locked:$A:")) {
                put(name.replace("locked:$A:", "locked:$B:"), get(name)!!)
            }
        }
        assertThat(w.custody.unlock(B, secret)).isEqualTo(LockOpening.WILL_NOT_OPEN)
        assertThat(w.encrypted.names("locked:$B:")).isNotEmpty()
    }

    // ---------------------------------------------------- remote path (§3.6)

    @Test
    fun `remote_session_end_never_purges_and_never_asks`() = runTest {
        val w = World()
        val seed = w.forgetAccount(A)
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.LOCKED)
        assertThat(w.tokens.current()).isNull()
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
    }

    @Test
    fun `remote_end_locks_an_unbacked_key_draft_and_kept_picks`() = runTest {
        val w = World()
        w.forgetAccount(A)
        w.endLocal.end()
        val locked = w.encrypted.names("locked:$A:")
        assertThat(locked).contains("locked:$A:acct:$A:actor_seed")
        assertThat(locked).contains("locked:$A:compose_draft:$A")
        assertThat(locked).contains("locked:$A:compose_sealed:$A:write-1")
    }

    @Test
    fun `remote_end_locks_a_backed_key_with_the_draft_and_never_purges_it`() = runTest {
        // jakob 2026-12-03: a session ended elsewhere never erases a key,
        // backed or not — the phone holds its bytes, so it is locked.
        val w = World()
        val seed = w.forgetAccount(A, backed = true)
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.LOCKED)
        val locked = w.encrypted.names("locked:$A:")
        assertThat(locked).contains("locked:$A:acct:$A:actor_seed")
        assertThat(locked).contains("locked:$A:acct:$A:pending_backup_blob")
        assertThat(locked.any { it.contains(":handshake:") }).isTrue()
        assertThat(locked).contains("locked:$A:compose_draft:$A")
        assertThat(w.encrypted.get("acct:$A:actor_seed")).isNull()
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
        assertThat(w.drafts.draft()?.body).isEqualTo("half a thought")
    }

    /**
     * Every remote end (one code, `REFRESH_TOKEN_INVALID`) × {backed, not} ×
     * {lock held, none}: what the slot holds after it, whether anything can
     * sign meanwhile, and what the same account's next sign-in finds.
     */
    @Test
    fun `remote_end_matrix_never_erases_and_the_next_sign_in_signs_with_the_same_key`() = runTest {
        for (backed in listOf(false, true)) {
            for (held in listOf(true, false)) {
                val w = World()
                val seed = w.forgetAccount(A, backed = backed, holdLock = held)
                val expected = if (held) LocalSessionEnd.LOCKED else LocalSessionEnd.REFUSED
                val case = assertWithMessage("backed=$backed held=$held")
                case.that(w.endLocal.end()).isEqualTo(expected)
                // Meanwhile nothing signs: no session names the account.
                case.that(w.tokens.current()).isNull()
                case.that(w.identity.actorSeed()).isNull()
                // In the slot: sealed under the lock, or kept in plaintext — never gone.
                val inSlot = if (held) {
                    "locked:$A:acct:$A:actor_seed" in w.encrypted.names("locked:$A:")
                } else {
                    w.encrypted.get("acct:$A:actor_seed").contentEquals(seed)
                }
                case.that(inSlot).isTrue()
                // The same account signs in again: the key is back and signs.
                case.that(w.signInAgain(A, forget = true)).isEqualTo(SignInLeg(ready = true, lockLost = false))
                val back = w.identity.actorSeed()
                case.that(back).isEqualTo(seed)
                case.that(ActorKey.fromSeed(back!!).address()).isEqualTo(ActorKey.fromSeed(seed).address())
                case.that(w.identity.handshakeIds()).containsExactly("w1")
            }
        }
    }

    @Test
    fun `the_persons_own_sign_out_still_erases_a_backed_key`() = runTest {
        // The explicit sign-out's store edit, unchanged: the whole set goes.
        val w = World()
        w.forgetAccount(A, backed = true)
        w.identity.purgeCustodySet()
        assertThat(w.encrypted.get("acct:$A:actor_seed")).isNull()
        assertThat(w.encrypted.names("locked:")).isEmpty()
    }

    @Test
    fun `remote_end_with_unknown_backup_state_locks`() = runTest {
        // A slot without the `backed` flag (an older install) locks the same.
        val w = World()
        w.forgetAccount(A)
        w.encrypted.remove("acct:$A:key_backed")
        w.endLocal.end()
        assertThat(w.encrypted.names("locked:$A:")).contains("locked:$A:acct:$A:actor_seed")
    }

    @Test
    fun `remote_end_of_a_remembered_account_changes_nothing`() = runTest {
        val w = World()
        w.signIn(A)
        val seed = ActorKey.generate().seed()
        w.identity.saveActorSeed(seed)
        w.drafts.save(ComposeDraft(bodyKind = DraftBodyKind.Words, body = "kept"))
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.KEPT)
        assertThat(w.tokens.current()).isNull()
        assertThat(w.encrypted.names("locked:")).isEmpty()
        w.signIn(A)
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
        assertThat(w.drafts.draft()?.body).isEqualTo("kept")
    }

    @Test
    fun `a_remote_end_without_a_held_lock_keeps_everything_and_never_destroys_it`() = runTest {
        // PR-61's residual: the issue never landed and the session died first.
        val w = World()
        val seed = w.forgetAccount(A, holdLock = false)
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.REFUSED)
        // Refused: signed out, no custody read resolves to the account…
        assertThat(w.identity.actorSeed()).isNull()
        assertThat(w.drafts.draft()).isNull()
        // …and nothing destroyed: it waits for this account's next sign-in.
        assertThat(w.encrypted.names("locked:")).isEmpty()
        assertThat(w.encrypted.get("acct:$A:actor_seed")).isEqualTo(seed)
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(w.drafts.draft()?.body).isEqualTo("half a thought")
    }

    @Test
    fun `a remote end without a lock keeps a backed key and the draft`() = runTest {
        val w = World()
        val seed = w.forgetAccount(A, backed = true, holdLock = false)
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.REFUSED)
        assertThat(w.encrypted.get("acct:$A:actor_seed")).isEqualTo(seed)
        assertThat(w.encrypted.get("acct:$A:pending_backup_blob")).isEqualTo(byteArrayOf(9))
        assertThat(w.encrypted.get("compose_draft:$A")).isNotNull()
    }

    @Test
    fun `a_forget_on_remote_end_clears_that_accounts_seen_record_and_never_locks_it`() = runTest {
        // PR-69 beside the lock: the seen record is a cache of the server's
        // view log, so a forget-on end drops it — this account's alone — and
        // the lock set never carries it.
        val w = World()
        val seen = SeenRecordStoreImpl(w.encrypted)
        val record = StoredSeenRecord(setOf("n1"), SeenWatermark("w1", Instant.parse("2026-10-13T08:00:00Z")))
        seen.save(B, record)
        w.forgetAccount(A)
        seen.save(A, record)
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.LOCKED)
        assertThat(seen.load(A)).isNull()
        assertThat(w.encrypted.names("locked:$A:").none { it.contains("seen_record") }).isTrue()
        assertThat(seen.load(B)).isEqualTo(record)
    }

    @Test
    fun `the residual remote end clears the seen record too, and a remembered end keeps it`() = runTest {
        val w = World()
        val seen = SeenRecordStoreImpl(w.encrypted)
        val record = StoredSeenRecord(setOf("n1"), null)
        w.forgetAccount(A, holdLock = false)
        seen.save(A, record)
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.REFUSED)
        assertThat(seen.load(A)).isNull()

        w.signIn(B)
        seen.save(B, record)
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.KEPT)
        assertThat(seen.load(B)).isEqualTo(record)
    }

    // -------------------------------------------------------- UNLOCK (§3.5)

    @Test
    fun `sign_in_with_current_credentials_unlocks_before_the_shell_renders`() = runTest {
        val w = World()
        w.forgetAccount(A)
        w.engine.lock(A)
        // The leg runs with no stored session — the pair is not stored yet.
        val leg = w.engine.signIn(A, PASSWORD, "token-$A", true)
        assertThat(w.tokens.current()).isNull()
        assertThat(leg.ready).isTrue()
        assertThat(w.custody.isLocked(A)).isFalse()
        assertThat(w.encrypted.get("acct:$A:actor_seed")).isNotNull()
    }

    @Test
    fun `an old password never unlocks after a reset`() = runTest {
        val w = World()
        w.forgetAccount(A)
        w.engine.lock(A)
        w.server.passwords[A] = "the new one"
        assertThat(w.signInAgain(A, forget = true).ready).isFalse()
        assertThat(w.custody.isLocked(A)).isTrue()
        assertThat(w.signInAgain(A, forget = true, password = "the new one").ready).isTrue()
    }

    @Test
    fun `sign_in_unlock_without_an_answer_reads_didnt_send_and_retries_without_a_second_login`() = runTest {
        // The engine half: no answer keeps everything locked, and the leg
        // runs again on the same session (the form's half is LogInTest's).
        val w = World()
        w.forgetAccount(A)
        w.engine.lock(A)
        w.server.online = false
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true)).isEqualTo(SignInLeg(ready = false, lockLost = false))
        assertThat(w.custody.isLocked(A)).isTrue()
        w.server.online = true
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true).ready).isTrue()
    }

    @Test
    fun `sign_in_with_the_box_unchecked_unlocks_and_discards_the_lock`() = runTest {
        val w = World()
        w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        w.engine.lock(A)
        assertThat(w.signInAgain(A, forget = false).ready).isTrue()
        assertThat(w.custody.isLocked(A)).isFalse()
        assertThat(w.custody.heldLock(A)).isNull()
        assertThat(w.custody.lockId(A)).isNull()
        assertThat(w.server.rows).doesNotContainKey(id)
        assertThat(w.drafts.draft()?.body).isEqualTo("half a thought")
    }

    @Test
    fun `another_accounts_sign_in_never_touches_a_locked_slot`() = runTest {
        val w = World()
        w.forgetAccount(A)
        w.engine.lock(A)
        val lockedA = w.encrypted.names("locked:$A:")
        assertThat(w.signInAgain(B, forget = true).ready).isTrue()
        w.drafts.save(ComposeDraft(bodyKind = DraftBodyKind.Words, body = "B's draft"))
        w.engine.recover()
        assertThat(w.encrypted.names("locked:$A:")).isEqualTo(lockedA)
        assertThat(w.drafts.draft()?.body).isEqualTo("B's draft")
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(w.drafts.draft()?.body).isEqualTo("half a thought")
    }

    @Test
    fun `a_forget_on_sign_in_is_not_ready_until_a_lock_is_held`() = runTest {
        // PR-61: the issue gets no answer, so the sign-in does not complete.
        val w = World()
        w.server.online = false
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true)).isEqualTo(SignInLeg(ready = false, lockLost = false))
        assertThat(w.custody.heldLock(A)).isNull()
        w.server.online = true
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true).ready).isTrue()
        assertThat(w.custody.heldLock(A)).isNotNull()
    }

    @Test
    fun `a_dead_lock_completes_the_sign_in_deletes_the_ciphertext_and_reports_it_once`() = runTest {
        // PR-62: the server can no longer open the lock (its row is gone).
        val w = World()
        w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        w.engine.lock(A)
        w.server.rows.remove(id)
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true)).isEqualTo(SignInLeg(ready = true, lockLost = true))
        assertThat(w.encrypted.names("locked:$A:")).isEmpty()
        // A fresh lock is held for the forget-on account going forward.
        assertThat(w.custody.heldLock(A)?.id).isNotEqualTo(id)
        // Once: the set is gone, so a later sign-in has nothing to report.
        assertThat(w.engine.signIn(A, PASSWORD, "token-$A", true)).isEqualTo(SignInLeg(ready = true, lockLost = false))
    }

    @Test
    fun `a_set_that_refuses_the_servers_own_secret_is_dead_deleted_and_reported_once`() = runTest {
        // The proof the store can give: every record read whole, and the
        // released secret is not the one it was locked under (GCM tag refuses).
        val w = World()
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
        val w = World()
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
        val w = World()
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
        val w = World()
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
        val w = World()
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
        val w = World()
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
        val w = World()
        w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        w.engine.lock(A)
        w.engine.discard(A)
        assertThat(w.server.rows).containsKey(id)
        assertThat(w.custody.lockId(A)).isEqualTo(id)
        assertThat(w.engine.ensureHeld(A)).isFalse()
    }

    // ------------------------------------------- the kept picks (PadKeyAbsent.md:41)

    @Test
    fun `the_kept_picks_are_locked_with_the_draft_and_put_back_by_the_unlock`() = runTest {
        val w = World()
        w.forgetAccount(A, backed = true)
        val kept = KeptPickStoreImpl(w.encrypted, w.tokens)
        kept.keep(StanceTarget.Node("post-1"), StancePair(0.3, 0.2), KeptFamily.OPINION, StanceKind.POST)
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.LOCKED)
        // Sealed and unusable until the account signs in again, never destroyed.
        assertThat(w.encrypted.names("kept_picks:$A")).isEmpty()
        assertThat(w.encrypted.names("locked:$A:")).contains("locked:$A:kept_picks:$A")
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(kept.list().single().pick).isEqualTo(StancePair(0.3, 0.2))
    }

    // ------------------------------------- the carried expectation (PR-88)

    @Test
    fun `a_carried_expectation_is_locked_with_the_draft_and_put_back_by_the_unlock`() = runTest {
        val w = World()
        w.forgetAccount(A)
        w.identity.saveCarriedExpectation("c1", byteArrayOf(7, 7, 7))
        assertThat(w.engine.lock(A)).isTrue()
        assertThat(w.encrypted.names("acct:$A:carried:")).isEmpty()
        assertThat(w.encrypted.names("locked:$A:")).contains("locked:$A:acct:$A:carried:c1")
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(w.identity.carriedExpectation("c1")).isEqualTo(byteArrayOf(7, 7, 7))
    }

    @Test
    fun `a_backed_remote_end_locks_the_key_and_the_carried_expectation_with_the_draft`() = runTest {
        val w = World()
        val seed = w.forgetAccount(A, backed = true)
        w.identity.saveCarriedExpectation("c1", byteArrayOf(7, 7, 7))
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.LOCKED)
        assertThat(w.encrypted.names("locked:$A:")).contains("locked:$A:acct:$A:carried:c1")
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
        assertThat(w.identity.carriedExpectation("c1")).isEqualTo(byteArrayOf(7, 7, 7))
    }

    // -------------------------------- concurrent writers (one process, many coroutines)
    //
    // THE INVARIANT: the stored lock id, the server's row and the locked set
    // belong together — nothing replaces or drops the id while a set locked
    // under it is stored.

    @Test
    fun `a late issue never re-keys a slot that was locked while it waited`() = runTest {
        val w = World()
        val seed = w.forgetAccount(A, holdLock = false)
        // The start's retry asks for a lock; its answer is slow.
        w.issues.hold.holdNext()
        val keeper = launch { w.engine.retryHoldOnStart() }
        w.issues.hold.reached.await()
        // Meanwhile the Settings switch obtains one, and the session ends elsewhere.
        w.engine.followForgetSwitch(true)
        val lockedUnder = w.custody.lockId(A)!!
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.LOCKED)
        w.issues.hold.release()
        keeper.join()

        assertThat(w.custody.lockId(A)).isEqualTo(lockedUnder)
        assertThat(w.custody.heldLock(A)).isNull()
        // The late lock is discarded; the one the set needs is kept.
        assertThat(w.server.rows.keys).containsExactly(lockedUnder)
        assertThat(w.signInAgain(A, forget = true)).isEqualTo(SignInLeg(ready = true, lockLost = false))
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
    }

    @Test
    fun `a switch-off discard never drops the id of a set locked before its drop landed`() = runTest {
        val w = World()
        val seed = w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        // The switch's discard has made its checks; its edit waits in the queue.
        w.edits.hold.holdNext()
        val switchOff = launch { w.engine.followForgetSwitch(false) }
        w.edits.hold.reached.await()
        // A session end that read the opt-in before the switch flipped it locks first.
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.LOCKED)
        w.edits.hold.release()
        switchOff.join()

        assertThat(w.custody.lockId(A)).isEqualTo(id)
        assertThat(w.server.rows).containsKey(id)
        assertThat(w.signInAgain(A, forget = true)).isEqualTo(SignInLeg(ready = true, lockLost = false))
        assertThat(w.identity.actorSeed()).isEqualTo(seed)
    }

    @Test
    fun `two holds at once keep one lock and discard the other`() = runTest {
        val w = World()
        w.forgetAccount(A, holdLock = false)
        w.issues.hold.holdNext()
        val keeper = launch { w.engine.retryHoldOnStart() }
        w.issues.hold.reached.await()
        w.engine.followForgetSwitch(true)
        w.issues.hold.release()
        keeper.join()

        val held = w.custody.heldLock(A)!!
        assertThat(w.server.rows.keys).containsExactly(held.id)
    }

    @Test
    fun `the store never re-keys a locked slot`() = runTest {
        val w = World()
        w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        w.engine.lock(A)
        w.custody.holdLock(A, HeldLock("lock-late", ByteArray(32)))
        assertThat(w.custody.lockId(A)).isEqualTo(id)
        assertThat(w.custody.heldLock(A)).isNull()
    }

    @Test
    fun `the store never drops a locked slot's id`() = runTest {
        val w = World()
        w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        w.engine.lock(A)
        w.custody.dropLock(A)
        assertThat(w.custody.lockId(A)).isEqualTo(id)
    }

    @Test
    fun `the store keeps the lock a slot already holds`() = runTest {
        val w = World()
        w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        w.custody.holdLock(A, HeldLock("lock-late", ByteArray(32)))
        assertThat(w.custody.heldLock(A)?.id).isEqualTo(id)
    }

    @Test
    fun `a refused or kept-over hold names the id to discard, never the one the set needs`() = runTest {
        val w = World()
        w.forgetAccount(A)
        val id = w.custody.lockId(A)!!
        // A slot already holding a lock answers the offered id as unused — the
        // sign-in's re-hold discards its released lock this way.
        val kept = w.custody.holdLock(A, HeldLock("lock-late", ByteArray(32)))
        assertThat(kept.held).isTrue()
        assertThat(kept.unused).isEqualTo("lock-late")
        w.engine.lock(A)
        // Locked: a different id is unused; the set's own id is never named.
        assertThat(w.custody.holdLock(A, HeldLock("lock-late", ByteArray(32))).unused).isEqualTo("lock-late")
        val own = w.custody.holdLock(A, HeldLock(id, ByteArray(32)))
        assertThat(own.held).isFalse()
        assertThat(own.unused).isNull()
        assertThat(w.custody.lockId(A)).isEqualTo(id)
    }
}
