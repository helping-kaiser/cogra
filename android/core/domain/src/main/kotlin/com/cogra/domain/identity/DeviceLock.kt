// THE DEVICE LOCK ENGINE (sign-out-custody slice L2; auth.md "Device lock").
//
// The protocols, by the packet's numbering (§3.4-§3.6):
// - HOLD: a forget-on account holds a lock (id + secret, inside the
//   Keystore-wrapped store) while signed in, because neither a session ended
//   elsewhere nor an offline sign-out can fetch one when it is needed.
// - LOCK: mark the slot pending, clear the tokens (so nothing writes the
//   account's custody again), lock the custody set in ONE edit, clear the
//   pending mark.
// - END LOCAL SESSION (a session ended elsewhere, [EndLocalSession]): forget
//   off → nothing; a lock held → lock (the key with the rest, backed or not);
//   no lock held → PR-61's residual. Never asks, never erases.
// - UNLOCK (the sign-in's leg, [signIn]): release the secret with the fresh
//   session's token and the password still in hand, put everything back —
//   before the tokens are stored, so no signed-in screen reads a locked slot.
// - RECOVER (every start): finish a lock a process death interrupted, remove
//   a plaintext draft a locked slot left behind.
//
// THE TWO RULED BRANCHES (seam 179 item 3):
// - PR-61 (SC-G1): a forget-on sign-in refuses to complete until the lock is
//   held ([signIn] is not `ready`); a session ended elsewhere on a slot that
//   still holds no lock KEEPS its material — refused by the app (no custody
//   read resolves to a signed-out account), NEVER destroyed.
// - PR-62 (SC-G2): a lock the server can no longer open completes the
//   sign-in, deletes the dead ciphertext, and reports it once. Dead needs
//   proof; a store that cannot read its own set is none: the set is kept and
//   the sign-in waits for the retry, as for a release with no answer.
//
// UNDER A LEGAL HOLD (auth.md "A frozen account"): the server keeps a lock made
// before the hold shut and refuses its release with `ACCOUNT_FROZEN`. That is no
// dead lock: the set and its lock id stay as they are, no new lock is asked for,
// and the sign-in completes with the set still sealed. The first sign-in after
// the hold releases the same lock.

package com.cogra.domain.identity

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.has
import com.cogra.domain.repo.DeviceLockRepository
import com.cogra.domain.store.HeldLock
import com.cogra.domain.store.LockCustodyStore
import com.cogra.domain.store.LockOpening
import com.cogra.domain.store.StoredLockId
import com.cogra.domain.store.TokenStore
import javax.inject.Inject

/** What a session ended elsewhere did to the account's custody. */
enum class LocalSessionEnd {
    /** Not a "don't remember" account: nothing changed. */
    KEPT,

    /** The custody set is locked, the key with it. */
    LOCKED,

    /** No lock was held (PR-61's residual): everything stays, refused until the next sign-in. */
    REFUSED,
}

/**
 * The sign-in leg's answer. Not [ready] keeps the fresh session for a retry
 * without a second login; [lockLost] is PR-62's dead lock — it happens once,
 * so it must be said once, even when a later press completes the sign-in.
 */
data class SignInLeg(val ready: Boolean, val lockLost: Boolean)

/**
 * The lock procedure both ends share — the explicit answer and the session
 * ended elsewhere. Steps 1-2 mark the slot and clear the tokens BEFORE the
 * custody is read, so no write for the account can land after the read.
 */
internal suspend fun lockHeld(custody: LockCustodyStore, tokens: TokenStore, account: String) {
    custody.setLockPending(account, true)
    tokens.clear()
    custody.lock(account)
    if (custody.isLocked(account)) custody.removeLeftoverDraft(account)
    custody.setLockPending(account, false)
}

