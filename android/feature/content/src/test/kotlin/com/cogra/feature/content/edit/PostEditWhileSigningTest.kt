// The post edit from the press to the answer: while the signing itself runs
// nothing in it is free to change (NetworkError.md:11), and the header's X is
// named Close from the press itself (EditCompose.md:189, :81), back to its
// resting name once a fault stands (EditCompose.md:107). A held press, its
// pictures still going up, locks nothing.

package com.cogra.feature.content.edit

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import com.cogra.crypto.ActorKey
import com.cogra.domain.ErrorCode
import com.cogra.domain.signing.WriteSigner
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
import com.cogra.feature.content.wizard.PickedAsset
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h1600dp")
class PostEditWhileSigningTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val host = HeldSubmitHost(sealer)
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

    private fun opened() {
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
    }

    /** The edit retitled and pressed, its signing still working until [answered]. */
    private fun signing() {
        host.gate = CompletableDeferred()
        opened()
        compose.onNode(isNode("postEdit.sign")).performClick()
        compose.waitForIdle()
        compose.runOnIdle { assertThat(viewModel.state.value.submitting).isTrue() }
    }

    /** The server refuses the signing with [code]. */
    private fun answered(code: ErrorCode) {
        host.refuseSubmits = code
        compose.runOnIdle { checkNotNull(host.gate).complete(Unit) }
        compose.waitForIdle()
        host.gate = null
        host.refuseSubmits = null
    }

    private fun typed(over: String, words: String) {
        compose.onNode(hasSetTextAction() and hasText(over)).performScrollTo().performTextInput(words)
        compose.waitForIdle()
    }

    private fun theXIsNamed(name: String) =
        compose.onNodeWithTag("postEdit.header.leave").assertContentDescriptionEquals(name)

    // NetworkError.md:11 "still working, read in the commit's wait and the slow line with nothing free to change".
    @Test
    fun nothingIsFreeToChangeWhileTheSigningRuns() {
        signing()
        typed(over = "Retitled", words = "More ")
        compose.runOnIdle { assertThat(viewModel.state.value.title).isEqualTo("Retitled") }
        compose.onNodeWithText("Mark").performScrollTo().performClick()
        compose.runOnIdle { assertThat(viewModel.state.value.sensitiveOpen).isFalse() }
    }

    // NetworkError.md:11: a picker the reader had open when the signing began picks nothing into it.
    @Test
    fun aPickerOpenAsTheSigningRunsGivesWayToTheEdit() {
        signing()
        compose.runOnIdle { viewModel.tagPicker.onOpenTagPicker() }
        compose.onNodeWithTag("post_edit").assertExists()
    }

    // NetworkError.md:11: "an answered refusal ... with Retry and the content free to change".
    @Test
    fun anAnsweredRefusalFreesTheEditAgain() {
        signing()
        answered(ErrorCode.FORBIDDEN)
        compose.onNodeWithTag("postEdit.fault:refused").assertTextEquals("That didn't go through. Try again.")
        typed(over = "Retitled", words = "More ")
        compose.runOnIdle { assertThat(viewModel.state.value.title).contains("More") }
    }

    // EditCompose.md:189 "the header X is named Close from the press itself"; :107 "named as at rest again".
    @Test
    fun theXIsNamedCloseFromThePressAndAsAtRestOnceTheFaultStands() {
        signing()
        theXIsNamed(EDIT_CLOSE_LABEL)
        answered(ErrorCode.FORBIDDEN)
        theXIsNamed(EDIT_LEAVE_LABEL)
    }

    // EditCompose.md:189, :107: the press counts while it is held too, and a dropped hold puts the name back.
    @Test
    fun aHeldPressNamesTheXCloseAndADroppedOneNamesItAsAtRest() {
        var state by mutableStateOf(PostEditUiState(postId = "p1", title = "Salt maps", recordStaged = true))
        compose.setContent { PostEditScreen(state = state, actions = PostEditActions()) }
        theXIsNamed(EDIT_LEAVE_LABEL)
        state = state.copy(heldPress = true)
        theXIsNamed(EDIT_CLOSE_LABEL)
        state = state.copy(heldPress = false)
        theXIsNamed(EDIT_LEAVE_LABEL)
    }

    // CoverCrop.md: the crop's X is the edit's own X, so it wears the edit's name for it.
    @Test
    fun theCropsXIsNamedCloseFromThePressToo() {
        val crop = EditCrop.Cover(PickedAsset("face.jpg"), ratio = 9f / 16f)
        var state by mutableStateOf(PostEditUiState(postId = "p1", recordStaged = true, cropping = crop))
        compose.setContent { PostEditScreen(state = state, actions = PostEditActions()) }
        compose.onNodeWithTag("coverCrop.header.leave").assertContentDescriptionEquals(EDIT_LEAVE_LABEL)
        state = state.copy(heldPress = true)
        compose.onNodeWithTag("coverCrop.header.leave").assertContentDescriptionEquals(EDIT_CLOSE_LABEL)
    }

    // The lock is the signing's, not the held press's: while pictures go up the edit stays as it was.
    @Test
    fun aHeldPressLocksNothing() {
        val typed = mutableListOf<String>()
        val state = PostEditUiState(postId = "p1", title = "Salt maps", recordStaged = true, heldPress = true)
        compose.setContent { PostEditScreen(state = state, actions = PostEditActions(onTitleChange = { typed += it })) }
        typed(over = "Salt maps", words = "More ")
        assertThat(typed).isNotEmpty()
    }

    // EditCompose.md:189 "AND NEVER the dialog Discard the changes? opens while it signs".
    @Test
    fun aDiscardAskedJustBeforeThePressDoesNotStandWhileItSigns() {
        host.gate = CompletableDeferred()
        opened()
        compose.runOnIdle {
            viewModel.onLeaveRequested()
            viewModel.onSign()
            assertThat(viewModel.state.value.pressed).isTrue()
            assertThat(viewModel.state.value.confirmingDiscard).isFalse()
        }
    }

    // NetworkError.md:5, :11, :63: a signing the server says ran out is an answered
    // refusal, the content free, and Retry asks for it anew.
    @Test
    fun anExpiredSigningReadsAsNotThroughAndItsRetrySigns() {
        signing()
        answered(ErrorCode.STAGED_WRITE_EXPIRED)
        compose.onNodeWithTag("postEdit.fault:refused").assertTextEquals("That didn't go through. Try again.")
        typed(over = "Retitled", words = "More ")
        compose.runOnIdle { assertThat(viewModel.state.value.title).contains("More") }
        compose.onNodeWithTag("postEdit.fault.retry").performClick()
        compose.waitForIdle()
        assertThat(content.prepares).isEqualTo(2)
        assertThat(closedAsSigned).isEqualTo(1)
    }
}
