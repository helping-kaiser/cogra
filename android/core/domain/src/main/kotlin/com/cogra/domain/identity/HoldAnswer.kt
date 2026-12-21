package com.cogra.domain.identity

/**
 * What HOLD answered ([DeviceLock.hold]): a lock held, or none with the reason
 * the reader is still signed in (SignOutConfirm.md:27, :29, :31). It carries
 * no lock id and no secret.
 */
sealed interface HoldAnswer {
    /** A lock is held for the slot: one was already, or the issue landed and the store took it. */
    data object Held : HoldAnswer

    /** No lock is held, for [reason]. */
    data class NotHeld(val reason: Reason) : HoldAnswer

    enum class Reason {
        /** No answer reached the device (`Outcome.Failed`). */
        NO_ANSWER,

        /**
         * The server refused the issue, or the device refused the hold: a
         * locked slot, or a hold the store did not take.
         */
        REFUSED,

        /** The server will not issue the lock (`RATE_LIMITED`): ten an hour, or the live locks at their cap. */
        LIMITED,
    }
}
