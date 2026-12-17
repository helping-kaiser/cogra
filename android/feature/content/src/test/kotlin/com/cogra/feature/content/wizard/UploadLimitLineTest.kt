// A RATE-LIMITED UPLOAD SAYS SO ON EVERY UPLOAD HOST (jakob 2026-12-16, point 25,
// in its short form): the refusal's RATE_LIMITED code marks the failed upload
// `limited`, a fault waiting mends, so the row reads `Limit reached for now.`
// with Retry and Remove it staying (ComposeUploading.md:37, ReplyPictures.md:29,
// ReplyVideoFailed.md:31) and a seal's gate reads `Limit reached for now.
// Signing waits for it.` with Retry (ComposeSealUploading.md:45). A file refused
// for another reason keeps its own line.

package com.cogra.feature.content.wizard

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class UploadLimitLineTest {

    @get:Rule
    val compose = createComposeRule()

    private val limited = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts")))
    private val refused = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "not a picture")))

    // -- The kind travels as a code (never the words) --

    @Test
    fun aRateLimitedRefusalIsALimitedFaultWithRetryAndNoServerWords() {
        val failed = limited.failedUpload(UploadFailure.REFUSED_PICTURE)
        assertThat(failed).isEqualTo(AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true))
        assertThat(failed.retryable).isTrue()
        assertThat(failed.serverMessage).isNull()
    }

    @Test
    fun anotherRefusalKeepsItsOwnReasonAndWords() {
        val failed = refused.failedUpload(UploadFailure.REFUSED_VIDEO)
        assertThat(failed).isEqualTo(AssetUpload.Failed(UploadFailure.REFUSED_VIDEO, "not a picture"))
        assertThat(failed.limited).isFalse()
    }

    /** The field decides, whatever the words say: a limit worded otherwise is the limit, the limit's words alone are not. */
    @Test
    fun theCodeDecidesNotTheWords() {
        val limitWorded = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "too many attempts")))
        val otherWorded = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "something else")))
        assertThat(limitWorded.failedUpload(UploadFailure.REFUSED_PICTURE).limited).isFalse()
        assertThat(otherWorded.failedUpload(UploadFailure.REFUSED_PICTURE).limited).isTrue()
    }

    @Test
    fun aPictureTheRateLimitStoppedUploadsAsLimited() = runTest {
        val media = object : ThrowingMediaRepository() {
            override suspend fun uploadMedia(picture: ProcessedPicture): Outcome<MediaAssetView> = limited
        }
        val processor = object : ThrowingMediaProcessor() {
            override suspend fun process(uri: String, crop: CropSpec) = ProcessedPicture(ByteArray(4), 10, 10)
        }

        val upload = uploadPicture("content://pick/0", CropSpec(1f), processor, media)

        assertThat(upload).isEqualTo(AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true))
    }

    @Test
    fun theGateReadsTheLimitOnlyWhereEveryFailureIsTheLimits() {
        val one = PickedAsset("a", upload = AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true))
        val two = PickedAsset("b", upload = AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true))
        val fault = PickedAsset("c", upload = AssetUpload.Failed(UploadFailure.TRANSPORT))
        val done = PickedAsset("d", upload = AssetUpload.Done("m"))
        assertThat(listOf(one, two, done).uploadsLimited()).isTrue()
        assertThat(listOf(one, fault).uploadsLimited()).isFalse()
        assertThat(listOf(done).uploadsLimited()).isFalse()
    }

    // -- The composer's and the reply's row (the shared `UploadFailures`) --

    private fun renderRow(vararg picked: PickedAsset) {
        compose.setContent {
            Column { UploadFailures(picked.toList(), onRetry = {}, onRemove = {}) }
        }
    }

    @Test
    fun composeUploadingMd37TheRowReadsTheShortLimitLineWithRetryAndRemoveThem() {
        renderRow(
            PickedAsset("a", upload = AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true)),
            PickedAsset("b", upload = AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true)),
        )
        compose.onNodeWithTag("wizard_upload_failed")
            .assertTextEquals("Limit reached for now. Retry · Remove them")
    }

    @Test
    fun aMixedSetKeepsTheBoardsCount() {
        renderRow(
            PickedAsset("a", upload = AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true)),
            PickedAsset("b", upload = AssetUpload.Failed(UploadFailure.TRANSPORT)),
        )
        compose.onNodeWithTag("wizard_upload_failed")
            .assertTextContains("2 pictures didn't upload.", substring = true)
            .assert(!hasText("Limit reached", substring = true))
    }

    @Test
    fun replyVideoFailedMd31TheClipReadsTheShortLimitLineWithRetry() {
        renderRow(
            PickedAsset(
                "clip",
                durationMs = 4_000,
                upload = AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true),
            ),
        )
        compose.onNodeWithTag("wizard_upload_failed_0")
            .assertTextEquals("Limit reached for now. Retry · Remove it")
    }

    @Test
    fun aFileRefusedForAnotherReasonKeepsItsOwnLine() {
        renderRow(PickedAsset("a", upload = AssetUpload.Failed(UploadFailure.REFUSED_PICTURE, retryable = false)))
        compose.onNodeWithTag("wizard_upload_failed_0")
            .assertTextEquals("One picture didn't upload. Remove it")
    }
}
