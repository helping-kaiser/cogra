// What the app holds in memory for one account goes when that account does:
// the one watch every such holder uses, so none can get the condition wrong.

package com.cogra.domain.store

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * Runs [forget] each time the account in session goes: it signed out, its
 * session ended elsewhere, or another account took its place.
 *
 * - A TOKEN REFRESH IS NO DEPARTURE: it rotates the pair and keeps the account.
 * - SIGNING IN FORGETS NOTHING. What stands then was put there by a guest, or
 *   by the account a late first look at the store finds already signed in.
 *
 * Watches for the life of this scope.
 */
fun CoroutineScope.onAccountLeft(tokens: TokenStore, forget: () -> Unit) {
    launch {
        var current: String? = null
        tokens.tokens.collect { pair ->
            val previous = current
            current = pair?.accountId
            if (previous != null && current != previous) forget()
        }
    }
}
