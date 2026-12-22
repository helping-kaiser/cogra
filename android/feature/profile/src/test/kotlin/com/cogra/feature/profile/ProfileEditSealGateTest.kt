package com.cogra.feature.profile

import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.lifecycle.ViewModelStore
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.media.CropSpec
import com.cogra.domain.testing.fakeUpload
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CancellationException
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
 * THE SEAL OPENS OVER A RUNNING UPLOAD (ProfileEditSeal.md:23-:31, :97): a Save
 * while the new picture still goes up opens the seal at once, its gate reading
 * the upload; a press waits for the picture, then prepares and signs, the
 * avatar seal's order. A failed or refused upload drops the press with nothing
 * prepared; the limit reads the short gate line. A refusal of the press's own
 * preparation reads as the Save path's (seam 696 point 2): a reserved name back
 * to the edit's line, the write rule the seal's notice.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class ProfileEditSealGateTest : ProfileEditHarness() {

    @get:Rule
    val compose = createComposeRule()

    /** The picture's upload held open, and Save pressed over it. */
    private fun gatedSeal(): Pair<ProfileEditViewModel, CompletableDeferred<Unit>> {
        val upload = CompletableDeferred<Unit>()
        media.gate = upload
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        return vm to upload
    }

    @Test
    fun saveOverARunningUploadOpensTheSealAtOnceWithNothingPrepared() = runTest(dispatcher) {
        val (vm, _) = gatedSeal()
        val s = vm.state.value
        assertThat(s.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(s.sealGate).isEqualTo(SealGate.Uploading)
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    @Test
    fun thePressWaitsForThePictureThenPreparesAndSignsOnce() = runTest(dispatcher) {
        val (vm, upload) = gatedSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.signing).isTrue()
        assertThat(profiles.prepareCalls).isEqualTo(0)

        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m1"))
        assertThat(vm.state.value.saved).isTrue()
        assertThat(media.calls).isEqualTo(1)
    }

    /**
     * ONE PREPARATION PER CHANGE (`ProfileChangeSigning`): a gated press whose
     * signing got no answer keeps the change it made, so the fault line's Retry
     * asks that same signing again and the repository prepares once.
     */
    @Test
    fun aSecondPressAfterAnUnansweredFirstPreparesNothingNew() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val (vm, upload) = gatedSeal()
        vm.seal.onSign()
        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)
        assertThat(profiles.prepareCalls).isEqualTo(1)

        writes.submitOutcome = null
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun aFailedUploadDropsThePressWithNothingPrepared() = runTest(dispatcher) {
        media.outcome = Outcome.Failed(IOException("offline"))
        val (vm, upload) = gatedSeal()
        vm.seal.onSign()
        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.signing).isFalse()
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Failed)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(sealer.staged).isEmpty()
    }

    @Test
    fun aRefusedUploadDropsThePressWithNothingPrepared() = runTest(dispatcher) {
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "no")))
        val (vm, upload) = gatedSeal()
        vm.seal.onSign()
        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.signing).isFalse()
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Refused)
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    @Test
    fun theGatesRetrySendsThePictureAgainAndTheGateRunsAgain() = runTest(dispatcher) {
        media.outcome = Outcome.Failed(IOException("offline"))
        val (vm, upload) = gatedSeal()
        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Failed)

        media.gate = CompletableDeferred()
        media.outcome = Outcome.Success(fakeUpload("m2"))
        vm.onAvatarUploadRetried()
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Uploading)
        dispatcher.scheduler.runCurrent()
        assertThat(media.calls).isEqualTo(2)
    }

    @Test
    fun theRateLimitMarksTheGateLimited() = runTest(dispatcher) {
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts")))
        val (vm, upload) = gatedSeal()
        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Failed)
        assertThat(vm.state.value.sealGateLimited).isTrue()
    }

    /** Seam 696 point 2; ProfileEdit.md:87: the press's preparation refuses the name -> the edit, its field's line. */
    @Test
    fun aReservedNameOnAGatedPressGoesBackToTheEditsLine() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(
            listOf(UserError(ErrorCode.DISPLAY_NAME_RESERVED, "reserved", listOf("displayName"))),
        )
        val (vm, upload) = gatedSeal()
        vm.seal.onSign()
        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.nameReserved).isTrue()
        assertThat(vm.state.value.fault).isNull()
    }

    /** Seam 696 point 2; ProfileEditSeal.md:51: the write rule keeps the seal's own notice. */
    @Test
    fun theWriteRuleOnAGatedPressShowsTheSealsNotice() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "limit")))
        val (vm, upload) = gatedSeal()
        vm.seal.onSign()
        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.WriteRule)
    }

    // -- Closed while the picture goes up: the row and its Retry (DidntSign.md:33, :77) --

    /** The row's kept change, or null where it keeps nothing a Retry could sign. */
    private suspend fun keptRow(): Pair<DidntSignRow, ProfileChangeKept?> {
        val row = rowsOf().single()
        return row to (row.retry as? DidntSignRetry.Unstaged)?.let { ProfileChangeKept.of(it.content) }
    }

    /** (1) Closed after framing, the upload fails: a row with Retry holding the framed bytes, no asset. */
    @Test
    fun closedAfterFramingAFailedUploadLeavesARowWhoseRetryHoldsTheBytes() = runTest(dispatcher) {
        media.outcome = Outcome.Failed(IOException("offline"))
        val (vm, upload) = gatedSeal()
        vm.seal.onSign()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.seal.onBack()).isFalse()

        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        val (row, kept) = keptRow()
        assertThat(row.state).isEqualTo(DidntSignState.FAILED)
        assertThat(kept?.picture).isEqualTo(processor.processed)
        assertThat(kept?.asset).isNull()
        assertThat(kept?.sent?.avatar).isEqualTo(MediaFieldUpdate.Untouched)
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /** The same, stopped by the rate limit: the limit row, its Retry holding the bytes. */
    @Test
    fun closedAfterFramingARateLimitedUploadLeavesALimitRowWithItsRetry() = runTest(dispatcher) {
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts")))
        val (vm, upload) = gatedSeal()
        vm.seal.onSign()
        dispatcher.scheduler.runCurrent()
        vm.seal.onBack()

        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        val (row, kept) = keptRow()
        assertThat(row.state).isEqualTo(DidntSignState.UPLOAD_LIMITED)
        assertThat(kept?.picture).isEqualTo(processor.processed)
    }

    /**
     * (2) Closed before the picture was framed, the attempt ends unanswered: a row
     * WITHOUT Retry and no kept content a Retry could sign — never the fields alone.
     */
    @Test
    fun closedBeforeFramingLeavesARowWithoutRetryNeverTheFieldsAlone() = runTest(dispatcher) {
        val framing = CompletableDeferred<Unit>()
        processor.gate = framing
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.runCurrent()
        vm.onSubmit()
        dispatcher.scheduler.runCurrent()
        vm.seal.onSign()
        dispatcher.scheduler.runCurrent()
        vm.seal.onBack()

        framing.completeExceptionally(CancellationException("the upload stopped before it was framed"))
        dispatcher.scheduler.advanceUntilIdle()

        val (row, kept) = keptRow()
        assertThat(row.retry).isEqualTo(DidntSignRetry.None)
        assertThat(kept).isNull()
        assertThat(media.calls).isEqualTo(0)
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /**
     * (3) The picture is framed AFTER the press, then the edit is cleared (the seal's
     * Close pops the entry), then the upload fails: the held press goes on, so its
     * row keeps the bytes it was pressed with, the fields and the picture, with
     * Retry (DidntSign.md:33, :77). Mutation: `onCleared` forgetting the framed
     * bytes while a press is held turns this red.
     */
    @Test
    fun framedAfterThePressThenClearedAFailedUploadStillLeavesARowWhoseRetryHoldsTheBytes() = runTest(dispatcher) {
        val framing = CompletableDeferred<Unit>()
        processor.gate = framing
        val upload = CompletableDeferred<Unit>()
        media.gate = upload
        media.outcome = Outcome.Failed(IOException("offline"))
        val store = ViewModelStore()
        val vm = storedViewModel(store)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.runCurrent()
        vm.onSubmit()
        dispatcher.scheduler.runCurrent()
        vm.seal.onSign()
        dispatcher.scheduler.runCurrent()

        // The encode answers after the press; the upload is still held.
        framing.complete(Unit)
        dispatcher.scheduler.runCurrent()
        // The seal's Close pops the entry: the view model is cleared while the press is held.
        store.clear()
        dispatcher.scheduler.runCurrent()

        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        val (row, kept) = keptRow()
        assertThat(row.state).isEqualTo(DidntSignState.FAILED)
        assertThat(row.retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        assertThat(kept?.picture).isEqualTo(processor.processed)
        assertThat(kept?.sent?.bio).isEqualTo("Hello")
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    // -- The gate as drawn (`profileEditSeal.gate`, keyed by the board's chip value) --

    private fun renderSeal(avatar: ProfileImageState) {
        compose.setContent {
            ProfileEditSealStage(
                state = ProfileEditUiState(
                    loading = false,
                    displayName = "Sol",
                    stage = ProfileEditStage.Seal,
                    gated = true,
                    avatar = avatar,
                ),
                actions = ProfileSealActions(onSign = {}, onBack = {}, onLeave = {}, onNotNow = {}),
            )
        }
    }

    @Test
    fun profileEditSealMd23TheRunningGateWaitsForThePicture() {
        renderSeal(ProfileImageState.Picked("content://pick/1"))
        compose.onNodeWithTag("profileEditSeal.gate:uploading").assertExists()
    }

    @Test
    fun profileEditSealMd97TheRateLimitReadsTheShortGateLine() {
        renderSeal(ProfileImageState.Failed("content://pick/1", PictureUploadFault.Limited, CropSpec(1f)))
        compose.onNodeWithTag("profileEditSeal.gate:upload-failed")
            .assertTextEquals("Limit reached for now. Signing waits for it. Retry")
        compose.onNodeWithTag("profileEditSeal.foot.sign").assertIsNotEnabled()
    }
}
