// What the API said of an account's freeze, in the order the requests LEFT. Two
// answers can cross: a read sent before a freeze and answered after the write
// that was refused for it would otherwise take the freeze back. Each request is
// numbered as it leaves, and an answer older than the newest one heard of that
// account changes nothing.

package com.cogra.network.auth

import com.cogra.domain.CograLog
import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.freeze.AccountFreezeStore
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class FreezeHearing @Inject constructor(private val freezes: AccountFreezeStore) {
    private val departures = AtomicLong()
    private val turn = Mutex()

    /** The newest departure heard back about each account, within this process. */
    private val newest = mutableMapOf<String, Long>()

    /** A request leaves: the number its answer is heard under. */
    fun leaving(): Long = departures.incrementAndGet()

    /** Records what the answer to [departure] said; a disk that does not take it never costs the caller its answer. */
    suspend fun heard(departure: Long, account: String, freeze: AccountFreeze?) = turn.withLock {
        if (departure < (newest[account] ?: 0L)) return@withLock
        newest[account] = departure
        try {
            freezes.record(account, freeze)
        } catch (e: IOException) {
            CograLog.w("FreezeHearing", e) { "could not keep the account's freeze" }
        }
    }
}
