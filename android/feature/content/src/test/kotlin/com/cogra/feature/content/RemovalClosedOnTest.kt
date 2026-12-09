// THE REMOVAL CLOSED ON (round 83, item 18 and H1's thread part;
// FeedRemoveConfirm.md:21-37, RemoveConfirm.md:21-37, CommentRemoveConfirm.md
// :21-37): the dialog closed while the removal is out lets the removal go on,
// its wait and its failure on the node's own row, with Retry from there.

package com.cogra.feature.content

import com.cogra.core.designsystem.RowLineState
import com.cogra.domain.Outcome
import com.cogra.domain.removal.RemovalKind
import com.cogra.domain.removal.RemoveContent
import com.cogra.domain.removal.RemovedMarks
import com.cogra.domain.testing.ScriptedRemovalRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class RemovalClosedOnTest {

    private val dispatcher = StandardTestDispatcher()
    private val repo = ScriptedRemovalRepository()
    private val marks = RemovedMarks()
    private lateinit var viewModel: RemoveViewModel
    private var retried = 0

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        viewModel = RemoveViewModel(RemoveContent(repo, marks), marks)
    }

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun line(late: Boolean = false) = viewModel.state.value.rowLine("p1", late) { retried++ }

    /** Remove pressed, then the dialog closed while the removal is out. */
    private fun TestScope.closedWhileOut(): CompletableDeferred<Unit> {
        val hold = CompletableDeferred<Unit>()
        repo.hold = hold
        viewModel.remove(RemovalKind.Post, "p1", "rec:p1")
        advanceUntilIdle()
        viewModel.dismissed("p1")
        return hold
    }

    // :23 — closed while out: the removal goes on and the row reads Removing… at once.
    @Test
    fun closingWhileOutLetsTheRemovalGoOnAndTheRowWait() = runTest(dispatcher) {
        val hold = closedWhileOut()
        assertThat(viewModel.state.value.working).isEqualTo("p1")
        assertThat(line()).isEqualTo(RowLineState.Removing)
        hold.complete(Unit)
        advanceUntilIdle()
        assertThat(repo.records).containsExactly("rec:p1")
    }

    // :25 — taken with the dialog closed: the line goes and the node wears its mark; nothing to close.
    @Test
    fun aTakenRemovalClosedOnLeavesTheMarkAndNoLine() = runTest(dispatcher) {
        val hold = closedWhileOut()
        hold.complete(Unit)
        advanceUntilIdle()
        assertThat(line()).isNull()
        assertThat(viewModel.state.value.taken).isNull()
        assertThat(viewModel.marks.value).containsKey("p1")
    }

    // :27, :31 — not through: the row's failure with Retry, which asks the same removal again.
    @Test
    fun aFailedRemovalClosedOnStandsOnTheRowAndRetriesFromThere() = runTest(dispatcher) {
        repo.answers += Outcome.Failed(IOException("offline"))
        val hold = closedWhileOut()
        hold.complete(Unit)
        advanceUntilIdle()
        val failed = line()
        assertThat(failed).isInstanceOf(RowLineState.DidntGoThrough::class.java)
        (failed as RowLineState.DidntGoThrough).onRetry()
        assertThat(retried).isEqualTo(1)

        repo.hold = null
        viewModel.retryFromRow("p1")
        // :31 — Removing… only once the retry is 200ms late.
        assertThat(line(late = false)).isNull()
        assertThat(line(late = true)).isEqualTo(RowLineState.Removing)
        advanceUntilIdle()
        assertThat(repo.records).containsExactly("rec:p1", "rec:p1")
        assertThat(line()).isNull()
        assertThat(viewModel.marks.value).containsKey("p1")
    }

    // :33 — a failure in the dialog, then closed: nothing is removed and no line stands.
    @Test
    fun closingAFailedDialogLeavesNoLine() = runTest(dispatcher) {
        repo.answers += Outcome.Failed(IOException("offline"))
        viewModel.remove(RemovalKind.Post, "p1", "rec:p1")
        advanceUntilIdle()
        viewModel.dismissed("p1")
        assertThat(line()).isNull()
        assertThat(viewModel.state.value.failed).isEmpty()
    }

    // :35 — raised again over a removal still out: the dialog's again, no second removal asked.
    @Test
    fun raisedAgainWhileOutTheDialogTakesItBack() = runTest(dispatcher) {
        val hold = closedWhileOut()
        viewModel.reopened("p1")
        assertThat(line()).isNull()
        viewModel.remove(RemovalKind.Post, "p1", "rec:p1")
        hold.complete(Unit)
        advanceUntilIdle()
        assertThat(repo.records).containsExactly("rec:p1")
        // :37 — taken under the raised dialog: the dialog closes on it.
        assertThat(viewModel.state.value.taken).isEqualTo("p1")
    }

    // A failed removal closed on, raised again, is forgotten for a fresh asking.
    @Test
    fun raisedAgainAfterAFailureClosedOnAsksAfresh() = runTest(dispatcher) {
        repo.answers += Outcome.Failed(IOException("offline"))
        val hold = closedWhileOut()
        hold.complete(Unit)
        advanceUntilIdle()
        viewModel.reopened("p1")
        assertThat(line()).isNull()
        assertThat(viewModel.state.value.failed).isEmpty()
    }
}
