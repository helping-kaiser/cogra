// The rows' life (DidntSign.md:5, :61; seam 650 points 1-3): newest first, per
// account, the sweep that lets the server retire a row, the hour of a row
// with nothing staged, and an act closed while it signed asked after once.

package com.cogra.domain.didntsign

import com.cogra.crypto.Family
import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.ScriptedStagedWrites
import com.cogra.domain.testing.ThrowingWriteRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

class DidntSignRowsTest {

    private val store = InMemoryDidntSignStore()
    private val writes = ScriptedStagedWrites()
    private val rows = DidntSignRows(store, writes)

    private val content = FeederContent("profile", 1, byteArrayOf(1, 2))

    private fun row(
        name: String,
        pressedAt: Long,
        retry: DidntSignRetry = DidntSignRetry.Staged(listOf("w-$name"), content),
        kind: DidntSignKind = DidntSignKind.PROFILE_CHANGE,
    ) = NewDidntSignRow(kind, name, DidntSignMark.Person("sol", null), pressedAt, retry)

    @Test
    fun rowsStandNewestFirstAndTwoPressesInOneMillisecondByTheirWriteOrder() = runTest {
        rows.add(A, row("first", pressedAt = 10))
        rows.add(A, row("tie-early", pressedAt = 20))
        rows.add(A, row("tie-late", pressedAt = 20))
        assertThat(rows.rows(A).map { it.name }).containsExactly("tie-late", "tie-early", "first").inOrder()
    }

    @Test
    fun aRowStandsUnderTheAccountThatPressedItAlone() = runTest {
        rows.add(A, row("mine", 10))
        rows.add(B, row("theirs", 10))
        store.signedIn.value = A
        assertThat(rows.watch().first().map { it.name }).containsExactly("mine")
        store.signedIn.value = B
        assertThat(rows.watch().first().map { it.name }).containsExactly("theirs")
        store.signedIn.value = null
        assertThat(rows.watch().first()).isEmpty()
    }

    @Test
    fun anInFlightEntryIsNoRowAndIsNeverCounted() = runTest {
        rows.markInFlight(A, row("closed", 10))
        store.signedIn.value = A
        assertThat(rows.rows(A)).isEmpty()
        assertThat(rows.watch().first()).isEmpty()
    }

    @Test
    fun theSweepLetsATakenRowLeaveWithNoCard() = runTest {
        rows.add(A, row("taken", 10))
        writes.states["w-taken"] = WriteState.RELAYING
        assertThat(rows.sweep(A, now = 20)).isEmpty()
        assertThat(rows.rows(A)).isEmpty()
    }

    @Test
    fun theSweepTurnsAnExpiredRowIntoItsDidNotLandCard() = runTest {
        rows.add(A, row("gone", 10, kind = DidntSignKind.POST))
        writes.states["w-gone"] = WriteState.EXPIRED
        assertThat(rows.sweep(A, now = 20)).containsExactly(ExpiredDidntSignRow(DidntSignKind.POST, "gone", 20))
        assertThat(rows.rows(A)).isEmpty()
    }

    @Test
    fun theSweepReadsAReapedWriteAsExpired() = runTest {
        rows.add(A, row("reaped", 10))
        writes.states["w-reaped"] = null
        assertThat(rows.sweep(A, now = 20).map { it.name }).containsExactly("reaped")
    }

    @Test
    fun theSweepKeepsAnOpenRowAnUnconfirmedRowAndOneWhoseReadDidNotAnswer() = runTest {
        rows.add(A, row("open", 10))
        rows.add(A, row("unconfirmed", 11))
        rows.add(A, row("silent", 12))
        writes.states["w-open"] = WriteState.AWAITING_APPROVAL
        writes.states["w-unconfirmed"] = WriteState.APPROVAL_UNCONFIRMED
        assertThat(rows.sweep(A, now = 20)).isEmpty()
        assertThat(rows.rows(A).map { it.name }).containsExactly("silent", "unconfirmed", "open").inOrder()
        assertThat(store.removeCalls).isEqualTo(0)
    }

