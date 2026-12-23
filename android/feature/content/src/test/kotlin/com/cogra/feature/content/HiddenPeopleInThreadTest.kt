// A hidden person in the open thread (ReplyEntry.md:61-71, CommentMenu.md:11,
// :15, :49): their comments out, a door's comment standing, a hide and its Undo
// under the reader's eyes. Every test runs against both APIs: the one whose
// pages still carry a hidden person's comments and the one whose do not.

package com.cogra.feature.content

import com.cogra.domain.ActorRef
import com.cogra.domain.ReaderStanding
import com.cogra.domain.content.SensitiveReveals
import com.cogra.domain.hidden.HiddenComfort
import com.cogra.domain.hidden.HiddenEntry
import com.cogra.domain.hidden.HiddenPerson
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.testing.ThrowingAccountRepository
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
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
import org.junit.runner.RunWith
import org.junit.runners.Parameterized

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(Parameterized::class)
class HiddenPeopleInThreadTest(private val leavesOut: Boolean) {

    private val dispatcher = StandardTestDispatcher()
    private val server = ThreadServer(leavesOut)
    private lateinit var hidden: HiddenSet
    private lateinit var vm: CommentsViewModel

    private val ada = ActorRef("ada", "ada")
    private val bo = ActorRef("bo", "bo")
    private val me = ActorRef("me", "me")

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    /** The thread on p1, opened, at [landOn] when a door named one; everything read. */
    private fun TestScope.open(landOn: String? = null) {
        hidden = server.hiddenSet(CoroutineScope(dispatcher))
        vm = CommentsViewModel(server, SensitiveReveals(), ReaderStanding(), ThrowingAccountRepository(), hidden)
        vm.start("p1")
        landOn?.let(vm.landing::landOn)
        advanceUntilIdle()
    }

    private fun person(who: ActorRef) = HiddenPerson(who.id, who.handle, null, null, redacted = false)

    private fun hide(who: ActorRef, from: String) = hidden.hide(person(who), from)

    private fun undo(who: ActorRef, from: String) =
        hidden.unhide(HiddenEntry(person(who), ThreadServer.JUST_NOW), from, HiddenComfort.UNDO_HIDE)

    private fun thread(): List<String> = vm.state.value.shown().comments.map { it.id }

    private fun branch(id: String): List<String>? = vm.state.value.shown().replyThreads[id]?.items?.map { it.id }

    private fun unfold(id: String) = vm.onLoadMoreReplies(checkNotNull(vm.state.value.standing(id)))

    private fun assertOnce() {
        val held = vm.state.value
        (listOf(held.comments) + held.replyThreads.values.map { it.items }).forEach { rows ->
            assertWithMessage("no comment stands twice").that(rows.map { it.id }).containsNoDuplicates()
        }
    }

    /** ReplyEntry.md:61 — out with every reply under it, and nothing marks the place. */
    @Test
    fun aHiddenPersonsCommentIsOutOfTheThread() = runTest(dispatcher) {
        server.add("c1", bo).add("c2", ada).add("c2-r", bo, under = "c2").add("c3", bo).hideAlready(ada)
        open()
        assertThat(thread()).containsExactly("c3", "c1").inOrder()
    }

    /** ReplyEntry.md:67, :41 — a door at their comment: it stands in its place, landed on, its branch expanded. */
    @Test
    fun aDoorAtAHiddenPersonsCommentLandsOnItInItsPlace() = runTest(dispatcher) {
        server.add("c1", bo).add("c2", ada).add("c2-r", bo, under = "c2").add("c3", bo).hideAlready(ada)
        open(landOn = "c2")
        assertThat(thread()).containsExactly("c3", "c2", "c1").inOrder()
        assertThat(branch("c2")).containsExactly("c2-r")
        assertThat(vm.state.value.landingAt).isEqualTo("c2")
    }

    /** ReplyEntry.md:67 — a reply of theirs under someone else's comment is reached the same way. */
    @Test
    fun aDoorAtAHiddenPersonsReplyLandsOnItInItsPlace() = runTest(dispatcher) {
        server.add("c1", bo).add("r1", bo, under = "c1").add("r2", ada, under = "c1").add("r3", me, under = "c1")
        server.add("c2", bo).hideAlready(ada)
        open(landOn = "r2")
        assertThat(branch("c1")).containsExactly("r1", "r2", "r3").inOrder()
        assertThat(vm.state.value.landingAt).isEqualTo("c1")
    }

    /** ReplyEntry.md:69 — a door into the branch under their comment: the branch stands, their comment included. */
    @Test
    fun aDoorIntoTheBranchUnderTheirCommentStandsTheParentToo() = runTest(dispatcher) {
        server.add("c1", bo).add("c2", ada).add("r1", bo, under = "c2").add("r2", me, under = "c2").add("c3", bo)
        server.hideAlready(ada)
        open(landOn = "r2")
        assertThat(thread()).containsExactly("c3", "c2", "c1").inOrder()
        assertThat(branch("c2")).containsExactly("r1", "r2").inOrder()
        assertThat(vm.state.value.landingAt).isEqualTo("c2")
    }

