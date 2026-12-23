// THE APPLICANT'S IMMEDIATE DELETION, on this device (DeleteAccount.md:33,
// :37; auth.md "Sign-out"). The account is gone the moment the server says
// so, and its device lock with it, so what a "don't remember" device kept of
// it could never be opened again: it is removed here, not locked. That is the
// one difference from a session ended elsewhere, which never erases a key
// ([EndLocalSession]) and whose rule stays its own.

package com.cogra.domain.identity

import com.cogra.domain.Outcome
import com.cogra.domain.deletion.AccountDeletionRepository
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.di.ApplicationScope
import com.cogra.domain.store.LockCustodyStore
import com.cogra.domain.store.SessionRead
import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import javax.inject.Inject

/**
 * `Delete my account`: the request and, on success only, this device's part
 * of it — the session ended, then the account's things removed where its
 * "don't remember" switch is on.
 *
 * EVERY REMOVAL NAMES THE ACCOUNT THAT PRESSED, read before the request goes
 * out. Another account's slot is never touched, and where another account is
 * signed in by the time the answer arrives nothing happens at all: that
 * session is not this deletion's to end.
 *
 * It runs on the application scope. The page goes away the moment the
 * session ends, and the reader may leave it sooner; neither may stop the
 * device's part halfway.
 */
class DeleteApplicantAccount @Inject constructor(
    private val deletions: AccountDeletionRepository,
    private val standing: AccountDeletionState,
    private val custody: LockCustodyStore,
    private val tokens: TokenStore,
    private val endLocalSession: EndLocalSession,
    @ApplicationScope private val scope: CoroutineScope,
) {
    suspend fun delete(): Outcome<Unit> = scope.async {
        val account = tokens.current()?.accountId
        val outcome = deletions.deleteApplicantAccount()
        if (outcome is Outcome.Success && account != null) leave(account)
        outcome
    }.await()

    /**
     * The session ends first, so no signed-in screen writes the account's
     * things behind the removal, and a removal that fails leaves what the
     * session's end left. The switch is read before that end and again at the
     * removal; a switch that cannot be read removes nothing.
     */
    private suspend fun leave(account: String) {
        val session = runCatching { tokens.read() }.getOrDefault(SessionRead.Unreadable)
        if (session is SessionRead.Present && session.tokens.accountId != account) return
        val switchedOn = forgets(account)
        // Already signed out (another request met the ended session first):
        // there is no session to end and no landing left to announce.
        if (session != SessionRead.None) {
            // Said before the session ends, so the landing knows why it ended.
            standing.markAccountDeleted()
            endSession()
        }
        if (switchedOn && forgets(account)) attempt { custody.purgeIfForgets(account) }
    }

    /** The landing waits on the tokens alone: an end that failed still clears them. */
    private suspend fun endSession() {
        if (!attempt { endLocalSession.end() }) attempt { tokens.clear() }
    }

    private suspend fun forgets(account: String): Boolean {
        var forgets = false
        attempt { forgets = custody.forgetOnSignOut(account) }
        return forgets
    }

    /** One step on its own: a store that fails it stops neither the next one nor the landing. */
    private suspend fun attempt(step: suspend () -> Unit): Boolean =
        runCatching { step() }.onFailure { if (it is CancellationException) throw it }.isSuccess
}
