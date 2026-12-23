package com.cogra.network.store

import com.cogra.domain.freeze.AccountFreeze
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class AccountFreezeStoreTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    @After
    fun tearDown() {
        scope.cancel()
    }

    private suspend fun AccountFreezeStoreImpl.of(account: String) = watch(account).first()

    @Test
    fun `each account keeps its own freeze and loses it when it ends`() = runTest {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        val store = AccountFreezeStoreImpl(w.encrypted)
        assertThat(store.of(A)).isNull()

        store.record(A, AccountFreeze.HOLD)
        store.record(B, AccountFreeze.ORDINARY)
        assertThat(store.of(A)).isEqualTo(AccountFreeze.HOLD)
        assertThat(store.of(B)).isEqualTo(AccountFreeze.ORDINARY)

        store.record(A, null)
        assertThat(store.of(A)).isNull()
        assertThat(store.of(B)).isEqualTo(AccountFreeze.ORDINARY)
        assertThat(w.encrypted.names("account_freeze:")).containsExactly("account_freeze:$B")
    }

    /** A device that learned of a hold still knows it: neither the lock nor the purge reaches it. */
    @Test
    fun `locking and purging the custody set leave the freeze known`() = runTest {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        val store = AccountFreezeStoreImpl(w.encrypted)
        w.forgetAccount(A)
        store.record(A, AccountFreeze.HOLD)
        w.engine.lock(A)
        assertThat(store.of(A)).isEqualTo(AccountFreeze.HOLD)
        w.signInAgain(A, forget = true)
        w.identity.purgeCustodySet()
        assertThat(store.of(A)).isEqualTo(AccountFreeze.HOLD)
    }

    /** A kind a later server names is the one that clears nothing. */
    @Test
    fun `an unknown kind reads as a hold`() = runTest {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        w.encrypted.put("account_freeze:$A", "SOMETHING_NEW".encodeToByteArray())
        assertThat(AccountFreezeStoreImpl(w.encrypted).of(A)).isEqualTo(AccountFreeze.HOLD)
        assertThat(AccountFreeze.ofWire(null)).isEqualTo(AccountFreeze.HOLD)
        assertThat(AccountFreeze.ofWire("ORDINARY")).isEqualTo(AccountFreeze.ORDINARY)
    }
}
