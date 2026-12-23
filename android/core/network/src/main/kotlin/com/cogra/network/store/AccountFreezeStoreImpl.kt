// What this device last learned of each account's freeze, one sealed value per
// account beside the account's custody slot and never inside it: the slot is
// locked and purged, and neither may take the knowledge of a legal hold along.
// Settings' erase takes it with everything else.

package com.cogra.network.store

import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.freeze.AccountFreezeStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AccountFreezeStoreImpl @Inject constructor(
    private val store: EncryptedStore,
) : AccountFreezeStore {

    override fun watch(account: String): Flow<AccountFreeze?> =
        store.watch(nameOf(account))
            .map { stored -> stored?.let { AccountFreeze.ofWire(it.decodeToString()) } }
            .distinctUntilChanged()

    override suspend fun record(account: String, freeze: AccountFreeze?) {
        val name = nameOf(account)
        store.edit {
            if (freeze == null) {
                remove(name)
            } else if (get(name)?.decodeToString() != freeze.name) {
                put(name, freeze.name.encodeToByteArray())
            }
        }
    }

    private companion object {
        fun nameOf(account: String) = "account_freeze:$account"
    }
}
