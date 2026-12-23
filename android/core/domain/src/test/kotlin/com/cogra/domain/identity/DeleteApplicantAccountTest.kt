// Each step of the immediate deletion stands alone (DeleteAccount.md:33): a
// store that fails one stops neither the others nor the landing, and leaving
// the page stops none of them. What goes and what stays, over the real stores,
// is `DeleteApplicantAccountCustodyTest`'s in core:network.

package com.cogra.domain.identity

import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.store.HeldLock
import com.cogra.domain.store.LockCustodyStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class DeleteApplicantAccountTest {

    private val deletions = ScriptedAccountDeletionRepository()
    private val standing = AccountDeletionState(deletions)
    private val tokens = FakeTokenStore()
    private val custody = FakeLockCustodyStore()

    @Before
    fun setUp() {
        tokens.tokens.value = AuthTokens("a", "r", "u1")
        custody.forget += "u1"
        custody.custodyOf("u1")["key-seed"] = byteArrayOf(1)
        custody.held["u1"] = HeldLock("lock-1", ByteArray(32))
        custody.lockIds["u1"] = "lock-1"
    }

    private fun TestScope.deletion(store: LockCustodyStore = custody) =
        DeleteApplicantAccount(deletions, standing, store, tokens, EndLocalSession(store, tokens), backgroundScope)

    private fun assertLanded() {
        assertThat(tokens.tokens.value).isNull()
        assertThat(standing.accountDeleted.value).isTrue()
    }

    private fun assertNothingLeft() {
        assertThat(custody.custody).doesNotContainKey("u1")
        assertThat(custody.locked).doesNotContainKey("u1")
        assertThat(custody.held).doesNotContainKey("u1")
        assertThat(custody.lockIds).doesNotContainKey("u1")
    }

    @Test
    fun `a lock that would not seal stops neither the removal nor the landing`() = runTest {
        val store = object : LockCustodyStore by custody {
            override suspend fun lock(account: String): Boolean = throw IOException("disk")
        }
        assertThat(deletion(store).delete()).isEqualTo(Outcome.Success(Unit))
        assertLanded()
        assertNothingLeft()
    }

    @Test
    fun `an end that failed before it cleared the session still lands, and the things still go`() = runTest {
        val store = object : LockCustodyStore by custody {
            override suspend fun setLockPending(account: String, pending: Boolean) = throw IOException("disk")
        }
        deletion(store).delete()
        assertLanded()
        assertNothingLeft()
    }

    @Test
    fun `a seen record that would not go keeps nothing else`() = runTest {
        val store = object : LockCustodyStore by custody {
            override suspend fun forgetSeenRecord(account: String) = throw IOException("disk")
        }
        deletion(store).delete()
        assertLanded()
        assertNothingLeft()
    }

    @Test
    fun `a removal that failed still lands, with what the sessions end left`() = runTest {
        val store = object : LockCustodyStore by custody {
            override suspend fun purgeIfForgets(account: String) = throw IOException("disk")
        }
        assertThat(deletion(store).delete()).isEqualTo(Outcome.Success(Unit))
        assertLanded()
        assertThat(custody.isLocked("u1")).isTrue()
        assertThat(custody.custodyOf("u1")).isEmpty()
    }

    @Test
    fun `a switch that cannot be read removes nothing and still lands`() = runTest {
        val store = object : LockCustodyStore by custody {
            override suspend fun forgetOnSignOut(account: String): Boolean = throw IOException("disk")
        }
        deletion(store).delete()
        assertLanded()
        assertThat(custody.custodyOf("u1")).containsKey("key-seed")
    }

    @Test
    fun `leaving the page while the request is out stops nothing`() = runTest {
        val gate = CompletableDeferred<Unit>()
        deletions.gate = gate
        val deletion = deletion()
        val page = launch { deletion.delete() }
        runCurrent()
        page.cancel()
        runCurrent()
        assertThat(custody.custodyOf("u1")).containsKey("key-seed")
        gate.complete(Unit)
        runCurrent()
        assertLanded()
        assertNothingLeft()
    }
}
