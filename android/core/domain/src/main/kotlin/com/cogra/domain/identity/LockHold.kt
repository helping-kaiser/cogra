package com.cogra.domain.identity

/**
 * What HOLD answered ([DeviceLock.hold]): a lock held, or none with the reason
 * the reader is still signed in (SignOutConfirm.md:27, :29, :31). It carries
 * no lock id and no secret.
 */
sealed interface LockHold {
    /** A lock is held for the slot: one was already, or the issue landed and the store took it. */
    data object Held : LockHold

    /** No lock is held, for [reason]. */
    data class NotHeld(val reason: Reason) : LockHold

    enum class Reason {
        /** No answer reached the device (`Outcome.Failed`). */
        NO_ANSWER,

        /** The server refused the issue, or the device refused the hold (a locked slot, a hold the store did not take). */
        REFUSED,

        /** The server will not issue the lock: ten an hour, or the account's live locks at their cap (`RATE_LIMITED`). */
        LIMITED,
    }
}
