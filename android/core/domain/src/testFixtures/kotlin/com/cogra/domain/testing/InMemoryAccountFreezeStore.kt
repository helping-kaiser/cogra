package com.cogra.domain.testing

import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.freeze.AccountFreezeStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update

/** What the device knows of each account's freeze, in memory. */
class InMemoryAccountFreezeStore : AccountFreezeStore {
    val known = MutableStateFlow<Map<String, AccountFreeze>>(emptyMap())

    override fun watch(account: String): Flow<AccountFreeze?> = known.map { it[account] }.distinctUntilChanged()

    override suspend fun record(account: String, freeze: AccountFreeze?) {
        known.update { if (freeze == null) it - account else it + (account to freeze) }
    }
}
