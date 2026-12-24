// The post edit's bug notice (EditCompose.md:129, :131; SealFaultBug.md:39,
// :41): a staged act refused whose target landed stands `This shouldn't have
// happened` in the commit's place, with Try again, Report a problem and
// Discard the edit; no answer at all, or the write rule, is not the bug.
// Driven through the real route and ViewModel.

package com.cogra.feature.content.edit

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
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostDetail
import com.cogra.domain.PreparedContentView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.UserError
import com.cogra.domain.removal.RemovalKind
import com.cogra.domain.removal.RemovedMarks
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FaithfulMediaRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedRemovalRepository
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_POST_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testPost
import com.cogra.feature.content.REPORT_PAGE
import com.cogra.feature.content.ReportDoorHost
import com.cogra.feature.content.isNode
import com.cogra.feature.content.pressSystemBack
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
class PostEditBugNoticeTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }

    /** The post loads; every edit record's prepare answers [outcome]. */
    private val content = object : ThrowingContentRepository() {
        var outcome: Outcome<PreparedContentView> =
            Outcome.Refused(listOf(UserError(ErrorCode.NOT_FOUND, "nope", field = listOf("id"))))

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
        ): Outcome<PreparedContentView> = outcome
    }

    /** The node's own mark, read after a refusal at its id; by default the post wears one. */
    private val removals = ScriptedRemovalRepository()
    private val marks = RemovedMarks()

    private val viewModel = newViewModel()

    private fun newViewModel() = PostEditViewModel(
        content,
        ThrowingTopicRepository(),
        ThrowingReferenceRepository(),
        WriteSigner(SealingWriteRepository(actor), identity),
        identity,
        FaithfulMediaRepository(),
        ScriptedPictures(),
        ScriptedClips(),
        ScriptedSearchRepository(),
        removedMeanwhile(removals, marks),
        SealingWriteRepository(actor),
        signedInSession(),
    )

    private var leaves = 0
    private var closedOntoThePost = 0

    /** The edit opened, retitled and signed once. */
    private fun signedOnce() {
        compose.setContent {
            PostEditRoute(
                postId = TEST_POST_ID,
                onSaved = {},
                onBack = { leaves += 1 },
                onRemoved = { closedOntoThePost += 1 },
                viewModel = viewModel,
            )
        }
        compose.waitForIdle()
        compose.runOnIdle { viewModel.onTitleChange("Retitled") }
        compose.onNode(isNode("postEdit.sign")).performClick()
        compose.waitForIdle()
    }

    // EditCompose.md:129 — the notice takes the commit's place, its three ways with it.
    @Test
    fun aRefusedStagedActStandsTheNoticeInTheCommitsPlace() {
        signedOnce()

        compose.onNodeWithText("This shouldn't have happened").assertIsDisplayed()
        compose.onNodeWithText(
            "That's a fault on our side, not yours. Nothing was signed, and telling us helps us fix it.",
        ).assertIsDisplayed()
        compose.onNodeWithTag("post_edit_try_again").assertIsDisplayed()
        compose.onNodeWithTag("post_edit_report").assert(hasTextExactly("Report a problem"))
        compose.onNodeWithTag("post_edit_discard").assert(hasTextExactly("Discard the edit"))
        compose.onNode(isNode("postEdit.sign")).assertDoesNotExist()
        compose.onNodeWithText("nope").assertDoesNotExist()
    }

    // EditCompose.md:75 — no answer reached the edit: the fault, never the bug.
    @Test
    fun noAnswerIsTheFaultNotTheBug() {
        content.outcome = Outcome.Failed(IOException("down"))
        signedOnce()

        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        compose.onNodeWithTag("post_edit_report").assertDoesNotExist()
    }

    // EditCompose.md:77 — a refusal of the whole act is not the bug.
    @Test
    fun aRefusalOfTheWholeActIsNotTheBug() {
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "nope")))
        signedOnce()

        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        compose.onNodeWithTag("post_edit_report").assertDoesNotExist()
    }

    // EditCompose.md:119 — the write rule's notice, never the bug's.
    @Test
    fun theWriteRuleIsItsOwnNoticeNotTheBug() {
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "rule")))
        signedOnce()

        compose.onNodeWithText("You've reached the signing limit").assertIsDisplayed()
        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
    }

    // EditCompose.md:159-161 — BAD_INPUT at id, and the post's own read finds it
    // removed: the edit closes onto the post's page with its mark, never Retry,
    // never the bug notice.
    @Test
    fun aPostRemovedMeanwhileClosesTheEditOntoItsPage() {
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "removed", field = listOf("id"))))
        signedOnce()

        assertThat(removals.reads).containsExactly(RemovalKind.Post to TEST_POST_ID)
        assertThat(closedOntoThePost).isEqualTo(1)
        // The page it closes onto draws the mark every surface reads.
        assertThat(marks.marks.value).containsKey(TEST_POST_ID)
        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        compose.onNodeWithTag("post_edit_try_again").assertDoesNotExist()
        assertThat(leaves).isEqualTo(0)
    }

    // EditCompose.md:159 — the same code where the read finds no mark is not a
    // removal: the edit does not close.
    @Test
    fun aRefusalAtIdWithNoMarkDoesNotCloseTheEdit() {
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "in flight", field = listOf("id"))))
        removals.readAnswers += Outcome.Success(null)
        signedOnce()

        assertThat(closedOntoThePost).isEqualTo(0)
        assertThat(marks.marks.value).isEmpty()
    }

    // Only a refusal at exactly the edit's id is read: a field's own refusal is not.
    @Test
    fun aRefusalElsewhereIsNeverReadAsARemoval() {
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "bad", field = listOf("title"))))
        signedOnce()

        assertThat(removals.reads).isEmpty()
        assertThat(closedOntoThePost).isEqualTo(0)
    }

    // EditCompose.md:131 — Discard the edit asks first, and discards nothing unasked.
    @Test
    fun discardTheEditAsksFirst() {
        signedOnce()

        compose.onNodeWithTag("post_edit_discard").performClick()

        compose.onNodeWithText("Discard the changes?").assertIsDisplayed()
        compose.onNodeWithText("Nothing is kept.").assertIsDisplayed()
        assertThat(leaves).isEqualTo(0)
    }

    // SealFaultBug.md:29, ReportProblem.md:3, :31 — Report a problem opens the
    // report over the edit, and Back returns the edit as it was: the same
    // entry's ViewModel, the retitled post, its notice.
    @Test
    fun reportAProblemOpensTheReportAndBackReturnsTheEditAsItWas() {
        lateinit var nav: NavHostController
        var held: PostEditViewModel? = null
        compose.setContent {
            nav = rememberNavController()
            ReportDoorHost(nav) { onReport ->
                val vm = viewModel { newViewModel() }
                held = vm
                PostEditRoute(
                    postId = TEST_POST_ID,
                    onSaved = {},
                    onBack = { leaves += 1 },
                    onRemoved = {},
                    onReportProblem = onReport,
                    viewModel = vm,
                )
            }
        }
        compose.waitForIdle()
        compose.runOnIdle { checkNotNull(held).onTitleChange("Retitled") }
        compose.onNode(isNode("postEdit.sign")).performClick()
        compose.waitForIdle()
        val opened = checkNotNull(held)

        compose.onNodeWithTag("post_edit_report").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag(REPORT_PAGE).assertIsDisplayed()

        compose.pressSystemBack()

        compose.onNodeWithTag(REPORT_PAGE).assertDoesNotExist()
        compose.onNodeWithText("This shouldn't have happened").assertIsDisplayed()
        compose.onNodeWithText("Discard the changes?").assertDoesNotExist()
        assertThat(held).isSameInstanceAs(opened)
        assertThat(opened.state.value.title).isEqualTo("Retitled")
        assertThat(leaves).isEqualTo(0)
    }

    // SealFaultBug.md:21 — Try again asks again; the same refusal leaves the notice as it was.
    @Test
    fun tryAgainAsksAgainAndTheSameRefusalKeepsTheNotice() {
        signedOnce()

        compose.onNodeWithTag("post_edit_try_again").performClick()
        compose.waitForIdle()

        compose.onNodeWithText("This shouldn't have happened").assertExists()
        assertThat(viewModel.state.value.title).isEqualTo("Retitled")
    }
}