    @Test
    fun aRowWithNothingStagedLeavesAboutAnHourAfterItsPressWithNoServerRead() = runTest {
        val unstaged = DidntSignRetry.Unstaged(content)
        rows.add(A, row("young", pressedAt = 1_000, retry = unstaged))
        rows.add(A, row("due", pressedAt = 0, retry = unstaged))
        val expired = rows.sweep(A, now = UNSTAGED_ROW_WINDOW_MS)
        assertThat(expired.map { it.name }).containsExactly("due")
        assertThat(rows.rows(A).map { it.name }).containsExactly("young")
        assertThat(writes.reads).isEmpty()
    }

    // DidntSign.md:31 (jakob 2026-12-11, backlog 398; round 88): every row turns into its
    // act's did-not-land card about an hour from its press, whether or not anything of it
    // reached the server; a write the server took, or one it could not be asked about,
    // keeps the row.
    @Test
    fun aRowOfAnyKindStillWaitingPastTheHourTurnsIntoItsCard() = runTest {
        rows.add(A, row("change", pressedAt = 0))
        rows.add(A, row("post", pressedAt = 0, kind = DidntSignKind.POST))
        rows.add(A, row("comment", pressedAt = 0, kind = DidntSignKind.COMMENT))
        rows.add(A, row("landing", pressedAt = 0))
        rows.add(A, row("silent", pressedAt = 0))
        rows.add(A, row("young", pressedAt = 1_000))
        writes.states["w-change"] = WriteState.APPROVAL_UNCONFIRMED
        writes.states["w-post"] = WriteState.AWAITING_APPROVAL
        writes.states["w-comment"] = WriteState.AWAITING_APPROVAL
        writes.states["w-landing"] = WriteState.RELAYING
        writes.states["w-young"] = WriteState.AWAITING_APPROVAL
        val expired = rows.sweep(A, now = UNSTAGED_ROW_WINDOW_MS)
        assertThat(expired.map { it.name }).containsExactly("change", "post", "comment")
        assertThat(rows.rows(A).map { it.name }).containsExactly("young", "silent")
    }

    /** jakob 2026-12-15: a newer profile change's press takes every older one's entries, of every state. */
    @Test
    fun supersedeTakesEveryOlderEntryOfTheKindAloneAndKeepsTheNewestPress() = runTest {
        rows.add(A, row("failed", 10))
        rows.add(A, row("again", 11), DidntSignState.FAILED_AGAIN)
        rows.add(A, row("refused", 12, DidntSignRetry.None), DidntSignState.PICTURE_REFUSED)
        rows.markInFlight(A, row("closed", 13))
        rows.add(A, row("newer", 30))
        rows.add(A, row("post", 10, kind = DidntSignKind.POST))
        rows.add(B, row("theirs", 10))

        rows.supersede(A, DidntSignKind.PROFILE_CHANGE, 20)
        // An older press never moves the mark back.
        rows.supersede(A, DidntSignKind.PROFILE_CHANGE, 15)

        assertThat(store.entries(A).map { it.row.name }).containsExactly("newer", "post")
        assertThat(rows.rows(B).map { it.name }).containsExactly("theirs")
        assertThat(store.newestPress(A, DidntSignKind.PROFILE_CHANGE)).isEqualTo(20)
        assertThat(store.newestPress(B, DidntSignKind.PROFILE_CHANGE)).isNull()
    }

    /**
     * A straggler written after a newer press leaves at the sweep with no read
     * and NO card — decided before the hour rule could turn it into one.
     */
    @Test
    fun theSweepTakesASupersededStragglerWithNoReadAndNoCardBeforeTheHourRule() = runTest {
        rows.supersede(A, DidntSignKind.PROFILE_CHANGE, at = 5)
        rows.add(A, row("straggler", pressedAt = 0))
        rows.add(A, row("unstaged", pressedAt = 0, DidntSignRetry.Unstaged(content)))
        rows.add(A, row("post", pressedAt = 0, DidntSignRetry.Unstaged(content), kind = DidntSignKind.POST))
        writes.states["w-straggler"] = WriteState.AWAITING_APPROVAL

        val expired = rows.sweep(A, now = UNSTAGED_ROW_WINDOW_MS)

        assertThat(expired.map { it.name }).containsExactly("post")
        assertThat(rows.rows(A)).isEmpty()
        assertThat(writes.reads).isEmpty()
    }

