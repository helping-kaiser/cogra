// THE APP OPENED AGAIN (seam 650 point 1; SigningAfterClose.md:37): for each
// account the first time it is signed in in this process, every in-flight
// entry an earlier process left is asked after ONCE (`resolveInFlight`) and
// becomes what the server says — taken, it goes and nothing shows; expired, a
// post's or a profile change's leaves and raises its did-not-land card in the
// rows' own store, in one edit (SigningAfterClose.md:41; ComposeExpired.md:23);
// otherwise a row. Nothing is signed or sent here: only a row's Retry does.
// web's twin is `didnt-sign-sync.tsx`.

package com.cogra.domain.didntsign

import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class DidntSignReopen @Inject constructor(private val rows: DidntSignRows) {
    private val asked = mutableSetOf<String>()

    /** Claims this process's one ask for [account]; false once it was claimed. */
    private fun claim(account: String): Boolean = synchronized(asked) { asked.add(account) }

    /** Asks after [account]'s left in-flight entries, once per process; later calls do nothing. */
    suspend fun askOnce(account: String) {
        if (!claim(account)) return
        rows.resolveInFlight(account)
    }
}
