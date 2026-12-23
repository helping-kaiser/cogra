package com.cogra.feature.content

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.CommentPage
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.ReaderStanding
import com.cogra.domain.content.SensitiveReveals
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingHiddenRepository
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.testComment
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * AN APPLICANT'S TWO DOORS INTO THE THREAD'S COMPOSER (ReplyEntry.md:25-29;
 * PR-103): `Add a comment` and a comment's Reply answer `You can comment once
 * you're in.` on the sheet's own snackbar and never open the composer. A
 * member's doors are unchanged; a guest's foot keeps its join entry.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class ThreadCommentLockTest {

    @get:Rule
    val compose = createComposeRule()

    private var added = 0
    private var joins = 0
    private val repliedTo = mutableListOf<String>()

    @Composable
    private fun Thread(locked: Boolean, signedIn: Boolean? = true, lender: ActorRef? = null) {
        CommentsSheet(
            state = CommentsUiState(
                loading = false,
                comments = listOf(testComment("c1")),
                commentLocked = locked,
                lender = lender,
            ),
            viewerId = null,
            signedIn = signedIn,
            onDismiss = {},
            onLoadMoreComments = {},
            onAddComment = { added++ },
            onReplyTo = { repliedTo += it.id },
            onEditComment = {},
            onCommentSignedShown = {},
            onLoadMoreReplies = {},
            onReveal = { _, _ -> },
            onOpenActor = {},
            onOpenTopic = {},
            onOpenPost = {},
            onReference = {},
            onLicense = {},
            onSignInOrJoin = { joins++ },
        )
    }

    private fun waitForLine() {
        compose.waitUntil(timeoutMillis = 10_000) {
            compose.onAllNodesWithText(LINE, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    // ReplyEntry.md:25 — Add a comment pressed GIVEN an applicant -> the line AND NEVER the composer opens
    @Test
    fun anApplicantsAddACommentSaysTheLineAndOpensNothing() {
        compose.setContent { Thread(locked = true) }
        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").performClick()
        waitForLine()
        assertThat(added).isEqualTo(0)
    }

    // ReplyEntry.md:25 — a comment's Reply pressed GIVEN an applicant -> the line AND NEVER the composer opens
    @Test
    fun anApplicantsReplySaysTheLineAndOpensNothing() {
        compose.setContent { Thread(locked = true) }
        compose.onNodeIn(threadCard("c1"), threadPart("actionRow.reply")).performClick()
        waitForLine()
        assertThat(repliedTo).isEmpty()
    }

    // A member's doors open the composer, with no line.
    @Test
    fun aMembersDoorsStillOpenTheComposer() {
        compose.setContent { Thread(locked = false) }
        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").performClick()
        compose.onNodeIn(threadCard("c1"), threadPart("actionRow.reply")).performClick()
        compose.waitForIdle()
        assertThat(added).isEqualTo(1)
        assertThat(repliedTo).containsExactly("c1")
        assertThat(compose.onAllNodesWithText(LINE, useUnmergedTree = true).fetchSemanticsNodes()).isEmpty()
    }

    // ReplyEntry.md:31, :23 — the foot stands for a guest too; pressed, the
    // join prompt opens AND NEVER the composer.
    @Test
    fun aGuestsFootIsTheSameDoorAndAsksToJoin() {
        compose.setContent { Thread(locked = false, signedIn = false) }
        compose.onNodeWithTag(FOOT).assertExists()
        compose.onNodeWithTag(DOOR).assertHasClickAction().performClick()
        compose.waitForIdle()
        assertThat(joins).isEqualTo(1)
        assertThat(added).isEqualTo(0)
    }

    // ReplyEntry.md:35 — a guest's foot wears the borrowed view's face, so
    // the field stands after it (`_shared.jsx` `CommentComposerFoot`: a 24
    // face and a 12 gap, the field at 52 on a 16 gutter, 66 tall).
    @Test
    fun aGuestsFootWearsTheBorrowedFace() {
        compose.setContent { Thread(locked = false, signedIn = false, lender = ActorRef("a1", "mira", "Mira Voss")) }
        val foot = compose.onNodeWithTag(FOOT).getUnclippedBoundsInRoot()
        val door = compose.onNodeWithTag(DOOR).getUnclippedBoundsInRoot()
        assertThat(door.left - foot.left).isEqualTo(52.dp)
        assertThat(door.height).isEqualTo(66.dp)
        // `CommentComposerFoot`'s `padding: "12px 16px 0"`: 12 over the field, none under it.
        assertThat(door.top - foot.top).isEqualTo(12.dp)
        assertThat(foot.bottom).isEqualTo(door.bottom)
    }

    // A member's foot wears no face (no profile read here); its field stands at the gutter.
    @Test
    fun aMembersFootStandsAtTheGutter() {
        compose.setContent { Thread(locked = false, lender = ActorRef("a1", "mira", "Mira Voss")) }
        val foot = compose.onNodeWithTag(FOOT).getUnclippedBoundsInRoot()
        val door = compose.onNodeWithTag(DOOR).getUnclippedBoundsInRoot()
        assertThat(door.left - foot.left).isEqualTo(16.dp)
    }

    /** The thread's real holder, its reader standing as [state], answering one comment. */
    private fun thread(state: AccountState): CommentsViewModel {
        val standing = ReaderStanding().apply { record(state) }
        val content = object : ThrowingContentRepository() {
            override suspend fun comments(
                postId: String,
                first: Int,
                after: String?,
                includePending: Boolean,
            ): Outcome<CommentPage?> = Outcome.Success(
                CommentPage(page = Page(listOf(testComment("c1")), null, hasNextPage = false), total = 1),
            )
        }
        return CommentsViewModel(
            content = content,
            reveals = SensitiveReveals(),
            standing = standing,
            account = ThrowingAccountRepository(),
            hidden = HiddenSet(RecordingHiddenRepository(), FakeTokenStore(), CoroutineScope(Dispatchers.Unconfined)),
        )
    }

    /** The sheet's route as it binds: the holder made, then started on the post, then the landing aimed. */
    private fun aimAt(vm: CommentsViewModel, asked: MutableList<ReplyTargetRequest>) {
        compose.setContent {
            LaunchedEffect(Unit) { vm.start("p1") }
            AimedReply("p1", landOn = "c1", aimReply = true, state = vm.state, onReply = { asked += it })
        }
        compose.waitUntil(timeoutMillis = 10_000) { vm.state.value.comments.isNotEmpty() }
        compose.waitForIdle()
    }

    // ReplyEntry.md:25 — the comment card's glyph and Reply (feed, History,
    // Saved) land aimed at the comment; GIVEN an applicant -> NEVER the composer opens.
    @Test
    fun anApplicantsAimedLandingOpensNoComposer() {
        val asked = mutableListOf<ReplyTargetRequest>()
        aimAt(thread(AccountState.APPLICANT), asked)
        assertThat(asked).isEmpty()
    }

    // A member's aimed landing opens the composer at the landed comment.
    @Test
    fun aMembersAimedLandingOpensTheComposerAtTheComment() {
        val asked = mutableListOf<ReplyTargetRequest>()
        aimAt(thread(AccountState.MEMBER), asked)
        assertThat(asked.map { it.comment?.id }).containsExactly("c1")
    }

    private companion object {
        const val LINE = "You can comment once you're in."
        const val FOOT = "postDetail.threadSheet.foot"
        const val DOOR = "postDetail.threadSheet.foot.addComment"
    }
}
