// A REPLY'S CLIP WHOSE RE-ENCODE FAILED (ReplyVideoFailed.md:19,
// ReplySealUploading.md:17, ReplySealUploadFailed.md:9): it reads as a file the
// server refused — `That video didn't upload.` under the clip, and on the
// seal's gate the fact alone, `The video didn't upload.`, never Retry.

package com.cogra.feature.content.reply

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.feature.content.wizard.AssetUpload
import com.cogra.feature.content.wizard.PickedAsset
import com.cogra.feature.content.wizard.UploadFailure
import com.cogra.feature.content.wizard.text
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class ReplyReencodeFailedTest {

    @get:Rule
    val compose = createComposeRule()

    /** What `toResolvedUpload` makes of a FAILED re-encode: the refusal, with no server words and no retry. */
    private val reencodeFailed = AssetUpload.Failed(UploadFailure.REFUSED_VIDEO, retryable = false)

    private val sealWithFailedClip = ReplyWizardState(
        target = ReplyTarget(
            id = "post-1",
            kind = ReplyTargetKind.Post,
            title = "The long way home",
            snippet = "",
            authorHandle = "ada",
        ),
        body = "The third headland light is real.",
        picked = listOf(PickedAsset("content://pick/clip", 1f, durationMs = 18_000, upload = reencodeFailed)),
        step = ReplyStep.Seal,
    )

    /** ReplyVideoFailed.md:19: the clip row's line is the refused one, never the server's reason. */
    @Test
    fun theClipRowReadsTheRefusedLine() {
        compose.setContent { Cogra2PreviewTheme { Text(reencodeFailed.text(), Modifier.testTag("line")) } }
        compose.onNodeWithTag("line").assertTextEquals("That video didn't upload.")
    }

    /** ReplySealUploadFailed.md:9: the fact alone, no wait, no Retry; Sign disabled, Back the way out. */
    @Test
    fun theSealsGateReadsTheFactAlone() {
        compose.setContent {
            Cogra2PreviewTheme {
                Column {
                    ReplySealActions(
                        state = sealWithFailedClip,
                        onSign = {},
                        onBack = {},
                        onRestoreKey = {},
                        onLeave = {},
                    )
                }
            }
        }
        compose.onNodeWithTag("reply_seal_upload_refused").assertTextEquals("The video didn't upload.")
        compose.onNodeWithText("Signing waits", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Retry", substring = true).assertDoesNotExist()
        compose.onNodeWithTag("reply_sign").assertIsNotEnabled()
        compose.onNodeWithTag("reply_seal_back").assertIsEnabled()
    }

    /** No "try again" line beside a refusal: the wizard's problem line keeps quiet. */
    @Test
    fun theWizardsProblemLineStaysQuietBesideARefusal() {
        assertThat(sealWithFailedClip.problem()).isNull()
    }
}
