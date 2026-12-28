// An edit's signing that did not go through (EditCompose.md:77, :79;
// EditComposeVideo.md:113; EditWords.md:71): the line in its answer's own words
// takes Sign the edit's place with an outlined Retry under it, the acts footer
// staying above, never a Back. Driven through the real route and ViewModel.

package com.cogra.feature.content.edit

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostDetail
import com.cogra.domain.PreparedContentView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FaithfulMediaRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_POST_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testPost
import com.cogra.feature.content.isNode
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
class PostEditFaultLineTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }

    /** The post loads; every edit record's prepare answers [outcome], counted. */
    private val content = object : ThrowingContentRepository() {
        var outcome: Outcome<PreparedContentView> = Outcome.Failed(IOException("offline"))
        var prepares = 0

        override suspend fun post(
            id: String,
            commentsFirst: Int,
            commentsAfter: String?,
            includePending: Boolean,
        ): Outcome<PostDetail?> = Outcome.Success(
            PostDetail(
                post = testPost(id, title = "Loaded title", body = "Loaded body"),
                comments = Page(emptyList(), null, hasNextPage = false),
            ),
        )

        override suspend fun postSelfMark(id: String): Outcome<SelfMarkView?> =
            Outcome.Success(SelfMarkView(sensitive = false, reason = null))

        override suspend fun preparePostEdit(
            id: String,
            title: String?,
            description: String?,
            content: String?,
            attachments: List<AttachmentClaim>,
            sensitive: Boolean,
            sensitiveReason: String?,
            pDirected: Double,
        ): Outcome<PreparedContentView> {
            prepares += 1
            return outcome
        }
    }

    private val viewModel = PostEditViewModel(
        content,
        ThrowingTopicRepository(),
        ThrowingReferenceRepository(),
        WriteSigner(SealingWriteRepository(actor), identity),
        identity,
        FaithfulMediaRepository(),
        ScriptedPictures(),
        ScriptedClips(),
        ScriptedSearchRepository(),
        removedMeanwhile(),
        SealingWriteRepository(actor),
        signedInSession(),
    )

    /** The edit opened, retitled and signed once, the server answering [answer]. */
    private fun signedOnce(answer: Outcome<PreparedContentView>) {
        content.outcome = answer
        compose.setContent {
            PostEditRoute(postId = TEST_POST_ID, onSaved = {}, onBack = {}, onRemoved = {}, viewModel = viewModel)
        }
        compose.waitForIdle()
        compose.runOnIdle { viewModel.onTitleChange("Retitled") }
        compose.onNode(isNode("postEdit.sign")).performClick()
        compose.waitForIdle()
    }

    private fun theLineStands(key: String, words: String) {
        compose.onNodeWithTag("postEdit.fault:$key").assertTextEquals(words)
        compose.onNodeWithTag("postEdit.fault.retry").assertTextEquals("Retry")
        compose.onNode(isNode("postEdit.sign")).assertDoesNotExist()
        compose.onNodeWithTag("post_edit_bug").assertDoesNotExist()
        val line = compose.onNodeWithTag("postEdit.fault:$key").fetchSemanticsNode().boundsInRoot
        val retry = compose.onNodeWithTag("postEdit.fault.retry").fetchSemanticsNode().boundsInRoot
        val acts = compose.onNode(isNode("postEdit.acts")).fetchSemanticsNode().boundsInRoot
        assertThat(acts.bottom).isAtMost(line.top)
        assertThat(line.bottom).isAtMost(retry.top)
        assertThat(viewModel.state.value.title).isEqualTo("Retitled")
    }

    // EditCompose.md:77.
    @Test
    fun noAnswerStandsTheNoSendLineInTheCommitsPlace() {
        signedOnce(Outcome.Failed(IOException("offline")))
        theLineStands("unsent", "That didn't send. Try again.")
    }

    // EditCompose.md:79: the fault the network layer hands over is an answer.
    @Test
    fun aServerFaultStandsTheNotThroughLineInTheCommitsPlace() {
        signedOnce(Outcome.Failed(ServerFaultException(listOf("boom"))))
        theLineStands("refused", "That didn't go through. Try again.")
    }

    // EditCompose.md:79.
    @Test
    fun aRefusalOfTheWholeActStandsTheNotThroughLineAndNeverTheServersWords() {
        signedOnce(Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "nope"))))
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
        compose.onNodeWithTag("postEdit.fault.retry").performClick()
        compose.waitForIdle()
        assertThat(content.prepares).isEqualTo(2)
        theLineStands("refused", "That didn't go through. Try again.")
        compose.onNodeWithTag("postEdit.fault:unsent").assertDoesNotExist()
    }
}
