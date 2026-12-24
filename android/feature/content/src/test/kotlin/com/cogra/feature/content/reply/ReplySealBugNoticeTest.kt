// The reply seal's bug notice (ReplySeal.md:25, :27; ReplySealComment.md:11,
// :13; SealFaultBug.md): a staged act refused whose target landed stands
// `This shouldn't have happened` in Sign comment's place, with Try again,
// Report a problem and Discard the reply; no answer at all, or a refusal the
// server placed on a chip, is not the bug. Driven through the real route and
// ViewModel, so the notice is the refusal's own reading, never a stand-in.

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
import com.cogra.domain.ErrorCode
import com.cogra.domain.LicenseChoice
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.references.ReferenceClaim
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingVideoProcessor
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.topics.TagClaim
import com.cogra.feature.content.REPORT_PAGE
import com.cogra.feature.content.ReportDoorHost
import com.cogra.feature.content.pressSystemBack
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException

/** A staged act refused whose target landed: named by no piece of the reply the seal could mark. */
private val BUG = listOf(UserError(ErrorCode.NOT_FOUND, "nope", field = listOf("target")))

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class ReplySealBugNoticeTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)

    /** Every prepare answers [outcome]: the seal's press never reaches a signature. */
    private val content = object : ThrowingContentRepository() {
        var outcome: Outcome<PreparedContentView> = Outcome.Refused(BUG)

        override suspend fun prepareComment(
            target: String,
            content: String,
            license: LicenseChoice,
            tags: List<TagClaim>,
            references: List<ReferenceClaim>,
            attachments: List<AttachmentClaim>,
            pDirected: Double,
            pInterest: Double,
            sensitive: Boolean,
            sensitiveReason: String?,
        ): Outcome<PreparedContentView> = outcome
    }

    private val viewModel = newViewModel()

    private fun newViewModel() = ReplyWizardViewModel(
        content = content,
        references = ThrowingReferenceRepository(),
        media = ThrowingMediaRepository(),
        processor = ThrowingMediaProcessor(),
        video = ThrowingVideoProcessor(),
        signer = WriteSigner(sealer, identity),
        search = ScriptedSearchRepository(),
        stagedWrites = sealer,
        identity = identity,
        tokens = signedInSession(),
    )

    private fun target(kind: ReplyTargetKind) = ReplyTarget(
        id = if (kind == ReplyTargetKind.Post) "p1" else "c1",
        kind = kind,
        title = "A post",
        snippet = "Its words",
        authorHandle = "tobias",
    )

    /** A words reply walked to its seal and signed once. */
    private fun signedAtTheSeal(kind: ReplyTargetKind = ReplyTargetKind.Post) {
        compose.setContent {
            ReplyWizardRoute(
                target = target(kind),
                onSigned = {},
                onLeave = {},
                onRestoreKey = {},
                viewModel = viewModel,
            )
        }
        compose.runOnIdle {
            viewModel.onBodyChange("Well answered")
            viewModel.onNext()
        }
        compose.onNodeWithTag("reply_sign").performClick()
        compose.waitForIdle()
    }

    // ReplySeal.md:25 — the notice takes Sign comment's place, its three ways with it.
    @Test
    fun aRefusedStagedActStandsTheNoticeInSignCommentsPlace() {
        signedAtTheSeal()

        compose.onNodeWithText("This shouldn't have happened").assertIsDisplayed()
        compose.onNodeWithText(
            "That's a fault on our side, not yours. Nothing was signed, and telling us helps us fix it.",
        ).assertIsDisplayed()
        compose.onNodeWithTag("reply_seal_try_again").assertIsDisplayed()
        compose.onNodeWithTag("reply_seal_report").assert(hasTextExactly("Report a problem"))
        compose.onNodeWithTag("reply_seal_discard").assert(hasTextExactly("Discard the reply"))
        compose.onNodeWithTag("reply_sign").assertDoesNotExist()
        // NEVER a line in the failure voice: the server's words stand nowhere.
        compose.onNodeWithText("nope").assertDoesNotExist()
        compose.onNodeWithTag("reply_problem").assertDoesNotExist()
    }

    // ReplySealComment.md:11 — aimed at a comment, the same notice.
    @Test
    fun aimedAtACommentTheSameNoticeStands() {
        signedAtTheSeal(ReplyTargetKind.Comment)

        compose.onNodeWithText("This shouldn't have happened").assertIsDisplayed()
        compose.onNodeWithTag("reply_seal_discard").assert(hasTextExactly("Discard the reply"))
    }

    // ReplySeal.md:19 — no answer reached the seal: the fault, never the bug.
    @Test
    fun noAnswerIsTheFaultNotTheBug() {
        content.outcome = Outcome.Failed(IOException("down"))
        signedAtTheSeal()

        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        compose.onNodeWithTag("reply_seal_report").assertDoesNotExist()
    }

    // NetworkError.md — a refusal of the whole act is `didn't go through`, never the bug.
    @Test
    fun aRefusalOfTheWholeActIsNotTheBug() {
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "nope")))
        signedAtTheSeal()

        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        compose.onNodeWithTag("reply_seal_report").assertDoesNotExist()
    }

    /** The seal's foot after a signing that did not go through: [words] and Retry in Sign comment's place. */
    private fun theFaultStandsInTheCommitsPlace(words: String) {
        compose.onNodeWithText(words).assertIsDisplayed()
        compose.onNodeWithTag("reply_retry").assert(hasTextExactly("Retry"))
        compose.onNodeWithTag("reply_sign").assertDoesNotExist()
        compose.onNodeWithTag("reply_problem").assertDoesNotExist()
        // Everything above the foot stays as it was, the words kept for the Retry.
        compose.onNodeWithTag("reply_seal_stance").assertExists()
        compose.onNodeWithTag("reply_seal_back").assertExists()
        assertThat(viewModel.state.value.body).isEqualTo("Well answered")
    }

    // SealSigning.md:33: a changed fact returns the plain commit, the fault gone until the next press.
    @Test
    fun aChangedFactReturnsSignCommentAfterNoAnswer() {
        content.outcome = Outcome.Failed(IOException("down"))
        signedAtTheSeal()
        everyChangedFactReturnsTheCommit()
    }

    @Test
    fun aChangedFactReturnsSignCommentAfterAnAnsweredRefusal() {
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "nope")))
        signedAtTheSeal()
        everyChangedFactReturnsTheCommit()
    }

    private fun everyChangedFactReturnsTheCommit() {
        returnsTheCommit("stance") { viewModel.onStanceChange(0.4, -0.2) }
        returnsTheCommit("license") { viewModel.onLicenseChange(LicenseChoice(1.0, 0.0)) }
        returnsTheCommit("mark") { viewModel.onSensitiveChange(true) }
        returnsTheCommit("added tag") { viewModel.tagPicker.onStageTag("rust") }
        returnsTheCommit("tag") { viewModel.onRemoveTag("rust") }
    }

    /** The fault stands, [change] is made, and the seal reads its commit again; then it is pressed once more. */
    private fun returnsTheCommit(fact: String, change: () -> Unit) {
        compose.onNodeWithTag("reply_retry").assertExists("no fault before the $fact changed")
        compose.runOnIdle(change)
        compose.waitForIdle()
        compose.onNodeWithTag("reply_retry").assertDoesNotExist()
        compose.onNodeWithTag("reply_sign").performClick()
        compose.waitForIdle()
    }

    // ReplySeal.md:19, NetworkError.md:5.
    @Test
    fun noAnswerStandsTheNoSendLineAndRetryInSignCommentsPlace() {
        content.outcome = Outcome.Failed(IOException("down"))
        signedAtTheSeal()

        theFaultStandsInTheCommitsPlace("That didn't send. Try again.")
    }

    // NetworkError.md:37-41: INTERNAL and the other whole-act answers; the
    // fault the network layer hands over is one of them. Retry's own answer
    // words the next line.
    @Test
    fun anAnsweredRefusalStandsTheNotThroughLineAndRetryInSignCommentsPlace() {
        content.outcome = Outcome.Failed(ServerFaultException(listOf("boom")))
        signedAtTheSeal()
        theFaultStandsInTheCommitsPlace("That didn't go through. Try again.")

        content.outcome = Outcome.Failed(IOException("down"))
        compose.onNodeWithTag("reply_retry").performClick()
        compose.waitForIdle()
        theFaultStandsInTheCommitsPlace("That didn't send. Try again.")

        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "nope")))
        compose.onNodeWithTag("reply_retry").performClick()
        compose.waitForIdle()
        theFaultStandsInTheCommitsPlace("That didn't go through. Try again.")
    }

    // ReplySeal.md:23 — a tag the server named by its place is said on its row, never the bug.
    @Test
    fun aRefusalPlacedOnAChipIsNotTheBug() {
        content.outcome = Outcome.Refused(
            listOf(UserError(ErrorCode.BAD_INPUT, "no such topic", field = listOf("tags", "0"))),
        )
        compose.runOnIdle { viewModel.tagPicker.onStageTag("rust") }
        signedAtTheSeal()

        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        compose.onNodeWithTag("reply_sign").assertExists()
    }

    // ReplySeal.md:27 — Discard the reply asks first, and discards nothing unasked.
    @Test
    fun discardTheReplyAsksFirst() {
        signedAtTheSeal()

        compose.onNodeWithTag("reply_seal_discard").performClick()

        compose.onNodeWithText("Discard this reply?").assertIsDisplayed()
        compose.onNodeWithText("Nothing is kept.").assertIsDisplayed()
        assertThat(viewModel.state.value.outcome).isNull()
    }

    // SealFaultBug.md:29, ReportProblem.md:3, :31 — Report a problem opens the
    // report over the seal, and Back returns the seal as it was: the same
    // entry's ViewModel, the reply's words, the seal and its notice.
    @Test
    fun reportAProblemOpensTheReportAndBackReturnsTheSealAsItWas() {
        lateinit var nav: NavHostController
        var held: ReplyWizardViewModel? = null
        compose.setContent {
            nav = rememberNavController()
            ReportDoorHost(nav) { onReport ->
                val vm = viewModel { newViewModel() }
                held = vm
                ReplyWizardRoute(
                    target = target(ReplyTargetKind.Post),
                    onSigned = {},
                    onLeave = {},
                    onRestoreKey = {},
                    onReportProblem = onReport,
                    viewModel = vm,
                )
            }
        }
        compose.runOnIdle {
            checkNotNull(held).onBodyChange("Well answered")
            checkNotNull(held).onNext()
        }
        compose.onNodeWithTag("reply_sign").performClick()
        compose.waitForIdle()
        val opened = checkNotNull(held)

        compose.onNodeWithTag("reply_seal_report").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag(REPORT_PAGE).assertIsDisplayed()
        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()

        compose.pressSystemBack()

        compose.onNodeWithTag(REPORT_PAGE).assertDoesNotExist()
        compose.onNodeWithText("This shouldn't have happened").assertIsDisplayed()
        assertThat(held).isSameInstanceAs(opened)
        assertThat(opened.state.value.body).isEqualTo("Well answered")
        assertThat(opened.state.value.step).isEqualTo(ReplyStep.Seal)
    }

    // SealFaultBug.md:17 — a stage back returns the plain commit; the notice never stands again unpressed.
    @Test
    fun aStageBackReturnsThePlainCommit() {
        signedAtTheSeal()

        compose.runOnIdle {
            viewModel.onSealBack()
            viewModel.onNext()
        }

        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        compose.onNodeWithTag("reply_sign").assertExists()
    }

    // SealFaultBug.md:21 — Try again asks again; the same refusal leaves the notice as it was.
    @Test
    fun tryAgainAsksAgainAndTheSameRefusalKeepsTheNotice() {
        signedAtTheSeal()

        compose.onNodeWithTag("reply_seal_try_again").performClick()
        compose.waitForIdle()

        compose.onNodeWithText("This shouldn't have happened").assertExists()
        assertThat(viewModel.state.value.body).isEqualTo("Well answered")
    }
}
