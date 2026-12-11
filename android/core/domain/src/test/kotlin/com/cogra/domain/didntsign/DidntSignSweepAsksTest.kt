// The sweep asks before a row with nothing staged expires (seam 650 points 2-3;
// web `sweepDidntSignRows` with `pending`), and the reopen asks once and never
// sends (seam 650 point 1; SigningAfterClose.md:37).

package com.cogra.domain.didntsign

import com.cogra.domain.AuthTokens
import com.cogra.domain.WriteState
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.ScriptedStagedWrites
import com.cogra.domain.testing.ScriptedViewerStagedWrites
import com.cogra.domain.testing.TestDidntSignFeeder
import com.cogra.domain.testing.stagedWrite
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Test

class DidntSignSweepAsksTest {

    private val store = InMemoryDidntSignStore()

    /** Every read of one staged write is counted; any send would throw (ThrowingWriteRepository). */
    private val writes = ScriptedStagedWrites()
    private val rows = DidntSignRows(store, writes)
    private val viewer = ScriptedViewerStagedWrites()
    private val feeder = TestDidntSignFeeder()
    private val reads = SweepReads(listOf(feeder)) { viewer.viewerStagedWrites() }
    private val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", A) }
    private val notLanded = ProfileChangeNotLanded(session)

    private val proposal = byteArrayOf(4, 2)

    private fun unstaged(name: String, pressedAt: Long = 0, feederName: String = "test") = NewDidntSignRow(
        DidntSignKind.PROFILE_CHANGE,
        name,
        DidntSignMark.Person("sol", null),
        pressedAt,
        DidntSignRetry.Unstaged(FeederContent(feederName, 1, proposal)),
    )

    private val due = UNSTAGED_ROW_WINDOW_MS + 1

    private fun leftStaged() =
        unstaged("left").copy(retry = DidntSignRetry.Staged(listOf("w1"), FeederContent("test", 1, proposal)))

    @Test
    fun theSweepAsksTheServerBeforeAnUnstagedRowExpiresAndATakenFirstTryLeavesWithNoCard() = runTest {
        rows.add(A, unstaged("landed"))
        viewer.answer = listOf(stagedWrite("w1", WriteState.LANDED, proposal))
        assertThat(rows.sweep(A, now = due, reads = reads)).isEmpty()
        assertThat(rows.rows(A)).isEmpty()
        assertThat(viewer.reads).isEqualTo(1)
    }

    @Test
    fun anAliveFirstTryIsAdoptedTheRowStaysAndNothingIsSigned() = runTest {
        rows.add(A, unstaged("alive"))
        viewer.answer = listOf(stagedWrite("w1", WriteState.AWAITING_PRE_SIGN, proposal))
        assertThat(rows.sweep(A, now = due, reads = reads)).isEmpty()
        val row = rows.rows(A).single()
        assertThat((row.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        assertThat(feeder.freshRows).isEmpty()
    }

    @Test
    fun withNothingAliveTheRowExpiresIntoItsDidNotLandCard() = runTest {
        rows.add(A, unstaged("none"))
        viewer.answer = listOf(stagedWrite("w9", WriteState.AWAITING_PRE_SIGN, byteArrayOf(7)))
        assertThat(rows.sweep(A, now = due, reads = reads))
            .containsExactly(ExpiredDidntSignRow(DidntSignKind.PROFILE_CHANGE, "none", due))
        assertThat(rows.rows(A)).isEmpty()
    }

    @Test
    fun aReadThatDoesNotAnswerKeepsTheRow() = runTest {
        rows.add(A, unstaged("unknown"))
        viewer.answer = null
        assertThat(rows.sweep(A, now = due, reads = reads)).isEmpty()
        assertThat(rows.rows(A).map { it.name }).containsExactly("unknown")
    }

    @Test
    fun theViewersWritesAreReadOnceAndOnlyWhenARowIsDue() = runTest {
        rows.add(A, unstaged("young", pressedAt = due))
        rows.sweep(A, now = due, reads = reads)
        assertThat(viewer.reads).isEqualTo(0)

        rows.add(A, unstaged("old-1"))
        rows.add(A, unstaged("old-2"))
        rows.sweep(A, now = due, reads = reads)
        assertThat(viewer.reads).isEqualTo(1)
    }

    @Test
    fun aRowWhoseFeederThisBuildLacksExpiresOnTheClockAlone() = runTest {
        rows.add(A, unstaged("orphan", feederName = "gone"))
        assertThat(rows.sweep(A, now = due, reads = reads)).hasSize(1)
        assertThat(viewer.reads).isEqualTo(0)
    }

    // -- The reopen (seam 650 point 1) --

    @Test
    fun theReopenAsksOnceForEachAccountAndNeverSends() = runTest {
        val earlier = DidntSignRows(store, writes).apply { process = "earlier" }
        earlier.markInFlight(A, leftStaged())
        writes.states["w1"] = WriteState.AWAITING_PRE_SIGN
        val reopen = DidntSignReopen(rows, notLanded)

        reopen.askOnce(A)
        reopen.askOnce(A)

        // One read, no send (a send would throw on ThrowingWriteRepository).
        assertThat(writes.reads).containsExactly("w1")
        assertThat(rows.rows(A).single().state).isEqualTo(DidntSignState.FAILED)
    }

    @Test
    fun aProfileChangeTheReopenFindsExpiredRaisesItsCardForThatAccountAlone() = runTest {
        val earlier = DidntSignRows(store, writes).apply { process = "earlier" }
        earlier.markInFlight(A, leftStaged())
        writes.states["w1"] = WriteState.EXPIRED

        DidntSignReopen(rows, notLanded).askOnce(A)

        assertThat(rows.rows(A)).isEmpty()
        assertThat(notLanded.standing.first()).isNotNull()
        session.tokens.value = AuthTokens("b", "r", B)
        assertThat(notLanded.standing.first()).isNull()
        session.tokens.value = AuthTokens("a", "r", A)
        notLanded.dismiss()
        assertThat(notLanded.standing.first()).isNull()
    }

    private companion object {
        const val A = "account-a"
        const val B = "account-b"
    }
}
