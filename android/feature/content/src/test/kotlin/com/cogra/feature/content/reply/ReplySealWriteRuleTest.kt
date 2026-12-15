// The reply seal's write rule notice (ReplySeal.md:29, WriteRuleFailed.md:3,
// :13, :25-31): the signing limit's words in Sign comment's place, its fact
// ending on what is true of a reply, its "?" the reply's Why signing waits,
// Not now back to the seal with the words kept; never Retry, never the
// server's words. Driven through the real route and ViewModel.

package com.cogra.feature.content.reply

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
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
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class ReplySealWriteRuleTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)

    /** Every prepare answers [outcome]: by default the write rule's refusal. */
    private val content = object : ThrowingContentRepository() {
        var outcome: Outcome<PreparedContentView> =
            Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule: spent")))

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

    private val viewModel = ReplyWizardViewModel(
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

    @Test
    fun theWriteRuleStandsTheSigningLimitsNoticeInSignCommentsPlace() {
        signedAtTheSeal()

        compose.onNodeWithTag("reply_seal_write_rule").assertIsDisplayed()
        compose.onNodeWithText("You've reached the signing limit").assertIsDisplayed()
        compose.onNodeWithText(
            "Only so much can be signed in a short time. Nothing was signed or spent — your reply is still here.",
        ).assertIsDisplayed()
        compose.onNodeWithTag("reply_sign").assertDoesNotExist()
        compose.onNodeWithText("Retry").assertDoesNotExist()
        // Never the server's words, and never a kept draft.
        compose.onNodeWithText("write rule: spent", substring = true).assertDoesNotExist()
        compose.onNodeWithText("your draft is kept", substring = true).assertDoesNotExist()
        // Nothing staged or spent, and never a fault with Retry (ReplySeal.md:29).
        assertThat(viewModel.state.value.signingFailed).isFalse()
        assertThat(viewModel.state.value.refusal).isNull()
    }

    /** A `RATE_LIMITED` answer is never the signing limit's notice (round 87, limits C). */
    @Test
    fun aRateLimitedPrepareIsNeverTheNotice() {
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "slow down")))
        signedAtTheSeal()

        compose.onNodeWithTag("reply_seal_write_rule").assertDoesNotExist()
        assertThat(viewModel.state.value.writeRuleRefused).isFalse()
    }

    @Test
    fun theNoticesHelpIsTheRepliesWhySigningWaits() {
        signedAtTheSeal()

        compose.onNodeWithTag("reply_seal_write_rule_help").performClick()
        compose.waitForIdle()

        compose.onNodeWithText(
            "Nothing was signed or spent, and your reply is still here. Try again in a little while.",
        ).assertIsDisplayed()
    }

    @Test
    fun notNowTakesTheNoticeAwayAndTheSealStandsWithTheWords() {
        signedAtTheSeal()

        compose.onNodeWithTag("reply_seal_not_now").performClick()
        compose.waitForIdle()

        compose.onNodeWithTag("reply_seal_write_rule").assertDoesNotExist()
        compose.onNodeWithTag("reply_sign").assertIsDisplayed()
        assertThat(viewModel.state.value.body).isEqualTo("Well answered")
    }
}
