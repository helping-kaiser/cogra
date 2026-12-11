// The door's reader (Feed.md:3, :11): it counts the signed-in account's rows,
// sweeps them once when the feed's head is built (DidntSign.md:47, seam 650
// point 3), and hands an expired post its did-not-land card (ComposeExpired).

package com.cogra.feature.content.didntsign

import com.cogra.domain.AuthTokens
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.ScriptedStagedWrites
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class DidntSignDoorViewModelTest {

    private val dispatcher = UnconfinedTestDispatcher()
    private val store = InMemoryDidntSignStore()
    private val writes = ScriptedStagedWrites()
    private val tokens = FakeTokenStore()
    private val rows = DidntSignRows(store, writes)

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private suspend fun signIn(account: String) {
        tokens.save(AuthTokens("a", "r", account))
        store.signedIn.value = account
    }

    private fun staged(name: String, kind: DidntSignKind = DidntSignKind.POST) = NewDidntSignRow(
        kind,
        name,
        DidntSignMark.Cover(null),
        pressedAt = System.currentTimeMillis(),
        retry = DidntSignRetry.Staged(listOf("w-$name"), FeederContent("post", 1, byteArrayOf(1))),
    )

    @Test
    fun theCardCountsTheSignedInAccountsRowsAndGoesWithTheLast() = runTest(dispatcher) {
        signIn(A)
        val id = rows.add(A, staged("one"))
        rows.add(A, staged("two"))
        rows.add(B, staged("theirs"))
        writes.states["w-one"] = WriteState.AWAITING_APPROVAL
        writes.states["w-two"] = WriteState.AWAITING_APPROVAL
        val door = DidntSignDoorViewModel(rows, tokens)
        backgroundScope.launch { door.count.collect {} }
        assertThat(door.count.value).isEqualTo(2)

        rows.remove(A, id)
        assertThat(door.count.value).isEqualTo(1)
        rows.remove(A, rows.rows(A).single().id)
        // Feed.md:11: the card goes with the last row.
        assertThat(door.count.value).isEqualTo(0)
    }

    @Test
    fun theFeedOpeningSweepsTheRowsOnceAndATakenRowLeaves() = runTest(dispatcher) {
        signIn(A)
        rows.add(A, staged("taken"))
        rows.add(A, staged("waiting"))
        writes.states["w-taken"] = WriteState.LANDED
        writes.states["w-waiting"] = WriteState.AWAITING_APPROVAL
        val door = DidntSignDoorViewModel(rows, tokens)
        advanceUntilIdle()
        assertThat(rows.rows(A).map { it.name }).containsExactly("waiting")
        assertThat(writes.reads).containsExactly("w-taken", "w-waiting")
        assertThat(door.expiredPost.value).isNull()
    }

    @Test
    fun anExpiredPostRowTurnsIntoItsDidNotLandCardUntilDismissed() = runTest(dispatcher) {
        signIn(A)
        rows.add(A, staged("Salt maps of the coast road"))
        writes.states["w-Salt maps of the coast road"] = WriteState.EXPIRED
        val door = DidntSignDoorViewModel(rows, tokens)
        advanceUntilIdle()
        assertThat(rows.rows(A)).isEmpty()
        assertThat(door.expiredPost.first()).isEqualTo("Salt maps of the coast road")
        door.dismissExpired()
        assertThat(door.expiredPost.value).isNull()
    }

    @Test
    fun anExpiredRowOfAKindAndroidDrawsNoCardForLeavesWithNoCard() = runTest(dispatcher) {
        signIn(A)
        rows.add(A, staged("@rafa", DidntSignKind.VOUCH))
        writes.states["w-@rafa"] = null
        val door = DidntSignDoorViewModel(rows, tokens)
        advanceUntilIdle()
        assertThat(rows.rows(A)).isEmpty()
        assertThat(door.expiredPost.value).isNull()
    }

    @Test
    fun nobodySignedInSweepsNothing() = runTest(dispatcher) {
        rows.add(A, staged("mine"))
        writes.states["w-mine"] = WriteState.LANDED
        val door = DidntSignDoorViewModel(rows, tokens)
        advanceUntilIdle()
        assertThat(writes.reads).isEmpty()
        assertThat(door.count.value).isEqualTo(0)
    }

    private companion object {
        const val A = "11111111-1111-4111-8111-111111111111"
        const val B = "22222222-2222-4222-8222-222222222222"
    }
}
