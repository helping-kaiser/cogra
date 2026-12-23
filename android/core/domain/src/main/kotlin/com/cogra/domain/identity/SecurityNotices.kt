// The login's one-time notices, handed from the sign-in to the signed-in
// shell: login navigates away the moment the tokens land, so the shell
// renders them from this holder rather than the login surface.
//
// Two notices ride it:
// - the refresh-token reuse notice (auth.md "Reuse detection",
//   FeedSecurityNotice.md). It is KEPT ON THIS DEVICE in the account's own
//   slot of the identity store, written before the token save, so it stands
//   through leaving the feed and an app restart until `Got it` removes it
//   (FeedSecurityNotice.md:17), and a process death between the sign-in and
//   the first frame does not lose it. It shows only while its own account is
//   the active one — a device-local flag bound to its account, hidden under
//   another, never erased by a switch (auth.md "Multi-account device
//   custody") — and goes with the slot in a forgetting sign-out's purge.
// - the dead device lock (sign-out-custody SC-G2, ruled PR-62): the sign-in
//   found this account's custody locked on this device, the server could no
//   longer open the lock, and the locked copy was deleted — said once,
//   rather than the key going without a word ("Never erase silently"). It is
//   KEPT ON THIS DEVICE as the reuse notice is (FeedLockLost.md:5: it stands
//   until `Got it`, across leaving the feed and an app restart), in the
//   account's own slot, and shows only while that account is the active one,
//   so another account signing in here is never told its lock was lost.
//   Where the account's only key went with the lock, ONE FACT STAYS after
//   `Got it`, that it is gone, for Your key to say (FeedLockLost.md:41,
//   YourKeyAbsent.md:31).

package com.cogra.domain.identity

import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class SecurityNotices @Inject constructor(
    private val identity: IdentityStore,
    private val tokens: TokenStore,
) {

    // A STORE THAT CANNOT WRITE BLOCKS NOTHING (the web's memory fallback,
    // `safe-storage.ts`): a notice the store could not keep is held here for
    // the process's life, by account, and a `Got it` the store could not
    // record hides the kept one for the process's life — the sign-in goes on
    // either way, and the notice is never lost to a write fault.
    private val unkept = MutableStateFlow<Map<String, Instant>>(emptyMap())
    private val dismissedHere = MutableStateFlow<Set<String>>(emptySet())

    /** The active account's pending notice; null once dismissed, when none arrived, or signed out. */
    val reuseDetectedAt: Flow<Instant?> =
        combine(
            identity.securityNotice.catch { emit(null) },
            unkept,
            dismissedHere,
            tokens.tokens,
        ) { kept, held, dismissed, pair ->
            pair?.accountId?.takeUnless { it in dismissed }?.let { account -> kept ?: held[account] }
        }

    // The dead lock's notice under the same fallback: held here, by account,
    // where the store could not keep it, and hidden here where the store
    // could not record its `Got it`.
    private val lockLostUnkept = MutableStateFlow<Set<String>>(emptySet())
    private val lockLostDismissedHere = MutableStateFlow<Set<String>>(emptySet())

    /** Whether a dead device lock's notice waits for the active account's `Got it` (FeedLockLost.md:5). */
    val lockLost: Flow<Boolean> =
        combine(
            identity.lockLostNotice.catch { emit(false) },
            lockLostUnkept,
            lockLostDismissedHere,
            tokens.tokens,
        ) { kept, held, dismissed, pair ->
            pair?.accountId?.takeUnless { it in dismissed }?.let { account -> kept || account in held } == true
        }

    private val keyGoneUnkept = MutableStateFlow<Set<String>>(emptySet())

    /**
     * Whether this device was told that the active account's only key is gone,
     * the notice that said it put away (FeedLockLost.md:41).
     */
    val keyGone: Flow<Boolean> =
        combine(identity.keyGone.catch { emit(false) }, keyGoneUnkept, tokens.tokens) { kept, held, pair ->
            pair?.accountId?.let { account -> kept || account in held } == true
        }

    /** Keeps [detectedAt] for [account], the account the sign-in belongs to. Never throws. */
    suspend fun post(detectedAt: Instant, account: String) {
        dismissedHere.update { it - account }
        attempt { identity.keepSecurityNotice(account, detectedAt) }
            ?: unkept.update { it + (account to detectedAt) }
    }

    /** `Got it`: the active account's notice goes for good. Never throws. */
    suspend fun dismiss() {
        val account = tokens.current()?.accountId ?: return
        unkept.update { it - account }
        attempt { identity.dropSecurityNotice() } ?: dismissedHere.update { it + account }
    }

    /** Keeps the dead lock's notice for [account], the account whose lock it was. Never throws. */
    suspend fun postLockLost(account: String) {
        lockLostDismissedHere.update { it - account }
        attempt { identity.keepLockLostNotice(account) } ?: lockLostUnkept.update { it + account }
    }

    /**
     * `Got it`: the active account's dead-lock notice goes for good; another
     * account's stays kept. [onlyKeyGone]: the notice said that the account's
     * only key is gone, which stays known here. Never throws.
     */
    suspend fun dismissLockLost(onlyKeyGone: Boolean = false) {
        val active = tokens.current()?.accountId ?: return
        // The fact first: a process that dies between the two still knows it.
        if (onlyKeyGone) attempt { identity.keepKeyGone() } ?: keyGoneUnkept.update { it + active }
        lockLostUnkept.update { it - active }
        attempt { identity.dropLockLostNotice() } ?: lockLostDismissedHere.update { it + active }
    }

    /** [write]'s Unit, or null where the store failed it; a cancellation still cancels. */
    private suspend fun attempt(write: suspend () -> Unit): Unit? =
        runCatching { write() }.onFailure { if (it is CancellationException) throw it }.getOrNull()
}
