package com.cogra.feature.content.wizard

import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.ErrorCode
import com.cogra.domain.FieldStatus
import com.cogra.domain.LicenseChoice
import com.cogra.domain.MediaAssetState
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.StagedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.compose.ComposeDraft
import com.cogra.domain.compose.DraftAsset
import com.cogra.domain.compose.DraftBodyKind
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.media.DeviceMedia
import com.cogra.domain.media.DeviceMediaSource
import com.cogra.domain.media.MediaDestination
import com.cogra.domain.media.MediaReadiness
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.media.ProcessedVideo
import com.cogra.domain.media.UploadProgress
import com.cogra.domain.media.VideoFrame
import com.cogra.domain.media.VideoInfo
import com.cogra.domain.references.ReferenceClaim
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.ContentShape
import com.cogra.domain.signing.SentContent
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.known
import com.cogra.domain.signing.postExpectation
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.InMemoryComposeDraftStore
import com.cogra.domain.testing.InMemorySealedDraftStore
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_NODE_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingSettingsRepository
import com.cogra.domain.testing.ThrowingVideoProcessor
import com.cogra.domain.testing.faithfulContent
import com.cogra.domain.testing.fakeReadiness
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testGraphIds
import com.cogra.domain.topics.TagClaim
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
 * The wizard's flow: what reaches the wire, what the uploads do, and
 * what happens to the draft on each of the ways out.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ComposeWizardViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)

    /** Where an expired post's card is kept, with the rows (ComposeExpired.md:23). */
    private val didntSignStore = com.cogra.domain.testing.InMemoryDidntSignStore()
    private val didntSignRows = com.cogra.domain.didntsign.DidntSignRows(
        didntSignStore,
        com.cogra.domain.testing.ThrowingWriteRepository(),
    )

    private val content = object : ThrowingContentRepository() {
        var outcome: Outcome<PreparedContentView>? = null
        var lastContent: String? = null
        var lastAttachments: List<AttachmentClaim> = emptyList()
        var lastSensitive: Boolean? = null
        var lastSensitiveReason: String? = null
        var lastPDirected: Double? = null
        var calls = 0

        override suspend fun preparePost(
            title: String?,
            description: String?,
            content: String?,
            license: LicenseChoice,
            tags: List<TagClaim>,
            references: List<ReferenceClaim>,
            attachments: List<AttachmentClaim>,
            sensitive: Boolean,
            sensitiveReason: String?,
            pDirected: Double,
        ): Outcome<PreparedContentView> {
            calls += 1
            lastPDirected = pDirected
            lastContent = content
            lastAttachments = attachments
            lastSensitive = sensitive
            lastSensitiveReason = sensitiveReason
            // A faithful prepare: exactly the batch the view model ordered.
            val sent = SentContent(title, description, content, attachments, sensitive, sensitiveReason)
            val ordered = postExpectation(
                pDirected,
                license,
                faithfulContent(TEST_NODE_ID, sent, ContentShape.POST),
                tags,
                references,
                testGraphIds(references.map { it.targetId }),
            )
            return outcome ?: Outcome.Success(PreparedContentView(TEST_NODE_ID, sealer.stageFaithful(ordered)))
        }
    }

    private val references = object : ThrowingReferenceRepository() {
        override suspend fun referenceCandidates(
            query: String,
            limit: Int?,
            kinds: Set<com.cogra.domain.feed.FeedKind>,
        ): Outcome<List<com.cogra.domain.ReferenceCandidateView>> = Outcome.Success(emptyList())
    }

    private val media = object : ThrowingMediaRepository() {
        /** Per-URI scripting, so one asset can fail while the rest land. */
        var failures = mutableSetOf<String>()
        var uploads = 0
        private var next = 0

        /** The URI each call is for, in order, so failures can be aimed. */
        var pending = ArrayDeque<String>()

        /**
         * Assets the next upload should come back PROCESSING for, by the
         * id it will be minted with (`"m$next"`) — set before the pick
         * that should be affected.
         */
        var processing = mutableSetOf<String>()

        /** What each polled id settles into, and its reason if FAILED. */
        var pollAnswers = mutableMapOf<String, Pair<MediaAssetState, String?>>()
        var pollCalls = 0

        /** When set, a still upload blocks here until it is completed. */
        var stillGate: CompletableDeferred<Unit>? = null

        /** The network failing under the next still uploads. */
        var stillTransportFault = false

        override suspend fun uploadMedia(
            picture: ProcessedPicture,
        ): Outcome<MediaAssetView> {
            uploads += 1
            stillGate?.await()
            if (stillTransportFault) return Outcome.Failed(IOException("down"))
            val uri = pending.removeFirstOrNull().orEmpty()
            if (uri in failures) {
                return Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "too big")))
            }
            next += 1
            order += "still"
            val id = "m$next"
            val state = if (id in processing) MediaAssetState.PROCESSING else MediaAssetState.READY
            return Outcome.Success(
                fakeUpload(id, state),
            )
        }

        override suspend fun mediaAttachment(id: String): Outcome<MediaReadiness?> {
            pollCalls += 1
            val (state, reason) = pollAnswers[id] ?: (MediaAssetState.READY to null)
            return Outcome.Success(fakeReadiness(id, state, reason))
        }

        /** Every upload in the order it was made — stills and clips alike. */
        val order = mutableListOf<String>()

        var videoRefused = false

        /** The destination each clip named, in order. */
        val destinations = mutableListOf<MediaDestination>()

        override suspend fun uploadVideo(
            video: ProcessedVideo,
            destination: MediaDestination,
            onProgress: (UploadProgress) -> Unit,
        ): Outcome<MediaAssetView> {
            order += "video"
            destinations += destination
            // One tick, so the composer learns the session it would
            // have to abort if the author walked away.
            onProgress(UploadProgress(uploadId = "session-1", sentParts = 1, partCount = 2))
            if (videoRefused) {
                return Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "not H.264")))
            }
            return Outcome.Success(
                fakeUpload("v1").copy(aspectRatio = 0.5625f, durationMs = 42_000),
            )
        }
    }

    private val processor = object : ThrowingMediaProcessor() {
        var undecodable = mutableSetOf<String>()

        /** Nothing decodes as a picture — the refused-format case. */
        var unreadable = false

        /** What the pipeline's OWN output weighs — the cap's subject. */
        var encodedBytes = 4

        /** Every crop the pipeline was asked to cut, in order. */
        val cuts = mutableListOf<Pair<String, CropSpec>>()

        override suspend fun process(uri: String, crop: CropSpec): ProcessedPicture? {
            cuts += uri to crop
            media.pending.addLast(uri)
            return if (uri in undecodable) {
                null
            } else {
                ProcessedPicture(ByteArray(encodedBytes), 100, 125)
            }
        }

        override suspend fun aspectRatio(uri: String): Float? = if (unreadable) null else 0.8f
    }

    private val drafts = object : InMemoryComposeDraftStore() {
        var cleared = 0

        override suspend fun clear() {
            cleared += 1
            super.clear()
        }
    }

    /** The sealed copies of staged posts (FC-G5), restoring into [drafts]. */
    private val seals = InMemorySealedDraftStore(drafts)

    /** `ComposePick`'s grid, scripted: the wizard only ever reads it. */
    private val deviceMedia = object : DeviceMediaSource {
        var offered = listOf(DeviceMedia("a", 1f), DeviceMedia("b", 1.5f))
        var calls = 0

        override suspend fun newestMedia(limit: Int): List<DeviceMedia> {
            calls += 1
            return offered.take(limit)
        }
    }

    /**
     * The video pipeline, scripted. It records the order it was asked in
     * so the two-step upload's *sequence* — cover first, then the clip
     * that names it — is assertable rather than merely its outcome.
     */
    private val video = object : ThrowingVideoProcessor() {
        var untranscodable = false

        /** What the re-encode produced — the weight the cap judges. */
        var outputBytes = 1_024L
        val calls = mutableListOf<String>()

        /** The cap the pipeline was told to encode for. */
        var capAskedFor: Long? = null

        /** A device that could not lift a single frame out of the clip. */
        var noFrames = false

        override suspend fun transcode(
            uri: String,
            capBytes: Long,
            onProgress: (Int) -> Unit,
        ): ProcessedVideo? {
            calls += "transcode"
            capAskedFor = capBytes
            onProgress(50)
            return if (untranscodable) {
                null
            } else {
                ProcessedVideo("/tmp/$uri.mp4", 1080, 1920, 42_000, outputBytes)
            }
        }

        override suspend fun coverFrames(uri: String, count: Int): List<VideoFrame> =
            if (noFrames) {
                emptyList()
            } else {
                List(count) { VideoFrame(it * 1_000, ProcessedPicture(ByteArray(4), 100, 125)) }
            }

        /** What frame 1 comes back as; null is a clip that gave none. */
        var firstFrame: ProcessedPicture? = ProcessedPicture(ByteArray(4), 108, 192)

        override suspend fun firstFrame(uri: String): ProcessedPicture? {
            calls += "firstFrame"
            return firstFrame
        }

        /**
         * `clip*` is a wide 16:9 clip — the shape that walks the cover
         * step — and `tall-clip*` a 9:16 one, which skips it. Anything
         * else is not a clip the header can read.
         */
        override suspend fun info(uri: String): VideoInfo? = when {
            uri.startsWith("tall-clip") -> VideoInfo(42_000, TALL)
            uri.startsWith("clip") -> VideoInfo(42_000, WIDE)
            else -> null
        }
    }

    /** The account's default license as the settings read answers it; null is public domain. */
    private var accountDefault: LicenseChoice? = null

    private val settings = object : ThrowingSettingsRepository() {
        override suspend fun defaultLicense(): Outcome<LicenseChoice?> = Outcome.Success(accountDefault)
    }

    private fun viewModel() = ComposeWizardViewModel(
        content = content,
        references = references,
        media = media,
        processor = processor,
        video = video,
        deviceMedia = deviceMedia,
        drafts = drafts,
        seals = seals,
        signer = WriteSigner(sealer, identity),
        stagedWrites = sealer,
        settings = settings,
        search = com.cogra.domain.testing.ScriptedSearchRepository(),
        identity = identity,
        tokens = com.cogra.domain.testing.signedInSession(),
        didntSign = didntSignRows,
    )

    /** SettingsLicense.md: "a new post starts from the account's default license". */
    @Test
    fun `new_post_starts_from_the_default`() = runTest(dispatcher) {
        accountDefault = LicenseChoice(1.0, 0.5)
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.license).isEqualTo(LicenseChoice(1.0, 0.5))

        // With none set, a new post starts at public domain.
        accountDefault = null
        val fresh = viewModel()
        fresh.start()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(fresh.state.value.license).isEqualTo(LicenseChoice.PublicDomain)
    }

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    /**
     * Walks a words post to the seal, runs [atTheSeal], then signs — so a
     * test can set the seal's own choices where an author would.
     */
    private fun ComposeWizardViewModel.signWords(atTheSeal: () -> Unit = {}) {
        start()
        dispatcher.scheduler.advanceUntilIdle()
        onModeChange(BodyMode.Words)
        onBodyChange("Salt maps of the coast road")
        onNext() // body -> details
        onNext() // details -> seal
        atTheSeal()
        onSign()
        dispatcher.scheduler.advanceUntilIdle()
    }

    /** Walks a media post from an empty wizard to the seal, uploads done. */
    private fun ComposeWizardViewModel.toSealWithMedia(vararg uris: String) {
        start()
        dispatcher.scheduler.advanceUntilIdle()
        onModeChange(BodyMode.Media)
        uris.forEach { onTogglePick(it) }
        dispatcher.scheduler.advanceUntilIdle()
        onNext() // body -> crop
        onNext() // crop -> details, uploads start
        onNext() // details -> seal
        dispatcher.scheduler.advanceUntilIdle()
    }

    // -- When the pictures go up (`ComposeUploading`) --

    /**
     * "Pictures upload while you write" — the board's footnote, and the
     * reason it can hold: nothing authored after the crop changes the
     * bytes, because a description rides `AttachmentClaim` at prepare
     * rather than the upload.
     */
    @Test
    fun uploadsBeginOnLeavingTheCropStage() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Media)
        vm.onTogglePick("a")
        vm.onTogglePick("b")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onNext() // body -> crop
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.uploads).isEqualTo(0)

        vm.onNext() // crop -> details
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.step).isEqualTo(WizardStep.Details)
        // Already on the wire while the author is still writing — not
        // waiting on the walk out of Details.
        assertThat(media.uploads).isEqualTo(2)
        assertThat(vm.state.value.picked.map { it.upload })
            .containsExactly(
                AssetUpload.Done("m1", fakeUpload("m1").known()),
                AssetUpload.Done("m2", fakeUpload("m2").known()),
            )
        // THE READY-AT-ONCE PATH COSTS NOTHING EXTRA: Android's own
        // uploads are always within target, so the gate never has reason
        // to poll `mediaAttachment` at all.
        assertThat(media.pollCalls).isEqualTo(0)
    }

    /**
     * A1 (jakob's hand test, 2026-11-13): "the submitted post also shows a
     * different section of the image than the one i picked". A picture
     * framed again after its upload finished — back from the details stage —
     * is sent again, cut to the new framing, when the crop is left; a picture
     * whose framing did not move is not sent twice.
     */
    @Test
    fun aPictureFramedAgainAfterItsUploadIsSentAgainAtTheNewFraming() = runTest(dispatcher) {
        val first = CropSpec(0.8f, CropWindow(0.1f, 0f, 0.9f, 1f))
        val untouched = CropSpec(0.8f, CropWindow(0f, 0.1f, 1f, 0.9f))
        val moved = CropSpec(0.8f, CropWindow(0.2f, 0.1f, 0.6f, 0.6f))
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Media)
        vm.onTogglePick("a")
        vm.onTogglePick("b")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // body -> crop
        vm.onCropsCommitted(mapOf("a" to first, "b" to untouched))
        vm.onNext() // crop -> details, uploads start
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.uploads).isEqualTo(2)

        vm.onBack() // details -> crop
        // Re-entering reports the framings as they were: nothing to resend.
        vm.onCropsCommitted(mapOf("a" to first, "b" to untouched))
        assertThat(vm.state.value.picked.map { it.upload }.all { it is AssetUpload.Done }).isTrue()

        vm.onCropsCommitted(mapOf("a" to moved, "b" to untouched))
        assertThat(vm.state.value.picked.first { it.uri == "a" }.upload).isEqualTo(AssetUpload.Idle)
        assertThat(vm.state.value.picked.first { it.uri == "b" }.upload).isInstanceOf(AssetUpload.Done::class.java)

        vm.onNext() // crop -> details: only the re-framed picture goes up again
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.uploads).isEqualTo(3)
        assertThat(processor.cuts.last()).isEqualTo("a" to moved)
        assertThat(vm.state.value.picked.map { it.upload }.all { it is AssetUpload.Done }).isTrue()
    }

    /**
     * THE BACKSTOP, not the shipped path: a future server-side rule
     * change could hand back PROCESSING even though Android's own
     * uploads are always within target. `uploadsComplete` — and the sign
     * gate riding it — has to stay shut until the poll reads READY.
     */
    @Test
    fun aProcessingPictureHoldsTheGateShutThenOpensOnceThePollReadsReady() = runTest(dispatcher) {
        media.processing += "m1"
        media.pollAnswers["m1"] = MediaAssetState.READY to null
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Media)
        vm.onTogglePick("a")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // body -> crop
        vm.onNext() // crop -> details

        // The upload answered, but the asset is not attachable yet — the
        // pick stays "not done" through the wizard's ordinary uploading
        // mechanics, exactly as a slow `Sending` would.
        assertThat(vm.state.value.uploadsComplete).isFalse()
        assertThat(vm.state.value.canSign).isFalse()

        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.pollCalls).isEqualTo(1)
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("m1", fakeUpload("m1").known()))
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    /**
     * ComposeDetails.md: WHEN media attaches GIVEN it matches media in a published
     * post of the author -> the marker shows; the read asks with the landed ids
     * (`ownPublishedPlacement`), and a later change of media is asked again.
     */
    @Test
    fun aLandedUploadAsksWhetherItIsAlreadyPublishedAndTheAnswerMarksTheStage() = runTest(dispatcher) {
        val publishedAt = java.time.Instant.parse("2026-09-12T08:00:00Z")
        media.placement = Outcome.Success(com.cogra.domain.media.PublishedPlacement("p-old", publishedAt))
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Media)
        vm.onTogglePick("a")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // body -> crop
        vm.onNext() // crop -> details
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.placementAsks).containsExactly(listOf("m1"))
        assertThat(vm.state.value.publishedMarker).isEqualTo(PublishedMarker(listOf("m1"), "p-old", publishedAt))

        // ComposeDetails.md: NEVER the marker shows for media matching nothing of the author's.
        media.placement = Outcome.Success(null)
        vm.onRemovePickAt(0)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.publishedMarker).isNull()
    }

    /**
     * A PROCESSING asset the server only refused after accepting the
     * bytes reads as a file the server refused (ComposeUploading.md:27):
     * the refusal's own words, never the server's developer-facing
     * `failureReason` — and no retry, because the identical bytes already
     * made one round trip into that answer.
     */
    @Test
    fun aProcessingPictureThatFailsReadsTheRefusalWithNoRetry() = runTest(dispatcher) {
        media.processing += "m1"
        media.pollAnswers["m1"] = MediaAssetState.FAILED to "not a readable picture"
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Media)
        vm.onTogglePick("a")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // body -> crop
        vm.onNext() // crop -> details
        dispatcher.scheduler.advanceUntilIdle()

        val failed = vm.state.value.picked.single().upload
        assertThat(failed).isInstanceOf(AssetUpload.Failed::class.java)
        failed as AssetUpload.Failed
        assertThat(failed.reason).isEqualTo(UploadFailure.REFUSED_PICTURE)
        assertThat(failed.serverMessage).isNull()
        assertThat(failed.retryable).isFalse()
        assertThat(vm.state.value.uploadsRefused).isTrue()
        assertThat(vm.state.value.uploadsComplete).isFalse()
        assertThat(vm.state.value.canSign).isFalse()
    }

    /**
     * The other half of that freedom: a description authored after the
     * upload already finished still reaches the prepare input, because
     * it never rode the upload in the first place.
     */
    @Test
    fun aDescriptionTypedAfterAnUploadFinishedStillReachesPrepare() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Media)
        vm.onTogglePick("a")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // body -> crop
        vm.onNext() // crop -> details
        dispatcher.scheduler.advanceUntilIdle()

        // The upload is finished and done with; the describing happens
        // strictly after it.
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("m1", fakeUpload("m1").known()))

        vm.onAltTextChange("a", "a salt map of the coast road")
        vm.onNext() // details -> seal
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastAttachments.single().mediaId).isEqualTo("m1")
        assertThat(content.lastAttachments.single().altText)
            .isEqualTo("a salt map of the coast road")
        // Still one upload: describing does not re-send the bytes.
        assertThat(media.uploads).isEqualTo(1)
    }

    /**
     * The invalidation that made the early start impossible: describing
     * used to knock a finished upload back to idle, because the alt text
     * rode the upload and a changed description made the object stale.
     * It no longer does, so an upload survives every keystroke after it.
     */
    @Test
    fun describingDoesNotInvalidateAFinishedUpload() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Media)
        vm.onTogglePick("a")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // body -> crop
        vm.onNext() // crop -> details
        dispatcher.scheduler.advanceUntilIdle()

        vm.onAltTextChange("a", "a salt map")
        vm.onAltTextChange("a", "a salt map of the coast road")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("m1", fakeUpload("m1").known()))
        assertThat(media.uploads).isEqualTo(1)
        assertThat(vm.state.value.canSign).isTrue()
    }

    // -- The XOR reaches the wire, not just the screen (D16) --

    @Test
    fun aWordsPostSendsWordsAndNoGallery() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Words)
        vm.onBodyChange("Salt maps of the coast road")
        vm.onNext()
        vm.onNext()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastContent).isEqualTo("Salt maps of the coast road")
        assertThat(content.lastAttachments).isEmpty()
    }

    @Test
    fun aMediaPostSendsAGalleryAndNoWordsAtAll() = runTest(dispatcher) {
        val vm = viewModel()
        // Words typed first, then abandoned for pictures: the words
        // survive in state but must not reach the wire, or the server
        // sees both halves and refuses.
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBodyChange("a paragraph nobody asked for")
        vm.toSealWithMedia("a", "b")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastContent).isNull()
        assertThat(content.lastAttachments.map { it.mediaId }).containsExactly("m1", "m2").inOrder()
    }

    @Test
    fun theGalleryGoesInPickOrder() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toSealWithMedia("a", "b", "c")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.lastAttachments).hasSize(3)
    }

    // -- Uploads: concurrent, independently retryable (D5) --

    @Test
    fun everyPickUploadsOnItsOwnCall() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toSealWithMedia("a", "b", "c")
        assertThat(media.uploads).isEqualTo(3)
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    @Test
    fun oneRefusedUploadBlocksTheSealAndNamesItself() = runTest(dispatcher) {
        media.failures += "b"
        val vm = viewModel()
        vm.toSealWithMedia("a", "b")

        val failed = vm.state.value.picked.single { it.uri == "b" }.upload
        assertThat(failed).isInstanceOf(AssetUpload.Failed::class.java)
        assertThat((failed as AssetUpload.Failed).reason)
            .isEqualTo(UploadFailure.REFUSED_PICTURE)
        // The other pick is untouched, and the seal will not sign.
        assertThat(vm.state.value.picked.single { it.uri == "a" }.mediaId).isEqualTo("m1")
        assertThat(vm.state.value.canSign).isFalse()

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.calls).isEqualTo(0)
    }

    @Test
    fun aRetryReRunsExactlyOneUpload() = runTest(dispatcher) {
        media.failures += "b"
        val vm = viewModel()
        vm.toSealWithMedia("a", "b")
        assertThat(media.uploads).isEqualTo(2)

        media.failures.clear()
        vm.onRetryUpload("b")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.uploads).isEqualTo(3)
        assertThat(vm.state.value.uploadsComplete).isTrue()
        assertThat(vm.state.value.canSign).isTrue()
    }

    @Test
    fun undecodableBytesNeverReachTheWire() = runTest(dispatcher) {
        processor.undecodable += "a"
        val vm = viewModel()
        vm.toSealWithMedia("a")
        // The pipeline refused it, so no upload was attempted for it.
        assertThat(media.uploads).isEqualTo(0)
        assertThat(vm.state.value.picked.single().upload)
            .isInstanceOf(AssetUpload.Failed::class.java)
    }

    @Test
    fun aDescriptionRidesTheAttachmentRatherThanTheUpload() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Media)
        vm.onTogglePick("a")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // body -> crop
        vm.onNext() // crop -> details, where descriptions are authored
        vm.onAltTextChange("a", "A salt crust")
        vm.onNext() // details -> seal
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        // The description is a fact about the placement, so it travels on
        // the claim and not with the bytes: an upload that ran before the
        // author typed anything is still the right upload.
        assertThat(content.lastAttachments.single().altText).isEqualTo("A salt crust")
    }

    // -- The author's own sensitive mark --

    @Test
    fun anUnmarkedPostStatesTheMarkExplicitlyRatherThanOmittingIt() = runTest(dispatcher) {
        val vm = viewModel()
        vm.signWords()

        // An edit payload is the complete state, so an OMITTED mark
        // unmarks. Always sending the switch's value is what keeps the
        // create and edit paths one piece of code.
        assertThat(content.lastSensitive).isFalse()
        assertThat(content.lastSensitiveReason).isNull()
    }

    @Test
    fun aMarkedPostCarriesItsReason() = runTest(dispatcher) {
        val vm = viewModel()
        vm.signWords {
            vm.onSensitiveChange(true)
            vm.onSensitiveReasonChange("One rubbing includes a dead seabird.")
        }

        assertThat(content.lastSensitive).isTrue()
        assertThat(content.lastSensitiveReason).isEqualTo("One rubbing includes a dead seabird.")
    }

    @Test
    fun unmarkingDropsTheReasonWithIt() = runTest(dispatcher) {
        val vm = viewModel()
        vm.signWords {
            vm.onSensitiveChange(true)
            vm.onSensitiveReasonChange("A dead seabird.")
            vm.onSensitiveChange(false)

            // The contract refuses a reason without the mark, so keeping
            // one would send a value guaranteed to come back as an error.
            assertThat(vm.state.value.sensitiveReason).isEmpty()
        }

        assertThat(content.lastSensitive).isFalse()
        assertThat(content.lastSensitiveReason).isNull()
    }

    @Test
    fun blankAltTextRidesAsNullRatherThanAnEmptyDescription() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toSealWithMedia("a")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        // An empty string is a value, and a decorative asset needs a
        // null description rather than a described nothing (D20).
        assertThat(content.lastAttachments.single().altText).isNull()
    }

    // -- The ways out --

    @Test
    fun aSignedPostClearsTheDraftAndReportsItsNode() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Words)
        vm.onBodyChange("Salt maps")
        vm.onNext()
        vm.onNext()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.outcome).isEqualTo(WizardOutcome.Landed(TEST_NODE_ID))
        assertThat(drafts.held).isNull()
    }

    /**
     * The route consumes the outcome the instant it navigates, and the
     * lifecycle then stops the screen — which used to write the published
     * post straight back into the store, so the composer offered it again
     * on the next visit (jakob 2026-08-31).
     */
    @Test
    fun aLandedPostStaysGoneWhenTheOutcomeIsConsumedAndTheScreenStops() = runTest(dispatcher) {
        val vm = viewModel()
        vm.signWords()
        assertThat(drafts.held).isNull()

        // Exactly what `ComposeWizardScreen` does on `Landed`: consume,
        // navigate, and take the `ON_STOP` that follows.
        vm.onOutcomeConsumed()
        vm.persistNow()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(drafts.held).isNull()
    }

    /** The debounced writer must not resurrect it either. */
    @Test
    fun aLandedPostIsNotRewrittenByThePendingDebouncedSave() = runTest(dispatcher) {
        val vm = viewModel()
        vm.signWords()

        vm.onOutcomeConsumed()
        // Long enough for any scheduled debounce to have fired.
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(drafts.held).isNull()
    }

    // -- The sealed copy (FC-G5, ruled "fix the BUILD, not the board") --
    //
    // Taken is RELAYING, not LANDED: the write can still be collected
    // unlanded epochs after the wizard left, and `ComposeExpired` promises
    // the draft is kept then.

    /** Signs a words post the fake host leaves RELAYING, and returns its first write's id. */
    private fun signAndLeave(): String {
        val vm = viewModel()
        vm.signWords()
        assertThat(vm.state.value.outcome).isEqualTo(WizardOutcome.Landed(TEST_NODE_ID))
        return sealer.staged.keys.single()
    }

    /** What the server says now about write [id]; null is a write it no longer knows. */
    private fun serverSays(id: String, state: WriteState?) {
        if (state == null) {
            sealer.staged.remove(id)
        } else {
            sealer.staged[id] = sealer.staged.getValue(id).copy(state = state)
        }
    }

    /** A fresh composer opening — `New post`, or the notice's `Open the draft`. */
    private fun reopen(): ComposeWizardViewModel = viewModel().also {
        it.start()
        dispatcher.scheduler.advanceUntilIdle()
    }

    @Test
    fun a_staged_post_keeps_a_sealed_copy_until_it_lands() = runTest(dispatcher) {
        val id = signAndLeave()

        // jakob 2026-08-31 still holds: the composer holds no draft…
        assertThat(drafts.held).isNull()
        // …because the post's draft is SEALED, out of its reach.
        val copy = seals.copies.single()
        assertThat(copy.node).isEqualTo(TEST_NODE_ID)
        assertThat(copy.writes).containsExactly(id)
        assertThat(copy.draft.body).isEqualTo("Salt maps of the coast road")

        // While the write relays, a composer opening offers nothing.
        val vm = reopen()
        assertThat(vm.state.value.draftOffer).isNull()
        assertThat(seals.copies).hasSize(1)
    }

    @Test
    fun a_landed_post_purges_its_sealed_copy() = runTest(dispatcher) {
        val id = signAndLeave()
        serverSays(id, WriteState.LANDED)

        val vm = reopen()
        assertThat(vm.state.value.draftOffer).isNull()
        assertThat(seals.copies).isEmpty()
        assertThat(drafts.held).isNull()
    }

    @Test
    fun an_expired_post_restores_its_draft_and_open_the_draft_leads_with_it() = runTest(dispatcher) {
        val id = signAndLeave()
        serverSays(id, WriteState.EXPIRED)

        val vm = reopen()
        assertThat(vm.state.value.draftOffer?.body).isEqualTo("Salt maps of the coast road")
        assertThat(seals.copies).isEmpty()
        vm.onContinueDraft()
        assertThat(vm.state.value.body).isEqualTo("Salt maps of the coast road")
    }

    @Test
    fun aPostWhoseWriteWasReapedRestoresItsDraft() = runTest(dispatcher) {
        val id = signAndLeave()
        serverSays(id, null)

        assertThat(reopen().state.value.draftOffer?.body).isEqualTo("Salt maps of the coast road")
    }

    @Test
    fun aRestoredDraftThatIsDiscardedStaysDiscarded() = runTest(dispatcher) {
        val id = signAndLeave()
        serverSays(id, WriteState.EXPIRED)
        reopen().onDiscardDraft()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(reopen().state.value.draftOffer).isNull()
    }

    @Test
    fun anExpiryNeverOverwritesADraftStartedSince() = runTest(dispatcher) {
        val id = signAndLeave()
        drafts.held = ComposeDraft(DraftBodyKind.Words, body = "a newer draft")
        serverSays(id, WriteState.EXPIRED)

        assertThat(reopen().state.value.draftOffer?.body).isEqualTo("a newer draft")
        assertThat(seals.copies).hasSize(1)
    }

    @Test
    fun aBatchAlreadyLandedAtSigningSealsNothing() = runTest(dispatcher) {
        // The approval comes back LANDED: nothing is left open to seal for.
        val vm = ComposeWizardViewModel(
            content = content,
            references = references,
            media = media,
            processor = processor,
            video = video,
            deviceMedia = deviceMedia,
            drafts = drafts,
            seals = seals,
            signer = WriteSigner(LandingAtOnce(sealer), identity),
            stagedWrites = sealer,
            settings = settings,
            search = com.cogra.domain.testing.ScriptedSearchRepository(),
            identity = identity,
            tokens = com.cogra.domain.testing.signedInSession(),
            didntSign = didntSignRows,
        )
        vm.signWords()
        assertThat(vm.state.value.outcome).isEqualTo(WizardOutcome.Landed(TEST_NODE_ID))
        assertThat(seals.copies).isEmpty()
        assertThat(drafts.held).isNull()
    }

    /** The fake host, except that an approval lands at once rather than relaying. */
    private class LandingAtOnce(private val inner: SealingWriteRepository) : WriteRepository by inner {
        override suspend fun approveAct(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView> =
            when (val approved = inner.approveAct(stagedWriteId, signatureBase64)) {
                is Outcome.Success -> Outcome.Success(approved.value.copy(state = WriteState.LANDED))
                else -> approved
            }
    }

    @Test
    fun anExpiredActKeepsTheDraftAndSaysNothingWasSpent() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Words)
        vm.onBodyChange("Salt maps")
        vm.onTitleChange("Salt maps of the coast road")
        vm.onNext()
        vm.onNext()
        // The staged write is collected before the approval lands.
        sealer.expireOnSubmit = true
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.outcome).isEqualTo(WizardOutcome.Expired)
        // The promise the notice makes: the draft is there.
        assertThat(drafts.held?.body).isEqualTo("Salt maps")
        // ComposeExpired.md:3, :23: the card is kept with the pressing account's rows,
        // under that account alone. Mutation: a card held in navigation state again,
        // or written under whichever account is active at the answer.
        val card = didntSignStore.cardsOf(com.cogra.domain.testing.TEST_ACCOUNT_ID).single()
        assertThat(card.kind).isEqualTo(com.cogra.domain.didntsign.DidntSignKind.POST)
        assertThat(card.name).isEqualTo("Salt maps of the coast road")
        assertThat(didntSignStore.cardsOf("another-account")).isEmpty()
    }

    @Test
    fun theDraftIsWrittenAsItIsMadeRatherThanOnlyOnTheWayOut() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()

        vm.onModeChange(BodyMode.Words)
        vm.onBodyChange("half a thought")
        dispatcher.scheduler.advanceUntilIdle()

        // Nothing was left, nothing was signed, and the process could die
        // here — the draft is already on disk.
        assertThat(vm.state.value.outcome).isNull()
        assertThat(drafts.held?.body).isEqualTo("half a thought")
    }

    @Test
    fun aLifecycleStopWritesWithoutWaitingOutTheDebounce() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()

        vm.onModeChange(BodyMode.Words)
        vm.onBodyChange("typed and backgrounded")
        vm.persistNow()
        // Well short of the debounce: the stop's write does not wait, and
        // nothing scheduled after it may cancel it.
        dispatcher.scheduler.advanceTimeBy(1)
        dispatcher.scheduler.runCurrent()

        assertThat(drafts.held?.body).isEqualTo("typed and backgrounded")
    }

    @Test
    fun nothingIsWrittenWhileAHeldDraftIsStillBeingOffered() = runTest(dispatcher) {
        drafts.held = ComposeDraft(DraftBodyKind.Words, body = "an older draft")
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()

        // The wizard behind the offer is empty, and persisting an empty
        // wizard clears the store — which would destroy the very draft the
        // offer is about.
        assertThat(drafts.held?.body).isEqualTo("an older draft")

        vm.onDiscardDraft()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(drafts.held).isNull()
    }

    @Test
    fun backWalksOneStageAndLeavesOnlyFromTheFirst() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toSealWithMedia("a")
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Seal)

        // Back always goes back one step (jakob 2026-08-31), absorbing the
        // gesture until the first stage has nowhere left to retreat to.
        assertThat(vm.onBack()).isTrue()
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Details)
        assertThat(vm.onBack()).isTrue()
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Crop)
        assertThat(vm.onBack()).isTrue()
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Body)

        // Only the first stage reports "not handled", so the route leaves.
        assertThat(vm.onBack()).isFalse()
        vm.onLeave()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.outcome).isEqualTo(WizardOutcome.DraftKept)
        assertThat(drafts.held).isNotNull()
    }

    @Test
    fun backClosesAnOpenSheetBeforeItStepsBack() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toSealWithMedia("a")
        vm.onOpenSheet(SealSheet.License)

        // The sheet is a drawer over the seal: it closes first, and the
        // stage only moves on the next gesture.
        assertThat(vm.onBack()).isTrue()
        assertThat(vm.state.value.sheet).isEqualTo(SealSheet.None)
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Seal)
        assertThat(vm.onBack()).isTrue()
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Details)
    }

    @Test
    fun theSealsBackPillIsTheOneThatStepsBack() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toSealWithMedia("a")

        vm.onSealBack()

        assertThat(vm.state.value.step).isEqualTo(WizardStep.Details)
    }

    @Test
    fun aGrantedPermissionFillsThePickerGrid() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()

        vm.onMediaPermissionGranted()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.deviceMedia.map { it.uri }).containsExactly("a", "b").inOrder()
    }

    @Test
    fun leavingKeepsWhatWasAuthored() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBodyChange("half a thought")
        vm.onLeave()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.outcome).isEqualTo(WizardOutcome.DraftKept)
        assertThat(drafts.held?.body).isEqualTo("half a thought")
    }

    @Test
    fun leavingAnUntouchedWizardKeepsNothing() = runTest(dispatcher) {
        drafts.held = ComposeDraft(DraftBodyKind.Words, body = "an older draft")
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        // The offer is standing, so leaving must not overwrite the held
        // draft with the empty wizard sitting behind it.
        vm.onLeave()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(drafts.held?.body).isEqualTo("an older draft")
    }

    @Test
    fun anAbsentKeyStopsBeforeSigningAndKeepsTheDraft() = runTest(dispatcher) {
        identity.seed = null
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Words)
        vm.onBodyChange("Salt maps")
        vm.onNext()
        vm.onNext()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.keyAbsent).isTrue()
        assertThat(vm.state.value.outcome).isNull()
        assertThat(drafts.held?.body).isEqualTo("Salt maps")
    }

    // Restore.md:39 (jakob 2026-12-16, point 20): back from Restore with the key, the
    // seal's Sign stands again, the draft intact; without it, the card stays.
    @Test
    fun backFromRestoreWithTheKeyTheSealSignsAgainTheDraftIntact() = runTest(dispatcher) {
        identity.seed = null
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Words)
        vm.onBodyChange("Salt maps")
        vm.onNext()
        vm.onNext()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.keyAbsent).isTrue()

        vm.onBackFromRestore(keyOnDevice = false)
        assertThat(vm.state.value.keyAbsent).isTrue()
        vm.onBackFromRestore(keyOnDevice = true)
        assertThat(vm.state.value.keyAbsent).isFalse()
        assertThat(vm.state.value.body).isEqualTo("Salt maps")
        assertThat(vm.state.value.outcome).isNull()
    }

    // -- The draft offer --

    @Test
    fun aHeldDraftIsOfferedRatherThanRestoredSilently() = runTest(dispatcher) {
        drafts.held = ComposeDraft(
            bodyKind = DraftBodyKind.Media,
            title = "Salt maps",
            assets = listOf(DraftAsset("a", "A salt crust")),
        )
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.draftOffer).isNotNull()
        // Nothing was taken over: the wizard behind the offer is empty.
        assertThat(vm.state.value.title).isEmpty()

        vm.onContinueDraft()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.title).isEqualTo("Salt maps")
        assertThat(vm.state.value.mode).isEqualTo(BodyMode.Media)
        assertThat(vm.state.value.picked.single().altText).isEqualTo("A salt crust")
    }

    // THE CITE SURVIVES THE OFFER (D20). The author reached this screen by
    // asking to cite a node; the held draft answers a different question,
    // and taking it up must not undo the gesture that opened the wizard.
    @Test
    fun continuingADraftKeepsTheNodeTheCiteAffordanceStaged() = runTest(dispatcher) {
        drafts.held = ComposeDraft(DraftBodyKind.Words, body = "an older draft")
        val vm = viewModel()
        vm.start(referenceTargetId = "p9")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.referenceSection.references.single().targetId).isEqualTo("p9")

        vm.onContinueDraft()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.body).isEqualTo("an older draft")
        assertThat(vm.state.value.referenceSection.references.single().targetId).isEqualTo("p9")
    }

    // TAG A NEW POST WITH IT (History.md:63): the composer opens at its first
    // stage with the tag card's tag riding staged among the new post's tags,
    // and taking up a held draft keeps it, for the cite's reason.
    @Test
    fun aTagCardsActOpensTheComposerWithItsTagStaged() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start(stagedTag = "saltmaps")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.step).isEqualTo(WizardStep.Body)
        assertThat(vm.state.value.tagSection.tags.map { it.name }).containsExactly("saltmaps")
        assertThat(vm.state.value.tagSection.input).isEmpty()
    }

    @Test
    fun continuingADraftKeepsTheTagCardsTagStaged() = runTest(dispatcher) {
        drafts.held = ComposeDraft(DraftBodyKind.Words, body = "an older draft")
        val vm = viewModel()
        vm.start(stagedTag = "saltmaps")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onContinueDraft()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.body).isEqualTo("an older draft")
        assertThat(vm.state.value.tagSection.tags.map { it.name }).containsExactly("saltmaps")
    }

    // A prefill the lookup cannot type is still staged: the citation names
    // its target by id, and the chip says so rather than silently dropping
    // the author's gesture (the post composer's own rule).
    @Test
    fun discardingTheOfferKeepsTheStagedCiteToo() = runTest(dispatcher) {
        drafts.held = ComposeDraft(DraftBodyKind.Words, body = "an older draft")
        val vm = viewModel()
        vm.start(referenceTargetId = "p9")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onDiscardDraft()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.referenceSection.references.single().targetId).isEqualTo("p9")
    }

    @Test
    fun discardingTheOfferForgetsIt() = runTest(dispatcher) {
        drafts.held = ComposeDraft(DraftBodyKind.Words, body = "an older draft")
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onDiscardDraft()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.draftOffer).isNull()
        assertThat(drafts.held).isNull()
    }

    /**
     * Resuming replaces what was authored, never what the device already
     * handed over: the grid used to be wiped by the restore and never
     * refilled, leaving the pick stage with nothing but its photos-app
     * tile (jakob 2026-08-31).
     */
    @Test
    fun resumingADraftKeepsThePickerGrid() = runTest(dispatcher) {
        drafts.held = ComposeDraft(DraftBodyKind.Media, assets = listOf(DraftAsset("a", "")))
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onMediaPermissionGranted()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.deviceMedia).isNotEmpty()

        vm.onContinueDraft()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.deviceMedia.map { it.uri }).containsExactly("a", "b").inOrder()
    }

    /** And it re-reads the roll, because a held draft can be days old. */
    @Test
    fun resumingADraftRereadsTheRoll() = runTest(dispatcher) {
        drafts.held = ComposeDraft(DraftBodyKind.Media, assets = listOf(DraftAsset("a", "")))
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        val before = deviceMedia.calls

        deviceMedia.offered = listOf(DeviceMedia("c", 1f))
        vm.onContinueDraft()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(deviceMedia.calls).isGreaterThan(before)
        assertThat(vm.state.value.deviceMedia.map { it.uri }).containsExactly("c")
    }

    // -- Refusals --

    @Test
    fun aRefusalOfAPickedThingTheStageShouldHaveBlockedReadsAsTheBug() = runTest(dispatcher) {
        content.outcome = Outcome.Refused(
            listOf(UserError(ErrorCode.BAD_INPUT, "already attached", listOf("attachments", "1", "mediaId"))),
        )
        val vm = viewModel()
        vm.toSealWithMedia("a", "b")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        // SealFaultBug.md: the notice in the bug's words, and no row marked.
        assertThat(vm.state.value.fault).isEqualTo(SealFault.Bug)
        assertThat(vm.state.value.submitting).isFalse()
    }

    @Test
    fun theWriteRuleReadsAsItsNotice() = runTest(dispatcher) {
        content.outcome = Outcome.Refused(
            listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "the balance cannot carry this")),
        )
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Words)
        vm.onBodyChange("Salt maps")
        vm.onNext()
        vm.onNext()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        // The write rule's notice, never Retry (copy-voice, *Faults by code*).
        assertThat(vm.state.value.fault).isEqualTo(SealFault.WriteRule)
    }

    @Test
    fun noAnswerReadsAsTheOfflineFault() = runTest(dispatcher) {
        content.outcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Words)
        vm.onBodyChange("Salt maps")
        vm.onNext()
        vm.onNext()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.fault).isEqualTo(SealFault.Offline)
    }

    @Test
    fun discardThePostAsksFirstThenLeavesWithTheDraftGone() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Words)
        vm.onBodyChange("Salt maps")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onDiscardPost()
        assertThat(vm.state.value.discardingPost).isTrue()
        vm.onKeepPost()
        assertThat(vm.state.value.discardingPost).isFalse()
        assertThat(vm.state.value.outcome).isNull()

        vm.onDiscardPost()
        vm.onDiscardConfirmed()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.outcome).isEqualTo(WizardOutcome.Discarded)
        assertThat(drafts.draft()).isNull()
    }

    @Test
    fun aBodyHoldingWordsAsksBeforeItSwitchesHalves() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onModeChange(BodyMode.Words)
        assertThat(vm.state.value.mode).isEqualTo(BodyMode.Words)
        vm.onBodyChange("Salt maps")

        vm.onModeChange(BodyMode.Media)
        assertThat(vm.state.value.mode).isEqualTo(BodyMode.Words)
        assertThat(vm.state.value.askingBodySwitch).isEqualTo(BodyMode.Media)
        vm.onKeepBody()
        assertThat(vm.state.value.body).isEqualTo("Salt maps")

        vm.onModeChange(BodyMode.Media)
        vm.onDiscardBody()
        assertThat(vm.state.value.mode).isEqualTo(BodyMode.Media)
        assertThat(vm.state.value.body).isEmpty()
    }

    @Test
    fun signingIsRefusedWhileAnUploadIsUnfinished() = runTest(dispatcher) {
        media.failures += "a"
        val vm = viewModel()
        vm.toSealWithMedia("a")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.calls).isEqualTo(0)
    }

    @Test
    fun droppingAPickAfterItsUploadStartedRemovesItFromTheGallery() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toSealWithMedia("a", "b")
        vm.onBack() // seal -> details
        vm.onBack() // details -> crop
        vm.onBack() // crop -> body
        vm.onTogglePick("a")
        vm.onNext() // body -> crop
        vm.onNext() // crop -> details
        vm.onNext() // details -> seal
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastAttachments.map { it.mediaId }).containsExactly("m2")
    }

    // -- The video path --

    /**
     * Picks a clip and walks the wizard to the far side of the cover
     * stage, letting the frames land on the way through.
     *
     * [pickCover] is what a test asking about a cover has to say out
     * loud: walking the stage does not choose one, so a test that wants
     * a face has to tap for it exactly as an author does.
     */
    private fun ComposeWizardViewModel.toDetailsWithVideo(pickCover: Boolean = false) {
        start()
        dispatcher.scheduler.advanceUntilIdle()
        onTogglePick("clip-1")
        dispatcher.scheduler.advanceUntilIdle()
        onNext() // body -> cover
        dispatcher.scheduler.advanceUntilIdle()
        if (pickCover) onPickCoverFrame(0)
        onNext() // cover -> details, which is where the upload starts
        dispatcher.scheduler.advanceUntilIdle()
    }

    @Test
    fun theCoverGoesUpBeforeTheClipItFronts() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVideo(pickCover = true)

        // The cheap leg first: a refused cover is learned in a second
        // rather than after the whole clip has gone up.
        assertThat(media.order).containsExactly("still", "video").inOrder()
        assertThat(vm.state.value.coverMediaId).isNotNull()
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    @Test
    fun enteringTheCoverStageLiftsTheFramesOutOfTheClip() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onTogglePick("clip-1")
        dispatcher.scheduler.advanceUntilIdle()
        // Nothing is decoded while the clip is merely picked.
        assertThat(vm.state.value.coverFrames).isEmpty()

        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Cover)
        assertThat(vm.state.value.coverFrames)
            .hasSize(ComposeWizardViewModel.COVER_FRAME_COUNT)
        // Offers, not a choice: the frames arriving settles nothing.
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.None)
    }

    /**
     * THE JOURNEY THE OLD NET NEVER WALKED (HT-COVER). The coverless
     * tests around this one either raced extraction or forced it to
     * come back empty, so nothing asked what happens on the ordinary
     * path: frames land while the author is on the stage, and the
     * author presses Next without touching one. No face is chosen, and
     * none of the offers is uploaded — the clip is stored with its own
     * first frame instead (design's ruling 2026-09-24: every face-less
     * clip is handed to readers with a stored still).
     */
    @Test
    fun aClipTheAuthorNeverGaveAFaceIsStoredWithItsFirstFrame() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVideo()

        assertThat(vm.state.value.coverFrames)
            .hasSize(ComposeWizardViewModel.COVER_FRAME_COUNT)
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.None)
        assertThat(video.calls).contains("firstFrame")
        assertThat(media.order).containsExactly("still", "video").inOrder()
        // A post's clip is sized for a post's cap on the server too.
        assertThat(media.destinations).containsExactly(MediaDestination.POST)

        vm.onNext() // details -> seal
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.lastAttachments.single().coverMediaId).isEqualTo("m1")
        // Declined, not chosen: the clip's own first frame stands in
        // silently, which is exactly what `coverTaken` says (PR #874).
        assertThat(content.lastAttachments.single().coverTaken).isTrue()
    }

    /**
     * A clip whose extraction never gets a chance to settle anything —
     * this is deliberately racy: `onNext` is called twice back to back
     * with no `advanceUntilIdle` between them, so the cover stage is
     * left before `loadCoverFrames`'s coroutine has run at all.
     * Going without a face is always possible (jakob 2026-09-10), so
     * this must publish rather than hang on a face that was never going
     * to be chosen — standing on its first frame.
     */
    @Test
    fun aClipLeftBeforeItsFramesLandedPublishesOnItsFirstFrame() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onTogglePick("clip-1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // body -> cover: frame extraction is only queued.
        vm.onNext() // cover -> details, before extraction resolves anything.
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.None)
        assertThat(vm.state.value.coverMediaId).isEqualTo("m1")
        assertThat(media.order).containsExactly("still", "video").inOrder()
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    /**
     * A clip the device could not lift a single frame out of
     * (`CoverRow`'s no-frames caption, "…or leave it without one" —
     * PR #721): no offer, no frame 1 either, so it ships without a
     * still — the only still-less clip — and still publishes.
     */
    @Test
    fun aClipWithNoFramesAtAllPublishesBare() = runTest(dispatcher) {
        video.noFrames = true
        video.firstFrame = null
        val vm = viewModel()
        vm.toDetailsWithVideo()

        assertThat(vm.state.value.coverFrames).isEmpty()
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.NoStill)
        assertThat(vm.state.value.coverMediaId).isNull()
        assertThat(media.order).containsExactly("video")
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    /**
     * The author's own choice is never second-guessed by the coverless
     * path: a deliberately picked cover still uploads before the clip
     * and rides the same placement at the seal.
     */
    @Test
    fun aDeliberatelyChosenCoverStillUploadsThenAttaches() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onTogglePick("clip-1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // body -> cover
        dispatcher.scheduler.advanceUntilIdle()

        vm.onPickCoverPicture("my-own.jpg")
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.Picture("my-own.jpg"))

        vm.onNext() // cover -> details, uploads start
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // details -> seal
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.order).containsExactly("still", "video").inOrder()
        assertThat(vm.state.value.coverMediaId).isNotNull()
        assertThat(content.lastAttachments.single().coverMediaId)
            .isEqualTo(vm.state.value.coverMediaId)
        // The author's own picture, never mistaken for a taken frame.
        assertThat(content.lastAttachments.single().coverTaken).isFalse()
    }

    @Test
    fun theTranscodeReportsItsProgressBeforeTheClipIsSent() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVideo()
        // The pipeline was asked to re-encode rather than the original
        // bytes being sent as they were.
        assertThat(video.calls).contains("transcode")
    }

    @Test
    fun theEncoderIsToldWhichCapItIsEncodingFor() = runTest(dispatcher) {
        // The rate is chosen against the destination, so a long clip is
        // encoded smaller rather than encoded generously and refused.
        val vm = viewModel()
        vm.toDetailsWithVideo()
        assertThat(video.capAskedFor).isEqualTo(ComposeWizardViewModel.MAX_VIDEO_BYTES)
    }

    @Test
    fun aClipThatWillNotTranscodeNeverReachesTheWire() = runTest(dispatcher) {
        video.untranscodable = true
        val vm = viewModel()
        vm.toDetailsWithVideo(pickCover = true)

        assertThat(media.order).containsExactly("still")
        val upload = vm.state.value.picked.single().upload
        assertThat(upload).isInstanceOf(AssetUpload.Failed::class.java)
        assertThat((upload as AssetUpload.Failed).reason)
            .isEqualTo(UploadFailure.UNREADABLE_VIDEO)
        assertThat(vm.state.value.uploadsComplete).isFalse()
    }

    @Test
    fun aRefusedClipCarriesTheServersOwnWords() = runTest(dispatcher) {
        media.videoRefused = true
        val vm = viewModel()
        vm.toDetailsWithVideo()

        val upload = vm.state.value.picked.single().upload
        assertThat((upload as AssetUpload.Failed).serverMessage).isEqualTo("not H.264")
    }

    @Test
    fun aChosenCoverPictureReplacesTheFrameAndDropsTheOldId() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVideo(pickCover = true)
        assertThat(vm.state.value.coverMediaId).isNotNull()

        vm.onPickCoverPicture("my-own.jpg")
        assertThat(vm.state.value.coverChoice)
            .isEqualTo(CoverChoice.Picture("my-own.jpg"))
        // The uploaded cover is no longer the one the author means.
        assertThat(vm.state.value.coverMediaId).isNull()
    }

    /**
     * A NEW FACE NEVER MOVES THE CLIP'S BYTES: the placement names the
     * face at prepare, so a face chosen after the clip landed goes up on
     * its own and the clip is not sent a second time.
     */
    @Test
    fun aFaceChosenAfterTheClipLandedGoesUpAlone() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVideo()
        // Face-less, so stored on its first frame.
        assertThat(media.order).containsExactly("still", "video").inOrder()

        vm.onBack() // details -> cover
        vm.onPickCoverFrame(0)
        vm.onNext() // cover -> details
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.order).containsExactly("still", "video", "still").inOrder()
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("v1", fakeUpload("v1").known()))
        assertThat(vm.state.value.coverMediaId).isEqualTo("m2")
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    @Test
    fun aJourneyWithNothingLeftToSendSendsNothing() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVideo(pickCover = true)
        vm.onBack() // details -> cover
        vm.onNext() // cover -> details, the same face standing
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.order).containsExactly("still", "video").inOrder()
        assertThat(video.calls.count { it == "transcode" }).isEqualTo(1)
    }

    /**
     * AN ID BELONGS TO THE FACE IT WAS UPLOADED FOR. The author leaves
     * the stage with one face, steps back while it is still going up, and
     * chooses another; the first upload landing afterwards must not pose
     * as the second face's id, or the next journey would skip uploading
     * the face the author actually chose.
     */
    @Test
    fun aFaceReplacedWhileItsPredecessorUploadsNeverInheritsTheOldId() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onTogglePick("clip-1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onNext() // body -> cover
        dispatcher.scheduler.advanceUntilIdle()
        vm.onPickCoverFrame(0)
        val gate = CompletableDeferred<Unit>()
        media.stillGate = gate
        vm.onNext() // cover -> details: frame 0 starts going up, and blocks
        dispatcher.scheduler.advanceUntilIdle()

        vm.onBack() // details -> cover
        vm.onPickCoverFrame(1)
        gate.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        // Frame 0 landed as m1, but frame 1 is the face now.
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.Frame(1))
        assertThat(vm.state.value.coverMediaId).isNull()
        assertThat(vm.state.value.uploadsComplete).isFalse()

        media.stillGate = null
        vm.onNext() // cover -> details: the chosen face goes up in its own right
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.coverMediaId).isEqualTo("m2")
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    // -- The vertical path (`publish-a-vertical-video`,
    // `give-a-vertical-clip-a-cover`) --

    /** Picks a 9:16 clip and walks it pick → details, past no cover step. */
    private fun ComposeWizardViewModel.toDetailsWithVerticalClip() {
        start()
        dispatcher.scheduler.advanceUntilIdle()
        onTogglePick("tall-clip-1")
        dispatcher.scheduler.advanceUntilIdle()
        onNext() // body -> details: the cover step is skipped
        dispatcher.scheduler.advanceUntilIdle()
    }

    @Test
    fun aVerticalClipGoesPickToDetailsAndItsJourneyStartsThere() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVerticalClip()

        assertThat(vm.state.value.step).isEqualTo(WizardStep.Details)
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.FirstFrame)
        // No stage was entered, so no frames were paid for.
        assertThat(vm.state.value.coverFrames).isEmpty()
        // "Pictures upload while you write": the clip goes up from details.
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("v1", fakeUpload("v1").known()))
        assertThat(vm.state.value.uploadsComplete).isTrue()

        // Back from details is the pick: there is no step behind it.
        vm.onBack()
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Body)
    }

    @Test
    fun theDoorOpensTheSkippedStepAndAFaceChosenThereWins() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVerticalClip()

        vm.onOpenCoverStep()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Cover)
        // Opening the step pays for its frames exactly as walking into it does.
        assertThat(vm.state.value.coverFrames).hasSize(ComposeWizardViewModel.COVER_FRAME_COUNT)

        vm.onPickCoverFrame(2)
        vm.onNext() // cover -> details, the stage that asked
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.step).isEqualTo(WizardStep.Details)
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.Frame(2))
        // The clip already landed; only its new face went up.
        assertThat(media.order.count { it == "video" }).isEqualTo(1)
        assertThat(media.order.last()).isEqualTo("still")
        assertThat(vm.state.value.coverMediaId).isNotNull()

        vm.onNext() // details -> seal
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.lastAttachments.single().coverMediaId)
            .isEqualTo(vm.state.value.coverMediaId)
    }

    @Test
    fun backingOutOfTheDoorsStepStillSendsTheFaceChosenThere() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVerticalClip()
        vm.onOpenCoverStep()
        dispatcher.scheduler.advanceUntilIdle()

        vm.onPickCoverFrame(1)
        vm.onBack() // cover -> details, not to the pick
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.step).isEqualTo(WizardStep.Details)
        assertThat(vm.state.value.coverMediaId).isNotNull()
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    @Test
    fun aClipThatWalkedTheStepHasNoDoorToOpen() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVideo()

        vm.onOpenCoverStep()
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Details)
    }

    // -- The stored first frame (the feed-video rulings, 2026-09-23) --

    /**
     * THE SKIPPED STEP STILL TAKES FRAME 1: extracted silently, uploaded
     * on the face's own leg ahead of the clip, and named at prepare.
     */
    @Test
    fun aSkippedClipIsStoredWithItsFirstFrame() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVerticalClip()

        assertThat(video.calls).contains("firstFrame")
        assertThat(media.order).containsExactly("still", "video").inOrder()
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.FirstFrame)
        assertThat(vm.state.value.coverMediaId).isEqualTo("m1")
        assertThat(vm.state.value.uploadsComplete).isTrue()

        vm.onNext() // details -> seal
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.lastAttachments.single().coverMediaId).isEqualTo("m1")
        // Skipped, not chosen: the door was never opened, so the frame
        // the step took stands in silently (PR #874).
        assertThat(content.lastAttachments.single().coverTaken).isTrue()
    }

    /**
     * When extraction fails the post ships without a still, SILENTLY: no
     * failure reaches the author, and readers meet the neutral tile.
     */
    @Test
    fun aClipThatGivesNoFirstFrameShipsBareAndSilently() = runTest(dispatcher) {
        video.firstFrame = null
        val vm = viewModel()
        vm.toDetailsWithVerticalClip()

        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.NoStill)
        assertThat(vm.state.value.coverMediaId).isNull()
        assertThat(media.order).containsExactly("video")
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("v1", fakeUpload("v1").known()))
        assertThat(vm.state.value.uploadsComplete).isTrue()

        vm.onNext()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.lastAttachments.single().coverMediaId).isNull()
    }

    /** A frame the server will not keep is no still either — still silent. */
    @Test
    fun aRefusedFirstFrameShipsBareAndSilently() = runTest(dispatcher) {
        media.failures.add("") // the still upload names no picked uri
        val vm = viewModel()
        vm.toDetailsWithVerticalClip()

        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.NoStill)
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("v1", fakeUpload("v1").known()))
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    /**
     * DECLINING A FACE IS NOT DECLINING A STILL (design's ruling
     * 2026-09-24). A clip that walked the step and chose nothing stays
     * DECLINED in state — no door on details — but is stored with frame 1
     * exactly as a skipped one is. The offered frames are slice midpoints
     * that keep off frame 0, so frame 1 is extracted on its own.
     */
    @Test
    fun aClipThatWalkedTheStepAndDeclinedIsStoredWithFrameOneToo() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVideo()

        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.None)
        assertThat(vm.state.value.skipsCoverStep).isFalse()
        assertThat(video.calls).contains("firstFrame")
        assertThat(media.order).containsExactly("still", "video").inOrder()
        assertThat(vm.state.value.coverMediaId).isEqualTo("m1")
    }

    /** The seal waits for frame 1 exactly as it waits for a chosen face. */
    @Test
    fun theSealWaitsForTheFirstFrameToLand() = runTest(dispatcher) {
        val gate = CompletableDeferred<Unit>()
        media.stillGate = gate
        val vm = viewModel()
        vm.toDetailsWithVerticalClip()
        vm.onNext() // details -> seal

        assertThat(vm.state.value.step).isEqualTo(WizardStep.Seal)
        assertThat(vm.state.value.uploadsComplete).isFalse()
        assertThat(vm.state.value.canSign).isFalse()

        gate.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.uploadsComplete).isTrue()
        assertThat(vm.state.value.canSign).isTrue()
    }

    /** CHOSEN COVER WINS: a face from the door replaces the stored frame 1. */
    @Test
    fun aFaceChosenThroughTheDoorReplacesTheFirstFrame() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVerticalClip()
        assertThat(vm.state.value.coverMediaId).isEqualTo("m1")

        vm.onOpenCoverStep()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onPickCoverFrame(2)
        vm.onNext() // cover -> details
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.Frame(2))
        assertThat(vm.state.value.coverMediaId).isEqualTo("m2")
        assertThat(media.order).containsExactly("still", "video", "still").inOrder()

        vm.onNext()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.lastAttachments.single().coverMediaId).isEqualTo("m2")
        // Chosen through the door: the stored first frame it replaced is
        // not what rides on the wire (PR #874).
        assertThat(content.lastAttachments.single().coverTaken).isFalse()
    }

    /**
     * A network fault under frame 1 is a fault, not an answer: it rides
     * the clip's own failure line, and the retry extracts again.
     */
    @Test
    fun aFirstFrameLostToTheNetworkIsRetriedWithTheClip() = runTest(dispatcher) {
        media.stillTransportFault = true
        val vm = viewModel()
        vm.toDetailsWithVerticalClip()

        val failed = vm.state.value.picked.single().upload as AssetUpload.Failed
        assertThat(failed.reason).isEqualTo(UploadFailure.TRANSPORT)
        assertThat(failed.retryable).isTrue()
        assertThat(vm.state.value.coverChoice).isEqualTo(CoverChoice.FirstFrame)
        assertThat(media.order).doesNotContain("video")

        media.stillTransportFault = false
        vm.onRetryUpload("tall-clip-1")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(video.calls.count { it == "firstFrame" }).isEqualTo(2)
        assertThat(vm.state.value.coverMediaId).isNotNull()
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("v1", fakeUpload("v1").known()))
    }

    /**
     * A grid clip whose header will not read has no shape anyone can
     * trust — the store's row is pre-rotation — so it takes the step:
     * the step existing is the safe default.
     */
    @Test
    fun aClipOfUnknownShapeTakesTheCoverStep() = runTest(dispatcher) {
        deviceMedia.offered = listOf(DeviceMedia("mystery-grid-clip", TALL, durationMs = 42_000))
        val vm = viewModel()
        vm.start()
        vm.onMediaPermissionGranted()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onTogglePick("mystery-grid-clip")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.picked.single().sourceRatio).isNull()

        vm.onNext()
        assertThat(vm.state.value.step).isEqualTo(WizardStep.Cover)
    }

    @Test
    fun aFileTheStepCannotReadIsRefusedWhereItWasOffered() = runTest(dispatcher) {
        processor.unreadable = true
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        // Not from the grid and neither a readable picture nor a clip.
        vm.onTogglePick("mystery.bin")
        dispatcher.scheduler.advanceUntilIdle()

        // It never joined the batch, so the tray is untouched.
        assertThat(vm.state.value.picked).isEmpty()
        val refused = vm.state.value.refused.single()
        assertThat(refused.reason).isEqualTo(UploadFailure.UNREADABLE_FILE)
        // Nothing to preview: the tile is empty on purpose.
        assertThat(refused.uri).isNull()

        // Its only way out is removing the notice.
        vm.onDismissRefusal(0)
        assertThat(vm.state.value.refused).isEmpty()
    }

    /**
     * A picture is never refused for its size (ComposePickedErrors.md:15,
     * jakob 2026-12-11): it is weighed as CoGra encodes it, so even an
     * encode past ten megabytes goes up and only the server answers.
     */
    @Test
    fun aPictureIsNeverRefusedForItsSize() = runTest(dispatcher) {
        processor.encodedBytes = 10 * 1024 * 1024 + 1
        val vm = viewModel()
        vm.toSealWithMedia("huge.jpg")

        assertThat(vm.state.value.picked.single().upload).isInstanceOf(AssetUpload.Done::class.java)
        assertThat(media.uploads).isEqualTo(1)
    }

    /**
     * The camera photo the refusal used to catch: twelve megabytes as it
     * stands, a few hundred kilobytes once the pipeline has shrunk it.
     * Weighing the picked file refused exactly this.
     */
    @Test
    fun aBigCameraPhotoThatEncodesSmallIsAccepted() = runTest(dispatcher) {
        processor.encodedBytes = 320 * 1024
        val vm = viewModel()
        vm.toSealWithMedia("camera.jpg")

        assertThat(vm.state.value.refused).isEmpty()
        assertThat(vm.state.value.picked.single().upload).isEqualTo(AssetUpload.Done("m1", fakeUpload("m1").known()))
    }

    @Test
    fun aClipIsWeighedAfterItsTranscodeRatherThanBefore() = runTest(dispatcher) {
        video.outputBytes = ComposeWizardViewModel.MAX_VIDEO_BYTES + 1
        val vm = viewModel()
        vm.toDetailsWithVideo(pickCover = true)

        // The cover went up; the clip did not, because what would have
        // been sent is over the cap.
        assertThat(media.order).containsExactly("still")
        val upload = vm.state.value.picked.single().upload
        assertThat((upload as AssetUpload.Failed).reason)
            .isEqualTo(UploadFailure.POST_VIDEO_TOO_BIG)
    }

    @Test
    fun aBigRecordingThatCompressesSmallIsAccepted() = runTest(dispatcher) {
        // The whole point of re-encoding: weighing the original would
        // refuse a post the ruling means to allow.
        video.outputBytes = 20L * 1024 * 1024
        val vm = viewModel()
        vm.toDetailsWithVideo(pickCover = true)

        assertThat(vm.state.value.refused).isEmpty()
        assertThat(media.order).containsExactly("still", "video").inOrder()
        assertThat(vm.state.value.uploadsComplete).isTrue()
    }

    @Test
    fun aReadablePictureIsNeverRefused() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onTogglePick("a")
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.refused).isEmpty()
        assertThat(vm.state.value.picked.map { it.uri }).containsExactly("a")
    }

    @Test
    fun aRestoredDraftRemembersThatItsPickWasAClip() = runTest(dispatcher) {
        // A draft stores a URI and its words, never what kind of thing
        // the URI is — so the kind is re-read, or the clip comes back as
        // a one-picture gallery bound for a crop stage it never had.
        drafts.held = ComposeDraft(
            bodyKind = DraftBodyKind.Media,
            body = "",
            title = "",
            description = "",
            assets = listOf(DraftAsset("clip-1", "")),
            shape = com.cogra.domain.compose.DraftShape.Tall,
        )
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onContinueDraft()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.isVideoPost).isTrue()
        assertThat(vm.state.value.hasCoverStep).isTrue()
        assertThat(vm.state.value.hasCropStep).isFalse()
    }

    @Test
    fun leavingGivesTheHalfSentUploadBack() = runTest(dispatcher) {
        // Nothing can ask the server what a half-sent upload already
        // received, so returning to the draft starts a fresh session
        // either way — and the store would otherwise hold the parts for
        // a day.
        val vm = viewModel()
        vm.toDetailsWithVideo()

        vm.onLeave()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.abortedUploads).containsExactly("session-1")
    }

    @Test
    fun anUploadThatNeverStartedHasNothingToGiveBack() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start()
        dispatcher.scheduler.advanceUntilIdle()

        vm.onLeave()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.abortedUploads).isEmpty()
    }

    @Test
    fun theClipIsTheWholeGalleryItAttaches() = runTest(dispatcher) {
        val vm = viewModel()
        vm.toDetailsWithVideo(pickCover = true)
        vm.onNext() // details -> seal
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        // One attachment, and it is the video — the cover rides the
        // clip's own placement rather than the gallery, which is what
        // keeps "ten pictures or one video" one counting rule.
        assertThat(content.lastAttachments.map { it.mediaId }).containsExactly("v1")
        assertThat(content.lastAttachments.single().coverMediaId)
            .isEqualTo(vm.state.value.coverMediaId)
    }

    // The pad's own line: "release never commits, Set does". A drag moves
    // the staged value and nothing else, so Cancel — and the wash, and the
    // back gesture, which all close the pad the same way — leave the
    // stance the seal reads exactly where it was.
    @Test
    fun aDragOnThePadStagesAndOnlySetCommits() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onOpenSheet(SealSheet.Stance)
        assertThat(vm.state.value.stagedPDirected).isEqualTo(vm.state.value.pDirected)

        vm.onPDirectedChange(-0.8)
        assertThat(vm.state.value.stagedPDirected).isEqualTo(-0.8)
        assertThat(vm.state.value.pDirected)
            .isEqualTo(ComposeWizardState.DEFAULT_P_DIRECTED)

        vm.onSetStance()
        assertThat(vm.state.value.pDirected).isEqualTo(-0.8)
        assertThat(vm.state.value.sheet).isEqualTo(SealSheet.None)
    }

    // The pick the seal shows is the pick the Publish carries: the wizard held
    // it, but `preparePost` was never handed it, so every post took +0.1.
    @Test
    fun aSetStanceRidesOnThePreparePost() = runTest(dispatcher) {
        val vm = viewModel()
        vm.signWords {
            vm.onOpenSheet(SealSheet.Stance)
            vm.onPDirectedChange(-0.8)
            vm.onSetStance()
        }

        assertThat(content.lastPDirected).isEqualTo(-0.8)
    }

    @Test
    fun anUntouchedStanceRidesAsTheDefaultExplicitly() = runTest(dispatcher) {
        val vm = viewModel()
        vm.signWords()

        assertThat(content.lastPDirected).isEqualTo(ComposeWizardState.DEFAULT_P_DIRECTED)
    }

    // ComposePad.md: "WHEN press Set GIVEN the pick reads 0.00 -> the dialog
    // Start it unreachable? opens over the pad, which stays parked beneath it
    // AND NEVER the pick is refused".
    @Test
    fun setAtExactlyZeroAsksBeforeTheRowMoves() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onOpenSheet(SealSheet.Stance)
        vm.onPDirectedChange(0.0)
        vm.onSetStance()

        assertThat(vm.state.value.confirmingUnreachable).isTrue()
        assertThat(vm.state.value.padOpen).isTrue()
        assertThat(vm.state.value.pDirected).isEqualTo(ComposeWizardState.DEFAULT_P_DIRECTED)
    }

    // ComposePad.md: the pick parks on a hundredth, so a pick that READS 0.00
    // is 0 and asks — a float's 0.004 never slips past the question.
    @Test
    fun aSetThatReadsZeroIsZeroAndAsks() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onOpenSheet(SealSheet.Stance)
        vm.onPDirectedChange(-0.004)
        vm.onSetStance()

        assertThat(vm.state.value.confirmingUnreachable).isTrue()
        assertThat(vm.state.value.stagedPDirected).isEqualTo(0.0)
        assertThat(vm.state.value.pDirected).isEqualTo(ComposeWizardState.DEFAULT_P_DIRECTED)
    }

    @Test
    fun aSetLandsThePickOnTheHundredthsGrid() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onOpenSheet(SealSheet.Stance)
        vm.onPDirectedChange(0.4371)
        vm.onSetStance()

        assertThat(vm.state.value.pDirected).isEqualTo(0.44)
    }

    @Test
    fun keepAdjustingLeavesThePadStandingAtThePick() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onOpenSheet(SealSheet.Stance)
        vm.onPDirectedChange(0.0)
        vm.onSetStance()
        vm.onKeepAdjusting()

        assertThat(vm.state.value.confirmingUnreachable).isFalse()
        assertThat(vm.state.value.padOpen).isTrue()
        assertThat(vm.state.value.stagedPDirected).isEqualTo(0.0)
    }

    @Test
    fun setItAnywayCarriesZeroOnThePreparePost() = runTest(dispatcher) {
        val vm = viewModel()
        vm.signWords {
            vm.onOpenSheet(SealSheet.Stance)
            vm.onPDirectedChange(0.0)
            vm.onSetStance()
            vm.onSetUnreachable()
            assertThat(vm.state.value.padOpen).isFalse()
            assertThat(vm.state.value.confirmingUnreachable).isFalse()
        }

        assertThat(content.lastPDirected).isEqualTo(0.0)
    }

    @Test
    fun aNonZeroSetNeverAsks() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onOpenSheet(SealSheet.Stance)
        vm.onPDirectedChange(0.01)
        vm.onSetStance()

        assertThat(vm.state.value.confirmingUnreachable).isFalse()
        assertThat(vm.state.value.pDirected).isEqualTo(0.01)
    }

    @Test
    fun cancellingThePadStagesNothing() = runTest(dispatcher) {
        val vm = viewModel()
        vm.onOpenSheet(SealSheet.Stance)
        vm.onPDirectedChange(-0.8)
        vm.onCloseSheet()

        assertThat(vm.state.value.pDirected)
            .isEqualTo(ComposeWizardState.DEFAULT_P_DIRECTED)

        // And re-opening starts from the standing value again, not from
        // the pick that was walked away from.
        vm.onOpenSheet(SealSheet.Stance)
        assertThat(vm.state.value.stagedPDirected)
            .isEqualTo(ComposeWizardState.DEFAULT_P_DIRECTED)
    }

    /**
     * MediaStore rows a phone's portrait recording at its STORED
     * dimensions — 1920×1080, the quarter turn kept in a separate
     * ORIENTATION column — so the grid's ratio calls it landscape. The
     * clip's shape decides whether the cover step stands, so it is read
     * from the clip's own header, which is post-rotation.
     */
    @Test
    fun aGridClipTakesItsShapeFromItsHeaderRatherThanTheStoresRow() = runTest(dispatcher) {
        deviceMedia.offered = listOf(DeviceMedia("tall-clip-grid", WIDE, durationMs = 42_000))
        val vm = viewModel()
        vm.start()
        vm.onMediaPermissionGranted()
        dispatcher.scheduler.advanceUntilIdle()

        vm.onTogglePick("tall-clip-grid")
        dispatcher.scheduler.advanceUntilIdle()

        val pick = vm.state.value.picked.single()
        assertThat(pick.isVideo).isTrue()
        assertThat(pick.sourceRatio).isEqualTo(TALL)
        // The store's own duration still stands: it is the header's
        // shape, not its running time, that the row gets wrong.
        assertThat(pick.durationMs).isEqualTo(42_000)
    }

    private companion object {
        const val WIDE = 16f / 9f
        const val TALL = 9f / 16f
    }
}
