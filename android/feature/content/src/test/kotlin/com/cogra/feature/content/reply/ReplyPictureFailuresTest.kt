// A REPLY'S PICTURE THAT DID NOT UPLOAD SAYS SO UNDER THE ROW (ReplyPictures.md):
// a fault reads `One picture didn't upload.` with Retry and Remove it; a picture
// over its cap as CoGra encodes it is refused at its upload with its reason and
// Remove it alone, never Retry (jakob 2026-12-09); the footer goes with it.

package com.cogra.feature.content.reply

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.feature.content.wizard.AssetUpload
import com.cogra.feature.content.wizard.PickedAsset
import com.cogra.feature.content.wizard.UploadFailure
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class ReplyPictureFailuresTest {

    @get:Rule
    val compose = createComposeRule()

    private fun render(vararg uploads: AssetUpload) {
        val state = ReplyWizardState(
            target = ReplyTarget(
                id = "post-1",
                kind = ReplyTargetKind.Post,
                title = "The long way home",
                snippet = "The light does something at the third headland",
                authorHandle = "ada",
            ),
            body = "The third headland light is real.",
            picked = uploads.mapIndexed { index, upload ->
                PickedAsset("content://pick/$index", sourceRatio = 0.8f, upload = upload)
            },
        )
        compose.setContent {
            Column {
                ReplyComposeStepBody(
                    state = state,
                    onBodyChange = {},
                    onOpenPicker = {},
                    onRemovePickAt = {},
                    onDescribePictures = {},
                    onPickCoverFrame = {},
                    onPickCoverPicture = {},
                    onOpenCoverRow = {},
                    onDismissRefusal = {},
                    onRetryUpload = {},
                )
            }
        }
    }

    @Test
    fun aFaultAndATooBigPictureEachSayTheirLineTheTooBigOneWithoutRetry() {
        render(
            AssetUpload.Done("m0"),
            AssetUpload.Failed(UploadFailure.TRANSPORT),
            AssetUpload.Failed(UploadFailure.PICTURE_TOO_BIG, retryable = false),
        )

        compose.onNodeWithTag("reply_upload_failed")
            .assertTextContains("One picture didn't upload.", substring = true)
            .assertTextContains("Retry", substring = true)
            .assertTextContains("Remove it", substring = true)
        compose.onNodeWithTag("reply_upload_failed_2")
            .assertTextContains("That picture is too big — a picture can be up to 10 MB.", substring = true)
            .assertTextContains("Remove it", substring = true)
            .assert(!hasText("Retry", substring = true))
        // The line is the state: the footer's upload promise goes with it.
        compose.onNodeWithTag("reply_hint").assertDoesNotExist()
    }

    @Test
    fun picturesThatUploadedDrawNoLineAndKeepTheFooter() {
        render(AssetUpload.Done("m0"), AssetUpload.Running)

        compose.onNodeWithTag("reply_upload_failed").assertDoesNotExist()
        compose.onNodeWithTag("reply_upload_failed_1").assertDoesNotExist()
        compose.onNodeWithTag("reply_hint")
            .assertTextContains("Words first — pictures can join them, and they upload while you write.")
    }
}
