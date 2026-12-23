// The device lock's custody (sign-out-custody slice L2) over the encrypted
// store: every change is ONE `DataStore.edit`, so a process death leaves an
// account's slot before or after it, never between (custody packet F3, and
// §3.5 LOCK step 4: "ONE DataStore.edit {} over every name in the slot plus
// compose_draft:<id>").
//
// THE CUSTODY SET of an account is its whole identity slot (`acct:<id>:`),
// its draft (`compose_draft:<id>`), the draft's sealed copies and the kept picks (`kept_picks:<id>`) — the set
// the explicit sign-out's purge removes (`purgeCustodySet`). A lock writes
// each of them as a device-lock record under `locked:<id>:<name>`, bound to
// the account and the name, and removes the plaintext in the same edit. A
// handful of the slot's own names stay plaintext through a lock, because the
// lock itself needs them: the opt-in flag, the lock's id and the pending mark.
// Two more stay as they were, unsealed (SignOutConfirm.md:21): the input mode
// and the security notice ([UNSEALED_NAMES]).
// The secret goes in the lock's edit. The key is locked with the rest, backed
// or not: a lock keeps, it never erases (a session ended elsewhere, jakob
// 2026-12-03); erasing is the person's own sign-out (`purgeCustodySet`).
//
// The values here are still sealed by the store's own Tink AEAD under the
// Keystore master key; the device lock is the second layer that the app
// itself cannot open while the secret is with the server.

package com.cogra.network.store

import com.cogra.crypto.DeviceLockBinding
import com.cogra.crypto.DeviceLockException
import com.cogra.crypto.openDeviceLockRecord
import com.cogra.crypto.sealDeviceLockRecord
import com.cogra.domain.store.HeldLock
import com.cogra.domain.store.LockCustodyStore
import com.cogra.domain.store.LockHold
import com.cogra.domain.store.LockOpening
import com.cogra.domain.store.StoredLockId
import java.io.IOException
import java.security.GeneralSecurityException
import java.util.UUID
import javax.crypto.AEADBadTagException
import javax.inject.Inject
import javax.inject.Singleton

// One method per atomic custody edit the interface names, plus the name
// helpers they share: splitting the class would split the one namespace every
// edit must agree on.
@Suppress("TooManyFunctions")
@Singleton
class LockCustodyStoreImpl @Inject constructor(private val store: EncryptedStore) : LockCustodyStore {

    private fun slot(account: String) = "$ACCT_PREFIX$account:"

    private fun scoped(account: String, name: String) = slot(account) + name

    private fun lockedPrefix(account: String) = "$LOCKED_PREFIX$account:"

    private fun isControl(account: String, name: String) =
        name.removePrefix(slot(account)) in CONTROL_NAMES

    private fun isKeptUnsealed(account: String, name: String) =
        name.startsWith(slot(account)) && name.removePrefix(slot(account)) in UNSEALED_NAMES

    /**
     * The account's custody names as one transaction sees them — never the lock's
     * own, never a mark kept unsealed.
     */
    private fun EncryptedStore.Editor.custodyNames(account: String): List<String> =
        names(slot(account)).filterNot { isControl(account, it) || isKeptUnsealed(account, it) } +
            listOfNotNull(composeDraftKey(account).takeIf { it in this }) +
            listOfNotNull(keptPicksKey(account).takeIf { it in this }) +
            listOfNotNull(didntSignKey(account).takeIf { it in this }) +
            names(composeSealedPrefix(account))

    /** Draft rows lock as `draft`; everything in the identity slot as `identity`. */
    private fun bindingOf(account: String, name: String) = DeviceLockBinding(
        account = UUID.fromString(account),
        kind = if (name.startsWith(slot(account))) KIND_IDENTITY else KIND_DRAFT,
        key = name,
    )

    override suspend fun forgetOnSignOut(account: String): Boolean = store.get(scoped(account, FORGET)) != null

    override suspend fun heldLock(account: String): HeldLock? {
        val id = store.get(scoped(account, LOCK_ID))?.decodeToString() ?: return null
        val secret = store.get(scoped(account, LOCK_SECRET)) ?: return null
        return HeldLock(id, secret)
    }

