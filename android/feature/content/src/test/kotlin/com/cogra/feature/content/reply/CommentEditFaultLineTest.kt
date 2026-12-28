// A comment edit's signing that did not go through (CommentEdit.md:135, :137;
// CommentEditVideo.md:109): the line in its answer's own words takes Sign the
// edit's place with an outlined Retry under it, the acts footer staying above.
// Driven through the real route and ViewModel.

package com.cogra.feature.content.reply

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.CommentForEdit
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FaithfulMediaRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_COMMENT_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testComment
import com.cogra.feature.content.edit.ScriptedClips
import com.cogra.feature.content.isNode
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class CommentEditFaultLineTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }

    /** The comment loads; its edit record's prepare answers [outcome], counted. */
    private val content = object : ThrowingContentRepository() {
        var outcome: Outcome<PreparedContentView> = Outcome.Failed(IOException("offline"))
        var prepares = 0

        override suspend fun commentForEdit(id: String): Outcome<CommentForEdit?> = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID, body = "As it stands"),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )

        override suspend fun prepareCommentEdit(
            id: String,
            content: String,
            attachments: List<AttachmentClaim>,
            sensitive: Boolean,
            sensitiveReason: String?,
        ): Outcome<PreparedContentView> {
            prepares += 1
            return outcome
        }
    }

    private val viewModel = CommentEditViewModel(
        content,
        ThrowingReferenceRepository(),
        FaithfulMediaRepository(),
        ThrowingMediaProcessor(),
        WriteSigner(SealingWriteRepository(actor), identity),
        ThrowingTopicRepository(),
        ScriptedClips(),
        ScriptedSearchRepository(),
        removedMeanwhile(),
        SealingWriteRepository(actor),
        identity,
        signedInSession(),
    )

    /** The edit opened, reworded and signed once, the server answering [answer]. */
    private fun signedOnce(answer: Outcome<PreparedContentView>) {
        content.outcome = answer
        compose.setContent {
            CommentEditRoute(
                commentId = TEST_COMMENT_ID,
                parentTitle = "A post",
                onSaved = {},
                onLeave = {},
                onRemoved = {},
                onReportProblem = {},
                viewModel = viewModel,
            )
        }
        compose.waitForIdle()
        compose.runOnIdle { viewModel.onBodyChange("Reworded") }
        compose.onNode(isNode("commentEdit.sign")).performClick()
        compose.waitForIdle()
    }

    private fun theLineStands(key: String, words: String) {
        compose.onNodeWithTag("commentEdit.fault:$key").assertTextEquals(words)
        compose.onNodeWithTag("commentEdit.fault.retry").assertTextEquals("Retry")
        compose.onNode(isNode("commentEdit.sign")).assertDoesNotExist()
        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        val line = compose.onNodeWithTag("commentEdit.fault:$key").fetchSemanticsNode().boundsInRoot
        val retry = compose.onNodeWithTag("commentEdit.fault.retry").fetchSemanticsNode().boundsInRoot
        val acts = compose.onNode(isNode("commentEdit.acts")).fetchSemanticsNode().boundsInRoot
        assertThat(acts.bottom).isAtMost(line.top)
        assertThat(line.bottom).isAtMost(retry.top)
        assertThat(viewModel.state.value.body).isEqualTo("Reworded")
    }

    // CommentEdit.md:135.
    @Test
    fun noAnswerStandsTheNoSendLineInTheCommitsPlace() {
        signedOnce(Outcome.Failed(IOException("offline")))
        theLineStands("unsent", "That didn't send. Try again.")
    }

    // CommentEdit.md:137: the fault the network layer hands over is an answer.
    @Test
    fun aServerFaultStandsTheNotThroughLineInTheCommitsPlace() {
        signedOnce(Outcome.Failed(ServerFaultException(listOf("boom"))))
        theLineStands("refused", "That didn't go through. Try again.")
    }

    // CommentEdit.md:137.
    @Test
    fun aRefusalOfTheWholeActStandsTheNotThroughLineAndNeverTheServersWords() {
        signedOnce(Outcome.Refused(listOf(UserError(ErrorCode.SIGNATURE_INVALID, "nope"))))
        theLineStands("refused", "That didn't go through. Try again.")
        compose.onNodeWithText("nope").assertDoesNotExist()
    }

    // NetworkError.md:43.
    @Test
    fun anUnverifiedMailStandsItsLineAndNeverTheServersWords() {
        signedOnce(Outcome.Refused(listOf(UserError(ErrorCode.EMAIL_NOT_VERIFIED, "nope"))))
        theLineStands("refused", "Verify your email first — the link is in your inbox.")
        compose.onNodeWithText("nope").assertDoesNotExist()
    }

    @Test
    fun retryAsksAgainAndItsOwnAnswerWordsTheLine() {
        signedOnce(Outcome.Failed(IOException("offline")))
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "nope")))
        compose.onNodeWithTag("commentEdit.fault.retry").performClick()
        compose.waitForIdle()
        assertThat(content.prepares).isEqualTo(2)
        theLineStands("refused", "That didn't go through. Try again.")
    }
}
