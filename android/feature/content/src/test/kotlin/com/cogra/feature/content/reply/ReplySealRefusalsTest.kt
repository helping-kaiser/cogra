// The reply seal's readings of an answered refusal, driven through the real
// route and ViewModel: a changed fact takes the reading away
// (SealSigning.md:33 "or changes a fact ... the seal shows its plain commit AND
// NEVER the refusal reading stands again before the next press"), an unverified
// mail address reads its own line (NetworkError.md:43), and a rate limit at the
// prepare its line above the commit (copy-voice, Faults by code, RATE_LIMITED).

package com.cogra.feature.content.reply

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.ErrorCode
import com.cogra.domain.LicenseChoice
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.UserError
import com.cogra.domain.references.ReferenceClaim
import com.cogra.domain.references.ReferenceTargetView
import com.cogra.domain.signing.ContentShape
import com.cogra.domain.signing.SentContent
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.commentExpectation
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_NODE_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingVideoProcessor
import com.cogra.domain.testing.faithfulContent
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testGraphId
import com.cogra.domain.testing.testGraphIds
import com.cogra.domain.topics.TagClaim
import com.cogra.feature.content.ReferenceCandidateRow
import com.cogra.feature.content.edit.HeldSubmitHost
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class ReplySealRefusalsTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val host = HeldSubmitHost(sealer)

    /** Every prepare answers [refusal] while one is set, and is faithful otherwise. */
    private val content = object : ThrowingContentRepository() {
        var refusal: ErrorCode? = null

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
        ): Outcome<PreparedContentView> {
            refusal?.let { return Outcome.Refused(listOf(UserError(it, SERVER_WORDS))) }
            val sent = SentContent(
                content = content,
                attachments = attachments,
                sensitive = sensitive,
                sensitiveReason = sensitiveReason,
            )
            val ordered = commentExpectation(
                parentGraphId = testGraphId(target),
                pDirected = pDirected,
                pInterest = pInterest,
                license = license,
                content = faithfulContent(TEST_NODE_ID, sent, ContentShape.COMMENT),
                tags = tags,
                references = references,
                graphIds = testGraphIds(listOf(target) + references.map { it.targetId }),
            )
            return Outcome.Success(PreparedContentView(TEST_NODE_ID, sealer.stageFaithful(ordered)))
        }
    }

    private val viewModel = ReplyWizardViewModel(
        content = content,
        references = ThrowingReferenceRepository(),
        media = ThrowingMediaRepository(),
        processor = ThrowingMediaProcessor(),
        video = ThrowingVideoProcessor(),
        signer = WriteSigner(host, identity),
        search = ScriptedSearchRepository(),
        stagedWrites = host,
        identity = identity,
        tokens = signedInSession(),
    )

    private var signed = 0

    /** The reply at its seal, one tag and one citation staged and the mark set, pressed once. */
    private fun signedAtTheSeal() {
        compose.setContent {
            ReplyWizardRoute(
                target = ReplyTarget(
                    id = "p1",
                    kind = ReplyTargetKind.Post,
                    title = "A post",
                    snippet = "Its words",
                    authorHandle = "tobias",
                ),
                onSigned = { signed += 1 },
                onLeave = {},
                onRestoreKey = {},
                viewModel = viewModel,
            )
        }
        compose.runOnIdle {
            viewModel.onBodyChange("Well answered")
            viewModel.tagPicker.onStageTag("salt")
            viewModel.referencePicker.onStageReference(cited("u1"))
            viewModel.onSensitiveChange(true)
            viewModel.onNext()
        }
        pressed("reply_sign")
    }

    private fun pressed(tag: String) {
        compose.onNodeWithTag(tag).performClick()
        compose.waitForIdle()
    }

    private fun cited(id: String) = ReferenceCandidateRow(id, ReferenceTargetView.Profile(id, id, null))

    /** The whole act refused stands its line; [change] made on the seal takes it away, Sign comment back. */
    private fun aChangedFactBringsThePlainCommitBack(name: String, change: () -> Unit) {
        content.refusal = ErrorCode.FORBIDDEN
        if (compose.runOnIdle { viewModel.state.value.notThrough }) pressed("reply_retry")
        compose.onNodeWithTag("reply_seal_fault").assertTextEquals("That didn't go through. Try again.")
        compose.runOnIdle(change)
        compose.waitForIdle()
        assertThat(compose.runOnIdle { name to viewModel.state.value.notThrough }).isEqualTo(name to false)
        compose.onNodeWithTag("reply_seal_fault").assertDoesNotExist()
        compose.onNodeWithTag("reply_sign").assertIsEnabled()
        pressed("reply_sign")
    }

    // SealSigning.md:33, the mark's reason.
    @Test
    fun aChangedReasonTakesTheRefusalReadingAway() {
        content.refusal = ErrorCode.FORBIDDEN
        signedAtTheSeal()
        aChangedFactBringsThePlainCommitBack("reason") { viewModel.onSensitiveReasonChange("Coast road at night") }
    }

    // SealSigning.md:33, the weights a staged tag and a staged citation are signed at.
    @Test
    fun aMovedWeightTakesTheRefusalReadingAway() {
        content.refusal = ErrorCode.FORBIDDEN
        signedAtTheSeal()
        aChangedFactBringsThePlainCommitBack("tag relevance") { viewModel.onTagRelevanceChange("salt", MOVED) }
        aChangedFactBringsThePlainCommitBack("tag confidence") { viewModel.onTagConfidenceChange("salt", MOVED) }
        aChangedFactBringsThePlainCommitBack("cited relevance") { viewModel.onReferenceRelevanceChange("u1", MOVED) }
        aChangedFactBringsThePlainCommitBack("cited support") { viewModel.onReferenceSupportChange("u1", MOVED) }
    }

    // SealSigning.md:33, a tag and a citation added from the seal's pickers.
    @Test
    fun aPickersAdditionTakesTheRefusalReadingAway() {
        content.refusal = ErrorCode.FORBIDDEN
        signedAtTheSeal()
        aChangedFactBringsThePlainCommitBack("tag") { viewModel.tagPicker.onStageTag("sea") }
        aChangedFactBringsThePlainCommitBack("citation") { viewModel.referencePicker.onStageReference(cited("u2")) }
    }

    // Looking is no change: a picker opened and closed with nothing staged leaves the reading.
    @Test
    fun aPickerOnlyOpenedLeavesTheReading() {
        content.refusal = ErrorCode.FORBIDDEN
        signedAtTheSeal()
        compose.runOnIdle {
            viewModel.tagPicker.onOpenTagPicker()
            viewModel.tagPicker.onCloseTagPicker()
        }
        compose.onNodeWithTag("reply_seal_fault").assertTextEquals("That didn't go through. Try again.")
    }

    private fun theVerifyLineStands() {
        compose.onNodeWithTag("reply_seal_fault")
            .assertTextEquals("Verify your email first — the link is in your inbox.")
        compose.onNodeWithTag("reply_retry").assertTextEquals("Retry").assertIsEnabled()
        compose.onNodeWithTag("reply_sign").assertDoesNotExist()
        compose.onNodeWithText(SERVER_WORDS).assertDoesNotExist()
        compose.onNodeWithTag("reply_seal_bug").assertDoesNotExist()
        assertThat(signed).isEqualTo(0)
    }

    // NetworkError.md:43, answered at the prepare.
    @Test
    fun anUnverifiedMailAtThePrepareReadsItsLineWithRetry() {
        content.refusal = ErrorCode.EMAIL_NOT_VERIFIED
        signedAtTheSeal()
        theVerifyLineStands()
    }

    // NetworkError.md:43, answered at the signing, and Retry signs once the address is verified.
    @Test
    fun anUnverifiedMailAtTheSigningReadsItsLineAndRetrySigns() {
        host.refuseSubmits = ErrorCode.EMAIL_NOT_VERIFIED
        signedAtTheSeal()
        theVerifyLineStands()
        host.refuseSubmits = null
        pressed("reply_retry")
        assertThat(signed).isEqualTo(1)
    }

    // copy-voice, Faults by code, RATE_LIMITED: "What is not a retry reads `Limit reached
    // for now. Try again in a little while.`", "The submit stays."
    @Test
    fun aRateLimitAtThePrepareReadsItsLineAboveTheStandingCommit() {
        content.refusal = ErrorCode.RATE_LIMITED
        signedAtTheSeal()
        compose.onNodeWithTag("reply_seal_limited")
            .assertTextEquals("Limit reached for now. Try again in a little while.")
        compose.onNodeWithTag("reply_sign").assertTextEquals("Sign comment").assertIsEnabled()
        val line = compose.onNodeWithTag("reply_seal_limited").fetchSemanticsNode().boundsInRoot
        val commit = compose.onNodeWithTag("reply_sign").fetchSemanticsNode().boundsInRoot
        assertThat(line.bottom).isAtMost(commit.top)
        compose.onNodeWithTag("reply_retry").assertDoesNotExist()
        compose.onNodeWithTag("reply_seal_bug").assertDoesNotExist()
        compose.onNodeWithTag("reply_seal_write_rule").assertDoesNotExist()
        assertThat(sealer.staged).isEmpty()
        assertThat(viewModel.state.value.body).isEqualTo("Well answered")

        content.refusal = null
        pressed("reply_sign")
        assertThat(signed).isEqualTo(1)
    }

    private companion object {
        const val SERVER_WORDS = "the server's own words"
        const val MOVED = 0.9
    }
}