    /** An entry left in flight by an earlier process, superseded since: it never becomes a row, and no card. */
    @Test
    fun aSupersededEntryLeftInFlightIsNeverARowAndNoCard() = runTest {
        rows.supersede(A, DidntSignKind.PROFILE_CHANGE, at = 5)
        rows.markInFlight(A, row("left", pressedAt = 0))
        rows.process = "a later process"
        writes.states["w-left"] = WriteState.EXPIRED

        assertThat(rows.resolveInFlight(A, now = 20)).isEmpty()
        assertThat(store.entries(A)).isEmpty()
        assertThat(writes.reads).isEmpty()
    }

    // DidntSign.md:39, :57, :65 (round 88): the close-time verdict of a signing with no
    // answer — never the reopen's, which reads an unanswered read as no word back.
    @Test
    fun theCloseTimeVerdictReadsAnUnansweredReadAsAPlainFailure() {
        assertThat(closedOfflineVerdict(listOf(WriteFate.TAKEN, WriteFate.TAKEN))).isEqualTo(InFlightVerdict.TAKEN)
        assertThat(closedOfflineVerdict(listOf(WriteFate.EXPIRED, WriteFate.OPEN))).isEqualTo(InFlightVerdict.EXPIRED)
        assertThat(closedOfflineVerdict(listOf(WriteFate.UNCONFIRMED))).isEqualTo(InFlightVerdict.NO_WORD_BACK)
        assertThat(closedOfflineVerdict(listOf(WriteFate.OPEN))).isEqualTo(InFlightVerdict.FAILED)
        assertThat(closedOfflineVerdict(listOf(WriteFate.UNKNOWN))).isEqualTo(InFlightVerdict.FAILED)
        assertThat(closedOfflineVerdict(emptyList())).isEqualTo(InFlightVerdict.FAILED)
        // The reopen's verdict is the other reading of an unanswered read.
        assertThat(inFlightVerdict(listOf(WriteFate.UNKNOWN))).isEqualTo(InFlightVerdict.NO_WORD_BACK)
    }

    @Test
    fun theUnstagedWindowIsThePreparedActsHour() {
        // STAGED_WRITE_GC_EPOCHS = 1200 at a 3-second epoch clock (development.md).
        assertThat(UNSTAGED_ROW_WINDOW_MS).isEqualTo(3_600_000L)
    }

    @Test
    fun aRowChangedWhileTheSweepReadStaysForTheNextSweep() = runTest {
        val rowId = rows.add(A, row("racing", 10))
        val racing = object : ThrowingWriteRepository() {
            override suspend fun stagedWrite(id: String): Outcome<StagedWriteView?> {
                // A Retry answers while the sweep waits on the server.
                rows.update(A, rowId, state = DidntSignState.FAILED_AGAIN)
                return Outcome.Success(null)
            }
        }
        DidntSignRows(store, racing).sweep(A, now = 20)
        assertThat(rows.rows(A).single().state).isEqualTo(DidntSignState.FAILED_AGAIN)
    }

    @Test
    fun theSweepNeverTouchesAnotherAccountsRows() = runTest {
        rows.add(B, row("theirs", 10))
        writes.states["w-theirs"] = WriteState.LANDED
        rows.sweep(A, now = 20)
        assertThat(rows.rows(B).map { it.name }).containsExactly("theirs")
    }

    @Test
    fun theSweepLeavesAnInFlightEntryToTheReopensOneRead() = runTest {
        rows.markInFlight(A, row("closed", 10))
        writes.states["w-closed"] = WriteState.EXPIRED
        assertThat(rows.sweep(A, now = 20)).isEmpty()
        assertThat(store.entries(A)).hasSize(1)
    }

    @Test
    fun anInFlightEntryOfThisProcessIsNeverResolvedByItsOwnProcess() = runTest {
        rows.markInFlight(A, row("running", 10))
        writes.states["w-running"] = WriteState.EXPIRED
        assertThat(rows.resolveInFlight(A, now = 20)).isEmpty()
        assertThat(writes.reads).isEmpty()
        assertThat(store.entries(A).single().row.state).isEqualTo(DidntSignState.IN_FLIGHT)
    }

