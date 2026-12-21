// The page's reader (DidntSign.md): the signed-in account's rows newest
// first, each row's kind and age, its line and its Retry, and a press of
// Retry with each of its answers — taken, failed again, a first try still
// alive — one at a time. Proven with a test feeder: this build ships none.

package com.cogra.feature.content.didntsign

import com.cogra.domain.AuthTokens
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetries
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.ScriptedStagedWrites
import com.cogra.domain.testing.ScriptedViewerStagedWrites
import com.cogra.domain.testing.TestDidntSignFeeder
import com.cogra.domain.testing.TestKindHooks
import com.cogra.domain.testing.stagedWrite
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.time.Duration
import java.time.Instant

@OptIn(ExperimentalCoroutinesApi::class)
class DidntSignViewModelTest {

    private val dispatcher = UnconfinedTestDispatcher()
    private val store = InMemoryDidntSignStore()
    private val tokens = FakeTokenStore()
    private val rows = DidntSignRows(store, ScriptedStagedWrites())
    private val server = ScriptedViewerStagedWrites()
    private val feeder = TestDidntSignFeeder()
    private val profileKind = TestKindHooks(DidntSignKind.PROFILE_CHANGE, PROFILE_SNACKBAR)
    private var signAgainAnswer: (List<String>) -> List<WriteResult> = { ids ->
        ids.map { WriteResult.Done(it, WriteState.RELAYING) }
    }
    private var signAgainGate: CompletableDeferred<Unit>? = null

    private val content = FeederContent("test", 1, byteArrayOf(1, 2, 3))

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private suspend fun TestScope.page(): DidntSignViewModel {
        tokens.save(AuthTokens("a", "r", A))
        store.signedIn.value = A
        val retries = DidntSignRetries(
            rows = rows,
            signAgain = { ids, _ ->
                signAgainGate?.await()
                signAgainAnswer(ids)
            },
            staged = server,
            feeders = setOf(feeder),
            kinds = setOf(profileKind),
            scope = backgroundScope,
        )
        return DidntSignViewModel(rows, retries, tokens).also { vm ->
            backgroundScope.launch { vm.state.collect {} }
        }
    }

    private suspend fun add(
        name: String,
        retry: DidntSignRetry = DidntSignRetry.Staged(listOf("w-$name"), content),
        state: DidntSignState = DidntSignState.FAILED,
        pressedAt: Long = System.currentTimeMillis(),
        account: String = A,
        kind: DidntSignKind = DidntSignKind.PROFILE_CHANGE,
    ): String =
        rows.add(account, NewDidntSignRow(kind, name, DidntSignMark.Person("sol", null), pressedAt, retry), state)

    @Test
    fun theSignedInAccountsRowsStandNewestFirstAndAnotherAccountsNever() = runTest(dispatcher) {
        add("older", pressedAt = 10)
        add("newer", pressedAt = 20)
        add("theirs", pressedAt = 30, account = B)
        val vm = page()
        assertThat(vm.state.value.rows!!.map { it.name }).containsExactly("newer", "older").inOrder()
    }

    @Test
    fun eachStateReadsItsLineAndARowThatFailedOnceSaysNothingMore() = runTest(dispatcher) {
        add("once", state = DidntSignState.FAILED, pressedAt = 4)
        add("again", state = DidntSignState.FAILED_AGAIN, pressedAt = 3)
        add("noWord", state = DidntSignState.NO_WORD_BACK, pressedAt = 2)
        add("picture", retry = DidntSignRetry.None, state = DidntSignState.PICTURE_REFUSED, pressedAt = 1)
        val byName = page().state.value.rows!!.associateBy { it.name }
        assertThat(byName.getValue("once").line).isNull()
        assertThat(byName.getValue("again").line).isEqualTo(DidntSignLine.FAILED_AGAIN)
        assertThat(byName.getValue("noWord").line).isEqualTo(DidntSignLine.NO_WORD_BACK)
        assertThat(byName.getValue("picture").line).isEqualTo(DidntSignLine.PICTURE_REFUSED)
        // The refused picture: no Retry, and its row opens Edit profile (DidntSign.md:51, :53).
        assertThat(byName.getValue("picture").retry).isFalse()
        assertThat(byName.getValue("picture").door).isEqualTo(DidntSignDoor.EDIT_PROFILE)
        // Every other row opens nothing; Retry is their way back (DidntSign.md:47).
        assertThat(byName.filterKeys { it != "picture" }.values.map { it.door }).containsExactly(null, null, null)
        assertThat(byName.filterKeys { it != "picture" }.values.map { it.retry }).containsExactly(true, true, true)
    }

    /**
     * DidntSign.md:77: an upload the rate limit stopped after the seal closed reads
     * `Limit reached for now.` and keeps its Retry, in the place where a refused
     * picture reads its fact without one; it opens nothing.
     */
    @Test
    fun aLimitStoppedUploadsRowReadsTheLimitWithRetryAndNoDoor() = runTest(dispatcher) {
        add("limited", state = DidntSignState.UPLOAD_LIMITED, pressedAt = 2)
        add("picture", retry = DidntSignRetry.None, state = DidntSignState.PICTURE_REFUSED, pressedAt = 1)
        val byName = page().state.value.rows!!.associateBy { it.name }

        assertThat(byName.getValue("limited").line).isEqualTo(DidntSignLine.UPLOAD_LIMITED)
        assertThat(byName.getValue("limited").retry).isTrue()
        assertThat(byName.getValue("limited").door).isNull()
        assertThat(byName.getValue("picture").line).isEqualTo(DidntSignLine.PICTURE_REFUSED)
        assertThat(byName.getValue("picture").retry).isFalse()
    }

