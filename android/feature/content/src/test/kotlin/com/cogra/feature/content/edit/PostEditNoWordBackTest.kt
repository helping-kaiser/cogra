// The post edit whose approval got no word back (EditCompose.md:85-93), drawn
// through the real route and ViewModel: its own line and Retry in the commit's
// place, the X named Close, and nothing in the edit opening.

package com.cogra.feature.content.edit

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
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.AnswerLosingWriteRepository
import com.cogra.domain.testing.FaithfulMediaRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_POST_ID
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.cogra.feature.content.isNode
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class PostEditNoWordBackTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val answers = AnswerLosingWriteRepository(sealer)
    private val host = UnheardApprovalHost(answers)
    private val content = CountingPostEdits(sealer)
    private var closedAsSigned = 0

    private val viewModel = PostEditViewModel(
        content,
        ThrowingTopicRepository(),
        ThrowingReferenceRepository(),
        WriteSigner(host, identity),
        identity,
        FaithfulMediaRepository(),
        ScriptedPictures(),
        ScriptedClips(),
        ScriptedSearchRepository(),
        removedMeanwhile(),
        host,
        signedInSession(),
    )

    /** The edit opened, retitled and signed once. */
    private fun signedOnce() {
        compose.setContent {
            PostEditRoute(
                postId = TEST_POST_ID,
                onSaved = { closedAsSigned += 1 },
                onBack = {},
                onRemoved = {},
                viewModel = viewModel,
            )
        }
        compose.waitForIdle()
        compose.runOnIdle { viewModel.onTitleChange("Retitled") }
        compose.onNode(isNode("postEdit.sign")).performClick()
        compose.waitForIdle()
    }

    private fun retry() {
        compose.onNodeWithTag("postEdit.fault.retry").performClick()
        compose.waitForIdle()
    }

    private fun noWordBackStands() {
        compose.onNodeWithTag(LINE).assertTextEquals(NO_WORD_BACK)
        compose.onNodeWithTag("postEdit.fault.retry").assertTextEquals("Retry")
        compose.onNode(isNode("postEdit.sign")).assertDoesNotExist()
        compose.onNodeWithTag("post_edit_bug").assertDoesNotExist()
        compose.onNodeWithContentDescription("Close").assertExists()
        compose.onNodeWithContentDescription(EDIT_LEAVE_LABEL).assertDoesNotExist()
        val line = compose.onNodeWithTag(LINE).fetchSemanticsNode().boundsInRoot
        val acts = compose.onNode(isNode("postEdit.acts")).fetchSemanticsNode().boundsInRoot
        assertThat(acts.bottom).isAtMost(line.top)
    }

    // EditCompose.md:85.
    @Test
    fun anUnknownOutcomeStandsItsOwnLineAndTheXReadsClose() {
        host.unheardApproves = 1
        signedOnce()
        noWordBackStands()
        compose.onNodeWithText("Nothing was signed", substring = true).assertDoesNotExist()
    }

    // EditCompose.md:85: no answer at all, and none to the one question after it.
    @Test
    fun aLostApprovalAnswerWhoseReadIsUnansweredStandsTheSameLine() {
        answers.loseApproves = 1
        answers.readsFail = true
        signedOnce()
        noWordBackStands()
        assertThat(answers.read).hasSize(1)
        assertThat(host.sent).hasSize(1)
    }

    // NetworkError.md:11: the server says no approval left it: it did not work,
    // and the edit is free to change.
    @Test
    fun aLostAnswerTheServerSaysWasNotTakenReadsTheNoSendLine() {
        answers.loseSubmits = 1
        signedOnce()
        compose.onNodeWithTag("postEdit.fault:unsent").assertTextEquals("That didn't send. Try again.")
        compose.onNodeWithTag(LINE).assertDoesNotExist()
        compose.onNodeWithContentDescription(EDIT_LEAVE_LABEL).assertExists()
        assertThat(answers.read).hasSize(1)
        assertThat(host.sent).isEmpty()
    }

    // EditCompose.md:87.
    @Test
    fun nothingInTheEditOpensWhileItStands() {
        host.unheardApproves = 1
        signedOnce()
        compose.onNode(hasSetTextAction() and hasText("Retitled")).performScrollTo().performTextInput("More ")
        compose.runOnIdle { assertThat(viewModel.state.value.title).isEqualTo("Retitled") }
        compose.onNodeWithText("Mark").performScrollTo().performClick()
        compose.runOnIdle { assertThat(viewModel.state.value.sensitiveOpen).isFalse() }
        noWordBackStands()
    }

    // EditCompose.md:89: still no word, still its line and no other.
    @Test
    fun aRetryStillUnansweredKeepsTheLine() {
        host.unheardApproves = 1
        signedOnce()
        answers.readsFail = true
        retry()
        noWordBackStands()
        assertThat(content.prepares).isEqualTo(1)
    }

    // The key gone meanwhile is no answer about the approval either.
    @Test
    fun aKeyGoneMeanwhileDoesNotReplaceTheLine() {
        host.unheardApproves = 1
        signedOnce()
        identity.seed = null
        retry()
        noWordBackStands()
    }

    // EditCompose.md:91.
    @Test
    fun aRetryAnsweredTakenClosesTheEditAsSigned() {
        answers.loseApproves = 1
        answers.readsFail = true
        signedOnce()
        noWordBackStands()
        answers.readsFail = false
        retry()
        assertThat(closedAsSigned).isEqualTo(1)
        assertThat(content.prepares).isEqualTo(1)
        assertThat(host.sent).hasSize(1)
    }

    private companion object {
        const val LINE = "postEdit.fault:noWordBack"
        const val NO_WORD_BACK = "Can't reach the server — this may or may not have gone through."
    }
}
