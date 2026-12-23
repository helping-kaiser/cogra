package com.cogra.domain.store

/** The device lock as the device holds it while the account is signed in (auth.md "Device lock"). */
class HeldLock(val id: String, val secret: ByteArray)

/**
 * What [LockCustodyStore.holdLock] did: [held] — the slot holds a lock now,
 * the offered one or the one it already held; [unused] — a lock id the slot
 * no longer names (the offered one it refused, or one it replaced), whose
 * server half the caller discards.
 */
class LockHold(val held: Boolean, val unused: String?)

/**
 * What [LockCustodyStore.unlock] found. Only [WILL_NOT_OPEN] is proof that a
 * locked set is dead: the store gave back every record and one of them
 * refused the server's own secret. A store that could not give its records
 * back proves nothing about the lock, so [UNREADABLE] keeps the set for the
 * next attempt.
 */
enum class LockOpening {
    /** Every locked record opened and is back in place (or nothing was locked). */
    OPENED,

    /** A record the store read whole will not open under this secret; nothing changed. */
    WILL_NOT_OPEN,

    /** The store could not read the set (its own cipher or the disk failed); nothing changed. */
    UNREADABLE,
}

/** The lock's id as the store reads it: an unreadable id is not an absent one. */
sealed interface StoredLockId {
    data class Present(val id: String) : StoredLockId

    data object Absent : StoredLockId

    data object Unreadable : StoredLockId
}

/**
 * The device lock's custody operations (sign-out-custody slice L2).
 *
 * A "don't remember" account keeps nothing usable on the device once its
 * session ends. When it ends from elsewhere, nothing is erased, backed or
 * not (jakob 2026-12-03): the account's custody set — its whole identity
 * slot with the key, its draft and the draft's sealed copies — is LOCKED,
 * encrypted under a secret the server holds and releases only behind the
 * account's current password (seam 035 conditions 1-3). Erasing is the
 * person's own act, never a lock: the sign-out ([IdentityStore.purgeCustodySet])
 * and the applicant's immediate deletion ([purgeIfForgets]).
 *
 * EVERY CALL NAMES ITS ACCOUNT. A lock runs while the session is ending,
 * after the tokens were cleared, and an unlock runs before the fresh session
 * is stored (sign-out-custody §3.5, "never through activeAccountId()") — the
 * one place the account-implicit [IdentityStore] shape cannot serve.
 *
 * Every change below is ONE atomic edit of the underlying store, so a process
 * death leaves a slot either before or after it, never between.
 *
 * One function per such edit: the protocols compose them, and folding two
 * into one would hide a step the packet names (TooManyFunctions, by design).
 */
@Suppress("TooManyFunctions")
interface LockCustodyStore {
    /** The account's "don't remember" flag, by name. */
    suspend fun forgetOnSignOut(account: String): Boolean

    /** The held lock (id + secret), or null — none issued, or locked (the secret goes at lock). */
    suspend fun heldLock(account: String): HeldLock?

    /**
     * Holds [lock], decided inside the edit: refused while the slot is
     * locked, and a lock the slot already holds is kept over the offered one.
     */
    suspend fun holdLock(account: String, lock: HeldLock): LockHold

    /** The lock's id — while signed in and while locked alike. */
    suspend fun lockId(account: String): String?

    /** The same id, keeping "not there" apart from "could not be read" — the unlock's read. */
    suspend fun readLockId(account: String): StoredLockId

    /**
     * Forgets the lock locally, id and secret, and answers the id it dropped
     * for the caller to discard. Decided inside the edit: while the slot is
     * locked nothing changes and it answers null.
     */
    suspend fun dropLock(account: String): String?

    suspend fun setLockPending(account: String, pending: Boolean)

    suspend fun isLockPending(account: String): Boolean

    /**
     * THE LOCK (sign-out-custody §3.5 LOCK steps 3-4), one edit: every custody
     * name of the account is read, encrypted under the held secret, written
     * as a locked record, and its plaintext removed, together with the secret
     * itself. The key material is locked like the rest, whether or not a
     * backup exists: a lock never erases.
     *
     * Conditional: it locks only while the secret is held and no locked set
     * exists, and answers whether it did — so a second lock racing the first
     * never overwrites a locked set.
     */
    suspend fun lock(account: String): Boolean

    suspend fun isLocked(account: String): Boolean

    /**
     * THE UNLOCK, one edit: every locked record opened under [secret] and put
     * back, the locked records removed. All or nothing: a record that will not
     * open, or a set the store cannot read, leaves everything as it was, and
     * the answer says which of the two it was.
     */
    suspend fun unlock(account: String, secret: ByteArray): LockOpening

    /**
     * DELETES A LOCKED SET THE SERVER CAN NO LONGER OPEN — the one deletion of
     * locked material a sign-in makes (PR-62: complete the sign-in, delete the
     * dead ciphertext, say so once). The lock's id and pending mark go with it.
     * Called only on proof: the server no longer knows the lock, the slot
     * names no lock, or [unlock] answered [LockOpening.WILL_NOT_OPEN] —
     * never because the store could not be read.
     */
    suspend fun deleteDeadLockedSet(account: String)

    /**
     * THE IMMEDIATE DELETION'S REMOVAL (DeleteAccount.md:37): everything of a
     * "don't remember" [account] goes, in one edit — the set the explicit
     * sign-out purges ([IdentityStore.purgeCustodySet]) and the same set
     * locked, with the lock's id and secret, so nothing can seal a copy after
     * it. An account the device remembers keeps everything: the switch is
     * read inside the edit. Called only once the server has answered that the
     * account is deleted, which is what makes its locked set dead.
     */
    suspend fun purgeIfForgets(account: String)

    /**
     * Removes a plaintext draft (and sealed copies) that a LOCKED slot left
     * behind — a write that landed after the lock. A slot that is not locked
     * keeps its draft.
     */
    suspend fun removeLeftoverDraft(account: String)

    /**
     * Drops the account's seen record — ids and sync watermark, the one value —
     * and no other account's (PR-69). The record is NEVER part of the lock
     * set: it is a cache of the server's view log, which survives and
     * re-seeds it at the next sign-in, so a forget-on session end clears it
     * rather than locking it.
     */
    suspend fun forgetSeenRecord(account: String)

    /** Every account whose slot is locked or holds an unfinished lock. */
    suspend fun lockSlots(): Set<String>
}
