package com.cogra.feature.content.reply

import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.ErrorCode
import com.cogra.domain.FieldStatus
import com.cogra.domain.LicenseChoice
import com.cogra.domain.MediaAssetState
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.UserError
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.MediaDestination
import com.cogra.domain.media.MediaReadiness
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.media.ProcessedVideo
import com.cogra.domain.media.UploadProgress
import com.cogra.domain.media.VideoFrame
import com.cogra.domain.media.VideoInfo
import com.cogra.domain.references.ReferenceClaim
import com.cogra.domain.signing.ContentShape
import com.cogra.domain.signing.SentContent
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.commentExpectation
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_NODE_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingVideoProcessor
import com.cogra.domain.testing.faithfulContent
import com.cogra.domain.testing.fakeReadiness
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testGraphId
import com.cogra.domain.testing.testGraphIds
import com.cogra.domain.topics.TagClaim
import com.cogra.domain.signing.known
import com.cogra.feature.content.wizard.AssetUpload
import com.cogra.feature.content.wizard.CoverChoice
import com.cogra.feature.content.wizard.UploadFailure
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException

/**
 * The reply wizard's flow: what a pick becomes, what reaches the wire,
 * and what each way out does.
 *
 * The video path is the interesting half — the clip transcodes at pick
 * and only uploads on `Next`, with its cover going first because the
 * cheap leg proves out before the expensive one.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ReplyWizardViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)

    private class ScriptedContent(private val sealer: SealingWriteRepository) :
        ThrowingContentRepository() {
        var outcome: Outcome<PreparedContentView>? = null
        var lastContent: String? = null
        var lastAttachments: List<AttachmentClaim> = emptyList()
        var lastTags: List<TagClaim> = emptyList()
        var lastReferences: List<ReferenceClaim> = emptyList()
        var lastStance: Pair<Double?, Double?>? = null
        var lastMark: Pair<Boolean, String?>? = null
        var calls = 0

        override suspend fun prepareComment(
            target: String,
            content: String,
            license: LicenseChoice,
            tags: List<TagClaim>,
            references: List<ReferenceClaim>,
            attachments: List<AttachmentClaim>,
            pDirected: Double,
            pInterest: Double,
            sensitive: Boolean,
            sensitiveReason: String?,
        ): Outcome<PreparedContentView> {
            calls += 1
            lastContent = content
            lastAttachments = attachments
            lastTags = tags
            lastReferences = references
            lastStance = pDirected to pInterest
            lastMark = sensitive to sensitiveReason
            // A faithful prepare: exactly the batch the view model ordered.
            val ordered = commentExpectation(
                parentGraphId = testGraphId(target),
                pDirected = pDirected,
                pInterest = pInterest,
                license = license,
                content = faithfulContent(
                    TEST_NODE_ID,
                    SentContent(
                        content = content,
                        attachments = attachments,
                        sensitive = sensitive,
                        sensitiveReason = sensitiveReason,
                    ),
                    ContentShape.COMMENT,
                ),
                tags = tags,
                references = references,
                graphIds = testGraphIds(listOf(target) + references.map { it.targetId }),
            )
            return outcome ?: Outcome.Success(PreparedContentView(TEST_NODE_ID, sealer.stageFaithful(ordered)))
        }
    }

    private class ScriptedMedia : ThrowingMediaRepository() {
        var still: Outcome<MediaAssetView> = Outcome.Success(asset("m1"))
        var clip: Outcome<MediaAssetView> = Outcome.Success(asset("v1"))
        val order = mutableListOf<String>()
        var aborted = mutableListOf<String>()

        /** When set, a still upload blocks here until it is completed. */
        var stillGate: CompletableDeferred<Unit>? = null

        override suspend fun uploadMedia(picture: ProcessedPicture): Outcome<MediaAssetView> {
            order += "still"
            stillGate?.await()
            return still
        }

        /** The destination each clip named, in order. */
        val destinations = mutableListOf<MediaDestination>()

        override suspend fun uploadVideo(
            video: ProcessedVideo,
            destination: MediaDestination,
            onProgress: (UploadProgress) -> Unit,
        ): Outcome<MediaAssetView> {
            order += "clip"
            destinations += destination
            onProgress(UploadProgress("session-1", sentParts = 1, partCount = 2))
            return clip
        }

        override suspend fun abortUpload(uploadId: String) {
            aborted += uploadId
        }

        /** What `mediaAttachment` answers for the given id — the poll's own script. */
        var pollAnswers = mutableMapOf<String, Pair<MediaAssetState, String?>>()
        var pollCalls = 0

        override suspend fun mediaAttachment(id: String): Outcome<MediaReadiness?> {
            pollCalls += 1
            val (state, reason) = pollAnswers[id] ?: (MediaAssetState.READY to null)
            return Outcome.Success(fakeReadiness(id, state, reason))
        }

        companion object {
            fun asset(id: String, state: MediaAssetState = MediaAssetState.READY) =
                fakeUpload(id, state)
        }
    }

    private class ScriptedProcessor : ThrowingMediaProcessor() {
        var processed: ProcessedPicture? = ProcessedPicture(ByteArray(4), 100, 100)
        var ratio: Float? = 1f

        override suspend fun process(uri: String, crop: CropSpec): ProcessedPicture? = processed
        override suspend fun aspectRatio(uri: String): Float? = ratio
    }

    private class ScriptedVideo : ThrowingVideoProcessor() {
        var info: VideoInfo? = null
        var transcoded: ProcessedVideo? = ProcessedVideo("/tmp/clip.mp4", 1080, 1920, 4_000, 1_000)
        var frames = listOf(
            VideoFrame(atMs = 500, picture = ProcessedPicture(ByteArray(2), 10, 10)),
        )

        /** When set, extraction blocks here until it is completed — the race lanes' knob. */
        var framesGate: CompletableDeferred<Unit>? = null

        override suspend fun info(uri: String): VideoInfo? = info

        override suspend fun coverFrames(uri: String, count: Int): List<VideoFrame> {
            framesGate?.await()
            return frames
        }

        /** What frame 1 comes back as; null is a clip that gave none. */
        var firstFrame: ProcessedPicture? = ProcessedPicture(ByteArray(2), 9, 16)
        var firstFrameAsks = 0

        override suspend fun firstFrame(uri: String): ProcessedPicture? {
            firstFrameAsks += 1
            return firstFrame
        }

        override suspend fun transcode(
            uri: String,
            capBytes: Long,
            onProgress: (Int) -> Unit,
        ): ProcessedVideo? {
            onProgress(50)
            return transcoded
        }
    }

    private val content = ScriptedContent(sealer)
    private val media = ScriptedMedia()
    private val processor = ScriptedProcessor()
    private val video = ScriptedVideo()
    private val references = ThrowingReferenceRepository()

    private fun viewModel() = ReplyWizardViewModel(
        content,
        references,
        media,
        processor,
        video,
        WriteSigner(sealer, identity),
        com.cogra.domain.testing.ScriptedSearchRepository(),
        stagedWrites = sealer,
        identity = identity,
        tokens = com.cogra.domain.testing.signedInSession(),
    ).apply { start(target) }

    private val target = ReplyTarget(
        id = "p1",
        kind = ReplyTargetKind.Post,
        title = "A post",
        snippet = "Its words",
        authorHandle = "ada",
    )

    @Before
    fun setDispatcher() = Dispatchers.setMain(dispatcher)

    @After
    fun resetDispatcher() = Dispatchers.resetMain()

    // -- Pictures --

    @Test
    fun aPickedPictureIsUploadedWholeAtItsOwnRatio() = runTest(dispatcher) {
        processor.ratio = 0.5f
        val vm = viewModel()

        vm.onPicked("a.jpg")
        dispatcher.scheduler.advanceUntilIdle()

        val asset = vm.state.value.picked.single()
        assertThat(asset.upload).isEqualTo(AssetUpload.Done("m1", fakeUpload("m1").known()))
        assertThat(asset.sourceRatio).isEqualTo(0.5f)
        assertThat(media.order).containsExactly("still")
        // THE READY-AT-ONCE PATH COSTS NOTHING EXTRA: no poll at all.
        assertThat(media.pollCalls).isEqualTo(0)
    }

    /**
     * THE BACKSTOP, not the shipped path (Android's own uploads are
     * always within target): a PROCESSING answer holds the pick "not
     * done" through the wizard's ordinary uploading mechanics until the
     * poll reads READY.
     */
    @Test
    fun aProcessingPictureHoldsUploadsCompleteShutThenOpensOnPoll() = runTest(dispatcher) {
        media.still = Outcome.Success(ScriptedMedia.asset("m1", MediaAssetState.PROCESSING))
        media.pollAnswers["m1"] = MediaAssetState.READY to null
        val vm = viewModel()

        vm.onPicked("a.jpg")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.pollCalls).isEqualTo(1)
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("m1", fakeUpload("m1").known()))
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    /**
     * A PROCESSING asset the server only refuses after accepting the
     * bytes reads as a file the server refused (ReplySealUploading.md:17):
     * the refusal's words, never the server's `failureReason`, and no
     * retry — the round trip already happened once.
     */
    @Test
    fun aProcessingPictureThatFailsReadsTheRefusalAndBlocksRetry() = runTest(dispatcher) {
        media.still = Outcome.Success(ScriptedMedia.asset("m1", MediaAssetState.PROCESSING))
        media.pollAnswers["m1"] = MediaAssetState.FAILED to "not a readable picture"
        val vm = viewModel()

        vm.onPicked("a.jpg")
        dispatcher.scheduler.advanceUntilIdle()

        val failed = vm.state.value.picked.single().upload
        assertThat(failed).isInstanceOf(AssetUpload.Failed::class.java)
        failed as AssetUpload.Failed
        assertThat(failed.reason).isEqualTo(UploadFailure.REFUSED_PICTURE)
        assertThat(failed.serverMessage).isNull()
        assertThat(failed.retryable).isFalse()
        assertThat(vm.state.value.uploadsRefused).isTrue()
        assertThat(vm.state.value.uploadsComplete).isFalse()
    }

    @Test
    fun aFileThatIsNeitherPictureNorVideoIsRefusedWhereItWasOffered() = runTest(dispatcher) {
        processor.ratio = null
        val vm = viewModel()

        vm.onPicked("mystery.bin")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.picked).isEmpty()
        val refused = vm.state.value.refused.single()
        assertThat(refused.reason).isEqualTo(UploadFailure.UNREADABLE_FILE)
        // Nothing to preview: the tile is empty on purpose.
        assertThat(refused.uri).isNull()
    }

    /**
     * A picture is never refused for its size (ReplyMediaErrors.md:7,
     * jakob 2026-12-11): weighed as CoGra encodes it, even an encode past
     * ten megabytes goes up and only the server answers.
     */
    @Test
    fun aPictureIsNeverRefusedForItsSize() = runTest(dispatcher) {
        processor.processed = ProcessedPicture(ByteArray(10 * 1024 * 1024 + 1), 100, 100)
        val vm = viewModel()

        vm.onPicked("huge.jpg")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.order).isNotEmpty()
        assertThat(vm.state.value.picked.single().upload).isInstanceOf(AssetUpload.Done::class.java)
    }

    @Test
    fun theSamePickTwiceIsOnePick() = runTest(dispatcher) {
        val vm = viewModel()

        vm.onPicked("a.jpg")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onPicked("a.jpg")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.picked).hasSize(1)
        assertThat(media.order).containsExactly("still")
    }

    @Test
    fun aFailedPictureUploadIsRetriedOnItsOwn() = runTest(dispatcher) {
        media.still = Outcome.Failed(IOException("down"))
        val vm = viewModel()
        vm.onPicked("a.jpg")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.picked.single().upload)
            .isEqualTo(AssetUpload.Failed(UploadFailure.TRANSPORT))

        media.still = Outcome.Success(ScriptedMedia.asset("m9"))
        vm.onRetryUpload("a.jpg")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("m9", fakeUpload("m9").known()))
    }

    @Test
    fun removingAPickTakesItOutOfTheBatch() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onPicked("a.jpg")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onRemovePickAt(0)

        assertThat(vm.state.value.picked).isEmpty()
    }

    // -- The clip --

    @Test
    fun aPickedClipTranscodesAtPickAndDoesNotUploadYet() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        val vm = viewModel()

        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.isVideoComment).isTrue()
        assertThat(vm.state.value.coverFrames).hasSize(1)
        // Nothing has been sent: the cover is still being chosen.
        assertThat(media.order).isEmpty()
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Idle)
    }

    @Test
    fun aClipThatWillNotTranscodeIsRefusedRatherThanStaged() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        video.transcoded = null
        val vm = viewModel()

        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.picked).isEmpty()
        assertThat(vm.state.value.refused.single().reason)
            .isEqualTo(UploadFailure.UNREADABLE_FILE)
    }

    /** The cap is judged on what would be sent, not on what was picked. */
    @Test
    fun aClipStillOverTheCapAfterReEncodingIsRefused() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        video.transcoded = ProcessedVideo(
            "/tmp/clip.mp4",
            1080,
            1920,
            4_000,
            ReplyWizardViewModel.MAX_VIDEO_BYTES + 1,
        )
        val vm = viewModel()

        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.picked).isEmpty()
        assertThat(vm.state.value.refused.single().reason)
            .isEqualTo(UploadFailure.COMMENT_VIDEO_TOO_BIG)
    }

    /**
     * The cover is the cheap leg, so the face goes first — once there
     * IS a face. The row offering frames never chooses one, so the tap
     * is part of the journey this test is about.
     */
    @Test
    fun theCoverIsUploadedBeforeTheClipItFronts() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onPickCoverFrame(0)

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.order).containsExactly("still", "clip").inOrder()
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("v1", fakeUpload("v1").known()))
    }

    /**
     * A clip whose extraction has not had a chance to settle anything —
     * the transcode has finished (`Next` reads `transcoded`, so it must
     * have to do anything at all), but frame extraction is deliberately
     * held open. The author moves on before it resolves, and going
     * without a face is always possible (jakob 2026-09-10), so the clip
     * must publish rather than wait on a face that was never going to be
     * chosen — standing on its first frame — and extraction landing late
     * must not reach back and give it a face after the fact (F2-6; #725's
     * own report on this gap).
     */
    @Test
    fun aClipLeftBeforeItsFramesLandedPublishesOnItsFirstFrame() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        val gate = CompletableDeferred<Unit>()
        video.framesGate = gate
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()
        // The transcode ran; extraction is still blocked on the gate.
        assertThat(vm.state.value.coverFrames).isEmpty()
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.None)

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.order).containsExactly("still", "clip").inOrder()
        // A comment's clip names a comment, whose cap the server holds it to.
        assertThat(media.destinations).containsExactly(MediaDestination.COMMENT)
        assertThat(vm.state.value.coverMediaId).isEqualTo("m1")
        assertThat(vm.state.value.uploadsComplete).isTrue()

        gate.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        // The author already moved on to the seal — arriving late does
        // not hand them a face they never chose.
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.None)
        assertThat(vm.state.value.coverMediaId).isEqualTo("m1")
    }

    /**
     * THE JOURNEY THE OLD NET NEVER WALKED (HT-COVER): frames land
     * while the author is still on the composer, and the author seals
     * without touching one. No offer is taken — the clip is stored with
     * its own first frame (design's ruling 2026-09-24: every face-less
     * clip is handed to readers with a stored still).
     */
    @Test
    fun aClipTheAuthorNeverGaveAFaceIsStoredWithItsFirstFrame() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        // The offers are on screen, and none of them is a choice.
        assertThat(vm.state.value.coverFrames).isNotEmpty()
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.None)

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(video.firstFrameAsks).isEqualTo(1)
        assertThat(media.order).containsExactly("still", "clip").inOrder()
        assertThat(content.lastAttachments.single().coverMediaId).isEqualTo("m1")
        // Declined or skipped, never chosen: the clip's own first frame
        // stands in silently, which is exactly what `coverTaken` says
        // (PR #874).
        assertThat(content.lastAttachments.single().coverTaken).isTrue()
    }

    /**
     * A clip the device could not lift a single frame out of
     * (`CoverRow`'s no-frames caption — PR #721): no offer and no frame
     * 1 either, so it ships without a still — the only still-less clip
     * — and still publishes.
     */
    @Test
    fun aClipWithNoFramesAtAllPublishesBare() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        video.frames = emptyList()
        video.firstFrame = null
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coverFrames).isEmpty()
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.None)

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.NoStill)
        assertThat(media.order).containsExactly("clip")
        assertThat(vm.state.value.coverMediaId).isNull()
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    /**
     * The author's own choice is never second-guessed by the coverless
     * path: a deliberately picked cover still uploads before the clip
     * and rides the same placement at the seal.
     */
    @Test
    fun aDeliberatelyChosenCoverStillUploadsThenAttaches() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onPickCoverPicture("my-own.jpg")
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.Picture("my-own.jpg"))

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.order).containsExactly("still", "clip").inOrder()
        assertThat(vm.state.value.coverMediaId).isNotNull()
        assertThat(content.lastAttachments.single().coverMediaId)
            .isEqualTo(vm.state.value.coverMediaId)
        // The author's own picture, never mistaken for a taken frame.
        assertThat(content.lastAttachments.single().coverTaken).isFalse()
    }

    /**
     * AN ID BELONGS TO THE FACE IT WAS UPLOADED FOR: a face chosen after
     * stepping back from the seal, while the previous one was still going
     * up, must not inherit that upload's id when it lands.
     */
    @Test
    fun aFaceReplacedWhileItsPredecessorUploadsNeverInheritsTheOldId() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onPickCoverFrame(0)
        val gate = CompletableDeferred<Unit>()
        media.stillGate = gate
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        vm.onSealBack()
        vm.onPickCoverPicture("my-own.jpg")
        gate.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.coverMediaId).isNull()
        assertThat(vm.state.value.uploadsComplete).isFalse()

        media.stillGate = null
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.order.count { it == "still" }).isEqualTo(2)
        assertThat(vm.state.value.coverMediaId).isNotNull()
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    /**
     * A NEW FACE NEVER MOVES THE CLIP'S BYTES. The clip landed bare, and
     * its transcoded copy went with the landing; a face chosen after
     * stepping back still goes up — on its own, the clip left where it
     * is — rather than being stranded for want of a copy it never needed.
     */
    @Test
    fun aFaceChosenAfterTheClipLandedGoesUpAlone() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()
        // Face-less, so stored on its first frame.
        assertThat(media.order).containsExactly("still", "clip").inOrder()

        vm.onSealBack()
        vm.onPickCoverFrame(0)
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.order).containsExactly("still", "clip", "still").inOrder()
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("v1", fakeUpload("v1").known()))
        assertThat(vm.state.value.coverMediaId).isEqualTo("m1")
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    /**
     * A vertical clip opens on the door (`ReplyVideoFailed`), the door
     * gives way to the row (`ReplyVideo`), and a face chosen there
     * replaces the first frame the clip was carrying.
     */
    @Test
    fun aVerticalClipsDoorOpensTheRowAndAChosenFaceWins() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = TALL)
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.FirstFrame)
        assertThat(vm.state.value.coverDoorShowing).isTrue()

        vm.onOpenCoverRow()
        assertThat(vm.state.value.coverDoorShowing).isFalse()
        vm.onPickCoverFrame(0)
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.Frame(0))
        assertThat(media.order).containsExactly("still", "clip").inOrder()
        assertThat(vm.state.value.coverMediaId).isEqualTo("m1")
    }

    // -- The stored first frame (the feed-video rulings, 2026-09-23) --

    @Test
    fun aVerticalReplyNobodyGaveAFaceIsStoredWithItsFirstFrame() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = TALL)
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(video.firstFrameAsks).isEqualTo(1)
        assertThat(media.order).containsExactly("still", "clip").inOrder()
        assertThat(content.lastAttachments.single().coverMediaId).isEqualTo("m1")
        // Declined or skipped, never chosen: the clip's own first frame
        // stands in silently, which is exactly what `coverTaken` says
        // (PR #874).
        assertThat(content.lastAttachments.single().coverTaken).isTrue()
    }

    @Test
    fun aVerticalReplyWhoseClipGivesNoFrameShipsBareAndSilently() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = TALL)
        video.firstFrame = null
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.NoStill)
        assertThat(media.order).containsExactly("clip")
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("v1", fakeUpload("v1").known()))
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    /**
     * DECLINING A FACE IS NOT DECLINING A STILL (design's ruling
     * 2026-09-24): a clip whose row stood from the start and was left
     * untouched is stored with frame 1 exactly as a vertical one is.
     */
    @Test
    fun aWideReplyLeftWithoutAFaceIsStoredWithFrameOneToo() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.None)
        assertThat(video.firstFrameAsks).isEqualTo(1)
        assertThat(media.order).containsExactly("still", "clip").inOrder()
        assertThat(vm.state.value.coverMediaId).isEqualTo("m1")
    }

    @Test
    fun theReplySealWaitsForTheFirstFrameToLand() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = TALL)
        val gate = CompletableDeferred<Unit>()
        media.stillGate = gate
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.canSign).isFalse()

        gate.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.canSign).isTrue()
    }

    /**
     * `ReplyVideoFailed`'s Retry: a fault is not an answer, so the clip
     * goes up again on its own journey — not through the picture
     * pipeline, which cannot read a video.
     */
    @Test
    fun aFailedClipsRetryRunsTheClipsOwnJourney() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        media.clip = Outcome.Failed(IOException("down"))
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat((vm.state.value.picked.single().upload as AssetUpload.Failed).reason)
            .isEqualTo(UploadFailure.TRANSPORT)

        media.clip = Outcome.Success(ScriptedMedia.asset("v1"))
        vm.onRetryUpload("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("v1", fakeUpload("v1").known()))
        // Its first frame landed the first time and is not sent again.
        assertThat(media.order).containsExactly("still", "clip", "clip").inOrder()
    }

    /** A frame 1 lost to the network is retried with the clip, and extracted again. */
    @Test
    fun aFirstFrameLostToTheNetworkIsRetriedWithTheClip() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = TALL)
        media.still = Outcome.Failed(IOException("down"))
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        val failed = vm.state.value.picked.single().upload as AssetUpload.Failed
        assertThat(failed.reason).isEqualTo(UploadFailure.TRANSPORT)
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.FirstFrame)
        assertThat(media.order).doesNotContain("clip")

        media.still = Outcome.Success(ScriptedMedia.asset("m1"))
        vm.onRetryUpload("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(video.firstFrameAsks).isEqualTo(2)
        assertThat(vm.state.value.coverMediaId).isEqualTo("m1")
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("v1", fakeUpload("v1").known()))
    }

    @Test
    fun aRefusedClipCarriesTheServersOwnWords() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        media.clip = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "not H.264")))
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        val failed = vm.state.value.picked.single().upload as AssetUpload.Failed
        assertThat(failed.reason).isEqualTo(UploadFailure.REFUSED_VIDEO)
        assertThat(failed.serverMessage).isEqualTo("not H.264")
    }

    // -- The seal --

    @Test
    fun theSealSendsTheWordsTheGalleryAndTheStance() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onBodyChange("Well answered")
        vm.onPicked("a.jpg")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAltTextChange("a.jpg", "A picture")
        vm.onNext()
        vm.onStanceChange(0.4, -0.2)

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastContent).isEqualTo("Well answered")
        assertThat(content.lastAttachments)
            .containsExactly(AttachmentClaim("m1", "A picture"))
        assertThat(content.lastStance).isEqualTo(0.4 to -0.2)
        assertThat(vm.state.value.outcome).isEqualTo(ReplyOutcome.Signed(TEST_NODE_ID))
    }

    @Test
    fun theSealSendsTheAuthorsOwnMarkAndItsReason() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onBodyChange("Well answered")
        vm.onNext()
        vm.onSensitiveChange(true)
        vm.onSensitiveReasonChange("One rubbing includes a dead seabird.")

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastMark)
            .isEqualTo(true to "One rubbing includes a dead seabird.")
    }

    @Test
    fun unmarkingDropsTheReasonWithIt() = runTest(dispatcher) {
        // The contract refuses a reason without the mark, and a reason
        // kept out of sight would come back with the switch as words
        // the author never re-read.
        val vm = viewModel()
        vm.onBodyChange("Well answered")
        vm.onNext()
        vm.onSensitiveChange(true)
        vm.onSensitiveReasonChange("A reason")
        vm.onSensitiveChange(false)
        assertThat(vm.state.value.sensitiveReason).isEmpty()

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.lastMark).isEqualTo(false to null)
    }

    @Test
    fun anUploadStillInFlightHoldsTheSeal() = runTest(dispatcher) {
        val gate = CompletableDeferred<Unit>()
        media.stillGate = gate
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("a.jpg")
        dispatcher.scheduler.advanceUntilIdle()
        // The pick is staged; its bytes are still on their way.

        assertThat(vm.state.value.picked).hasSize(1)
        assertThat(vm.state.value.canSign).isFalse()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.calls).isEqualTo(0)

        gate.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.canSign).isTrue()
    }

    @Test
    fun aRefusalOnAChipLandsOnThatChipRatherThanTheWholeReply() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.tagPicker.onStageTag("rust")
        vm.onNext()
        content.outcome = Outcome.Refused(
            listOf(UserError(ErrorCode.BAD_INPUT, "no such topic", field = listOf("tags", "0"))),
        )

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.tagSection.tags.single().error).isEqualTo("no such topic")
        assertThat(vm.state.value.refusal).isNull()
        assertThat(vm.state.value.submitting).isFalse()
    }

    @Test
    fun aTransportFaultAtPrepareIsNotARefusal() = runTest(dispatcher) {
        content.outcome = Outcome.Failed(IOException("down"))
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onNext()

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.transportFailed).isTrue()
        assertThat(vm.state.value.refusal).isNull()
        assertThat(vm.state.value.submitting).isFalse()
    }

    /**
     * ReplySeal.md:29, WriteRuleFailed.md:25-31: the write rule's refusal is
     * the signing limit's notice, never the server's words and never a fault
     * with Retry; `Not now` takes it away with the words kept.
     */
    @Test
    fun theWriteRulesRefusalIsTheNoticeAndNotNowLeavesTheWords() = runTest(dispatcher) {
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule: spent")))
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onNext()

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.writeRuleRefused).isTrue()
        assertThat(vm.state.value.refusal).isNull()
        assertThat(vm.state.value.signingFailed).isFalse()
        assertThat(vm.state.value.bugNotice).isFalse()
        assertThat(vm.state.value.submitting).isFalse()

        vm.onWriteRuleNotNow()
        assertThat(vm.state.value.writeRuleRefused).isFalse()
        assertThat(vm.state.value.step).isEqualTo(ReplyStep.Seal)
        assertThat(vm.state.value.body).isEqualTo("Words")
    }

    /** A RATE_LIMITED answer is never the signing limit's notice (round 87, limits C). */
    @Test
    fun aRateLimitedPrepareIsNotTheWriteRule() = runTest(dispatcher) {
        content.outcome = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "slow down")))
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onNext()

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.writeRuleRefused).isFalse()
    }

    // -- Leaving --

    @Test
    fun anEmptyComposerLeavesWithoutAsking() = runTest(dispatcher) {
        val vm = viewModel()

        vm.onLeaveRequested()

        assertThat(vm.state.value.confirmingDiscard).isFalse()
        assertThat(vm.state.value.outcome).isEqualTo(ReplyOutcome.Left)
    }

    @Test
    fun aStartedComposerIsAskedFirstAndKeepWritingCancelsIt() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onBodyChange("Half a thought")

        vm.onLeaveRequested()
        assertThat(vm.state.value.confirmingDiscard).isTrue()
        assertThat(vm.state.value.outcome).isNull()

        vm.onKeepWriting()
        assertThat(vm.state.value.confirmingDiscard).isFalse()
        assertThat(vm.state.value.outcome).isNull()
    }

    /** A discarded reply is not coming back for its parts. */
    @Test
    fun leavingGivesBackTheResumableSession() = runTest(dispatcher) {
        video.info = VideoInfo(durationMs = 4_000, aspectRatio = WIDE)
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onPicked("clip.mp4")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        vm.onLeave()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.aborted).containsExactly("session-1")
        assertThat(vm.state.value.outcome).isEqualTo(ReplyOutcome.Left)
    }

    @Test
    fun leavingASignedReplyChangesNothing() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onBodyChange("Words")
        vm.onNext()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        vm.onLeaveRequested()

        assertThat(vm.state.value.outcome).isEqualTo(ReplyOutcome.Signed(TEST_NODE_ID))
    }

    private companion object {
        /** A 16:9 clip — the shape whose cover row stands from the start. */
        const val WIDE = 16f / 9f

        /** A 9:16 clip — the shape that opens on the door instead. */
        const val TALL = 9f / 16f
    }
}
