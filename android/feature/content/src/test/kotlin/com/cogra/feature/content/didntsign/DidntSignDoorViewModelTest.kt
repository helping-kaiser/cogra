// The door's reader (Feed.md:3, :11): it counts the signed-in account's rows,
// sweeps them once when the feed's head is built (DidntSign.md:61, seam 650
// point 3), and hands an expired post its did-not-land card (ComposeExpired).

package com.cogra.feature.content.didntsign

import com.cogra.domain.AuthTokens
import com.cogra.domain.CograLog
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.didntsign.UNSTAGED_ROW_WINDOW_MS
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.FaultingDidntSignStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.ScriptedStagedWrites
import com.cogra.domain.testing.ScriptedViewerStagedWrites
import com.cogra.domain.testing.TestDidntSignFeeder
import com.cogra.domain.testing.stagedWrite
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
    private val viewer = ScriptedViewerStagedWrites()
    private val feeder = TestDidntSignFeeder()
    private fun door() = DidntSignDoorViewModel(rows, tokens, setOf(feeder), viewer)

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

    /** The store's fault by its class, never its words: the feed draws nothing about it. */
    @Test
    fun aStoreThatDoesNotAnswerTheSweepOrADismissIsWrittenDown() = runTest(dispatcher) {
        signIn(A)
        rows.raiseCard(A, DidntSignKind.PROFILE_CHANGE, "", at = 5_000)
        val lines = mutableListOf<String>()
        CograLog.install { _, message, cause -> lines += message + (cause?.toString() ?: "") }
        try {
            val broken = DidntSignRows(FaultingDidntSignStore(store), writes)
            val door = DidntSignDoorViewModel(broken, tokens, setOf(feeder), viewer)
            advanceUntilIdle()
            assertThat(lines).containsExactly("the rows were not swept: IOException")
            lines.clear()
            door.dismissProfileChange()
            advanceUntilIdle()
        } finally {
            CograLog.uninstall()
        }
        assertThat(lines).containsExactly("a dismissed card stays: IOException")
        assertThat(store.cardsOf(A)).hasSize(1)
    }

    @Test
    fun theCardCountsTheSignedInAccountsRowsAndGoesWithTheLast() = runTest(dispatcher) {
        signIn(A)
        val id = rows.add(A, staged("one"))
        rows.add(A, staged("two"))
        rows.add(B, staged("theirs"))
        writes.states["w-one"] = WriteState.AWAITING_APPROVAL
        writes.states["w-two"] = WriteState.AWAITING_APPROVAL
        val door = door()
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
        val door = door()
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
        val door = door()
        backgroundScope.launch { door.expiredPost.collect {} }
        advanceUntilIdle()
        assertThat(rows.rows(A)).isEmpty()
        assertThat(door.expiredPost.first()).isEqualTo("Salt maps of the coast road")
        door.dismissExpired()
        advanceUntilIdle()
        assertThat(door.expiredPost.value).isNull()
        // Dismissed for good: the store holds no card.
        assertThat(store.cardsOf(A)).isEmpty()
    }

    @Test
    fun anExpiredRowOfAnotherFamilyTurnsIntoItsOwnCardNewestFirstUntilDismissed() = runTest(dispatcher) {
        // ComposeExpired.md:13, :17, :19 (round 88): an expired comment, edit, opinion
        // or vouch row leaves DidntSign and its act's card stands, newest first.
        signIn(A)
        rows.add(A, staged("@rafa", DidntSignKind.VOUCH).copy(pressedAt = 10))
        rows.add(A, staged("The long way home", DidntSignKind.COMMENT).copy(pressedAt = 20))
        writes.states["w-@rafa"] = null
        writes.states["w-The long way home"] = null
        val door = door()
        backgroundScope.launch { door.actsNotLanded.collect {} }
        backgroundScope.launch { door.expiredPost.collect {} }
        advanceUntilIdle()
        assertThat(rows.rows(A)).isEmpty()
        assertThat(door.expiredPost.value).isNull()
        val cards = door.actsNotLanded.value
        assertThat(cards.map { it.kind }).containsExactly(DidntSignKind.COMMENT, DidntSignKind.VOUCH).inOrder()
        assertThat(cards.map { it.name }).containsExactly("The long way home", "@rafa").inOrder()
        door.dismissAct(cards.first())
        advanceUntilIdle()
        assertThat(door.actsNotLanded.value.map { it.kind }).containsExactly(DidntSignKind.VOUCH)
    }

    @Test
    fun nobodySignedInSweepsNothing() = runTest(dispatcher) {
        rows.add(A, staged("mine"))
        writes.states["w-mine"] = WriteState.LANDED
        val door = door()
        advanceUntilIdle()
        assertThat(writes.reads).isEmpty()
        assertThat(door.count.value).isEqualTo(0)
    }

    private fun unstagedProfileChange(name: String, data: ByteArray) = NewDidntSignRow(
        DidntSignKind.PROFILE_CHANGE,
        name,
        DidntSignMark.Person("jakob", null),
        pressedAt = System.currentTimeMillis() - UNSTAGED_ROW_WINDOW_MS - 1,
        retry = DidntSignRetry.Unstaged(FeederContent("test", 1, data)),
    )

    /** ComposeExpired.md:13: an expired profile change row turns into its card, which Dismiss takes away. */
    @Test
    fun anExpiredProfileChangeRowTurnsIntoYourProfileChangeDidntLandUntilDismissed() = runTest(dispatcher) {
        signIn(A)
        rows.add(A, staged("Jakob", DidntSignKind.PROFILE_CHANGE))
        writes.states["w-Jakob"] = WriteState.EXPIRED
        val door = door()
        backgroundScope.launch { door.profileChangeExpired.collect {} }
        advanceUntilIdle()
        assertThat(rows.rows(A)).isEmpty()
        assertThat(door.profileChangeExpired.value).isTrue()
        // Never the post's card for it.
        assertThat(door.expiredPost.value).isNull()

        door.dismissProfileChange()
        advanceUntilIdle()
        assertThat(door.profileChangeExpired.value).isFalse()
    }

    /** ComposeExpired.md:17: each did-not-land card carries when it arrived, so the feed stands them newest first. */
    @Test
    fun eachDidNotLandCardCarriesItsArrivalUntilDismissed() = runTest(dispatcher) {
        signIn(A)
        rows.add(A, staged("Salt maps of the coast road"))
        writes.states["w-Salt maps of the coast road"] = WriteState.EXPIRED
        val before = System.currentTimeMillis()
        val door = door()
        backgroundScope.launch { door.profileChangeExpiredAt.collect {} }
        backgroundScope.launch { door.expiredPostAt.collect {} }
        advanceUntilIdle()
        assertThat(door.expiredPostAt.value).isAtLeast(before)

        rows.raiseCard(A, DidntSignKind.PROFILE_CHANGE, "", at = 5_000)
        advanceUntilIdle()
        assertThat(door.profileChangeExpiredAt.value).isEqualTo(5_000)

        door.dismissExpired()
        advanceUntilIdle()
        assertThat(door.expiredPostAt.value).isNull()
        door.dismissProfileChange()
        advanceUntilIdle()
        assertThat(door.profileChangeExpiredAt.value).isNull()
    }

    /** Seam 650 point 2: the sweep asks the server and the feeder before an unstaged row's hour ends it. */
    @Test
    fun theSweepAsksTheServerAndTheFeederBeforeAnUnstagedRowExpires() = runTest(dispatcher) {
        signIn(A)
        val kept = byteArrayOf(5, 5)
        rows.add(A, unstagedProfileChange("alive", kept))
        viewer.answer = listOf(stagedWrite("w1", WriteState.AWAITING_PRE_SIGN, kept))
        val door = door()
        backgroundScope.launch { door.profileChangeExpired.collect {} }
        advanceUntilIdle()

        assertThat(viewer.reads).isEqualTo(1)
        // Its first try is alive on the server: it stays, adopted, nothing signed, no card.
        assertThat((rows.rows(A).single().retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        assertThat(feeder.freshRows).isEmpty()
        assertThat(door.profileChangeExpired.value).isFalse()
    }

    @Test
    fun anUnstagedRowWhoseFirstTryNeverArrivedExpiresIntoItsCard() = runTest(dispatcher) {
        signIn(A)
        rows.add(A, unstagedProfileChange("lost", byteArrayOf(5, 5)))
        viewer.answer = emptyList()
        val door = door()
        backgroundScope.launch { door.profileChangeExpired.collect {} }
        advanceUntilIdle()

        assertThat(rows.rows(A)).isEmpty()
        assertThat(door.profileChangeExpired.value).isTrue()
    }

    // ---------------------------- the cards stand from the store (ComposeExpired.md:23)

    /** A fresh view model, what a process death or a new feed entry builds. Mutation: cards held in the view model. */
    @Test
    fun theCardsStandAgainInAFreshViewModel() = runTest(dispatcher) {
        signIn(A)
        rows.raiseCard(A, DidntSignKind.POST, "Salt maps of the coast road", at = 30)
        rows.raiseCard(A, DidntSignKind.EDIT, "the long way home", at = 20)
        rows.raiseCard(A, DidntSignKind.PROFILE_CHANGE, "", at = 10)

        val again = door()
        backgroundScope.launch { again.expiredPost.collect {} }
        backgroundScope.launch { again.actsNotLanded.collect {} }
        backgroundScope.launch { again.profileChangeExpiredAt.collect {} }
        advanceUntilIdle()
        assertThat(again.expiredPost.value).isEqualTo("Salt maps of the coast road")
        assertThat(again.actsNotLanded.value.map { it.name }).containsExactly("the long way home")
        assertThat(again.profileChangeExpiredAt.value).isEqualTo(10)
    }

    /** ComposeExpired.md:11. Mutation: a Dismiss in the view model alone. */
    @Test
    fun aDismissIsKeptAcrossAFreshViewModel() = runTest(dispatcher) {
        signIn(A)
        rows.raiseCard(A, DidntSignKind.OPINION, "a take", at = 10)
        val door = door()
        backgroundScope.launch { door.actsNotLanded.collect {} }
        advanceUntilIdle()
        door.dismissAct(door.actsNotLanded.value.single())
        advanceUntilIdle()

        val again = door()
        backgroundScope.launch { again.actsNotLanded.collect {} }
        advanceUntilIdle()
        assertThat(again.actsNotLanded.value).isEmpty()
    }

    /** SignOutConfirm.md:41, ComposeExpired.md:23. Mutation: cards read for every account. */
    @Test
    fun theCardsFollowTheActiveAccount() = runTest(dispatcher) {
        rows.raiseCard(A, DidntSignKind.POST, "A's post", at = 10)
        rows.raiseCard(B, DidntSignKind.POST, "B's post", at = 10)
        signIn(A)
        val door = door()
        backgroundScope.launch { door.expiredPost.collect {} }
        advanceUntilIdle()
        assertThat(door.expiredPost.value).isEqualTo("A's post")
        signIn(B)
        advanceUntilIdle()
        assertThat(door.expiredPost.value).isEqualTo("B's post")
        // B's Dismiss never takes A's card.
        door.dismissExpired()
        advanceUntilIdle()
        assertThat(store.cardsOf(A).map { it.name }).containsExactly("A's post")
        assertThat(store.cardsOf(B)).isEmpty()
    }

    private companion object {
        const val A = "11111111-1111-4111-8111-111111111111"
        const val B = "22222222-2222-4222-8222-222222222222"
    }
}