class DeviceLock @Inject constructor(
    private val custody: LockCustodyStore,
    private val tokens: TokenStore,
    private val locks: DeviceLockRepository,
) {

    /**
     * HOLD (§3.4), answering why no lock is held when none is: the reading
     * `Sign out, keep them locked` gives its reader (SignOutConfirm.md:27, :29,
     * :31). No answer is `Outcome.Failed`; the server's `RATE_LIMITED` is the
     * limit; any other refusal, a locked slot and a hold the store did not
     * take are refusals.
     */
    suspend fun hold(account: String, accessToken: String? = null): HoldAnswer {
        if (custody.heldLock(account) != null) return HoldAnswer.Held
        // A locked slot is never re-keyed: a fresh lock there would leave the
        // locked set with no id to release it by.
        if (custody.isLocked(account)) return HoldAnswer.NotHeld(HoldAnswer.Reason.REFUSED)
        val issued = when (val issue = locks.issue(accessToken)) {
            is Outcome.Success -> issue.value
            is Outcome.Failed -> return HoldAnswer.NotHeld(HoldAnswer.Reason.NO_ANSWER)
            is Outcome.Refused -> return HoldAnswer.NotHeld(
                if (issue.has(ErrorCode.RATE_LIMITED)) HoldAnswer.Reason.LIMITED else HoldAnswer.Reason.REFUSED,
            )
        }
        // The checks above are stale once the issue answers: the store decides
        // again inside its edit, and the lock it does not hold is discarded.
        val hold = custody.holdLock(account, HeldLock(issued.id, issued.secret))
        hold.unused?.let { discardServerHalf(it, accessToken) }
        return if (hold.held) HoldAnswer.Held else HoldAnswer.NotHeld(HoldAnswer.Reason.REFUSED)
    }

    /**
     * The Settings switch's half (§3.4, Settings.md:119): turned on, the
     * signed-in account obtains its lock; turned off, it discards it. Best
     * effort behind a switch that already flipped — a hold that did not land
     * is retried at the next start ([retryHoldOnStart]).
     */
    suspend fun followForgetSwitch(on: Boolean) {
        val account = tokens.current()?.accountId ?: return
        if (on) ensureHeld(account) else discard(account)
    }

    /** HOLD's fourth reconcile point: a signed-in forget-on start that holds no lock asks again. */
    suspend fun retryHoldOnStart() {
        val account = tokens.current()?.accountId ?: return
        if (custody.forgetOnSignOut(account)) ensureHeld(account)
    }

    /** Ends the opt-in: the server half discarded (best effort), the local half dropped. */
    suspend fun discard(account: String, accessToken: String? = null) {
        // NEVER while locked — decided inside the store's edit: the server half
        // is then the only way back to the locked set, and discarding it would
        // erase the key.
        val id = custody.dropLock(account) ?: return
        discardServerHalf(id, accessToken)
    }

    /**
     * LOCK (§3.5), the explicit answer's procedure — offline by construction:
     * the secret is already held. False when none is held: the tokens are
     * cleared and nothing else changes.
     */
    suspend fun lock(account: String): Boolean {
        if (custody.heldLock(account) == null) {
            tokens.clear()
            return false
        }
        lockHeld(custody, tokens, account)
        return true
    }

    /**
     * The whole sign-in leg, run with the fresh session in hand and BEFORE its
     * tokens are stored: unlock, then the opt-in's lock — re-held or obtained
     * when [forget] is ticked (PR-61: [SignInLeg.ready] only once one is
     * held), discarded when it is not.
     */
    suspend fun signIn(account: String, password: String, accessToken: String, forget: Boolean): SignInLeg {
        val unlocked = unlock(account, password, accessToken) ?: return SignInLeg(ready = false, lockLost = false)
        // Kept shut by a legal hold: nothing of the slot is touched, its lock neither re-held nor discarded.
        if (unlocked == Unlocked.SHUT) return SignInLeg(ready = true, lockLost = false)
        val lockLost = unlocked == Unlocked.DEAD
        val ready = when {
            // The released lock stays this slot's lock: held again, never re-minted.
            unlocked == Unlocked.OPENED && forget -> true
            forget -> ensureHeld(account, accessToken)
            else -> {
                discard(account, accessToken)
                true
            }
        }
        return SignInLeg(ready, lockLost)
    }

    private enum class Unlocked { NONE, OPENED, DEAD, SHUT }

    /** UNLOCK (§3.5); null when no answer settled anything — keep the session and retry. */
    private suspend fun unlock(account: String, password: String, accessToken: String): Unlocked? {
        if (!custody.isLocked(account)) return Unlocked.NONE
        val id = when (val read = custody.readLockId(account)) {
            is StoredLockId.Present -> read.id
            StoredLockId.Absent -> return dead(account)
            // A store that cannot read the id proves nothing about the lock.
            StoredLockId.Unreadable -> return null
        }
        return when (val released = locks.release(id, password, accessToken)) {
            is Outcome.Success -> opened(account, id, released.value, accessToken)
            is Outcome.Refused -> when {
                released.has(ErrorCode.ACCOUNT_FROZEN) -> Unlocked.SHUT
                released.has(ErrorCode.NOT_FOUND) -> dead(account)
                else -> null
            }
            is Outcome.Failed -> null
        }
    }

    /**
     * The released secret back into custody as this slot's held lock — only
     * when the unlock lands. A set that will not open under the server's own
     * secret can never open again; a set the store could not read is kept
     * whole, and the next press releases the secret again (a release never
     * spends the lock's row).
     */
    private suspend fun opened(account: String, id: String, secret: ByteArray, accessToken: String): Unlocked? =
        when (custody.unlock(account, secret)) {
            LockOpening.OPENED -> {
                val hold = custody.holdLock(account, HeldLock(id, secret))
                hold.unused?.let { discardServerHalf(it, accessToken) }
                Unlocked.OPENED
            }
            LockOpening.WILL_NOT_OPEN -> dead(account)
            LockOpening.UNREADABLE -> null
        }

    private suspend fun dead(account: String): Unlocked {
        custody.deleteDeadLockedSet(account)
        return Unlocked.DEAD
    }

    /** RECOVER: interrupted locks finished, leftover plaintext drafts of locked slots removed. */
    suspend fun recover() {
        for (account in custody.lockSlots()) {
            // The pending mark is written while the secret is held, and the
            // secret goes only in the lock's own edit — so a pending slot that
            // is not locked still holds it, and the lock finishes with it.
            if (custody.isLockPending(account) && !custody.isLocked(account)) custody.lock(account)
            if (custody.isLocked(account)) custody.removeLeftoverDraft(account)
            custody.setLockPending(account, false)
        }
    }

    private suspend fun discardServerHalf(id: String, accessToken: String?) {
        // Best effort: an orphaned row opens nothing without this device's
        // ciphertext, and it dies with the account.
        locks.discard(id, accessToken)
    }
}

/** HOLD (§3.4): a forget-on slot obtains a lock unless it holds one. True once one is held. */
suspend fun DeviceLock.ensureHeld(account: String, accessToken: String? = null): Boolean =
    hold(account, accessToken) == HoldAnswer.Held