    /** ReplyEntry.md:71 — only the reached comment stands: their others stay out, in its own branch too. */
    @Test
    fun theirOtherCommentsStayOutWhenADoorReachesOne() = runTest(dispatcher) {
        server.add("c1", ada).add("c2", ada).add("r1", ada, under = "c2").add("r2", bo, under = "c2").add("c3", bo)
        server.hideAlready(ada)
        open(landOn = "r2")
        assertThat(thread()).containsExactly("c3", "c2").inOrder()
        assertThat(branch("c2")).containsExactly("r2")
    }

    /** ReplyEntry.md:11, :67 — far down the thread it still stands between the comments around it. */
    @Test
    fun aReachedCommentPagesDownStandsBetweenItsNeighbours() = runTest(dispatcher) {
        repeat(30) { server.add("old$it", bo) }
        server.add("theirs", ada)
        repeat(30) { server.add("new$it", bo) }
        server.hideAlready(ada)
        open(landOn = "theirs")
        val rows = thread()
        val at = rows.indexOf("theirs")
        assertThat(rows.subList(at - 1, at + 2)).containsExactly("new0", "theirs", "old29").inOrder()
        assertOnce()
    }

    /** CommentMenu.md:11 — at the tap, each with every reply under it, the reader's own among them (ReplyEntry.md:65). */
    @Test
    fun aHideTakesTheirCommentsOutAtTheTap() = runTest(dispatcher) {
        server.add("c1", bo).add("c2", ada).add("mine", me, under = "c2").add("c3", bo)
        server.add("r1", ada, under = "c3").add("r2", bo, under = "c3")
        open()
        unfold("c2")
        unfold("c3")
        advanceUntilIdle()

        val gate = CompletableDeferred<Unit>().also { server.gate = it }
        hide(ada, from = "c2")
        advanceUntilIdle()
        assertThat(thread()).containsExactly("c3", "c1").inOrder()
        gate.complete(Unit)

        advanceUntilIdle()
        assertThat(thread()).containsExactly("c3", "c1").inOrder()
        assertThat(branch("c3")).containsExactly("r2")
        assertOnce()
    }

    /** CommentMenu.md:49 — an Undo brings the comments and every reply back to their places, at the tap. */
    @Test
    fun anUndoPutsThemBackInTheirPlaces() = runTest(dispatcher) {
        server.add("c1", bo).add("c2", ada).add("mine", me, under = "c2").add("c3", bo)
        server.add("r1", ada, under = "c3").add("r2", bo, under = "c3")
        open()
        unfold("c2")
        unfold("c3")
        advanceUntilIdle()
        hide(ada, from = "c2")
        advanceUntilIdle()

        val gate = CompletableDeferred<Unit>().also { server.gate = it }
        undo(ada, from = "c2")
        advanceUntilIdle()
        repeat(2) {
            assertThat(thread()).containsExactly("c3", "c2", "c1").inOrder()
            assertThat(branch("c2")).containsExactly("mine")
            assertThat(branch("c3")).containsExactly("r1", "r2").inOrder()
            gate.complete(Unit)
            advanceUntilIdle()
        }
        assertThat(vm.state.value.aside).isEmpty()
        assertOnce()
    }

    /** CommentMenu.md:49 — the last comments of the thread come back too, not left behind a further page. */
    @Test
    fun anUndoPutsTheThreadsLastRowsBack() = runTest(dispatcher) {
        repeat(5) { server.add("theirs$it", ada) }
        repeat(18) { server.add("c$it", bo) }
        open()
        vm.loadMore()
        advanceUntilIdle()
        val before = thread()
        hide(ada, from = "theirs0")
        advanceUntilIdle()
        undo(ada, from = "theirs0")
        advanceUntilIdle()
        assertThat(thread()).containsExactlyElementsIn(before).inOrder()
        assertThat(before).hasSize(23)
    }

    /** ReplyEntry.md:63 — the counts in the thread count what the reader can see, once the hide is taken. */
    @Test
    fun theThreadsCountsAreReadAgain() = runTest(dispatcher) {
        server.add("c1", bo).add("r1", ada, under = "c1").add("r2", bo, under = "c1").add("c2", ada)
        open()
        server.asked.clear()
        hide(ada, from = "c2")
        advanceUntilIdle()
        assertThat(server.asked).contains("thread p1")
        assertThat(vm.state.value.standing("c1")?.replyCount).isEqualTo(if (leavesOut) 1 else 2)
        assertThat(vm.state.value.total).isEqualTo(if (leavesOut) 2 else 4)
    }

    /** CommentMenu.md:11 — a Hide tapped on the comment the thread was opened at takes it out like any other. */
    @Test
    fun aHideTapsTheReachedCommentOutToo() = runTest(dispatcher) {
        server.add("c1", bo).add("c2", ada).add("c3", bo)
        open(landOn = "c2")
        hide(ada, from = "c2")
        advanceUntilIdle()
        assertThat(thread()).containsExactly("c3", "c1").inOrder()
    }