    @Test
    fun anInFlightEntryTakenOrFailedByItsRunnerGoesOrBecomesARow() = runTest {
        rows.markInFlight(A, row("taken", 10)).taken()
        val failed = rows.markInFlight(A, row("failed", 11))
        failed.update(DidntSignRetry.Staged(listOf("w-new"), content))
        failed.failed()
        val stood = rows.rows(A).single()
        assertThat(stood.name).isEqualTo("failed")
        assertThat(stood.state).isEqualTo(DidntSignState.FAILED)
        assertThat(stood.retry.writeIds).containsExactly("w-new")
        assertThat(store.entries(A).single().process).isNull()
    }

    @Test
    fun anInFlightEntryLeftByAnEarlierProcessIsAskedAfterOnceAndBecomesWhatTheServerSays() = runTest {
        rows.markInFlight(A, row("taken", 10))
        rows.markInFlight(A, row("expired", 11, kind = DidntSignKind.POST))
        rows.markInFlight(A, row("unconfirmed", 12))
        rows.markInFlight(A, row("silent", 13))
        rows.markInFlight(A, row("open", 14))
        writes.states["w-taken"] = WriteState.LANDED
        writes.states["w-expired"] = WriteState.EXPIRED
        writes.states["w-unconfirmed"] = WriteState.APPROVAL_UNCONFIRMED
        writes.states["w-open"] = WriteState.AWAITING_PRE_SIGN

        rows.process = "a later process"
        val expired = rows.resolveInFlight(A, now = 99)

        assertThat(expired).containsExactly(ExpiredDidntSignRow(DidntSignKind.POST, "expired", 99))
        val states = rows.rows(A).associate { it.name to it.state }
        assertThat(states).containsExactly(
            "unconfirmed",
            DidntSignState.NO_WORD_BACK,
            "silent",
            DidntSignState.NO_WORD_BACK,
            "open",
            DidntSignState.FAILED,
        )
        assertThat(writes.reads).hasSize(5)

        // Asked once: the rows it made are rows now, and a second open reads nothing.
        writes.reads.clear()
        assertThat(rows.resolveInFlight(A, now = 100)).isEmpty()
        assertThat(writes.reads).isEmpty()
    }

    @Test
    fun anInFlightEntryWithNothingStagedBecomesAPlainRowWithNoRead() = runTest {
        rows.markInFlight(A, row("unsent", 10, retry = DidntSignRetry.Unstaged(content)))
        rows.process = "a later process"
        rows.resolveInFlight(A, now = 20)
        assertThat(rows.rows(A).single().state).isEqualTo(DidntSignState.FAILED)
        assertThat(writes.reads).isEmpty()
    }

    @Test
    fun writeFatesMapTheServersStates() {
        fun fate(state: WriteState?) = writeFateOf(Outcome.Success(state?.let { scripted(it) }))
        assertThat(fate(WriteState.LANDED)).isEqualTo(WriteFate.TAKEN)
        assertThat(fate(WriteState.RELAYING)).isEqualTo(WriteFate.TAKEN)
        assertThat(fate(WriteState.EXPIRED)).isEqualTo(WriteFate.EXPIRED)
        assertThat(fate(null)).isEqualTo(WriteFate.EXPIRED)
        assertThat(fate(WriteState.APPROVAL_UNCONFIRMED)).isEqualTo(WriteFate.UNCONFIRMED)
        assertThat(fate(WriteState.AWAITING_APPROVAL)).isEqualTo(WriteFate.OPEN)
        assertThat(fate(WriteState.UNKNOWN)).isEqualTo(WriteFate.OPEN)
        assertThat(writeFateOf(Outcome.Failed(IOException("down")))).isEqualTo(WriteFate.UNKNOWN)
    }

    // DidntSign.md:13: the kept batch's row is named by its count, singular for one.
    @Test
    fun theKeptBatchIsNamedByItsCount() {
        assertThat(keptPicksName(4)).isEqualTo("4 kept picks")
        assertThat(keptPicksName(1)).isEqualTo("1 kept pick")
    }

