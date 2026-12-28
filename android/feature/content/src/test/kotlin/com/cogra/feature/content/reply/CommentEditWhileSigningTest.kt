// The comment edit from the press to the answer: while the signing itself runs
// nothing in it is free to change (NetworkError.md:11), and the header's X is
// named Close from the press itself (CommentEdit.md:191, :139), back to its
// resting name once a fault stands (CommentEdit.md:101). A held press, its
// pictures still going up, locks nothing.

package com.cogra.feature.content.reply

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
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.CommentForEdit
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.signing.ContentShape
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.SentContent
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.commentEdit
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
import com.cogra.feature.content.edit.EDIT_CLOSE_LABEL
import com.cogra.feature.content.edit.EditCrop
import com.cogra.feature.content.edit.HeldSubmitHost
import com.cogra.feature.content.edit.ScriptedClips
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
@Config(qualifiers = "w411dp-h891dp")
class CommentEditWhileSigningTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val host = HeldSubmitHost(sealer)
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

    private fun opened() {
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
    }

    /** The edit reworded and pressed, its signing still working until [answered]. */
    private fun signing() {
        host.gate = CompletableDeferred()
        opened()
        compose.onNode(isNode("commentEdit.sign")).performClick()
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
        compose.onNodeWithTag("commentEdit.header.leave").assertContentDescriptionEquals(name)

    // NetworkError.md:11 "still working, read in the commit's wait and the slow line with nothing free to change".
    @Test
    fun nothingIsFreeToChangeWhileTheSigningRuns() {
        signing()
        typed(over = "Reworded", words = "More ")
        compose.runOnIdle { assertThat(viewModel.state.value.body).isEqualTo("Reworded") }
        compose.onNodeWithText("Mark").performScrollTo().performClick()
        compose.runOnIdle { assertThat(viewModel.state.value.sensitiveOpen).isFalse() }
    }

    // NetworkError.md:11: a picker the reader had open when the signing began picks nothing into it.
    @Test
    fun aPickerOpenAsTheSigningRunsGivesWayToTheEdit() {
        signing()
        compose.runOnIdle { viewModel.tagPicker.onOpenTagPicker() }
        compose.onNodeWithTag("comment_edit").assertExists()
    }

    // NetworkError.md:11: the cover's crop is part of the edit, so its Next brings nothing into it either.
    @Test
    fun aCropOpenAsTheSigningRunsTakesNoFace() {
        var taken = 0
        val crop = EditCrop.Cover(PickedAsset("face.jpg"), ratio = 1f)
        compose.setContent {
            CommentEditScreen(
                state = CommentEditState(body = "Reworded", loading = false, cropping = crop, submitting = true),
                actions = CommentEditActions(onCoverCropNext = { taken += 1 }),
            )
        }
        compose.onNodeWithTag("coverCrop.next").performClick()
        compose.waitForIdle()
        assertThat(taken).isEqualTo(0)
    }

    // NetworkError.md:11: "an answered refusal ... with Retry and the content free to change".
    @Test
    fun anAnsweredRefusalFreesTheEditAgain() {
        signing()
        answered(ErrorCode.FORBIDDEN)
        compose.onNodeWithTag("commentEdit.fault:refused").assertTextEquals("That didn't go through. Try again.")
        typed(over = "Reworded", words = "More ")
        compose.runOnIdle { assertThat(viewModel.state.value.body).contains("More") }
    }

    // CommentEdit.md:191 "the header X is named Close from the press itself"; :101 "named as at rest again".
    @Test
    fun theXIsNamedCloseFromThePressAndAsAtRestOnceTheFaultStands() {
        signing()
        theXIsNamed(EDIT_CLOSE_LABEL)
        answered(ErrorCode.FORBIDDEN)
        theXIsNamed(COMMENT_EDIT_LEAVE_LABEL)
    }

    // CommentEdit.md:191, :101: the press counts while it is held too, on the crop as on the edit.
    @Test
    fun aHeldPressNamesTheXCloseAndADroppedOneNamesItAsAtRest() {
        var state by mutableStateOf(CommentEditState(body = "Reworded", loading = false, recordStaged = true))
        compose.setContent { CommentEditScreen(state = state, actions = CommentEditActions()) }
        theXIsNamed(COMMENT_EDIT_LEAVE_LABEL)
        state = state.copy(heldPress = true)
        theXIsNamed(EDIT_CLOSE_LABEL)
        state = state.copy(cropping = EditCrop.Cover(PickedAsset("face.jpg"), ratio = 1f))
        compose.onNodeWithTag("coverCrop.header.leave").assertContentDescriptionEquals(EDIT_CLOSE_LABEL)
        state = state.copy(heldPress = false, cropping = null)
        theXIsNamed(COMMENT_EDIT_LEAVE_LABEL)
    }

    // The lock is the signing's, not the held press's: while pictures go up the edit stays as it was.
    @Test
    fun aHeldPressLocksNothing() {
        val typed = mutableListOf<String>()
        val state = CommentEditState(body = "Reworded", loading = false, recordStaged = true, heldPress = true)
        compose.setContent {
            CommentEditScreen(state = state, actions = CommentEditActions(onBodyChange = { typed += it }))
        }
        typed(over = "Reworded", words = "More ")
        assertThat(typed).isNotEmpty()
    }

    // CommentEdit.md:191 "AND NEVER the dialog Discard the changes? opens while it signs".
    @Test
    fun noDiscardIsAskedFromThePressOn() {
        host.gate = CompletableDeferred()
        opened()
        compose.runOnIdle {
            viewModel.onSign()
            assertThat(viewModel.state.value.pressed).isTrue()
            viewModel.onDiscardAsked()
            assertThat(viewModel.state.value.confirmingDiscard).isFalse()
        }
    }

    // CommentEdit.md:191: nor does one raised just before the press stay up over the signing.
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
        compose.onNodeWithTag("commentEdit.fault:refused").assertTextEquals("That didn't go through. Try again.")
        typed(over = "Reworded", words = "More ")
        compose.runOnIdle { assertThat(viewModel.state.value.body).contains("More") }
        compose.onNodeWithTag("commentEdit.fault.retry").performClick()
        compose.waitForIdle()
        assertThat(content.prepares).isEqualTo(2)
        assertThat(closedAsSigned).isEqualTo(1)
    }
}
