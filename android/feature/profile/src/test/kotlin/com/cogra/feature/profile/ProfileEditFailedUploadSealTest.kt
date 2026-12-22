package com.cogra.feature.profile

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaAssetView
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.media.CropWindow
import com.cogra.domain.testing.fakeUpload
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
 * SAVE OVER A PICTURE THAT ALREADY FAILED (ProfileEdit.md:35, ProfileEditSeal.md:29;
 * jakob 2026-12-22): the seal opens and its gate reads the failure at once, as for
 * a failure met while the seal waits. The other changes are never signed without
 * the picture: `Retry` at the gate, or Back to the edit and its Undo.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class ProfileEditFailedUploadSealTest : ProfileEditHarness() {

    @get:Rule
    val compose = createComposeRule()

    private val offline = Outcome.Failed(IOException("offline"))
    private val refused = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "no")))
    private val limited = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts")))

    /** The edit whose new picture's upload has already ended with [answer], after [before]. */
    private fun editOver(
        answer: Outcome<MediaAssetView>,
        before: ProfileEditViewModel.() -> Unit = {},
    ): ProfileEditViewModel {
        media.outcome = answer
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.before()
        vm.onAvatarFramed(PICK, FRAMING)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.avatar).isInstanceOf(ProfileImageState.Failed::class.java)
        return vm
    }

    private fun ProfileEditViewModel.pressSave() {
        onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
    }

    /** `Sign the change` pressed at the gate: nothing is prepared, signed or on its way. */
    private fun assertThePressSignsNothing(vm: ProfileEditViewModel) {
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.signing).isFalse()
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(sealer.staged).isEmpty()
        assertThat(writes.submits).isEmpty()
    }

    @Test
    fun profileEditMd35SaveOverAFailedPictureAloneOpensTheSealOnItsFailedGate() = runTest(dispatcher) {
        val vm = editOver(offline)
        assertThat(vm.state.value.canSubmit).isTrue()

        vm.pressSave()

        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Failed)
        assertThat(vm.state.value.changeSummary).isEqualTo("A new picture")
        assertThePressSignsNothing(vm)
    }

    @Test
    fun profileEditMd35TheOtherChangesAreNeverSignedWithoutTheFailedPicture() = runTest(dispatcher) {
        val vm = editOver(offline) { onBioChange("Hello") }

        vm.pressSave()

        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Failed)
        assertThat(vm.state.value.changeSummary).isEqualTo("A new picture and bio")
        assertThePressSignsNothing(vm)
    }

    @Test
    fun profileEditSealMd97ARateLimitedPictureOpensTheSealOnTheLimitGate() = runTest(dispatcher) {
        val vm = editOver(limited) { onBioChange("Hello") }
        vm.pressSave()
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Failed)
        assertThat(vm.state.value.sealGateLimited).isTrue()
        assertThePressSignsNothing(vm)
    }

    /** A refused gate has no Retry: Back returns the edit, whose Undo leaves the bio to sign alone. */
    @Test
    fun profileEditSealMd27OverARefusedPictureBackThenUndoIsTheWayOut() = runTest(dispatcher) {
        val vm = editOver(refused) { onBioChange("Hello") }
        vm.pressSave()
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Refused)
        assertThePressSignsNothing(vm)
        vm.onAvatarUploadRetried()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.calls).isEqualTo(1)

        assertThat(vm.seal.onBack()).isTrue()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.avatar).isInstanceOf(ProfileImageState.Failed::class.java)
        assertThat(vm.state.value.bio).isEqualTo("Hello")

        vm.onAvatarUndone()
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(profiles.lastUpdate?.second).isEqualTo("Hello")
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Untouched)
    }

    /** Bytes that are no picture never leave the device; the gate reads them as refused all the same. */
    @Test
    fun anUnreadablePictureOpensTheSealOnItsRefusedGate() = runTest(dispatcher) {
        processor.processed = null
        val vm = editOver(offline)
        vm.pressSave()
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Refused)
        assertThePressSignsNothing(vm)
        assertThat(media.calls).isEqualTo(0)
    }

    /** A removal staged before the failed pick: neither is signed at the gate, and Undo brings the removal back. */
    @Test
    fun aRemovalStagedBeforeTheFailedPickIsNeitherSignedNorLost() = runTest(dispatcher) {
        val vm = editOver(offline) { onAvatarCleared() }
        vm.pressSave()
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Failed)
        assertThat(vm.state.value.changeSummary).isEqualTo("A new picture")
        assertThePressSignsNothing(vm)

        vm.seal.onBack()
        vm.onAvatarUndone()
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Clear)
    }

    /** ProfileEditSeal.md:31: Retry sends the same framing again, the press waits for it, and one change signs all. */
    @Test
    fun profileEditSealMd31RetryAtTheGateSendsThePictureAgainAndSignsItWithTheRest() = runTest(dispatcher) {
        val vm = editOver(offline) { onBioChange("Hello") }
        val framed = processor.lastCrop
        vm.pressSave()

        val upload = CompletableDeferred<Unit>()
        media.gate = upload
        media.outcome = Outcome.Success(fakeUpload("m2"))
        vm.onAvatarUploadRetried()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.calls).isEqualTo(2)
        assertThat(processor.lastCrop).isEqualTo(framed)
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Uploading)

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.signing).isTrue()
        assertThat(profiles.prepareCalls).isEqualTo(0)

        upload.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m2"))
        assertThat(profiles.lastUpdate?.second).isEqualTo("Hello")
        assertThat(writes.submits).hasSize(1)
    }

    @Test
    fun aRetryAtTheGateThatFailsAgainReadsTheFailureAgain() = runTest(dispatcher) {
        val vm = editOver(offline) { onBioChange("Hello") }
        vm.pressSave()
        vm.onAvatarUploadRetried()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.calls).isEqualTo(2)
        assertThat(vm.state.value.sealGate).isEqualTo(SealGate.Failed)
        assertThePressSignsNothing(vm)
    }

    /** ProfileEdit.md:119: a Retry at the gate is an upload like any other, aborted once nothing waits on it. */
    @Test
    fun undoAfterARetryAtTheGateAbortsTheRetriedUpload() = runTest(dispatcher) {
        val vm = editOver(offline)
        vm.pressSave()
        media.gate = CompletableDeferred()
        vm.onAvatarUploadRetried()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onBack()
        assertThat(media.aborted).isEqualTo(0)

        vm.onAvatarUndone()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.aborted).isEqualTo(1)
        assertThat(vm.state.value.anythingStaged).isFalse()
    }

    // -- As drawn: the edit's Save, and the seal Save opened (ProfileEditSeal.jsx `upload-failed`, `upload-refused`) --

    private fun renderSeal(vm: ProfileEditViewModel) {
        val state = vm.state.value
        compose.setContent {
            ProfileEditSealStage(
                state = state,
                actions = ProfileSealActions(onSign = {}, onBack = {}, onLeave = {}, onNotNow = {}),
            )
        }
    }

    @Test
    fun profileEditMd31SaveAnswersOverAFailedPictureWithNothingElseStaged() {
        val vm = editOver(offline)
        val state = vm.state.value
        compose.setContent {
            ProfileEditScreen(
                state = state,
                actions = ProfileEditFormActions(
                    onDisplayNameChange = {},
                    onBioChange = {},
                    onWebsiteChange = {},
                    onPickAvatar = {},
                    onClearAvatar = {},
                    onSubmit = {},
                    onRetry = {},
                    onBack = {},
                ),
            )
        }
        compose.onNodeWithTag("profileEdit.acts.line").assertDoesNotExist()
        compose.onNodeWithTag("profileEdit.save").performScrollTo().assertIsEnabled()
    }

    @Test
    fun profileEditSealMd29TheFailedGateStandsAtOnceWithRetryAndTheCommitDisabled() {
        val vm = editOver(offline) { onBioChange("Hello") }
        vm.pressSave()
        renderSeal(vm)
        compose.onNodeWithTag("profileEditSeal.gate:upload-failed")
            .assertTextEquals("One picture didn't upload. Signing waits for it. Retry")
        compose.onNodeWithText("A new picture and bio").assertExists()
        compose.onNodeWithTag("profileEditSeal.foot.sign").assertIsNotEnabled()
        compose.onNodeWithTag("profileEditSeal.foot.back").assertIsEnabled()
    }

    @Test
    fun profileEditSealMd29TheRefusedGateStandsAtOnceAloneAndTheCommitDisabled() {
        val vm = editOver(refused) { onBioChange("Hello") }
        vm.pressSave()
        renderSeal(vm)
        compose.onNodeWithTag("profileEditSeal.gate:upload-refused").assertTextEquals("One picture didn't upload.")
        compose.onNodeWithTag("profileEditSeal.foot.sign").assertIsNotEnabled()
        compose.onNodeWithTag("profileEditSeal.foot.back").assertIsEnabled()
    }

    private companion object {
        const val PICK = "content://pick/1"
        val FRAMING = CropWindow(0.1f, 0.1f, 0.9f, 0.9f)
    }
}