    // THE INVARIANT, enforced here and in [dropLock]: the stored lock id, the
    // server's row and the locked set belong together — nothing replaces or
    // drops the id while a set locked under it is stored. A caller's own
    // checks are stale by the time its write lands (an issue's answer, or any
    // other edit, can come between), so each write decides inside its own
    // `DataStore.edit`: "an atomic read-write-modify operation", and writes
    // are serialized (developer.android.com/topic/libraries/architecture/datastore).
    override suspend fun holdLock(account: String, lock: HeldLock): LockHold {
        var hold = LockHold(held = false, unused = null)
        store.edit {
            val stored = get(scoped(account, LOCK_ID))?.decodeToString()
            hold = when {
                // The offered id is unused unless it is the one the set needs.
                names(lockedPrefix(account)).isNotEmpty() ->
                    LockHold(held = false, unused = lock.id.takeIf { it != stored })
                stored != null && stored != lock.id && scoped(account, LOCK_SECRET) in this ->
                    LockHold(held = true, unused = lock.id)
                else -> {
                    put(scoped(account, LOCK_ID), lock.id.encodeToByteArray())
                    put(scoped(account, LOCK_SECRET), lock.secret)
                    LockHold(held = true, unused = stored?.takeIf { it != lock.id })
                }
            }
        }
        return hold
    }

    override suspend fun lockId(account: String): String? = store.get(scoped(account, LOCK_ID))?.decodeToString()

    override suspend fun dropLock(account: String): String? {
        var dropped: String? = null
        store.edit {
            if (names(lockedPrefix(account)).isNotEmpty()) return@edit
            dropped = get(scoped(account, LOCK_ID))?.decodeToString()
            remove(scoped(account, LOCK_ID))
            remove(scoped(account, LOCK_SECRET))
        }
        return dropped
    }

    override suspend fun setLockPending(account: String, pending: Boolean) {
        val name = scoped(account, LOCK_PENDING)
        if (pending) store.put(name, byteArrayOf(1)) else store.remove(name)
    }

    override suspend fun isLockPending(account: String): Boolean = store.get(scoped(account, LOCK_PENDING)) != null

    override suspend fun lock(account: String): Boolean {
        var locked = false
        store.edit {
            val secret = get(scoped(account, LOCK_SECRET)) ?: return@edit
            // Never over an existing locked set: a second lock racing the
            // first would otherwise replace it with what an emptied slot reads.
            if (names(lockedPrefix(account)).isNotEmpty()) return@edit
            for (name in custodyNames(account)) {
                // A value this transaction cannot open stays where it
                // is — locked or not, it is never what a lock destroys.
                get(name)?.let { plain ->
                    val record = sealDeviceLockRecord(secret, bindingOf(account, name), plain)
                    put(lockedPrefix(account) + name, record)
                    remove(name)
                }
            }
            remove(scoped(account, LOCK_SECRET))
            locked = true
        }
        return locked
    }

    override suspend fun isLocked(account: String): Boolean = store.names(lockedPrefix(account)).isNotEmpty()

    override suspend fun readLockId(account: String): StoredLockId = try {
        when (val read = store.read(scoped(account, LOCK_ID))) {
            is StoredValue.Present -> StoredLockId.Present(read.bytes.decodeToString())
            StoredValue.Absent -> StoredLockId.Absent
            StoredValue.Unreadable -> StoredLockId.Unreadable
        }
    } catch (_: IOException) {
        // DataStore's `data` "throws IOException when an exception is
        // encountered when reading data" — a disk fault, not an absent id.
        StoredLockId.Unreadable
    }

    // A set is dead only on PROOF: the store gave back a record whole and the
    // server's own secret will not open it — AES-GCM's tag refuses
    // (`Cipher.doFinal`: AEADBadTagException "if … the received authentication
    // tag does not match"), or the container is not one this format reads.
    // Everything else is the store failing to read its own bytes: the outer
    // Tink layer (`Aead.decrypt` throws GeneralSecurityException for a
    // Keystore fault and a tamper alike, so its failure says nothing about
    // the lock), or the disk (`DataStore.edit`: "if the transform or write to
    // disk fails, the transaction is aborted and an exception is thrown").
    // That is no proof, so the set is left whole for the next attempt.
    override suspend fun unlock(account: String, secret: ByteArray): LockOpening = try {
        var opening = LockOpening.OPENED
        store.edit { opening = openLockedSet(account, secret) }
        opening
    } catch (_: IOException) {
        LockOpening.UNREADABLE
    } catch (_: GeneralSecurityException) {
        // The store's cipher failed to seal a value back: the edit aborted whole.
        LockOpening.UNREADABLE
    }

