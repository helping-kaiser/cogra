// The comment edit's Retry (CommentEdit.md:139 "the same signing is asked
// again") and its approval with no word back (NetworkError.md:11, :25: "the
// line in their fault's place, Retry in their commit's, and their way out
// reading Close", "nothing free to change"). Driven through the real route
// and ViewModel; a second prepare would sign the edit twice, so they are counted.

package com.cogra.feature.content.reply

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.CommentForEdit
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.WriteState
import com.cogra.domain.signing.ContentShape
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.SentContent
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.commentEdit
import com.cogra.domain.testing.AnswerLosingWriteRepository
import com.cogra.domain.testing.FaithfulMediaRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_COMMENT_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.faithfulContent
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testGraphId
import com.cogra.domain.testing.testParentOf
import com.cogra.feature.content.edit.ScriptedClips
import com.cogra.feature.content.edit.UnheardApprovalHost
import com.cogra.feature.content.isNode
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class CommentEditRetrySameSigningTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val answers = AnswerLosingWriteRepository(sealer)
    private val host = UnheardApprovalHost(answers)
    private var closedAsSigned = 0

    /** The comment loads; each edit record's prepare is faithful, stages a NEW write and counts itself. */
    private val content = object : ThrowingContentRepository() {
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
            val sent = SentContent(
                content = content,
                attachments = attachments,
                sensitive = sensitive,
                sensitiveReason = sensitiveReason,
            )
            val record = commentEdit(
                testGraphId(testParentOf(id)),
                testGraphId(id),
                faithfulContent(id, sent, ContentShape.COMMENT),
            )
            return Outcome.Success(PreparedContentView(id, sealer.stageFaithful(Expectation(listOf(record)))))
        }
    }

    private val viewModel = CommentEditViewModel(
        content,
        ThrowingReferenceRepository(),
        FaithfulMediaRepository(),
        ThrowingMediaProcessor(),
        WriteSigner(host, identity),
        ThrowingTopicRepository(),
        ScriptedClips(),
        ScriptedSearchRepository(),
        removedMeanwhile(),
        host,
        identity,
        signedInSession(),
    )

    /** The edit opened, reworded and signed once. */
    private fun signedOnce() {
        compose.setContent {
            CommentEditRoute(
                commentId = TEST_COMMENT_ID,
                parentTitle = "A post",
                onSaved = { closedAsSigned += 1 },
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

    private fun retry() {
        compose.onNodeWithTag("commentEdit.fault.retry").performClick()
        compose.waitForIdle()
    }

    private fun noWordBackStands() {
        compose.onNodeWithTag(LINE).assertTextEquals(NO_WORD_BACK)
        compose.onNodeWithTag("commentEdit.fault.retry").assertTextEquals("Retry")
        compose.onNode(isNode("commentEdit.sign")).assertDoesNotExist()
        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        compose.onNodeWithText("Nothing was signed", substring = true).assertDoesNotExist()
        compose.onNodeWithContentDescription("Close").assertExists()
        compose.onNodeWithContentDescription(COMMENT_EDIT_LEAVE_LABEL).assertDoesNotExist()
    }

    // CommentEdit.md:139; NetworkError.md:11: the server, asked once, says no
    // approval left it, so the edit is free to change and Retry signs the same.
    @Test
    fun aLostSubmitAnswerRetriedSignsTheSameEditAndPreparesNothing() {
        answers.loseSubmits = 1
        signedOnce()
        val first = answers.submitted.toList()
        compose.onNodeWithTag("commentEdit.fault:unsent").assertTextEquals("That didn't send. Try again.")
        compose.onNodeWithContentDescription(COMMENT_EDIT_LEAVE_LABEL).assertExists()
        assertThat(answers.read).hasSize(1)
        assertThat(host.sent).isEmpty()
        retry()
        assertThat(content.prepares).isEqualTo(1)
        assertThat(host.sent).isEqualTo(first)
        assertThat(closedAsSigned).isEqualTo(1)
    }

    // NetworkError.md:11: the one question answers taken; nothing is sent again.
    @Test
    fun aLostApprovalAnswerTheServerSaysWasTakenClosesAsSigned() {
        answers.loseApproves = 1
        signedOnce()
        assertThat(closedAsSigned).isEqualTo(1)
        assertThat(answers.read).hasSize(1)
        assertThat(host.sent).hasSize(1)
        assertThat(content.prepares).isEqualTo(1)
    }

    // NetworkError.md:11, :25.
    @Test
    fun anUnknownOutcomeStandsNoWordBackAndItsRetrySignsNoSecondEdit() {
        host.unheardApproves = 1
        signedOnce()
        noWordBackStands()
        retry()
        assertThat(content.prepares).isEqualTo(1)
        assertThat(host.sent.distinct()).hasSize(1)
        assertThat(closedAsSigned).isEqualTo(1)
    }

    // NetworkError.md:11: "nothing free to change".
    @Test
    fun nothingInTheEditOpensWhileNoWordBackStands() {
        host.unheardApproves = 1
        signedOnce()
        compose.onNode(hasSetTextAction() and hasText("Reworded")).performScrollTo().performTextInput("More ")
        compose.runOnIdle { assertThat(viewModel.state.value.body).isEqualTo("Reworded") }
        compose.onNodeWithText("Mark").performScrollTo().performClick()
        compose.runOnIdle { assertThat(viewModel.state.value.sensitiveOpen).isFalse() }
        noWordBackStands()
    }

    // NetworkError.md:19, :21: no answer to the question, twice, then taken.
    @Test
    fun noWordBackStandsThroughUnansweredReadsAndClosesOnTaken() {
        answers.loseApproves = 1
        answers.readsFail = true
        signedOnce()
        noWordBackStands()
        retry()
        noWordBackStands()
        assertThat(host.sent).hasSize(1)
        answers.readsFail = false
        retry()
        assertThat(content.prepares).isEqualTo(1)
        assertThat(host.sent).hasSize(1)
        assertThat(closedAsSigned).isEqualTo(1)
    }

    @Test
    fun aRefusedResendOverAnUnconfirmedApprovalPreparesNoSecondEdit() {
        host.unheardApproves = 1
        host.refuseApproves = ErrorCode.FORBIDDEN
        signedOnce()
        noWordBackStands()
        retry()
        noWordBackStands()
        retry()
        noWordBackStands()
        assertThat(content.prepares).isEqualTo(1)
        assertThat(closedAsSigned).isEqualTo(0)
    }

    @Test
    fun aKeyGoneMeanwhileDoesNotReplaceTheLine() {
        host.unheardApproves = 1
        signedOnce()
        identity.seed = null
        retry()
        noWordBackStands()
    }

    // A fresh prepare only once nothing of the first attempt can land.
    @Test
    fun anExpiredAttemptIsAskedAfterAndThenPreparedAnew() {
        answers.loseSubmits = 1
        signedOnce()
        val first = answers.submitted.single()
        answers.hostSays(first, WriteState.EXPIRED)
        answers.read.clear()
        retry()
        assertThat(answers.read).contains(first)
        assertThat(content.prepares).isEqualTo(2)
        assertThat(host.sent).doesNotContain(first)
        assertThat(closedAsSigned).isEqualTo(1)
    }

    private companion object {
        const val LINE = "commentEdit.fault:noWordBack"
        const val NO_WORD_BACK = "Can't reach the server — this may or may not have gone through."
    }
}
