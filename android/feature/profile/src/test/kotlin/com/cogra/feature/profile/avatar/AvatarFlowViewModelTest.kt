package com.cogra.feature.profile.avatar

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import com.cogra.crypto.ActorKey
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaAssetView
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ProfileView
import com.cogra.domain.StagedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.Setting
import com.cogra.domain.profile.SignedPicture
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.profile.SignedProfileFields
import com.cogra.domain.profile.over
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.known
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingProfileRepository
import com.cogra.domain.testing.ThrowingWriteRepository
import com.cogra.domain.testing.faithfulProfileUpdate
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testProfile
import com.cogra.feature.profile.ProfileChangeLine
import com.cogra.feature.profile.ProfileChanges
import com.cogra.feature.profile.ProfileSealFault
import com.cogra.feature.profile.SealGate
import com.cogra.feature.profile.keptOf
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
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
class AvatarFlowViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)

    /** The sealer, its submit answered by [submitOutcome] when one is scripted. */
    private var submitOutcome: Outcome<StagedWriteView>? = null
    private val writes = object : WriteRepository by sealer {
        override suspend fun submitProposal(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView> =
            submitOutcome ?: sealer.submitProposal(stagedWriteId, signatureBase64)
    }

    private class ScriptedProfiles(private val sealer: SealingWriteRepository) :
        ThrowingProfileRepository() {
        var mine: Outcome<ProfileView?> = Outcome.Success(
            testProfile(
                id = TEST_PROFILE_ID,
                handle = "jakob",
                displayName = "Jakob",
                bio = "Old bio",
                websiteUrl = "https://example.test",
            ),
        )
        var prepareOutcome: Outcome<List<PreparedWriteView>>? = null
        var lastUpdate: Triple<String, String?, String?>? = null
        var lastAvatar: MediaFieldUpdate? = null
        var prepareCalls = 0

        override suspend fun myProfile(): Outcome<ProfileView?> = mine

        /** Where the last change stands, one answer per read; empty means landed. */
        val standings = ArrayDeque<Outcome<Boolean?>>()
        var standingReads = 0

        override suspend fun myProfileLanded(): Outcome<Boolean?> {
            standingReads += 1
            return standings.removeFirstOrNull() ?: Outcome.Success(true)
        }

        override suspend fun prepareProfileUpdate(
            displayName: String,
            bio: String?,
            websiteUrl: String?,
            avatar: MediaFieldUpdate,
        ): Outcome<List<PreparedWriteView>> {
            prepareCalls += 1
            lastUpdate = Triple(displayName, bio, websiteUrl)
            lastAvatar = avatar
            return prepareOutcome ?: Outcome.Success(
                sealer.stageFaithful(
                    faithfulProfileUpdate(TEST_PROFILE_ID, SentProfile(displayName, bio, websiteUrl, avatar)),
                ),
            )
        }
    }

    private class ScriptedMedia : ThrowingMediaRepository() {
        var outcome: Outcome<MediaAssetView> = Outcome.Success(fakeUpload("m1"))
        var calls = 0

        /** The upload hangs until the test lets it through: a picture still on its way. */
        var gate: CompletableDeferred<Unit>? = null

        override suspend fun uploadMedia(picture: ProcessedPicture): Outcome<MediaAssetView> {
            calls += 1
            gate?.await()
            return outcome
        }
    }

    private class ScriptedProcessor : ThrowingMediaProcessor() {
        var processed: ProcessedPicture? = ProcessedPicture(ByteArray(4), 100, 100)
        var lastCrop: CropSpec? = null

        override suspend fun process(uri: String, crop: CropSpec): ProcessedPicture? {
            lastCrop = crop
            return processed
        }
    }

    private val profiles = ScriptedProfiles(sealer)
    private val media = ScriptedMedia()
    private val processor = ScriptedProcessor()
    private val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", TEST_PROFILE_ID) }
    private val signedProfile = SignedProfile(session, TestScope(dispatcher))
    private val didntSignStore = InMemoryDidntSignStore()
    private val rows = DidntSignRows(didntSignStore, ThrowingWriteRepository())
    private val changes = ProfileChanges(session, TestScope(dispatcher), rows)

    private fun viewModel() = AvatarFlowViewModel(
        profiles,
        media,
        processor,
        WriteSigner(writes, identity),
        signedProfile,
        identity,
        changes,
        TestScope(dispatcher),
    )

    /** Picked, cropped, and stepped on to the seal — the happy path's setup. */
    private fun startedAtSeal(crop: CropSpec? = null, vm: AvatarFlowViewModel = viewModel()): AvatarFlowViewModel {
        vm.onPicked("content://pick/1")
        crop?.let { vm.onCropCommitted(it) }
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()
        return vm
    }

    private suspend fun line() = changes.line.first()

    private fun laid() = signedProfile.laid.value.over(TEST_PROFILE_ID)

    @Before
    fun setDispatcher() = Dispatchers.setMain(dispatcher)

    @After
    fun resetDispatcher() = Dispatchers.resetMain()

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

    /** Any other refusal is a bug (:49); its Not now returns the crop with the picture as it was (:51). */
    @Test
    fun aRefusedChangeIsTheBugAndNotNowReturnsTheCrop() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "handle is moderated")))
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

    // -- CLOSE FROM THE PRESS: THE CHANGE GOES ON (AvatarSeal.md:31, :65-:73) --

    /** The ViewModel in a store, cleared the way a popped back-stack entry clears it. */
    private fun stored(store: ViewModelStore): AvatarFlowViewModel =
        ViewModelProvider(
            store,
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T = viewModel() as T
            },
        )[AvatarFlowViewModel::class.java]

    @Test
    fun closedWhileItWaitsOnTheUploadTheChangeGoesOnAndLands() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        val landed = mutableListOf<Unit>()
        backgroundScope.launch { changes.landed.collect { landed += it } }
        val store = ViewModelStore()
        val vm = startedAtSeal(vm = stored(store))
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        // Back from the press closes the seal: the route leaves, and the entry is cleared.
        assertThat(vm.onBack()).isFalse()
        store.clear()
        assertThat(line()).isEqualTo(ProfileChangeLine.Signing)

        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(laid()?.avatar).isEqualTo(Setting(SignedPicture("m1", "https://media/m1")))
        assertThat(line()).isNull()
        assertThat(landed).hasSize(1)
    }

    // -- A CLOSED CHANGE THAT DID NOT GO THROUGH IS A ROW (AvatarSeal.md:73-77) --

    /** Pressed, then closed while the upload still runs: the seal is gone, the act goes on. */
    private fun closedWhileUploading(outcome: Outcome<MediaAssetView> = Outcome.Success(fakeUpload("m1"))) {
        media.gate = CompletableDeferred()
        media.outcome = outcome
        val store = ViewModelStore()
        val vm = startedAtSeal(vm = stored(store))
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onLeave()
        store.clear()
        dispatcher.scheduler.advanceUntilIdle()
    }

    private fun answerTheUpload() {
        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        media.gate = null
    }

    /** Seam 650 point 1: written down at Close, before any answer — an entry, never a row. */
    @Test
    fun closeWritesTheInFlightEntryAtOnceBeforeAnyAnswerAndNoRow() = runTest(dispatcher) {
        closedWhileUploading()
        val entry = didntSignStore.entries(TEST_PROFILE_ID).single().row
        assertThat(entry.state).isEqualTo(DidntSignState.IN_FLIGHT)
        assertThat(entry.kind).isEqualTo(DidntSignKind.PROFILE_CHANGE)
        assertThat(entry.name).isEqualTo("Jakob")
        assertThat(entry.mark).isEqualTo(DidntSignMark.Person("jakob", null))
        assertThat(rows.rows(TEST_PROFILE_ID)).isEmpty()
        assertThat(line()).isEqualTo(ProfileChangeLine.Signing)
        // Nothing prepared or signed before the answer.
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /** Airplane mode after Close (:73): no line under the head, the old head kept, a row. */
    @Test
    fun aClosedChangeThatDidNotSignIsARowAndNoLineStandsUnderTheHead() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Failed(IOException("down"))
        closedWhileUploading()
        answerTheUpload()

        assertThat(line()).isNull()
        assertThat(signedProfile.laid.value).isNull()
        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.state).isEqualTo(DidntSignState.FAILED)
        // Nothing staged: it keeps what a fresh signing needs — the asset up, the
        // fields it re-stated for the prepare (seam 650 point 2).
        assertThat(row.retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        val kept = keptOf(row)
        assertThat(kept?.asset?.mediaId).isEqualTo("m1")
        assertThat(kept?.sent?.bio).isEqualTo("Old bio")
    }

    /** The picture never went up after Close: the row keeps the framed bytes for one upload more. */
    @Test
    fun aPictureThatNeverWentUpAfterCloseIsARowKeepingItsFramedBytes() = runTest(dispatcher) {
        closedWhileUploading(Outcome.Failed(IOException("down")))
        answerTheUpload()

        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.state).isEqualTo(DidntSignState.FAILED)
        val kept = keptOf(row)
        assertThat(kept?.picture).isEqualTo(ProcessedPicture(ByteArray(4), 100, 100))
        assertThat(kept?.asset).isNull()
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /**
     * AvatarSeal.md:91, DidntSign.md:77: the rate limit stopped the picture after
     * Close -> the row reads the limit, keeps its Retry with the framed bytes,
     * and nothing is prepared or signed.
     */
    @Test
    fun aPictureTheRateLimitStoppedAfterCloseIsALimitRowKeepingItsRetry() = runTest(dispatcher) {
        closedWhileUploading(Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts"))))
        answerTheUpload()

        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.state).isEqualTo(DidntSignState.UPLOAD_LIMITED)
        assertThat(row.retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        assertThat(keptOf(row)?.picture).isEqualTo(ProcessedPicture(ByteArray(4), 100, 100))
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(signedProfile.laid.value).isNull()
        assertThat(line()).isNull()
    }

    /** The server refused the picture after Close (:77; DidntSign.md:51). */
    @Test
    fun aPictureRefusedAfterCloseIsOnePictureDidntUploadWithNoRetryAndNothingSigned() = runTest(dispatcher) {
        closedWhileUploading(Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "nope", null))))
        answerTheUpload()

        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.state).isEqualTo(DidntSignState.PICTURE_REFUSED)
        assertThat(row.retry).isEqualTo(DidntSignRetry.None)
        assertThat(media.calls).isEqualTo(1)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(signedProfile.laid.value).isNull()
        assertThat(line()).isNull()
    }

    /**
     * jakob 2026-12-15: EVERY older profile change row of the account leaves
     * at a newer change's press — every state and Retry, and an entry still in
     * flight — since its Retry would sign the old over the new. Another
     * account's rows and another kind's rows stay; the newer change's own row
     * stands.
     */
    @Test
    fun everyOlderProfileChangeRowLeavesAtTheNextChangesPressAndNoOtherRow() = runTest(dispatcher) {
        closedWhileUploading(Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "nope", null))))
        answerTheUpload()
        assertThat(rows.rows(TEST_PROFILE_ID).map { it.state }).containsExactly(DidntSignState.PICTURE_REFUSED)
        val unstaged = DidntSignRetry.Unstaged(FeederContent("profileChange", 1, byteArrayOf(1)))
        val staged = DidntSignRetry.Staged(listOf("w-old"), FeederContent("profileChange", 1, byteArrayOf(2)))
        rows.add(TEST_PROFILE_ID, refusedPictureRow().copy(retry = unstaged), DidntSignState.FAILED)
        rows.add(TEST_PROFILE_ID, refusedPictureRow().copy(retry = staged), DidntSignState.FAILED_AGAIN)
        rows.add(TEST_PROFILE_ID, refusedPictureRow().copy(retry = staged), DidntSignState.NO_WORD_BACK)
        rows.markInFlight(TEST_PROFILE_ID, refusedPictureRow().copy(retry = unstaged))
        val post = refusedPictureRow().copy(kind = DidntSignKind.POST, mark = DidntSignMark.Cover(null))
        rows.add(TEST_PROFILE_ID, post)
        rows.add("account-b", refusedPictureRow(), DidntSignState.PICTURE_REFUSED)

        // The next change: pressed, closed, not through.
        profiles.prepareOutcome = Outcome.Failed(IOException("down"))
        closedWhileUploading()
        answerTheUpload()

        // Every older profile change entry left; the new change's row and the
        // post's row stand; another account's row is never touched.
        val left = didntSignStore.entries(TEST_PROFILE_ID).map { it.row }
        assertThat(left.map { it.kind to it.state }).containsExactly(
            DidntSignKind.PROFILE_CHANGE to DidntSignState.FAILED,
            DidntSignKind.POST to DidntSignState.FAILED,
        )
        assertThat(left.single { it.kind == DidntSignKind.PROFILE_CHANGE }.pressedAt).isGreaterThan(1L)
        assertThat(rows.rows("account-b").map { it.state }).containsExactly(DidntSignState.PICTURE_REFUSED)
    }

    /** DidntSign.md:19: a failure while the seal is still open keeps the seal's own line. */
    @Test
    fun aFailureWhileTheSealIsOpenStaysOnTheSealAndWritesNothingDown() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Failed(IOException("down"))
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)
        assertThat(didntSignStore.entries(TEST_PROFILE_ID)).isEmpty()
        assertThat(line()).isNull()
    }

    private fun refusedPictureRow() = NewDidntSignRow(
        DidntSignKind.PROFILE_CHANGE,
        "Bea",
        DidntSignMark.Person("bea", null),
        pressedAt = 1L,
        retry = DidntSignRetry.None,
    )

    @Test
    fun aSealLeftUnpressedSignsNothing() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        val store = ViewModelStore()
        startedAtSeal(vm = stored(store))
        store.clear()
        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(line()).isNull()
    }

    // -- THE KEY NOT ON THIS DEVICE (AvatarSeal.md:53-:55): never a crash --

    @Test
    fun aPressWithoutTheKeyIsTheKeyNoticeAndPreparesNothing() = runTest(dispatcher) {
        val vm = startedAtSeal()
        identity.seed = null
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.KeyAbsent)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(signedProfile.laid.value).isNull()

        vm.seal.onNotNow()
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Seal)
    }

    /** The key goes while the upload runs: the signer finds none, and nothing is signed. */
    @Test
    fun aKeyGoneBeforeTheSigningIsTheKeyNoticeNotACrash() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        identity.seed = null
        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.KeyAbsent)
        assertThat(sealer.staged.values.map { it.state.name }).doesNotContain("RELAYING")
    }
}