    /** The unlock's transaction: all or nothing — a set that does not open whole is left whole. */
    private fun EncryptedStore.Editor.openLockedSet(account: String, secret: ByteArray): LockOpening {
        val lockedNames = names(lockedPrefix(account))
        val opened = ArrayList<Triple<String, String, ByteArray>>(lockedNames.size)
        for (lockedName in lockedNames) {
            val name = lockedName.removePrefix(lockedPrefix(account))
            // Named by this transaction, so a null is a value the store holds
            // but its own cipher did not open — never an absent one.
            val record = get(lockedName) ?: return LockOpening.UNREADABLE
            val plain = try {
                openDeviceLockRecord(secret, record, bindingOf(account, name))
            } catch (e: DeviceLockException) {
                return openingOf(e)
            }
            opened += Triple(lockedName, name, plain)
        }
        for ((lockedName, name, plain) in opened) {
            // A mark kept unsealed that an older build sealed: a plaintext
            // value beside it was written after that lock, so it is the newer
            // one and stays; the sealed copy only fills an absence.
            if (!(isKeptUnsealed(account, name) && name in this)) put(name, plain)
            remove(lockedName)
        }
        return LockOpening.OPENED
    }

    /** A refusal of the lock's own layer: a failing tag or a foreign container is proof; anything else is not. */
    private fun openingOf(e: DeviceLockException): LockOpening {
        val cause = e.cause
        return if (cause == null || cause is AEADBadTagException) LockOpening.WILL_NOT_OPEN else LockOpening.UNREADABLE
    }

    override suspend fun deleteDeadLockedSet(account: String) {
        store.edit {
            names(lockedPrefix(account)).forEach(::remove)
            remove(scoped(account, LOCK_ID))
            remove(scoped(account, LOCK_PENDING))
        }
    }

    // ONE edit over the names `IdentityStoreImpl.purgeCustodySet` removes and
    // the locked prefix beside them. Together, because a lock racing this one
    // needs the secret this edit takes: split in two, it could seal between.
    override suspend fun purgeIfForgets(account: String) {
        store.edit {
            if (get(scoped(account, FORGET)) == null) return@edit
            names(slot(account)).forEach(::remove)
            names(lockedPrefix(account)).forEach(::remove)
            names(composeSealedPrefix(account)).forEach(::remove)
            remove(composeDraftKey(account))
            remove(keptPicksKey(account))
            remove(didntSignKey(account))
            remove(seenRecordKey(account))
        }
    }

    override suspend fun removeLeftoverDraft(account: String) {
        store.edit {
            if (names(lockedPrefix(account)).isEmpty()) return@edit
            remove(composeDraftKey(account))
            names(composeSealedPrefix(account)).forEach(::remove)
            remove(keptPicksKey(account))
        }
    }

    override suspend fun forgetSeenRecord(account: String) {
        store.remove(seenRecordKey(account))
    }

    override suspend fun lockSlots(): Set<String> {
        val locked = store.names(LOCKED_PREFIX).map { it.removePrefix(LOCKED_PREFIX).substringBefore(':') }
        val pending = store.names(ACCT_PREFIX)
            .filter { it.endsWith(":$LOCK_PENDING") }
            .map { it.removePrefix(ACCT_PREFIX).substringBefore(':') }
        return (locked + pending).toSet()
    }

    internal companion object {
        const val ACCT_PREFIX = "acct:"
        const val LOCKED_PREFIX = "locked:"
        const val KIND_IDENTITY = "identity"
        const val KIND_DRAFT = "draft"
        const val FORGET = "forget_on_sign_out"
        const val LOCK_ID = "device_lock_id"
        const val LOCK_SECRET = "device_lock_secret"
        const val LOCK_PENDING = "device_lock_pending"
        const val BACKED = "key_backed"

        /** The slot's names a lock leaves in plaintext: the lock itself needs them. */
        val CONTROL_NAMES = setOf(FORGET, LOCK_ID, LOCK_SECRET, LOCK_PENDING)

        // Named as `IdentityStoreImpl` writes them (StoreImpls.kt `SECURITY_NOTICE`, `STANCE_INPUT_MODE`).
        const val SECURITY_NOTICE = "security_notice"
        const val STANCE_INPUT_MODE = "stance_input_mode"

        /** The slot's marks a lock leaves as they were, unsealed (SignOutConfirm.md:21). */
        val UNSEALED_NAMES = setOf(SECURITY_NOTICE, STANCE_INPUT_MODE)
    }
}
