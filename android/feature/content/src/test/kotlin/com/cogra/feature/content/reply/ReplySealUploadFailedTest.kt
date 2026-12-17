// THE REPLY'S SEAL OVER A FAILED UPLOAD (ReplySealUploadFailed.md): the gate
// reads the fault's fact, `Signing waits for it.` and Retry, Sign comment
// disabled beside it (:3, :5, :11); where the rate limit stopped it, `Limit
// reached for now.` stands in the fact's place (:29); Retry starts every failed
// upload again (:27). No third sentence repeats it under the foot.

package com.cogra.feature.content.reply

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.feature.content.wizard.AssetUpload
import com.cogra.feature.content.wizard.PickedAsset
import com.cogra.feature.content.wizard.UploadFailure
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class ReplySealUploadFailedTest {

    @get:Rule
    val compose = createComposeRule()

    private fun state(vararg picked: PickedAsset) = ReplyWizardState(
        target = ReplyTarget(
            id = "post-1",
            kind = ReplyTargetKind.Post,
            title = "The long way home",
            snippet = "The light does something at the third headland",
            authorHandle = "ada",
        ),
        body = "The third headland light is real.",
        step = ReplyStep.Seal,
        picked = picked.toList(),
    )

    private fun render(state: ReplyWizardState, onRetryUploads: () -> Unit = {}) {
        compose.setContent {
            Column {
                ReplySealActions(
                    state = state,
                    onSign = {},
                    onBack = {},
                    onRestoreKey = {},
                    onLeave = {},
                    onRetryUploads = onRetryUploads,
                )
            }
        }
    }

    @Test
    fun replySealUploadFailedMd3APictureFaultReadsTheFactTheWaitAndRetry() {
        render(state(PickedAsset("a", upload = AssetUpload.Failed(UploadFailure.TRANSPORT))))
        compose.onNodeWithTag("reply_seal_upload_failed")
            .assertTextEquals("One picture didn't upload. Signing waits for it. Retry")
        compose.onNodeWithTag("reply_seal_uploading").assertDoesNotExist()
        compose.onNodeWithTag("reply_sign").assertIsNotEnabled()
    }

    @Test
    fun replySealUploadFailedMd5TheClipsFaultNamesTheVideo() {
        render(state(PickedAsset("clip", durationMs = 4_000, upload = AssetUpload.Failed(UploadFailure.TRANSPORT))))
        compose.onNodeWithTag("reply_seal_upload_failed")
            .assertTextEquals("The video didn't upload. Signing waits for it. Retry")
    }

    @Test
    fun replySealUploadFailedMd29TheRateLimitReadsTheShortLimitLine() {
        render(state(PickedAsset("a", upload = AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true))))
        compose.onNodeWithTag("reply_seal_upload_failed")
            .assertTextEquals("Limit reached for now. Signing waits for it. Retry")
        compose.onNodeWithTag("reply_sign").assertIsNotEnabled()
    }

    @Test
    fun noThirdSentenceRepeatsAFailedUpload() {
        val failed = state(PickedAsset("a", upload = AssetUpload.Failed(UploadFailure.TRANSPORT)))
        assertThat(failed.problem()).isNull()
    }
}
