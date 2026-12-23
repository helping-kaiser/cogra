// The two sign-outs that clear no custody, beside `SignOut`'s own.

package com.cogra.domain.freeze

import com.cogra.domain.repo.SessionRepository
import com.cogra.domain.search.ExploreDeviceStore
import com.cogra.domain.store.LockCustodyStore
import com.cogra.domain.store.TokenStore
import javax.inject.Inject

/**
 * The legal hold's sign-out (AccountFrozenHold.md, `frozen.leave`): the session
 * ends and everything of the account stays on this device, whatever its
 * don't-remember switch says. It reaches no store but the tokens', so there is
 * nothing here that could clear.
 */
class SignOutKeepingEverything @Inject constructor(
    private val sessions: SessionRepository,
    private val tokens: TokenStore,
) {
    suspend operator fun invoke() {
        // Best effort, as every sign-out's revoke: a dead network must not trap the reader.
        sessions.revokeSession(null)
        tokens.clear()
    }
}

/**
 * The don't-remember sign-out of an account whose custody set is still SEALED
 * here: a sign-in under a legal hold leaves it so, and the session goes on when
 * the hold ends. The set is already as `Sign out, keep them locked` leaves it,
 * and it is the only copy, so it stays with the lock id that opens it at the
 * next sign-in; what that answer drops beside the set goes here too.
 */
class SignOutOverSealedSet @Inject constructor(
    private val custody: LockCustodyStore,
    private val explore: ExploreDeviceStore,
    private val tokens: TokenStore,
    private val signOutKeepingEverything: SignOutKeepingEverything,
) {
    /** Whether the signed-in account's set is sealed on this device. */
    suspend fun applies(): Boolean = tokens.current()?.accountId?.let { custody.isLocked(it) } ?: false

    suspend operator fun invoke() {
        val account = tokens.current()?.accountId
        account?.let { explore.forgetRecents(it) }
        signOutKeepingEverything()
        account?.let {
            custody.removeLeftoverDraft(it)
            custody.forgetSeenRecord(it)
        }
    }
}
