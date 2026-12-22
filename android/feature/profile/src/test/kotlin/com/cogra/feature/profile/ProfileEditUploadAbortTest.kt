package com.cogra.feature.profile

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.media.CropWindow
import com.cogra.domain.testing.fakeUpload
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

/**
 * THE NEW PICTURE'S UPLOAD IS ABORTED ONCE NOTHING WAITS ON IT
 * (ProfileEdit.md:117): leaving the edit, Undo, or a newer picture back from its
 * crop cancels the upload itself, and no late answer of it reaches the edit. A
 * pressed change is the exception: it goes on when its seal closes
 * (ProfileEditSeal.md:39), and its upload with it. That a cancelled upload takes
 * its HTTP call with it is `core:network`'s `MediaUploadAbortTest`.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ProfileEditUploadAbortTest : ProfileEditHarness() {

    private val store = ViewModelStore()

    /** The edit holding a new picture whose upload is held open, and that upload's release. */
    private fun uploading(): Pair<ProfileEditViewModel, CompletableDeferred<Unit>> {
        val upload = CompletableDeferred<Unit>()
        media.gate = upload
        val vm = storedViewModel(store)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked(PICK)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.calls).isEqualTo(1)
        assertThat(media.aborted).isEqualTo(0)
        return vm to upload
    }

    @Test
    fun profileEditMd117UndoAbortsTheUploadAndItsLateAnswerChangesNothing() = runTest(dispatcher) {
        media.answersLate = true
        media.outcome = Outcome.Failed(IOException("offline"))
        val (vm, upload) = uploading()

        vm.onAvatarUndone()
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(1)
        val undone = vm.state.value
        assertThat(undone.avatar).isEqualTo(ProfileImageState.Held(null))
        assertThat(undone.anythingStaged).isFalse()

        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(undone)
    }

    /**
     * The same picture framed anew: the older upload is aborted, the newer one is
     * not, and the older answer never speaks for the picture now on its way.
     */
    @Test
    fun profileEditMd117ANewerPictureAbortsTheOlderUploadWhoseLateAnswerNeverSpeaksForIt() = runTest(dispatcher) {
        media.answersLate = true
        media.outcome = Outcome.Success(fakeUpload("m-old"))
        val (vm, older) = uploading()

        val newer = CompletableDeferred<Unit>()
        media.gate = newer
        media.outcome = Outcome.Success(fakeUpload("m-new"))
        vm.onAvatarFramed(PICK, CropWindow(0.1f, 0.1f, 0.9f, 0.9f))
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(1)
        assertThat(media.calls).isEqualTo(2)

        older.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.avatar).isEqualTo(ProfileImageState.Picked(PICK))

        newer.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat((vm.state.value.avatar as ProfileImageState.Uploaded).mediaId).isEqualTo("m-new")
        assertThat(media.aborted).isEqualTo(1)
    }

    @Test
    fun profileEditMd117LeavingTheEditAbortsTheUpload() = runTest(dispatcher) {
        uploading()

        store.clear()
        dispatcher.scheduler.runCurrent()

        assertThat(media.aborted).isEqualTo(1)
    }

    /** Back from the seal to the edit leaves nothing; leaving from the seal before the press does. */
    @Test
    fun profileEditMd117LeavingFromTheSealBeforeThePressAbortsTheUpload() = runTest(dispatcher) {
        val (vm, _) = uploading()
        vm.onSubmit()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Uploading)
        assertThat(vm.seal.onBack()).isTrue()
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(0)

        vm.onSubmit()
        dispatcher.scheduler.runCurrent()
        vm.seal.onLeave()
        store.clear()
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(1)
    }

    @Test
    fun aPictureTakenBackWhileItIsStillEncodedIsNeverSent() = runTest(dispatcher) {
        val encoding = CompletableDeferred<Unit>()
        processor.gate = encoding
        val vm = storedViewModel(store)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked(PICK)
        dispatcher.scheduler.runCurrent()
        assertThat(processor.lastCrop).isNotNull()

        vm.onAvatarUndone()
        encoding.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.calls).isEqualTo(0)
        assertThat(vm.state.value.avatar).isEqualTo(ProfileImageState.Held(null))
    }

    @Test
    fun profileEditSealMd39APressedChangesUploadGoesOnWhenItsSealClosesAndTheChangeIsSigned() = runTest(dispatcher) {
        val (vm, upload) = uploading()
        vm.onSubmit()
        dispatcher.scheduler.runCurrent()
        vm.seal.onSign()
        dispatcher.scheduler.runCurrent()
        // Close: the seal goes, the entry pops, the ViewModel is cleared.
        assertThat(vm.seal.onBack()).isFalse()
        store.clear()
        dispatcher.scheduler.runCurrent()
        assertThat(media.aborted).isEqualTo(0)

        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.aborted).isEqualTo(0)
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m1"))
        assertThat(writes.submits).hasSize(1)
    }

    private companion object {
        const val PICK = "content://pick/1"
    }
}