    @Test
    fun aRowWhoseFeederThisBuildLacksCarriesNoRetry() = runTest(dispatcher) {
        add("orphan", retry = DidntSignRetry.Unstaged(FeederContent("profile", 1, byteArrayOf(1))))
        assertThat(page().state.value.rows!!.single().retry).isFalse()
    }

    @Test
    fun takenTheRowLeavesAndTheKindsOwnSnackbarIsSaidOnce() = runTest(dispatcher) {
        val id = add("sol")
        val vm = page()
        vm.onRetry(id)
        assertThat(vm.state.value.rows).isEmpty()
        assertThat(vm.state.value.snackbar).isEqualTo("Signed — your profile shows it now, still settling.")
        vm.onSnackbarShown()
        assertThat(vm.state.value.snackbar).isNull()
    }

    @Test
    fun takenWithNoKindRegisteredNoSnackbarOfThePagesOwnIsShown() = runTest(dispatcher) {
        val id = add("reply", kind = DidntSignKind.COMMENT)
        val vm = page()
        vm.onRetry(id)
        assertThat(vm.state.value.rows).isEmpty()
        assertThat(vm.state.value.snackbar).isNull()
    }

    @Test
    fun notThroughAgainTheRowStaysReadsThatDidntSignWithRetryAndNoSnackbar() = runTest(dispatcher) {
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        val id = add("sol")
        val vm = page()
        vm.onRetry(id)
        val row = vm.state.value.rows!!.single()
        assertThat(row.line).isEqualTo(DidntSignLine.FAILED_AGAIN)
        assertThat(row.retry).isTrue()
        assertThat(vm.state.value.snackbar).isNull()
        assertThat(vm.state.value.running).isNull()
    }

    @Test
    fun aFirstTryStillAliveIsAdoptedNeverAnsweredFailed() = runTest(dispatcher) {
        server.answer = listOf(stagedWrite("first-1", WriteState.AWAITING_APPROVAL, content.data))
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        val id = add("sol", retry = DidntSignRetry.Unstaged(content))
        val vm = page()
        vm.onRetry(id)
        // Adopted: the row now asks that signing again; this time it failed.
        assertThat(rows.rows(A).single().retry).isInstanceOf(DidntSignRetry.Staged::class.java)
        assertThat(feeder.freshRows).isEmpty()
    }

    @Test
    fun aFirstTryAliveThatCannotBeContinuedLeavesTheRowExactlyAsItWas() = runTest(dispatcher) {
        server.answer = listOf(stagedWrite("first-1", WriteState.SEALING, content.data))
        feeder.adopts = false
        val id = add("sol", retry = DidntSignRetry.Unstaged(content))
        val vm = page()
        vm.onRetry(id)
        val row = vm.state.value.rows!!.single()
        assertThat(row.line).isNull()
        assertThat(row.retry).isTrue()
        assertThat(rows.rows(A).single().state).isEqualTo(DidntSignState.FAILED)
        assertThat(feeder.freshRows).isEmpty()
    }

    @Test
    fun oneRetryAtATimeAPressWhileOneRunsIsRefusedOnThisRowAndAnyOther() = runTest(dispatcher) {
        val gate = CompletableDeferred<Unit>().also { signAgainGate = it }
        val first = add("first", pressedAt = 2)
        val second = add("second", pressedAt = 1)
        val vm = page()
        vm.onRetry(first)
        assertThat(vm.state.value.running).isEqualTo(first)
        vm.onRetry(second)
        vm.onRetry(first)
        assertThat(vm.state.value.running).isEqualTo(first)
        gate.complete(Unit)
        assertThat(vm.state.value.running).isNull()
        assertThat(vm.state.value.rows!!.map { it.name }).containsExactly("second")
    }

    @Test
    fun theKindLineIsTheKindAndTheAgeInTheLadderTheKeptBatchItsAgeAlone() {
        val now = Instant.parse("2026-12-11T12:00:00Z")
        fun at(ago: Duration, kind: DidntSignKind) = DidntSignRow(
            "r",
            kind,
            "x",
            DidntSignMark.KeptBatch,
            now.minus(ago).toEpochMilli(),
            DidntSignState.FAILED,
            DidntSignRetry.None,
        )
        assertThat(kindLine(at(Duration.ZERO, DidntSignKind.POST), now)).isEqualTo("Post · now")
        assertThat(kindLine(at(Duration.ofMinutes(2), DidntSignKind.COMMENT), now)).isEqualTo("Comment · 2m")
        assertThat(kindLine(at(Duration.ofMinutes(5), DidntSignKind.EDIT), now)).isEqualTo("Edit · 5m")
        assertThat(kindLine(at(Duration.ofMinutes(12), DidntSignKind.OPINION), now)).isEqualTo("Opinion · 12m")
        // DidntSign.md:7, :15 (round 87): a walk-back's row reads its own kind.
        assertThat(kindLine(at(Duration.ofMinutes(5), DidntSignKind.WALK_BACK), now)).isEqualTo("Walk-back · 5m")
        assertThat(kindLine(at(Duration.ofMinutes(35), DidntSignKind.PROFILE_CHANGE), now))
            .isEqualTo("Profile change · 35m")
        assertThat(kindLine(at(Duration.ZERO, DidntSignKind.VOUCH), now)).isEqualTo("Vouch · now")
        assertThat(kindLine(at(Duration.ofHours(3), DidntSignKind.KEPT_BATCH), now)).isEqualTo("3h")
    }

    private companion object {
        const val A = "acct-a"
        const val B = "acct-b"
        const val PROFILE_SNACKBAR = "Signed — your profile shows it now, still settling."
    }
}
