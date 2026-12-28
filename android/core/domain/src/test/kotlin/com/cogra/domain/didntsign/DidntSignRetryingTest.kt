// A `Didn't sign` row's Retry (DidntSign.md:33-39, :51, :57-59; seam 650
// point 2): the same signing asked again, a fresh one only when nothing of
// the first try is alive, a first try still alive adopted and never answered
// as failed, and one Retry at a time. Proven with a test feeder: this build
// ships none.

package com.cogra.domain.didntsign

import com.cogra.domain.CograLog
import com.cogra.domain.ErrorCode
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.ScriptedStagedWrites
import com.cogra.domain.testing.ScriptedViewerStagedWrites
import com.cogra.domain.testing.TestDidntSignFeeder
import com.cogra.domain.testing.TestKindHooks
import com.cogra.domain.testing.stagedWrite
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class DidntSignRetryingTest {

    private val store = InMemoryDidntSignStore()

    /** What the server says of each write when a Retry with no answer asks after it. */
    private val writeFates = ScriptedStagedWrites()
    private val rows = DidntSignRows(store, writeFates)
    private val server = ScriptedViewerStagedWrites()
    private val feeder = TestDidntSignFeeder()
    private val kept = TestDidntSignFeeder(feeder = KEPT_BATCH_FEEDER)
    private val profileKind = TestKindHooks(DidntSignKind.PROFILE_CHANGE, PROFILE_SNACKBAR)

    /** Every `signAgain` the Retry made, with what it answers next. */
    private val asked = mutableListOf<Pair<List<String>, Expectation>>()
    private var signAgainAnswer: suspend (List<String>) -> List<WriteResult> = { ids -> ids.map { done(it) } }
    private var signAgainGate: CompletableDeferred<Unit>? = null

    private val content = FeederContent("test", 1, PROPOSAL)

    private fun retries(scope: TestScope) = DidntSignRetries(
        rows = rows,
        signAgain = { ids, expected ->
            asked += ids to expected
            signAgainGate?.await()
            signAgainAnswer(ids)
        },
        staged = server,
        feeders = setOf(feeder, kept),
        kinds = setOf(profileKind),
        scope = scope,
    )

    private suspend fun add(
        retry: DidntSignRetry,
        state: DidntSignState = DidntSignState.FAILED,
        account: String = A,
    ): String = rows.add(
        account,
        NewDidntSignRow(DidntSignKind.PROFILE_CHANGE, "Sol", DidntSignMark.Person("sol", null), 10, retry),
        state,
    )

    private suspend fun row(id: String, account: String = A) = rows.rows(account).single { it.id == id }

    // ---- staged: the same signing asked again ------------------------------

    @Test
    fun aStagedRowsRetryAsksTheSameWritesAgainWithTheirRebuiltExpectationAndReadsNothingElse() = runTest {
        val id = add(DidntSignRetry.Staged(listOf("w1", "w2"), content))
        val outcome = retries(this).retry(A, id)
        assertThat(asked.single().first).containsExactly("w1", "w2").inOrder()
        assertThat(asked.single().second).isEqualTo(feeder.expected)
        assertThat(server.reads).isEqualTo(0)
        assertThat(feeder.freshRows).isEmpty()
        assertThat(outcome).isEqualTo(RetryOutcome.Taken(PROFILE_SNACKBAR))
    }

    @Test
    fun takenTheRowLeavesAndTheKindsOwnLandingShowsItsSnackbar() = runTest {
        val id = add(DidntSignRetry.Staged(listOf("w1"), content))
        val outcome = retries(this).retry(A, id)
        assertThat(rows.rows(A)).isEmpty()
        assertThat(profileKind.landedRows.map { it.id }).containsExactly(id)
        assertThat(outcome).isEqualTo(RetryOutcome.Taken("Signed — your profile shows it now, still settling."))
    }

    @Test
    fun takenWithNoKindRegisteredTheRowLeavesWithNoSnackbarOfThePagesOwn() = runTest {
        val id = rows.add(
            A,
            NewDidntSignRow(
                DidntSignKind.COMMENT,
                "A reply",
                DidntSignMark.Comment,
                10,
                DidntSignRetry.Staged(listOf("w1"), content),
            ),
        )
        val outcome = retries(this).retry(A, id)
        assertThat(rows.rows(A)).isEmpty()
        assertThat(outcome).isEqualTo(RetryOutcome.Taken(null))
    }

    @Test
    fun notThroughAgainTheRowStaysAndReadsFailedAgain() = runTest {
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        val id = add(DidntSignRetry.Staged(listOf("w1"), content))
        val outcome = retries(this).retry(A, id)
        assertThat(outcome).isEqualTo(RetryOutcome.FailedAgain)
        assertThat(row(id).state).isEqualTo(DidntSignState.FAILED_AGAIN)
        assertThat(row(id).retry).isEqualTo(DidntSignRetry.Staged(listOf("w1"), content))
    }

    // DidntSign.md:39-41, :65 (round 88; seam 671, 673): a Retry that ended on transport
    // faults alone asks after its writes once; an approval with no word back reads so.
    @Test
    fun aRetryWithNoAnswerWhoseApprovalGotNoWordBackReadsSo() = runTest {
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        writeFates.states["w1"] = WriteState.APPROVAL_UNCONFIRMED
        val id = add(DidntSignRetry.Staged(listOf("w1"), content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.NoWordBack)
        assertThat(row(id).state).isEqualTo(DidntSignState.NO_WORD_BACK)
        assertThat(writeFates.reads).containsExactly("w1")
    }

    @Test
    fun aRetryWithNoAnswerWhoseWritesAreKnownNotThroughReadsThatDidntSign() = runTest {
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        writeFates.states["w1"] = WriteState.AWAITING_APPROVAL
        val id = add(DidntSignRetry.Staged(listOf("w1"), content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.FailedAgain)
        assertThat(row(id).state).isEqualTo(DidntSignState.FAILED_AGAIN)
    }

    @Test
    fun aRefusalBesideTheLostAnswerIsKnownNotThroughAndNothingIsAskedAfter() = runTest {
        signAgainAnswer = { ids ->
            listOf(
                WriteResult.Failed(ids[0], IOException("offline")),
                WriteResult.Refused(ids[1], listOf(UserError(ErrorCode.BAD_INPUT, "no"))),
            )
        }
        writeFates.states["w1"] = WriteState.APPROVAL_UNCONFIRMED
        val id = add(DidntSignRetry.Staged(listOf("w1", "w2"), content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.FailedAgain)
        assertThat(writeFates.reads).isEmpty()
    }

    // DidntSign.md:65 (seam 673): a row already reading no word back keeps it when the
    // lookup cannot reach the server either; a plain row in the same case reads :39.
    @Test
    fun aNoWordBackRowWhoseLookupCannotReachTheServerKeepsItsSentence() = runTest {
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        val known = add(DidntSignRetry.Staged(listOf("w1"), content), state = DidntSignState.NO_WORD_BACK)
        assertThat(retries(this).retry(A, known)).isEqualTo(RetryOutcome.NoWordBack)
        assertThat(row(known).state).isEqualTo(DidntSignState.NO_WORD_BACK)
        val plain = add(DidntSignRetry.Staged(listOf("w2"), content))
        assertThat(retries(this).retry(A, plain)).isEqualTo(RetryOutcome.FailedAgain)
    }

    @Test
    fun aRetryWithNoAnswerWhoseWritesAllProveTakenIsTaken() = runTest {
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        writeFates.states["w1"] = WriteState.LANDED
        val id = add(DidntSignRetry.Staged(listOf("w1"), content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.Taken(PROFILE_SNACKBAR))
    }

    // A fresh signing with no answer: the writes it staged, and only those, are asked after.
    @Test
    fun aFreshSigningWithNoAnswerAsksAfterTheWritesItStaged() = runTest {
        server.answer = emptyList()
        feeder.freshIds = listOf("fresh-1")
        feeder.afresh = RetryAnswer.UNANSWERED
        writeFates.states["fresh-1"] = WriteState.APPROVAL_UNCONFIRMED
        val id = add(DidntSignRetry.Unstaged(content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.NoWordBack)
        assertThat(writeFates.reads).containsExactly("fresh-1")
        assertThat(row(id).state).isEqualTo(DidntSignState.NO_WORD_BACK)
    }

    @Test
    fun aFreshSigningWithNoAnswerThatStagedNothingIsAPlainFailure() = runTest {
        server.answer = emptyList()
        feeder.afresh = RetryAnswer.UNANSWERED
        val id = add(DidntSignRetry.Unstaged(content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.FailedAgain)
        assertThat(writeFates.reads).isEmpty()
    }

    @Test
    fun aBatchTakenOnlyInPartIsNotTaken() = runTest {
        signAgainAnswer = { ids -> listOf(done(ids[0]), WriteResult.AwaitingSeal(ids[1])) }
        val id = add(DidntSignRetry.Staged(listOf("w1", "w2"), content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.FailedAgain)
    }

    @Test
    fun aSignerThatThrowsIsNotThroughAgainNeverACrash() = runTest {
        signAgainAnswer = { throw IllegalStateException("no key") }
        val id = add(DidntSignRetry.Staged(listOf("w1"), content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.FailedAgain)
    }

    @Test
    fun whatASignerThrewIsWrittenDownByItsClassAndNeverItsWords() = runTest {
        val lines = mutableListOf<String>()
        CograLog.install { _, message, cause -> lines += message + (cause?.toString() ?: "") }
        try {
            signAgainAnswer = { throw IllegalStateException("topsecret") }
            retries(this).retry(A, add(DidntSignRetry.Staged(listOf("w1"), content)))
        } finally {
            CograLog.uninstall()
        }
        assertThat(lines).containsExactly("a row's Retry threw and reads as no answer: IllegalStateException")
    }

    @Test
    fun aNoWordBackRowIsAskedFirstThroughTheSameSigningAndNeverSignedAfresh() = runTest {
        // DidntSign.md:59: `signAgain` reads every id before it signs; a write
        // found relaying or landed answers done, so the row leaves as taken.
        val id = add(DidntSignRetry.Staged(listOf("w1"), content), DidntSignState.NO_WORD_BACK)
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.Taken(PROFILE_SNACKBAR))
        assertThat(asked.single().first).containsExactly("w1")
        assertThat(feeder.freshRows).isEmpty()
    }

    // ---- unstaged: fresh only when nothing of the first try is alive ------

    @Test
    fun withNothingAliveTheFeederSignsAfreshAndWhatItStagesBecomesTheRowsRetry() = runTest {
        server.answer = listOf(stagedWrite("old", WriteState.EXPIRED, PROPOSAL))
        feeder.freshIds = listOf("fresh-1")
        feeder.afresh = RetryAnswer.FAILED_AGAIN
        val id = add(DidntSignRetry.Unstaged(content))
        val outcome = retries(this).retry(A, id)
        assertThat(feeder.freshRows.map { it.id }).containsExactly(id)
        assertThat(outcome).isEqualTo(RetryOutcome.FailedAgain)
        val retry = row(id).retry as DidntSignRetry.Staged
        assertThat(retry.writeIds).containsExactly("fresh-1")
        // The next Retry asks that same signing again, never a second fresh one.
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        retries(this).retry(A, id)
        assertThat(feeder.freshRows).hasSize(1)
        assertThat(asked.single().first).containsExactly("fresh-1")
    }

    @Test
    fun aReadThatDoesNotAnswerSignsNothingAndReadsFailedAgain() = runTest {
        server.answer = null
        val id = add(DidntSignRetry.Unstaged(content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.FailedAgain)
        assertThat(feeder.freshRows).isEmpty()
        assertThat(asked).isEmpty()
    }

    @Test
    fun aFirstTryFoundLandedOrRelayingIsTakenAndNothingIsSigned() = runTest {
        for (state in listOf(WriteState.LANDED, WriteState.RELAYING)) {
            server.answer = listOf(stagedWrite("first", state, PROPOSAL))
            val id = add(DidntSignRetry.Unstaged(content))
            assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.Taken(PROFILE_SNACKBAR))
            assertThat(rows.rows(A).map { it.id }).doesNotContain(id)
        }
        assertThat(asked).isEmpty()
        assertThat(feeder.freshRows).isEmpty()
    }

    @Test
    fun aFirstTryStillAliveIsAdoptedRestagedFirstThenAskedAgainOldestFirstNeverAnsweredFailed() = runTest {
        val alive = listOf(
            WriteState.AWAITING_PRE_SIGN,
            WriteState.SEALING,
            WriteState.AWAITING_APPROVAL,
            WriteState.APPROVAL_UNCONFIRMED,
            WriteState.CARRIED,
        )
        for (state in alive) {
            asked.clear()
            // Newest first, as the server lists them: another act, then the
            // batch's two writes, a landed member among them.
            server.answer = listOf(
                stagedWrite("other", WriteState.AWAITING_APPROVAL, byteArrayOf(5)),
                stagedWrite("first-2", WriteState.LANDED, PROPOSAL),
                stagedWrite("first-1", state, PROPOSAL),
            )
            var restagedBeforeSigning: DidntSignRetry? = null
            val id = add(DidntSignRetry.Unstaged(content))
            signAgainAnswer = { ids ->
                restagedBeforeSigning = row(id).retry
                ids.map { done(it) }
            }
            assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.Taken(PROFILE_SNACKBAR))
            assertThat(asked.single().first).containsExactly("first-1", "first-2").inOrder()
            assertThat((restagedBeforeSigning as DidntSignRetry.Staged).writeIds)
                .containsExactly("first-1", "first-2").inOrder()
        }
        assertThat(feeder.freshRows).isEmpty()
    }

    @Test
    fun anAdoptedSigningThatFailsReadsFailedAgainAndStaysStaged() = runTest {
        server.answer = listOf(stagedWrite("first-1", WriteState.AWAITING_APPROVAL, PROPOSAL))
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        val id = add(DidntSignRetry.Unstaged(content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.FailedAgain)
        assertThat(row(id).state).isEqualTo(DidntSignState.FAILED_AGAIN)
        assertThat((row(id).retry as DidntSignRetry.Staged).writeIds).containsExactly("first-1")
    }

    @Test
    fun aFirstTryAliveThatCannotBeRebuiltWaitsSignsNothingAndLeavesTheRowAsItWas() = runTest {
        server.answer = listOf(stagedWrite("first-1", WriteState.SEALING, PROPOSAL))
        feeder.adopts = false
        val id = add(DidntSignRetry.Unstaged(content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.Waiting)
        assertThat(asked).isEmpty()
        assertThat(feeder.freshRows).isEmpty()
        assertThat(row(id).state).isEqualTo(DidntSignState.FAILED)
        assertThat(row(id).retry).isEqualTo(DidntSignRetry.Unstaged(content))
    }

    @Test
    fun aFeederThatThrowsWhileSigningAfreshReadsFailedAgain() = runTest {
        feeder.throwsAfresh = IllegalStateException("broken feeder")
        val id = add(DidntSignRetry.Unstaged(content))
        assertThat(retries(this).retry(A, id)).isEqualTo(RetryOutcome.FailedAgain)
    }

    // ---- the kept batch --------------------------------------------------

    @Test
    fun aKeptBatchsOwnWritesAliveHoldItsFreshSigningBackLandedTakeItExpiredSignAfresh() = runTest {
        kept.adopts = false
        server.answer = listOf(stagedWrite("k1", WriteState.AWAITING_PRE_SIGN))
        val waiting = add(DidntSignRetry.Kept(listOf("k1")))
        assertThat(retries(this).retry(A, waiting)).isEqualTo(RetryOutcome.Waiting)
        assertThat(kept.freshRows).isEmpty()

        server.answer = listOf(stagedWrite("k2", WriteState.LANDED))
        val taken = add(DidntSignRetry.Kept(listOf("k2")))
        assertThat(retries(this).retry(A, taken)).isInstanceOf(RetryOutcome.Taken::class.java)

        server.answer = listOf(stagedWrite("k3", WriteState.EXPIRED))
        val fresh = add(DidntSignRetry.Kept(listOf("k3")))
        retries(this).retry(A, fresh)
        assertThat(kept.freshRows.map { it.id }).containsExactly(fresh)
    }

    // ---- which rows carry a Retry ------------------------------------------

    @Test
    fun theRefusedPictureAndARowWhoseFeederThisBuildLacksCarryNoRetry() = runTest {
        val r = retries(this)
        suspend fun carries(retry: DidntSignRetry) = r.hasRetry(row(add(retry)))
        assertThat(carries(DidntSignRetry.None)).isFalse()
        assertThat(carries(DidntSignRetry.Unstaged(FeederContent("gone", 1, PROPOSAL)))).isFalse()
        assertThat(carries(DidntSignRetry.Staged(listOf("w"), FeederContent("test", 2, PROPOSAL)))).isFalse()
        assertThat(carries(DidntSignRetry.Staged(listOf("w"), content))).isTrue()
        assertThat(carries(DidntSignRetry.Unstaged(content))).isTrue()
        assertThat(carries(DidntSignRetry.Kept(listOf("k")))).isTrue()
    }

    // ---- one at a time, in the app's scope -------------------------------

    @Test
    fun oneRetryAtATimeASecondPressWhileOneRunsIsRefusedOnThisRowAndAnyOther() = runTest {
        val gate = CompletableDeferred<Unit>().also { signAgainGate = it }
        val first = add(DidntSignRetry.Staged(listOf("w1"), content))
        val second = add(DidntSignRetry.Staged(listOf("w2"), content))
        val r = retries(this)
        val running = async { r.retry(A, first) }
        advanceUntilIdle()
        assertThat(r.running.value).isEqualTo(RunningRetry(A, first))
        assertThat(r.retry(A, first)).isEqualTo(RetryOutcome.Refused)
        assertThat(r.retry(A, second)).isEqualTo(RetryOutcome.Refused)
        gate.complete(Unit)
        assertThat(running.await()).isInstanceOf(RetryOutcome.Taken::class.java)
        assertThat(r.running.value).isNull()
        assertThat(asked.map { it.first }).containsExactly(listOf("w1"))
        // Free again once it answered.
        assertThat(r.retry(A, second)).isInstanceOf(RetryOutcome.Taken::class.java)
    }

    @Test
    fun aPageClosedWhileItsRetryRunsNeverCutsTheSigningItsAnswerStillWritesTheRow() = runTest {
        val gate = CompletableDeferred<Unit>().also { signAgainGate = it }
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        val id = add(DidntSignRetry.Staged(listOf("w1"), content))
        val r = retries(this)
        val page = launch { r.retry(A, id) }
        advanceUntilIdle()
        page.cancel()
        gate.complete(Unit)
        advanceUntilIdle()
        assertThat(row(id).state).isEqualTo(DidntSignState.FAILED_AGAIN)
        assertThat(r.running.value).isNull()
    }

    @Test
    fun aRowAlreadyGoneIsNothingToDo() = runTest {
        assertThat(retries(this).retry(A, "row-gone")).isEqualTo(RetryOutcome.Gone)
        assertThat(asked).isEmpty()
    }

    @Test
    fun aRetryActsOnlyUnderTheAccountThatPressedIt() = runTest {
        val mine = add(DidntSignRetry.Staged(listOf("w1"), content), account = B)
        assertThat(retries(this).retry(A, mine)).isEqualTo(RetryOutcome.Gone)
        assertThat(rows.rows(B).map { it.id }).containsExactly(mine)
    }

    /** jakob 2026-12-15: a newer act of its kind pressed since the row's: nothing is signed, and the row leaves. */
    @Test
    fun aRowANewerPressSupersededSignsNothingAndLeaves() = runTest {
        rows.supersede(A, DidntSignKind.PROFILE_CHANGE, at = 20)
        val staged = add(DidntSignRetry.Staged(listOf("w1"), content))
        val unstaged = add(DidntSignRetry.Unstaged(content))

        assertThat(retries(this).retry(A, staged)).isEqualTo(RetryOutcome.Gone)
        assertThat(retries(this).retry(A, unstaged)).isEqualTo(RetryOutcome.Gone)

        assertThat(asked).isEmpty()
        assertThat(server.reads).isEqualTo(0)
        assertThat(feeder.freshRows).isEmpty()
        assertThat(rows.rows(A)).isEmpty()
    }

    /** Superseded while it ran: the row leaves, never `That didn't sign.` on a row that is gone. */
    @Test
    fun aRowSupersededWhileItsRetryRanLeavesAndIsNeverFailedAgain() = runTest {
        val gate = CompletableDeferred<Unit>().also { signAgainGate = it }
        signAgainAnswer = { ids -> ids.map { WriteResult.Failed(it, IOException("offline")) } }
        val id = add(DidntSignRetry.Staged(listOf("w1"), content))
        val running = async { retries(this@runTest).retry(A, id) }
        advanceUntilIdle()
        rows.supersede(A, DidntSignKind.PROFILE_CHANGE, at = 20)
        gate.complete(Unit)

        assertThat(running.await()).isEqualTo(RetryOutcome.Gone)
        assertThat(rows.rows(A)).isEmpty()
    }

    @Test
    fun aTakenRowLandsUnderTheAccountItsRetryWasPressedAs() = runTest {
        val id = add(DidntSignRetry.Staged(listOf("w1"), content))
        retries(this).retry(A, id)
        assertThat(profileKind.landedAs).containsExactly(A)
    }

    private fun done(id: String) = WriteResult.Done(id, WriteState.RELAYING)

    private companion object {
        const val A = "acct-a"
        const val B = "acct-b"
        const val PROFILE_SNACKBAR = "Signed — your profile shows it now, still settling."
        val PROPOSAL = byteArrayOf(1, 2, 3)
    }
}