    @Test
    fun theKindsWordsAreTheBoards() {
        // DidntSign.md:7: "the kind one of Post, Comment, Edit, Opinion, Walk-back, Vouch or Profile change".
        val words = DidntSignKind.entries.mapNotNull { it.word }
        assertThat(words)
            .containsExactly("Post", "Comment", "Edit", "Opinion", "Walk-back", "Vouch", "Profile change")
            .inOrder()
        assertThat(DidntSignKind.KEPT_BATCH.word).isNull()
    }

    // ------------------------------------------- the rows turn into their cards

    /** ComposeExpired.md:17. Mutation: the expired row removed without its card raised (or the card in memory). */
    @Test
    fun anExpiredRowLeavesAndItsCardStandsInTheStore() = runTest {
        rows.add(A, row("gone", 10, kind = DidntSignKind.COMMENT))
        writes.states["w-gone"] = null
        assertThat(rows.sweep(A, now = 20)).containsExactly(ExpiredDidntSignRow(DidntSignKind.COMMENT, "gone", 20))
        assertThat(rows.rows(A)).isEmpty()
        assertThat(store.cardsOf(A).map { it.kind to it.name }).containsExactly(DidntSignKind.COMMENT to "gone")
    }

    /** Mutation: a card raised for every expired verdict, whatever the removal did (the old `expired +=`). */
    @Test
    fun aRowChangedWhileTheSweepReadRaisesNoCard() = runTest {
        val rowId = rows.add(A, row("racing", 10))
        val racing = object : ThrowingWriteRepository() {
            override suspend fun stagedWrite(id: String): Outcome<StagedWriteView?> {
                rows.update(A, rowId, state = DidntSignState.FAILED_AGAIN)
                return Outcome.Success(null)
            }
        }
        assertThat(DidntSignRows(store, racing).sweep(A, now = 20)).isEmpty()
        assertThat(rows.rows(A).single().state).isEqualTo(DidntSignState.FAILED_AGAIN)
        assertThat(store.cardsOf(A)).isEmpty()
    }

    /** SigningAfterClose.md:41. Mutation: the reopen's cards filtered to the profile change alone (as before). */
    @Test
    fun theReopenTurnsAnExpiredPostOrProfileChangeInFlightIntoItsCardAndAnotherKindIntoNone() = runTest {
        rows.markInFlight(A, row("a post", 10, kind = DidntSignKind.POST))
        rows.markInFlight(A, row("a change", 11, kind = DidntSignKind.PROFILE_CHANGE))
        rows.markInFlight(A, row("a reply", 12, kind = DidntSignKind.COMMENT))
        writes.states["w-a post"] = WriteState.EXPIRED
        writes.states["w-a change"] = WriteState.EXPIRED
        writes.states["w-a reply"] = WriteState.EXPIRED
        rows.process = "a later process"

        rows.resolveInFlight(A, now = 50)

        assertThat(store.entries(A)).isEmpty()
        // Q2 stays as before: no card for a kind other than a post or a profile change.
        assertThat(store.cardsOf(A).map { it.kind }).containsExactly(DidntSignKind.POST, DidntSignKind.PROFILE_CHANGE)
    }

    /** Condition 2. Mutation: `expired()` as `taken()` plus a separate raise. */
    @Test
    fun anInFlightEntryThatExpiresLeavesWithItsCardInOneStep() = runTest {
        val entry = rows.markInFlight(A, row("a change", 10, kind = DidntSignKind.PROFILE_CHANGE))
        val removes = store.removeCalls
        entry.expired(at = 40)
        assertThat(store.removeCalls).isEqualTo(removes)
        assertThat(store.entries(A)).isEmpty()
        assertThat(store.cardsOf(A).single().at).isEqualTo(40)
    }

    private fun scripted(state: WriteState) = StagedWriteView("x", state, Family.OPINION, ByteArray(0), null, null)

    private companion object {
        const val A = "11111111-1111-4111-8111-111111111111"
        const val B = "22222222-2222-4222-8222-222222222222"
    }
}