    /** CommentMenu.md:15 — a hide that does not go through puts them back and re-reads nothing. */
    @Test
    fun aFailedHidePutsThemBack() = runTest(dispatcher) {
        server.add("c1", bo).add("c2", ada)
        open()
        server.asked.clear()
        server.hidesDown = 1
        hide(ada, from = "c2")
        advanceUntilIdle()
        assertThat(thread()).containsExactly("c2", "c1").inOrder()
        assertThat(server.asked).isEmpty()
    }

    /** CommentMenu.md:21 — a failed Undo leaves them hidden, the row it was made from back to say so. */
    @Test
    fun aFailedUndoBringsBackTheRowThatSaysSo() = runTest(dispatcher) {
        server.add("c1", ada).add("c2", ada).add("c3", bo)
        open()
        hide(ada, from = "c2")
        advanceUntilIdle()
        server.hidesDown = 1
        undo(ada, from = "c2")
        advanceUntilIdle()
        assertThat(thread()).containsExactly("c3", "c2").inOrder()
    }

    /** One page of the re-read does not answer: nothing of it lands, and the thread is read again when raised. */
    @Test
    fun aReReadThatDoesNotAnswerLeavesTheThreadWhole() = runTest(dispatcher) {
        repeat(30) { server.add("c$it", if (it % 7 == 0) ada else bo) }
        open()
        vm.loadMore()
        advanceUntilIdle()
        val stood = thread().filter { it.removePrefix("c").toInt() % 7 != 0 }

        server.threadDown = 1
        hide(ada, from = "c7")
        advanceUntilIdle()
        assertThat(thread()).containsExactlyElementsIn(stood).inOrder()

        server.asked.clear()
        vm.start("p1")
        advanceUntilIdle()
        assertThat(server.asked).contains("thread p1")
        assertThat(thread()).containsExactlyElementsIn(stood).inOrder()
        assertOnce()
    }

    /** A further page asked for while the hide is taken lands on the thread as re-read: nothing twice, nothing lost. */
    @Test
    fun aFurtherPageAskedDuringTheHideMixesNothing() = runTest(dispatcher) {
        repeat(50) { server.add("c$it", if (it % 3 == 0) ada else bo) }
        open()
        val gate = CompletableDeferred<Unit>()
        server.gate = gate
        vm.loadMore()
        dispatcher.scheduler.runCurrent()
        hide(ada, from = "c48")
        dispatcher.scheduler.runCurrent()
        server.gate = null
        gate.complete(Unit)
        advanceUntilIdle()
        while (vm.state.value.hasMore) {
            vm.loadMore()
            advanceUntilIdle()
        }
        assertThat(thread()).containsExactlyElementsIn((49 downTo 0).filter { it % 3 != 0 }.map { "c$it" }).inOrder()
        assertOnce()
    }

    /** A read of the thread before answers nothing into the one that stands now. */
    @Test
    fun aLateReadOfAnotherPostsThreadLandsNowhere() = runTest(dispatcher) {
        server.add("c1", bo).add("other", bo, postId = "p2")
        val gate = CompletableDeferred<Unit>()
        server.gate = gate
        open()
        server.gate = null
        vm.start("p2")
        advanceUntilIdle()
        gate.complete(Unit)
        advanceUntilIdle()
        assertThat(thread()).containsExactly("other")
    }

    /** ReplyEntry.md:69 — a reply signed under the reached comment comes back to it, in its open branch. */
    @Test
    fun aReplySignedUnderTheReachedCommentFindsIt() = runTest(dispatcher) {
        server.add("c1", bo).add("c2", ada).add("r1", bo, under = "c2").hideAlready(ada)
        open(landOn = "c2")
        server.add("mine", me, under = "c2")
        vm.onCommentLanded("c2")
        advanceUntilIdle()
        assertThat(thread()).containsExactly("c2", "c1").inOrder()
        assertThat(branch("c2")).containsExactly("r1", "mine").inOrder()
    }

    /** A pull keeps what the door reached, and the branch down to it. */
    @Test
    fun aPullKeepsTheReachedReply() = runTest(dispatcher) {
        server.add("c1", bo).add("r1", ada, under = "c1").add("c2", ada).add("r2", me, under = "c2").hideAlready(ada)
        open(landOn = "r2")
        vm.refresh()
        advanceUntilIdle()
        assertThat(thread()).containsExactly("c2", "c1").inOrder()
    }

    /** A door at a comment nobody hides lands as ever, and pages no further than it must. */
    @Test
    fun aDoorAtAnyoneElsesCommentLandsAsItDid() = runTest(dispatcher) {
        server.add("c1", bo).add("r1", bo, under = "c1").add("c2", bo)
        open(landOn = "r1")
        assertThat(thread()).containsExactly("c2", "c1").inOrder()
        assertThat(branch("c1")).containsExactly("r1")
        assertThat(vm.state.value.landingAt).isEqualTo("c1")
        assertThat(vm.state.value.aside).isEmpty()
    }

    companion object {
        @JvmStatic
        @Parameterized.Parameters(name = "pages leave hidden people out: {0}")
        fun servers(): List<Boolean> = listOf(false, true)
    }
}
