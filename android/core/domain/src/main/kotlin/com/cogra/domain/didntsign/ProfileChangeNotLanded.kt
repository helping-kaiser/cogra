// `Your profile change didn't land` (ComposeExpired.md:13, :15;
// ProfileEditSeal.md:85-87): the feed's did-not-land card for a profile
// change whose staged act expired unlanded — never a row on `Didn't sign`
// (DidntSign.md:23). Three things raise it: a change closed while it signed
// whose signing came back expired, an in-flight entry the reopen found
// expired, and a row the feed's sweep found expired.
//
// PER ACCOUNT (auth.md "Multi-account device custody"): raised for the
// account the change was the act of, standing only while that account is the
// active one, until its Dismiss.
//
// In memory and app-wide, the `SignedProfile` pattern: a `@Singleton` holding
// a `StateFlow` the feed folds into its head. web keeps its twin in storage
// (`profile-change-fate.ts`); here a process death before the feed shows it
// loses the card, the row it came from being gone already.

package com.cogra.domain.didntsign

import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class ProfileChangeNotLanded @Inject constructor(private val tokens: TokenStore) {
    /** When each account's card arrived (ms since the epoch). */
    private val raised = MutableStateFlow<Map<String, Long>>(emptyMap())

    /** When the active account's card arrived, or null while none stands. */
    val standing: Flow<Long?> = combine(raised, tokens.tokens) { all, session ->
        session?.accountId?.let { all[it] }
    }

    /** [account]'s profile change expired unlanded: its card stands, the newest arrival kept. */
    fun raise(account: String, at: Long = System.currentTimeMillis()) {
        raised.update { it + (account to maxOf(at, it[account] ?: at)) }
    }

    /** Raises [account]'s card for every profile change among [expired]. */
    fun raiseFor(account: String, expired: List<ExpiredDidntSignRow>) {
        expired.filter { it.kind == DidntSignKind.PROFILE_CHANGE }.maxOfOrNull { it.at }?.let { raise(account, it) }
    }

    /** `Dismiss` (ComposeExpired.md:11): the active account's card leaves the feed. */
    suspend fun dismiss() {
        val account = tokens.current()?.accountId ?: return
        raised.update { it - account }
    }
}
