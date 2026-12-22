package com.cogra.feature.profile.avatar

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.testing.fakeUpload
import com.cogra.feature.profile.ProfileSealFault
import com.cogra.feature.profile.SealGate
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test

/**
 * THE PICTURE'S OWN FLOW ABORTS AN UPLOAD NOTHING WAITS ON (jakob 2026-12-22:
 * the profile edit's rule, ProfileEdit.md:117, "there too"): leaving the flow,
 * or a newer picture, cancels the upload itself, and no late answer of it
 * reaches the flow. A pressed change is the exception: it goes on when its seal
 * closes (AvatarSeal.md:71), and its upload with it. That a cancelled upload
 * takes its HTTP call with it is `core:network`'s `MediaUploadAbortTest`.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class AvatarFlowUploadAbortTest : AvatarFlowHarness() {

    private val store = ViewModelStore()

    /** The seal over an upload that is held open, and that upload's release. */
    private fun uploading(): Pair<AvatarFlowViewModel, CompletableDeferred<Unit>> {
        val upload = CompletableDeferred<Unit>()
        media.gate = upload
        val vm = startedAtSeal(vm = stored(store))
        assertThat(media.calls).isEqualTo(1)
        assertThat(media.aborted).isEqualTo(0)
        return vm to upload
    }

    @Test
    fun leavingFromTheSealBeforeThePressAbortsTheUploadAndItsLateAnswerChangesNothing() = runTest(dispatcher) {
        media.answersLate = true
        val (vm, upload) = uploading()

        vm.seal.onLeave()
        store.clear()
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(1)
        val left = vm.state.value

        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(left)
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /** The seal's step back leaves nothing; leaving from the crop does. */
    @Test
    fun steppingBackToTheCropKeepsTheUploadAndLeavingTheCropAbortsIt() = runTest(dispatcher) {
        val (vm, _) = uploading()

        assertThat(vm.onBack()).isTrue()
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(0)

        assertThat(vm.onBack()).isFalse()
        store.clear()
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(1)
    }

    @Test
    fun aNewerPickAbortsTheOlderUploadWhoseLateAnswerNeverSpeaksForIt() = runTest(dispatcher) {
        media.answersLate = true
        val (vm, upload) = uploading()

        vm.onPicked("content://pick/2")
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(1)

        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(AvatarFlowState(uri = "content://pick/2"))
    }

    @Test
    fun aNewerFramingsUploadAbortsTheOlderOneWhoseLateAnswerNeverSpeaksForIt() = runTest(dispatcher) {
        media.answersLate = true
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "no")))
        val (vm, older) = uploading()
        vm.onBack()
        vm.onCropCommitted(CropSpec(targetRatio = 1f, window = CropWindow(0.1f, 0.1f, 0.9f, 0.9f)))

        val newer = CompletableDeferred<Unit>()
        media.gate = newer
        media.outcome = Outcome.Success(fakeUpload("m-new"))
        vm.onNext()
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(1)
        assertThat(media.calls).isEqualTo(2)

        older.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.gate).isEqualTo(SealGate.Uploading)

        newer.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.mediaId).isEqualTo("m-new")
        assertThat(media.aborted).isEqualTo(1)
    }

    @Test
    fun aPictureLeftWhileItIsStillEncodedIsNeverSent() = runTest(dispatcher) {
        val encoding = CompletableDeferred<Unit>()
        processor.gate = encoding
        startedAtSeal(vm = stored(store))
        assertThat(processor.lastCrop).isNotNull()

        store.clear()
        encoding.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.calls).isEqualTo(0)
    }

    /** A press without the key signs nothing, so the upload is the flow's to abort again. */
    @Test
    fun leavingAfterAPressWithoutTheKeyAbortsTheUpload() = runTest(dispatcher) {
        identity.seed = null
        val (vm, _) = uploading()
        vm.seal.onSign()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.KeyAbsent)

        store.clear()
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(1)
    }

    @Test
    fun aPressedChangesUploadGoesOnWhenItsSealClosesAndTheChangeIsSigned() = runTest(dispatcher) {
        val (vm, upload) = uploading()
        vm.seal.onSign()
        dispatcher.scheduler.runCurrent()
        // Close: the seal goes, the entry pops, the ViewModel is cleared.
        assertThat(vm.onBack()).isFalse()
        store.clear()
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(0)

        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.aborted).isEqualTo(0)
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m1"))
        assertThat(laid()?.avatar).isNotNull()
    }
}
