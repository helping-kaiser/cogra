// THE EDITS' UPLOADS AND THE RATE LIMIT (EditCompose.md:195, CommentEdit.md:197,
// EditComposeVideo.md:133, CommentEditVideo.md:131; jakob 2026-12-16, point 25,
// in its short form): the row under the picked pictures reads `Limit reached for
// now.` in the place of its count, Retry and Remove it staying, and the gate
// reads it before `Signing waits for it.` with Retry.

package com.cogra.feature.content.edit

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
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
class EditUploadLimitTest {

    @get:Rule
    val compose = createComposeRule()

    private val limited = AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true)

    private fun gallery(vararg uploads: AssetUpload) = EditGallery(
        pictures = uploads.mapIndexed { i, upload ->
            EditPicture.Added(PickedAsset("content://pick/$i", upload = upload))
        },
    )

    private fun render(gallery: EditGallery) {
        compose.setContent {
            Column {
                EditUploadErrorLine(gallery = gallery, onRetry = {}, onRemove = {}, testTag = "edit_row")
                EditUploadGate(gallery = gallery, onRetry = {}, testTag = "edit_gate")
            }
        }
    }

    @Test
    fun theRowAndTheGateReadTheShortLimitLineWithRetry() {
        render(gallery(limited, limited))
        compose.onNodeWithTag("edit_row").assertTextEquals("Limit reached for now. Retry · Remove them")
        compose.onNodeWithTag("edit_gate").assertTextEquals("Limit reached for now. Signing waits for it. Retry")
    }

    @Test
    fun aMixedFailureKeepsTheBoardsFact() {
        render(gallery(limited, AssetUpload.Failed(UploadFailure.TRANSPORT)))
        compose.onNodeWithTag("edit_row")
            .assertTextContains("2 pictures didn't upload.", substring = true)
            .assert(!hasText("Limit reached", substring = true))
        compose.onNodeWithTag("edit_gate")
            .assertTextEquals("2 pictures didn't upload. Signing waits for them. Retry")
    }

    @Test
    fun aFaultStillReadsTheBoardsFact() {
        render(gallery(AssetUpload.Failed(UploadFailure.TRANSPORT)))
        compose.onNodeWithTag("edit_row").assertTextEquals("One picture didn't upload. Retry · Remove it")
        compose.onNodeWithTag("edit_gate").assertTextEquals("One picture didn't upload. Signing waits for it. Retry")
    }
}
