// The comment edit's bug notice (CommentEdit.md:149, :151; SealFaultBug.md:37):
// a staged act refused whose target landed stands `This shouldn't have
// happened` in the commit's place; its Report a problem opens the report over
// the edit and Back returns the edit as it was. Driven through the real route
// and ViewModel on a real NavHost.

package com.cogra.feature.content.reply

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTextExactly
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import androidx.navigation.compose.rememberNavController
import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.CommentForEdit
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.SelfMarkView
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
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testComment
import com.cogra.feature.content.REPORT_PAGE
import com.cogra.feature.content.ReportDoorHost
import com.cogra.feature.content.edit.ScriptedClips
import com.cogra.feature.content.isNode
import com.cogra.feature.content.pressSystemBack
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class CommentEditBugNoticeTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }

    /** The comment loads; its edit record's prepare is refused with no piece named. */
    private val content = object : ThrowingContentRepository() {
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
        ): Outcome<PreparedContentView> =
            Outcome.Refused(listOf(UserError(ErrorCode.NOT_FOUND, "nope", field = listOf("id"))))
    }

    private fun newViewModel() = CommentEditViewModel(
        content,
        ThrowingReferenceRepository(),
        FaithfulMediaRepository(),
        ThrowingMediaProcessor(),
        WriteSigner(SealingWriteRepository(actor), identity),
        ThrowingTopicRepository(),
        ScriptedClips(),
        ScriptedSearchRepository(),
        com.cogra.domain.testing.removedMeanwhile(),
        SealingWriteRepository(actor),
        identity,
        signedInSession(),
    )

    // CommentEdit.md:149 — the notice in the commit's place; SealFaultBug.md:29,
    // ReportProblem.md:31 — Report a problem opens the report and Back returns
    // the edit as it was: the same entry's ViewModel, the reworded comment.
    @Test
    fun reportAProblemOpensTheReportAndBackReturnsTheEditAsItWas() {
        lateinit var nav: NavHostController
        var held: CommentEditViewModel? = null
        var leaves = 0
        compose.setContent {
            nav = rememberNavController()
            ReportDoorHost(nav) { onReport ->
                val vm = viewModel { newViewModel() }
                held = vm
                CommentEditRoute(
                    commentId = TEST_COMMENT_ID,
                    parentTitle = "A post",
                    onSaved = {},
                    onLeave = { leaves += 1 },
                    onRemoved = {},
                    onReportProblem = onReport,
                    viewModel = vm,
                )
            }
        }
        compose.waitForIdle()
        compose.runOnIdle { checkNotNull(held).onBodyChange("Reworded") }
        compose.onNode(isNode("commentEdit.sign")).performClick()
        compose.waitForIdle()
        val opened = checkNotNull(held)

        compose.onNodeWithText("This shouldn't have happened").assertIsDisplayed()
        compose.onNodeWithTag("comment_edit_discard").assert(hasTextExactly("Discard the edit"))
        compose.onNodeWithText("nope").assertDoesNotExist()
        compose.onNodeWithTag("comment_edit_report").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag(REPORT_PAGE).assertIsDisplayed()

        compose.pressSystemBack()

        compose.onNodeWithTag(REPORT_PAGE).assertDoesNotExist()
        compose.onNodeWithText("This shouldn't have happened").assertIsDisplayed()
        assertThat(held).isSameInstanceAs(opened)
        assertThat(opened.state.value.body).isEqualTo("Reworded")
        assertThat(leaves).isEqualTo(0)
    }
}
