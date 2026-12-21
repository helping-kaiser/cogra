package com.cogra.feature.profile

import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.media.CropSpec
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException

/**
 * THE FAILED-PICTURE ROW (ProfileEdit.md:31-37, :111; jakob 2026-12-16, point 25,
 * in its short form): a new picture that did not go up reads `One picture didn't
 * upload.` under its row with Retry and Remove it; a refused one Remove it alone;
 * a rate-limited one `Limit reached for now.` with both. Retry sends the same
 * framing again; Remove it brings back the picture as it stood, nothing staged.
 * The picture uploads as it comes back from the crop, and Save names that upload
 * rather than sending the bytes again.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class ProfileEditPictureRowTest : ProfileEditHarness() {

    @get:Rule
    val compose = createComposeRule()

    private val limited = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts")))

    // -- The kind, read off the answer (never its words) --

    @Test
    fun aTransportFaultIsAFailedPictureWithItsFraming() = runTest(dispatcher) {
        media.outcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        val failed = vm.state.value.avatar as ProfileImageState.Failed
        assertThat(failed.fault).isEqualTo(PictureUploadFault.Failed)
        assertThat(failed.crop).isEqualTo(CropSpec(targetRatio = 1f))
    }

    @Test
    fun theRateLimitsCodeIsALimitedPicture() = runTest(dispatcher) {
        media.outcome = limited
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat((vm.state.value.avatar as ProfileImageState.Failed).fault).isEqualTo(PictureUploadFault.Limited)
    }

    @Test
    fun anotherRefusalAndUnreadableBytesAreARefusedPicture() = runTest(dispatcher) {
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "too many attempts")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        // The words say "too many attempts"; the code says otherwise, and the code decides.
        assertThat((vm.state.value.avatar as ProfileImageState.Failed).fault).isEqualTo(PictureUploadFault.Refused)

        processor.processed = null
        vm.onAvatarPicked("content://pick/2")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat((vm.state.value.avatar as ProfileImageState.Failed).fault).isEqualTo(PictureUploadFault.Refused)
    }

    // -- Retry and Remove it (ProfileEdit.md:35, :37) --

    @Test
    fun retrySendsTheSameFramingAgainAndLands() = runTest(dispatcher) {
        media.outcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarFramed("content://pick/1", window = null)
        dispatcher.scheduler.advanceUntilIdle()
        media.outcome = Outcome.Success(fakeUpload("m2"))

        vm.onAvatarUploadRetried()
        assertThat(vm.state.value.avatar).isEqualTo(ProfileImageState.Picked("content://pick/1"))
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.calls).isEqualTo(2)
        assertThat((vm.state.value.avatar as ProfileImageState.Uploaded).mediaId).isEqualTo("m2")
    }

    @Test
    fun aRefusedPictureTakesNoRetry() = runTest(dispatcher) {
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "no")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarUploadRetried()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.calls).isEqualTo(1)
    }

    @Test
    fun removeItBringsBackThePictureAsItStoodWithNothingStaged() = runTest(dispatcher) {
        profiles.mine = Outcome.Success(
            testProfile(id = TEST_PROFILE_ID, handle = "jakob", displayName = "Jakob").copy(avatar = fakeUpload("old")),
        )
        media.outcome = limited
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onAvatarUploadRemoved()

        assertThat(vm.state.value.avatar).isEqualTo(ProfileImageState.Held("https://media/old"))
        assertThat(vm.state.value.anythingStaged).isFalse()
    }

    /** A newer pick outruns an older upload: the older answer never overwrites the picture now on its way. */
    @Test
    fun aStaleUploadNeverAnswersANewerPick() = runTest(dispatcher) {
        val first = CompletableDeferred<Unit>()
        media.gate = first
        media.outcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        media.gate = null
        media.outcome = Outcome.Success(fakeUpload("m3"))
        vm.onAvatarPicked("content://pick/2")
        dispatcher.scheduler.advanceUntilIdle()
        first.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat((vm.state.value.avatar as ProfileImageState.Uploaded).mediaId).isEqualTo("m3")
    }

    /** The upload starts at the crop's return, and Save names it: the bytes go up once. */
    @Test
    fun saveNamesTheUploadTheCropStartedAndSendsNoBytesAgain() = runTest(dispatcher) {
        media.outcome = Outcome.Success(fakeUpload("m4"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarFramed("content://pick/1", window = null)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.calls).isEqualTo(1)

        vm.save()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m4"))
        assertThat(media.calls).isEqualTo(1)
    }

    // -- The row as drawn (`profileEdit.uploadError`) --

    private fun render(fault: PictureUploadFault, onRetry: () -> Unit = {}, onRemove: () -> Unit = {}) {
        compose.setContent {
            ProfileEditScreen(
                state = ProfileEditUiState(
                    loading = false,
                    displayName = "Sol",
                    avatar = ProfileImageState.Failed("content://pick/1", fault, CropSpec(1f)),
                ),
                actions = ProfileEditFormActions(
                    onDisplayNameChange = {},
                    onBioChange = {},
                    onWebsiteChange = {},
                    onPickAvatar = {},
                    onClearAvatar = {},
                    onSubmit = {},
                    onRetry = {},
                    onBack = {},
                    onRetryAvatarUpload = onRetry,
                    onRemoveAvatarUpload = onRemove,
                ),
            )
        }
    }

    @Test
    fun profileEditMd31AFailedUploadReadsTheFactWithRetryAndRemoveIt() {
        render(PictureUploadFault.Failed)
        compose.onNodeWithTag("profileEdit.uploadError")
            .assertTextEquals("One picture didn't upload. Retry · Remove it")
    }

    @Test
    fun profileEditMd33ARefusedUploadReadsTheFactWithRemoveItAlone() {
        render(PictureUploadFault.Refused)
        compose.onNodeWithTag("profileEdit.uploadError").assertTextEquals("One picture didn't upload. Remove it")
    }

    @Test
    fun profileEditMd111ARateLimitedUploadReadsTheShortLimitLineWithBoth() {
        render(PictureUploadFault.Limited)
        compose.onNodeWithTag("profileEdit.uploadError").assertTextEquals("Limit reached for now. Retry · Remove it")
    }
}
