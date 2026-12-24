package com.cogra.feature.profile.avatar

import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.Setting
import com.cogra.domain.profile.SignedPicture
import com.cogra.domain.profile.SignedProfileFields
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.signing.known
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.faithfulProfileUpdate
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testProfile
import com.cogra.feature.profile.ProfileChangeLine
import com.cogra.feature.profile.ProfileSealFault
import com.cogra.feature.profile.SealGate
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

/**
 * The profile-picture flow, end to end on the JVM.
 *
 * The rule worth pinning hardest is the signing's own reason for reading the
 * profile: `prepareProfileUpdate` is complete-state, so an avatar-only change
 * that forgot the bio would silently clear it. The seal's states follow
 * AvatarSeal.md line by line.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class AvatarFlowViewModelTest : AvatarFlowHarness() {

    // -- The badge's crop holds while the last change settles (AvatarCrop.md:27-33) --

    @Test
    fun theBadgesCropHoldsWhileTheLastChangeSettlesAndNextOpensNoSeal() = runTest(dispatcher) {
        profiles.standings += Outcome.Success(false)
        val vm = viewModel()
        vm.onPicked("content://pick/1")
        vm.watchSettling()
        dispatcher.scheduler.runCurrent()

        assertThat(vm.state.value.settling).isTrue()
        vm.onNext()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Crop)
        assertThat(media.calls).isEqualTo(0)
    }

    @Test
    fun theHoldLiftsOnceTheChangeLandsAndNextAnswers() = runTest(dispatcher) {
        profiles.standings += Outcome.Success(false)
        // A read with no answer says nothing: the hold stands and asks again.
        profiles.standings += Outcome.Failed(IOException("offline"))
        profiles.standings += Outcome.Success(true)
        val vm = viewModel()
        vm.onPicked("content://pick/1")
        vm.watchSettling()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.settling).isTrue()

        dispatcher.scheduler.advanceTimeBy(SETTLING_POLL_MS + 1)
        assertThat(vm.state.value.settling).isTrue()
        dispatcher.scheduler.advanceTimeBy(SETTLING_POLL_MS + 1)
        assertThat(vm.state.value.settling).isFalse()
        assertThat(profiles.standingReads).isEqualTo(3)

        vm.onNext()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Seal)
    }

    @Test
    fun aLandedProfileNeverHoldsAndIsReadOnce() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onPicked("content://pick/1")
        vm.watchSettling()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.settling).isFalse()
        assertThat(profiles.standingReads).isEqualTo(1)
    }

    // -- The stages --

    @Test
    fun pickingResetsTheFlowToAFreshCropStage() = runTest(dispatcher) {
        val vm = startedAtSeal()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Seal)

        vm.onPicked("content://pick/2")

        val s = vm.state.value
        assertThat(s.step).isEqualTo(AvatarStep.Crop)
        assertThat(s.uri).isEqualTo("content://pick/2")
        assertThat(s.upload).isEqualTo(AvatarUpload.Idle)
    }

    @Test
    fun theSamePickHandedInAgainKeepsTheSealWhereItStood() = runTest(dispatcher) {
        // Back from the report a seal opened, the route re-enters composition
        // and hands in the pick it already holds: the seal must still stand.
        val vm = startedAtSeal()

        vm.onPicked("content://pick/1")

        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Seal)
    }

    @Test
    fun backStepsOnceAndThenReportsUnhandledSoTheRouteLeaves() = runTest(dispatcher) {
        val vm = startedAtSeal()

        assertThat(vm.onBack()).isTrue()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Crop)
        // Nothing earlier than the crop: the route takes it from here.
        assertThat(vm.onBack()).isFalse()
    }

    @Test
    fun theFramingSurvivesSteppingOnAndBack() = runTest(dispatcher) {
        val window = CropWindow(0.1f, 0.1f, 0.9f, 0.9f)
        val vm = startedAtSeal(CropSpec(targetRatio = 1f, window = window))

        vm.onBack()

        assertThat(vm.state.value.crop?.window).isEqualTo(window)
    }

    @Test
    fun nextWithNothingPickedDoesNothing() = runTest(dispatcher) {
        val vm = viewModel()

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Crop)
        assertThat(media.calls).isEqualTo(0)
    }

    // -- The upload and its gate (AvatarSeal.md:13-23) --

    @Test
    fun leavingTheCropStageUploadsTheFramedPicture() = runTest(dispatcher) {
        val window = CropWindow(0.2f, 0.2f, 0.8f, 0.8f)
        val vm = startedAtSeal(CropSpec(targetRatio = 1f, window = window))

        assertThat(media.calls).isEqualTo(1)
        assertThat(processor.lastCrop?.window).isEqualTo(window)
        val m1 = fakeUpload("m1")
        assertThat(vm.state.value.upload).isEqualTo(AvatarUpload.Done("m1", m1.known(), m1.url))
        assertThat(vm.state.value.gate).isNull()
        assertThat(vm.state.value.canSign).isTrue()
    }

    /** The circle is a mask on a square, so an untouched crop is still 1:1. */
    @Test
    fun anUntouchedCropUploadsTheSquare() = runTest(dispatcher) {
        startedAtSeal()

        assertThat(processor.lastCrop?.targetRatio).isEqualTo(1f)
        assertThat(processor.lastCrop?.window).isNull()
    }

    @Test
    fun theSealOpensOnTheRunningGateWithTheCommitEnabled() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        val vm = startedAtSeal()

        assertThat(vm.state.value.upload).isEqualTo(AvatarUpload.Running)
        assertThat(vm.state.value.gate).isEqualTo(SealGate.Uploading)
        assertThat(vm.state.value.canSign).isTrue()
    }

    /** Bytes that are no picture can never be taken: the refused reading, no Retry. */
    @Test
    fun bytesThatDoNotDecodeAreRefusedAndNeverReachTheWire() = runTest(dispatcher) {
        processor.processed = null
        val vm = startedAtSeal()

        assertThat(media.calls).isEqualTo(0)
        assertThat(vm.state.value.gate).isEqualTo(SealGate.Refused)
        assertThat(vm.state.value.canSign).isFalse()
    }

    /**
     * A picture is never refused for its size (AvatarCrop's refusals are
     * `gif` and `unreadable` alone, jakob 2026-12-11): even an encode past
     * ten megabytes goes up and only the server answers.
     */
    @Test
    fun aPictureIsNeverRefusedForItsSize() = runTest(dispatcher) {
        processor.processed = ProcessedPicture(ByteArray(10 * 1024 * 1024 + 1), 1080, 1080)
        val vm = startedAtSeal()

        assertThat(media.calls).isEqualTo(1)
        assertThat(vm.state.value.upload).isInstanceOf(AvatarUpload.Done::class.java)
        assertThat(vm.state.value.gate).isNotEqualTo(SealGate.Refused)
    }

    /** The server refused the picture: the refused reading (:17), its words kept in the state only. */
    @Test
    fun aRefusedUploadIsTheRefusedReading() = runTest(dispatcher) {
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "too large")))
        val vm = startedAtSeal()

        assertThat(vm.state.value.upload).isEqualTo(AvatarUpload.Refused("too large"))
        assertThat(vm.state.value.gate).isEqualTo(SealGate.Refused)
        assertThat(vm.state.value.canSign).isFalse()
    }

    /**
     * ProfileEditSeal.md:91, Profile.md:133: a press refused because one change is
     * in flight goes back to the crop's own hold, never the bug notice
     * (AvatarCrop.md:27-33).
     */
    @Test
    fun aPressRefusedInFlightGoesBackToTheCropsHold() = runTest(dispatcher) {
        profiles.prepareOutcome =
            Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "one update in flight", listOf("input"))))
        val vm = startedAtSeal()

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Crop)
        assertThat(vm.state.value.settling).isTrue()
        assertThat(vm.state.value.fault).isNull()
    }

    /**
     * AvatarSeal.md:85: RATE_LIMITED past the bounded re-sends is the failed
     * reading marked limited, read off the code, never its words: Retry stays.
     */
    @Test
    fun aRateLimitedUploadIsTheFailedReadingMarkedLimited() = runTest(dispatcher) {
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts")))
        val vm = startedAtSeal()

        assertThat((vm.state.value.upload as AvatarUpload.Failed).limited).isTrue()
        assertThat(vm.state.value.gate).isEqualTo(SealGate.Failed)
        assertThat(vm.state.value.gateLimited).isTrue()
        assertThat(vm.state.value.canSign).isFalse()
    }

    /** No answer from the upload: the failed reading with Retry; Retry re-gates and signs nothing (:15, :23). */
    @Test
    fun aFailedUploadIsRetriedOnItsOwnAndSignsNothing() = runTest(dispatcher) {
        media.outcome = Outcome.Failed(IOException("down"))
        val vm = startedAtSeal()
        assertThat(vm.state.value.gate).isEqualTo(SealGate.Failed)
        assertThat(vm.state.value.canSign).isFalse()

        media.gate = CompletableDeferred()
        media.outcome = Outcome.Success(fakeUpload("m2"))
        vm.seal.onRetryUpload()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.gate).isEqualTo(SealGate.Uploading)
        assertThat(vm.state.value.canSign).isTrue()

        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        val m2 = fakeUpload("m2")
        assertThat(vm.state.value.upload).isEqualTo(AvatarUpload.Done("m2", m2.known(), m2.url))
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /** The seal opens on the upload already running, not on a copy taken before it started. */
    @Test
    fun theSealOpensOnTheUploadInFlight() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onPicked("content://pick/1")

        vm.onNext()

        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Seal)
        assertThat(vm.state.value.upload).isEqualTo(AvatarUpload.Running)
    }

    /** A new framing after the upload finished sends the picture now framed. */
    @Test
    fun aNewFramingAfterTheUploadSendsTheNewPicture() = runTest(dispatcher) {
        val vm = startedAtSeal(CropSpec(targetRatio = 1f, window = CropWindow(0.1f, 0.1f, 0.9f, 0.9f)))
        assertThat(media.calls).isEqualTo(1)

        vm.onBack()
        val reframed = CropSpec(targetRatio = 1f, window = CropWindow(0.3f, 0.3f, 0.7f, 0.7f))
        vm.onCropCommitted(reframed)
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.calls).isEqualTo(2)
        assertThat(processor.lastCrop).isEqualTo(reframed)
    }

    /** The upload lands between the new framing and Next: it is the old picture's, never signed for the new. */
    @Test
    fun aNewFramingWhileTheUploadRunsSendsTheNewPictureEvenIfTheOldOneLandsFirst() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        val vm = startedAtSeal(CropSpec(targetRatio = 1f, window = CropWindow(0.1f, 0.1f, 0.9f, 0.9f)))
        vm.onBack()
        val reframed = CropSpec(targetRatio = 1f, window = CropWindow(0.3f, 0.3f, 0.7f, 0.7f))
        vm.onCropCommitted(reframed)
        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        media.outcome = Outcome.Success(fakeUpload("m2"))
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(processor.lastCrop).isEqualTo(reframed)
        assertThat(vm.state.value.mediaId).isEqualTo("m2")
    }

    @Test
    fun anAlreadyLandedPictureIsNotUploadedTwice() = runTest(dispatcher) {
        val vm = startedAtSeal()
        assertThat(media.calls).isEqualTo(1)

        vm.seal.onRetryUpload()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.calls).isEqualTo(1)
    }

    // -- The seal's commit --

    /** The reason the profile is read at all. */
    @Test
    fun theSignedUpdateResendsEveryFieldBesideTheNewPicture() = runTest(dispatcher) {
        val vm = startedAtSeal()

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(profiles.lastUpdate).isEqualTo(Triple("Jakob", "Old bio", "https://example.test"))
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m1"))
        assertThat(vm.state.value.saved).isTrue()
        assertThat(vm.state.value.signing).isFalse()
    }

    /**
     * A profile with no bio or website re-states them as cleared, which the
     * server stages as the empty string; the device must sign that rather
     * than refuse its own gesture.
     */
    @Test
    fun aProfileWithoutBioOrWebsiteStillSigns() = runTest(dispatcher) {
        profiles.mine = Outcome.Success(testProfile(id = TEST_PROFILE_ID, handle = "jakob", displayName = "Jakob"))
        val vm = startedAtSeal()

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(profiles.lastUpdate).isEqualTo(Triple("Jakob", null, null))
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.saved).isTrue()
    }

    /**
     * Without the profile as it stands there is nothing safe to send: a bare
     * picture would clear the bio the author never touched. No answer is the
     * fault line (:39).
     */
    @Test
    fun aProfileThatCouldNotBeReadStopsTheSignRatherThanClearingFields() = runTest(dispatcher) {
        profiles.mine = Outcome.Failed(IOException("down"))
        val vm = startedAtSeal()

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)
        assertThat(vm.state.value.saved).isFalse()
    }

    @Test
    fun aRefusedUploadTakesNoPress() = runTest(dispatcher) {
        processor.processed = null
        val vm = startedAtSeal()

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(vm.state.value.signing).isFalse()
    }

    /** A press while the upload runs is taken and signs once the picture is up (:13). */
    @Test
    fun aPressWhileTheUploadRunsWaitsForItThenSigns() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        val vm = startedAtSeal()

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.signing).isTrue()
        assertThat(profiles.prepareCalls).isEqualTo(0)

        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(vm.state.value.saved).isTrue()
    }

    /** The upload fails under a held press: the press drops and nothing is signed (:21). */
    @Test
    fun anUploadFailingUnderAHeldPressDropsThePress() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        media.outcome = Outcome.Failed(IOException("down"))
        val vm = startedAtSeal()

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        val s = vm.state.value
        assertThat(s.signing).isFalse()
        assertThat(s.saved).isFalse()
        assertThat(s.fault).isNull()
        assertThat(s.gate).isEqualTo(SealGate.Failed)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(sealer.staged).isEmpty()
    }

    @Test
    fun theCommitRefusesASecondPressUntilItAnswers() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        val vm = startedAtSeal()
        vm.seal.onSign()
        vm.seal.onSign()
        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun theWriteRuleIsItsNoticeAndNotNowRestsTheSeal() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule")))
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.WriteRule)

        vm.seal.onNotNow()
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Seal)
    }

    /** A refusal naming a part of the change is a bug (:53); its Not now returns the crop with the picture as it was (:55). */
    @Test
    fun aRefusedChangeIsTheBugAndNotNowReturnsTheCrop() = runTest(dispatcher) {
        profiles.prepareOutcome =
            Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "handle is moderated", field = listOf("avatar"))))
        val window = CropWindow(0.2f, 0.2f, 0.8f, 0.8f)
        val vm = startedAtSeal(CropSpec(targetRatio = 1f, window = window))
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Bug)
        assertThat(vm.state.value.saved).isFalse()

        vm.seal.onNotNow()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Crop)
        assertThat(vm.state.value.crop?.window).isEqualTo(window)
    }

    @Test
    fun aFailedPrepareIsTheFaultLine() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Failed(IOException("down"))
        val vm = startedAtSeal()

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)
        assertThat(laid()).isNull()
    }

    /**
     * AvatarSeal.md:93 — the staged change expires before its signing is taken, the seal
     * open: the seal closes (the one-shot `expired`), the feed's card stands, NEVER the
     * bug notice and NEVER a row. Mutation: Expired read as Bug again.
     */
    @Test
    fun anExpiryOnTheOpenSealClosesItAndRaisesTheCardNeverTheBugNotice() = runTest(dispatcher) {
        submitOutcome = Outcome.Refused(listOf(UserError(ErrorCode.STAGED_WRITE_EXPIRED, "gone")))
        val vm = startedAtSeal()

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.expired).isTrue()
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.saved).isFalse()
        assertThat(didntSignStore.entries(TEST_PROFILE_ID)).isEmpty()
        assertThat(didntSignStore.cardsOf(TEST_PROFILE_ID).map { it.kind })
            .containsExactly(DidntSignKind.PROFILE_CHANGE)

        vm.onExpiredConsumed()
        assertThat(vm.state.value.expired).isFalse()
    }

    /**
     * AvatarSeal.md:95 — the seal closed while it signed, then the change expired: the
     * line under the head goes, the head stands as it was (nothing laid), the card stands,
     * NEVER a row. Pins the closed-seal path in `ProfileChanges` as it stands; nothing changed.
     */
    @Test
    fun anExpiryAfterCloseClearsTheLineKeepsTheHeadAndRaisesTheCardNeverARow() = runTest(dispatcher) {
        submitOutcome = Outcome.Refused(listOf(UserError(ErrorCode.STAGED_WRITE_EXPIRED, "gone")))
        closedWhileUploading()
        assertThat(line()).isEqualTo(ProfileChangeLine.Signing)

        answerTheUpload()

        assertThat(line()).isNull()
        assertThat(laid()).isNull()
        assertThat(didntSignStore.entries(TEST_PROFILE_ID)).isEmpty()
        assertThat(didntSignStore.cardsOf(TEST_PROFILE_ID).map { it.kind })
            .containsExactly(DidntSignKind.PROFILE_CHANGE)
    }

    @Test
    fun theSavedFlagIsAOneShot() = runTest(dispatcher) {
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.saved).isTrue()

        vm.onSavedConsumed()

        assertThat(vm.state.value.saved).isFalse()
    }

    // -- A TAKEN PICTURE IS LAID OVER THE PROFILE'S HEAD (AvatarSeal.md:37) --

    @Test
    fun aTakenPictureLaysThePictureAlone() = runTest(dispatcher) {
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.saved).isTrue()
        // The fields re-stated beside it are not the change's.
        assertThat(laid()).isEqualTo(SignedProfileFields(avatar = Setting(SignedPicture("m1", "https://media/m1"))))
    }

    @Test
    fun aPictureThatDidNotSignLaysNothing() = runTest(dispatcher) {
        // The device refuses a payload that is not what the flow re-stated.
        profiles.prepareOutcome = Outcome.Success(
            sealer.stageFaithful(
                faithfulProfileUpdate(
                    TEST_PROFILE_ID,
                    SentProfile("Mallory", "Old bio", "https://example.test", MediaFieldUpdate.Set("m1")),
                ),
            ),
        )
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.NotThrough)
        assertThat(signedProfile.laid.value).isNull()
    }
}
