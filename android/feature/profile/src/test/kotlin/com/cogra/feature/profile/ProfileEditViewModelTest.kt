package com.cogra.feature.profile

import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.viewModelScope
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.media.PICTURE_MAX_BYTES
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.Setting
import com.cogra.domain.profile.SignedPicture
import com.cogra.domain.profile.SignedProfileFields
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.faithfulProfileUpdate
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileEditViewModelTest : ProfileEditHarness() {

    @Test
    fun theFormPrefillsFromTheCurrentVersion() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        val s = vm.state.value
        assertThat(s.displayName).isEqualTo("Jakob")
        assertThat(s.bio).isEqualTo("Old bio")
        assertThat(s.websiteUrl).isEmpty()
    }

    @Test
    fun aBlankDisplayNameRefusesLocally() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onDisplayNameChange("  ")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.emptyName).isTrue()
        assertThat(profiles.lastUpdate).isNull()
    }

    @Test
    fun aBlankedBioClearsAndTheSaveSigns() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("")
        vm.onWebsiteChange("https://ada.example")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        // The form holds the full field set: a blanked bio rides null
        // (the wire's explicit clear); the saved one-shot fires.
        assertThat(profiles.lastUpdate).isEqualTo(Triple("Jakob", null, "https://ada.example"))
        assertThat(vm.state.value.saved).isTrue()
        assertThat(sealer.staged.values.single().state.name).isEqualTo("RELAYING")
    }

    /**
     * jakob's hand test: adding a bio to a profile with no website. The
     * website rides as the clear, which the server stages as the empty
     * string, and the device signs it rather than refusing its own gesture.
     */
    @Test
    fun addingABioBesideAnEmptyWebsiteSigns() = runTest(dispatcher) {
        profiles.mine = Outcome.Success(testProfile(id = TEST_PROFILE_ID, handle = "jakob", displayName = "Jakob"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.lastUpdate).isEqualTo(Triple("Jakob", "Hello", null))
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.saved).isTrue()
    }

    /**
     * A refusal at Save's preparation the law draws no form shape for opens the
     * seal with its notice in the commit's place, as before Save asked.
     */
    @Test
    fun aRefusedPrepareSurfaces() = runTest(dispatcher) {
        profiles.prepareOutcome =
            Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "no fields")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Bug)
        assertThat(vm.state.value.saved).isFalse()
        assertThat(writes.submits).isEmpty()
    }

    @Test
    fun aTransportFaultOnSubmitSurfaces() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)
        // The form is not swapped for the load's failure screen.
        assertThat(vm.state.value.transportFailed).isFalse()
    }

    // -- The three-valued profile media fields (D13) --
    //
    // The whole point of the type is that "leave it alone" and "clear
    // it" are different requests, and only one of the three states
    // sends anything at all. Each arm is pinned separately, because a
    // bug here silently deletes someone's picture.

    @Test
    fun anUntouchedPictureSendsNothing() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Untouched)
        assertThat(media.calls).isEqualTo(0)
    }

    @Test
    fun aClearedPictureSendsTheExplicitClear() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarCleared()
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Clear)
    }

    @Test
    fun aPickedPictureUploadsAndSendsItsId() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m1"))
        assertThat(media.calls).isEqualTo(1)
    }

    /**
     * The crop's Next brings the picture back to this form (AvatarCrop.md):
     * it uploads framed as the author left it, and the form's one Save
     * signs it with the fields — one prepare, one act, nothing signed
     * before Save.
     */
    @Test
    fun aPictureFramedByTheCropIsSignedWithTheFieldsUnderOneSeal() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        val window = CropWindow(0.1f, 0.2f, 0.7f, 0.8f)

        vm.onAvatarFramed("content://pick/1", window)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(processor.lastCrop).isEqualTo(CropSpec(targetRatio = 1f, window = window))
        assertThat(profiles.prepareCalls).isEqualTo(0)

        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(profiles.lastUpdate).isEqualTo(Triple("Jakob", "Hello", null))
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m1"))
        assertThat(vm.state.value.saved).isTrue()
    }

    @Test
    fun theAvatarCropIsSquare() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(processor.lastCrop?.targetRatio).isEqualTo(1f)
    }

    @Test
    fun aFailedUploadLeavesThePictureUntouchedRatherThanCleared() = runTest(dispatcher) {
        media.outcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        // A failed upload must never read as a clear: the account keeps
        // whatever picture it had.
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Untouched)
        assertThat(vm.state.value.avatar).isInstanceOf(ProfileImageState.Failed::class.java)
    }

    @Test
    fun savingWaitsForAPictureStillOnItsWay() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        // The upload has not run yet: submitting now would name no id.
        vm.onSubmit()
        assertThat(vm.state.value.imagesPending).isTrue()
        assertThat(profiles.lastUpdate).isNull()
    }

    /**
     * HT-19, jakob's ruling: a profile picture takes the same ten-megabyte
     * cap a post's media does. It is the same asset kind through the same
     * `uploadMedia`, so a limit this path did not enforce was a hole — the
     * same file was refused for a post and taken here.
     */
    @Test
    fun anAvatarOverThePictureCapNeverReachesTheWire() = runTest(dispatcher) {
        val overCap = (PICTURE_MAX_BYTES + 1).toInt()
        processor.processed = ProcessedPicture(ByteArray(overCap), 4000, 4000)
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.calls).isEqualTo(0)
        val failed = vm.state.value.avatar as ProfileImageState.Failed
        // The composers' own sentence, word for word.
        assertThat(failed.message).isEqualTo(ProfileEditViewModel.TOO_BIG)
    }

    /**
     * The cap is on the ENCODED bytes, so the camera photo that used to be
     * refused for a post is taken here as it always was.
     */
    @Test
    fun anAvatarThatEncodesUnderTheCapIsTaken() = runTest(dispatcher) {
        processor.processed = ProcessedPicture(ByteArray(320 * 1024), 1080, 1080)
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.calls).isEqualTo(1)
        assertThat(vm.state.value.avatar).isInstanceOf(ProfileImageState.Uploaded::class.java)
    }

    @Test
    fun undecodableBytesNeverReachTheWire() = runTest(dispatcher) {
        processor.processed = null
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.calls).isEqualTo(0)
        assertThat(vm.state.value.avatar).isInstanceOf(ProfileImageState.Failed::class.java)
    }

    // -- A TAKEN CHANGE IS LAID OVER THE PROFILE'S HEAD (ProfileEditSeal.md:45);
    // one still signing or one that did not go through lays nothing
    // (ProfileEditSeal.md:75-79, Profile.md:99) --

    @Test
    fun aTakenEditLaysTheFieldsItSet() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onDisplayNameChange("Noa")
        vm.onBioChange("")
        vm.onWebsiteChange("https://noa.example")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.saved).isTrue()
        // The form states its full field set; the picture it left alone is not laid.
        assertThat(laid()).isEqualTo(
            SignedProfileFields(
                displayName = "Noa",
                bio = Setting(null),
                websiteUrl = Setting("https://noa.example"),
            ),
        )
    }

    @Test
    fun aTakenEditLaysTheNewPicture() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(laid()?.avatar).isEqualTo(Setting(SignedPicture("m1", "https://media/m1")))
    }

    @Test
    fun aTakenEditLaysTheRemovedPicture() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarCleared()
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(laid()?.avatar).isEqualTo(Setting(null))
    }

    @Test
    fun aChangeStillSigningLaysNothing() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.signing).isTrue()
        assertThat(signedProfile.laid.value).isNull()

        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
    }

    @Test
    fun aChangeThatDidNotSignLaysNothing() = runTest(dispatcher) {
        // The device refuses a payload that is not what the form sent.
        profiles.prepareOutcome = Outcome.Success(
            sealer.stageFaithful(
                faithfulProfileUpdate(TEST_PROFILE_ID, SentProfile("Mallory", "Old bio", null)),
            ),
        )
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onDisplayNameChange("Noa")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.NotThrough)
        assertThat(signedProfile.laid.value).isNull()

        // Its Retry asks the same signing again: the device refuses it again, and
        // nothing is prepared a second time.
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.NotThrough)
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(writes.submits).isEmpty()
        assertThat(signedProfile.laid.value).isNull()
    }

    // -- THE SEAL (ProfileEditSeal.md): Save prepares and opens it, only its commit signs --

    @Test
    fun aValidationRefusalKeepsTheForm() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onDisplayNameChange(" ")
        vm.onSubmit()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    @Test
    fun backOnTheSealBeforeThePressReturnsToTheFormAsLeft() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.seal.onBack()).isTrue()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.bio).isEqualTo("Hello")
        // From the form, back leaves.
        assertThat(vm.seal.onBack()).isFalse()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(writes.submits).isEmpty()
    }

    @Test
    fun signRefusesASecondPressUntilItAnswers() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(writes.submits).hasSize(1)
        assertThat(vm.state.value.signing).isTrue()

        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.signing).isFalse()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(sealer.staged).hasSize(1)
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun aChangeTakenWhileTheSealStandsLeavesNoHeadLine() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(line()).isNull()
    }

    @Test
    fun backDuringTheSigningClosesTheSealAndTheChangeGoesOn() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        val landed = mutableListOf<Unit>()
        backgroundScope.launch { changes.landed.collect { landed += it } }
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()

        // The route leaves on false: the seal closes, and nothing is cancelled.
        assertThat(vm.seal.onBack()).isFalse()
        vm.viewModelScope.cancel()
        assertThat(line()).isEqualTo(ProfileChangeLine.Signing)
        assertThat(signedProfile.laid.value).isNull()

        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(sealer.staged).hasSize(1)
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
        assertThat(line()).isNull()
        assertThat(landed).hasSize(1)
    }

    @Test
    fun theXDuringTheSigningClosesTheSealToo() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onLeave()
        vm.viewModelScope.cancel()
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(line()).isNull()
        assertThat(rowsOf().map { it.kind }).containsExactly(DidntSignKind.PROFILE_CHANGE)
    }

    /** Airplane mode at the commit: the fault line, the old head, nothing laid; Retry signs the same preparation. */
    @Test
    fun noAnswerWithTheSealOpenIsTheFaultLineAndKeepsTheOldHead() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        val s = vm.state.value
        assertThat(s.fault).isEqualTo(ProfileSealFault.Offline)
        assertThat(s.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(s.signing).isFalse()
        assertThat(signedProfile.laid.value).isNull()
        assertThat(line()).isNull()

        // Retry is the same signing asked again: the batch Save prepared, no second preparation.
        writes.submitOutcome = null
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(writes.submits).containsExactly("w1", "w1").inOrder()
    }

    /**
     * Airplane mode after Close (ProfileEditSeal.md:81; Profile.md:127): the
     * line under the head goes, the old head stands, nothing is laid, and the
     * change is a `Profile change` row whose Retry asks the batch Save staged.
     */
    @Test
    fun aClosedChangeThatDidNotSignIsAProfileChangeRowAndNoLineStandsUnderTheHead() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onBack()
        vm.viewModelScope.cancel()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(line()).isNull()
        assertThat(signedProfile.laid.value).isNull()
        val row = rowsOf().single()
        assertThat(row.kind).isEqualTo(DidntSignKind.PROFILE_CHANGE)
        assertThat(row.state).isEqualTo(DidntSignState.FAILED)
        // The reader's own name and circle, read when the edit opened (DidntSign.md:7).
        assertThat(row.name).isEqualTo("Jakob")
        assertThat(row.mark).isEqualTo(DidntSignMark.Person("jakob", null))
        val staged = row.retry as DidntSignRetry.Staged
        assertThat(staged.writeIds).containsExactly("w1")
        assertThat(keptOf(row)?.sent?.bio).isEqualTo("Hello")
    }

    /** The write rule at the commit, after a Save that passed, stays the seal's notice (ProfileEditSeal.md:49). */
    @Test
    fun theWriteRuleAtTheCommitIsItsNoticeAndNotNowRestsTheSeal() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.WriteRule)
        assertThat(vm.state.value.writeRuleRefused).isFalse()
        vm.seal.onNotNow()
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(signedProfile.laid.value).isNull()
    }

    @Test
    fun theBugsNotNowReturnsTheEditAsLeft() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "no fields")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Bug)
        vm.seal.onNotNow()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.bio).isEqualTo("Hello")
    }

    // -- The Profile row's words (ProfileEditSeal.md:5-9) --

    @Test
    fun theRowNamesTheChangedPartsInTheEditsOrder() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onWebsiteChange("https://ada.example")
        vm.onBioChange("New bio")
        assertThat(vm.state.value.changeSummary).isEqualTo("A new picture, bio and website")
        vm.onDisplayNameChange("Noa")
        assertThat(vm.state.value.changeSummary).isEqualTo("A new picture, display name, bio and website")
    }

    @Test
    fun aRemovedPictureReadsAloneOrAfterTheOthers() {
        assertThat(profileChangeSummary(emptyList(), removed = true)).isEqualTo("The picture removed")
        assertThat(profileChangeSummary(listOf("bio"), removed = true)).isEqualTo("A new bio, the picture removed")
        assertThat(profileChangeSummary(listOf("display name", "website"), removed = false))
            .isEqualTo("A new display name and website")
    }

    // -- A SEAL TORN DOWN WITHOUT Back OR THE X (a sign-out clears the stack) --

    @Test
    fun aSealClearedWhileItSignsHandsTheAnswerToTheHead() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val store = ViewModelStore()
        val vm = storedViewModel(store)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()

        store.clear()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        // Never lost silently (ProfileEditSeal.md:77, :81): it is a row on Didn't sign.
        assertThat(line()).isNull()
        assertThat(rowsOf().map { it.state }).containsExactly(DidntSignState.FAILED)
    }

    @Test
    fun aSealClearedAtRestClosesNothing() = runTest(dispatcher) {
        val store = ViewModelStore()
        val vm = storedViewModel(store)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        store.clear()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(line()).isNull()
        assertThat(writes.submits).isEmpty()
    }
}
