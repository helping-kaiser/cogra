// What the start's keepers swallow when the device's own store does not
// answer: the next start tries again, and the log names the fault's class,
// never its words.

package com.cogra.app.ui

import com.cogra.domain.AuthTokens
import com.cogra.domain.CograLog
import com.cogra.domain.didntsign.DidntSignReopen
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.store.LockCustodyStore
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.FaultingDidntSignStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.SECRET_FAULT_WORDS
import com.cogra.domain.testing.ThrowingWriteRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class KeeperFaultLogTest {

    private val dispatcher = StandardTestDispatcher()
    private val tokens = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "u1") }
    private val lines = mutableListOf<String>()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        CograLog.install { _, message, cause -> lines += message + (cause?.toString() ?: "") }
    }

    @After
    fun tearDown() {
        CograLog.uninstall()
        Dispatchers.resetMain()
    }

    @Test
    fun `the lock keeper names a store that does not answer`() = runTest(dispatcher) {
        val broken = object : LockCustodyStore by FakeLockCustodyStore() {
            override suspend fun lockSlots(): Set<String> = throw IOException(SECRET_FAULT_WORDS)
        }
        DeviceLockKeeperViewModel(DeviceLock(broken, tokens, FakeDeviceLockRepository()), tokens)
        testScheduler.advanceUntilIdle()
        assertThat(lines).containsExactly("a start's lock upkeep did not finish: IOException")
    }

    @Test
    fun `the rows' keeper names a store that does not answer`() = runTest(dispatcher) {
        val rows = DidntSignRows(FaultingDidntSignStore(InMemoryDidntSignStore()), ThrowingWriteRepository())
        DidntSignKeeperViewModel(DidntSignReopen(rows), tokens)
        testScheduler.advanceUntilIdle()
        assertThat(lines).containsExactly("in-flight entries not asked after: IOException")
    }
}
