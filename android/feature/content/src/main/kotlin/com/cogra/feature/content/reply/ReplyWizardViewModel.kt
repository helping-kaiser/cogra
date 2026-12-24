package com.cogra.feature.content.reply

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.LicenseChoice
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.UserError
import com.cogra.domain.faultAsAnswer
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.MediaProcessor
import com.cogra.domain.media.MediaRepository
import com.cogra.domain.media.ProcessedVideo
import com.cogra.domain.media.UploadProgress
import com.cogra.domain.media.VideoInfo
import com.cogra.domain.media.VideoProcessor
import com.cogra.domain.media.awaitReady
import com.cogra.domain.references.ReferenceClaim
import com.cogra.domain.repo.ContentRepository
import com.cogra.domain.repo.ReferenceRepository
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.search.SearchRepository
import com.cogra.domain.signing.AskedAgain
import com.cogra.domain.signing.ContentShape
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.NoActorKeyException
import com.cogra.domain.signing.SameSigning
import com.cogra.domain.signing.SentContent
import com.cogra.domain.signing.SigningAttempt
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.answeredNo
import com.cogra.domain.signing.commentExpectation
import com.cogra.domain.signing.contentExpectation
import com.cogra.domain.signing.intentOf
import com.cogra.domain.signing.ledgerFor
import com.cogra.domain.signing.wireReason
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.TokenStore
import com.cogra.domain.topics.TagClaim
import com.cogra.feature.content.ReferencePickerEditor
import com.cogra.feature.content.ReferencePickerHandlers
import com.cogra.feature.content.ReferenceSectionState
import com.cogra.feature.content.SectionsEditor
import com.cogra.feature.content.TagPickerEditor
import com.cogra.feature.content.TagPickerHandlers
import com.cogra.feature.content.TagSectionState
import com.cogra.feature.content.referenceFieldIndex
import com.cogra.feature.content.tagFieldIndex
import com.cogra.feature.content.wizard.AssetUpload
import com.cogra.feature.content.wizard.COMMENT_SCALE
import com.cogra.feature.content.wizard.COMMENT_VIDEO_MAX_BYTES
import com.cogra.feature.content.wizard.CoverChoice
import com.cogra.feature.content.wizard.FirstFrameStill
import com.cogra.feature.content.wizard.RefusedPick
import com.cogra.feature.content.wizard.SealFault
import com.cogra.feature.content.wizard.UploadFailure
import com.cogra.feature.content.wizard.attachmentFieldIndex
import com.cogra.feature.content.wizard.failedUpload
import com.cogra.feature.content.wizard.refusesVideo
import com.cogra.feature.content.wizard.screenPicture
import com.cogra.feature.content.wizard.sealFaultOf
import com.cogra.feature.content.wizard.stoppedByTheRateLimit
import com.cogra.feature.content.wizard.storesFirstFrame
import com.cogra.feature.content.wizard.toResolvedUpload
import com.cogra.feature.content.wizard.uploadFirstFrame
import com.cogra.feature.content.wizard.uploadPicture
import com.cogra.feature.content.wizard.wholeActFaultOf
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.File
import javax.inject.Inject

/**
 * The reply wizard.
 *
 * The post wizard's shape without its draft store: comments keep no
 * drafts (jakob 2026-09-01), so there is nothing to persist, nothing to
 * offer back, and leaving is simply leaving.
 *
 * Uploads start **at pick** rather than after a crop stage, because
 * comment pictures never crop (design/readme.md §The media slice) —
 * which is also why a picture is uploaded whole, at its own ratio.
 */
@HiltViewModel
class ReplyWizardViewModel @Inject constructor(
    private val content: ContentRepository,
    private val references: ReferenceRepository,
    private val media: MediaRepository,
    private val processor: MediaProcessor,
    private val video: VideoProcessor,
    private val signer: WriteSigner,
    /** The one search read the tag picker's index rides (`#prefix` over topics). */
    search: SearchRepository,
    /** The staged writes' states, read when a Retry asks the same signing again. */
    stagedWrites: WriteRepository,
    /** Where a retired attempt's material is forgotten (`SameSigning`), and whether the key is here. */
    private val identity: IdentityStore,
    /** Whose press it is: a signing runs only for the account that pressed. */
    private val tokens: TokenStore,
) : ViewModel() {

    /**
     * THE SEAL'S RETRY ASKS THE SAME SIGNING AGAIN (SealSigning.md:31): the
     * batch this reply prepared, remembered until it answers. In memory only —
     * a reply keeps no draft (SigningAfterClose.md:45), so a wizard that is
     * gone forgets it and Home's Resume is what continues it then.
     */
    private var attempt: SigningAttempt? = null

    private val sameSigning = SameSigning(signer, stagedWrites, identity)

    private val _state = MutableStateFlow(ReplyWizardState())
    val state: StateFlow<ReplyWizardState> = _state.asStateFlow()

    /**
     * The only thing this composer and the post composer differ by in
     * their media screening (`PickScale.kt`).
     */
    private val scale = COMMENT_SCALE

    private val uploads = mutableMapOf<String, Job>()

    /**
     * The re-encoded clip waiting to be sent, once there is one.
     *
     * It is held here rather than in the state because it is a file on
     * disk, not something a screen reads: the state says how far the
     * transcode got, and this is what the upload then sends.
     */
    private var transcoded: ProcessedVideo? = null

    /**
     * The resumable session the clip is going up on, once there is one.
     *
     * Held so a discarded reply can give it back: until an upload is
     * completed or aborted the store keeps every part it was handed.
     */
    private var uploadSession: String? = null

    private val sections = SectionsEditor(
        scope = viewModelScope,
        references = references,
        state = _state,
        tagsOf = { it.tagSection },
        withTags = ReplyWizardState::withTags,
        referencesOf = { it.referenceSection },
        withReferences = ReplyWizardState::withReferences,
    )

    /** The seal's `+ Add a tag`: the tag picker in the reply's place (TagPicker; round 27). */
    val tagPicker: TagPickerHandlers = TagPickerEditor(
        scope = viewModelScope,
        search = search,
        state = _state,
        tagsOf = { it.tagSection },
        withTags = ReplyWizardState::withTags,
    )

    /** The seal's `+ Cite something`: the citation picker in the reply's place (ReplyCited.md). */
    val referencePicker: ReferencePickerHandlers = ReferencePickerEditor(
        scope = viewModelScope,
        references = references,
        state = _state,
        referencesOf = { it.referenceSection },
        withReferences = ReplyWizardState::withReferences,
    )

    private var started = false

    /** Pins what is being answered. Idempotent: the route calls it on every entry. */
    fun start(target: ReplyTarget) {
        if (started) return
        started = true
        _state.update { it.copy(target = target) }
    }

    // -- The composer (`ReplyCompose` / `ReplyPictures`) --

    fun onBodyChange(value: String) = _state.update { it.copy(body = value) }

    /**
     * A pick from the platform's own picker — comments have no pick
     * stage. Reading the asset's ratio is what lets it be shown and
     * uploaded whole.
     */
    fun onPicked(uri: String) {
        if (_state.value.picked.any { it.uri == uri }) return
        viewModelScope.launch {
            // What kind of file this is decides everything after it, and
            // the platform picker hands over a bare URI — so it is asked
            // before anything is added. A header read, not a decode.
            val clip = video.info(uri)
            if (clip != null) {
                acceptClip(uri, clip)
                return@launch
            }
            if (!refusePicture(uri)) return@launch
            if (!_state.value.canAddPicture) return@launch
            _state.update { it.addPick(uri) }
            val ratio = processor.aspectRatio(uri)
            if (ratio != null) _state.update { it.withSourceRatio(uri, ratio) }
            upload(uri, ratio)
        }
    }

    /**
     * The shared screening (`PickScale.kt`) at the comment's scale,
     * answering whether the file may join the composer.
     *
     * A refusal is drawn on the composer that asked for it
     * (`ReplyMediaErrors`) rather than in a dialog or a snackbar —
     * errors sit on the surface they happened on. The platform picker
     * hands over a bare URI, so nothing here is known-readable.
     */
    private suspend fun refusePicture(uri: String): Boolean {
        val refusal = screenPicture(uri, processor) ?: return true
        _state.update { it.copy(refused = it.refused + refusal) }
        return false
    }

    /**
     * A clip becomes the whole body, and its face is offered at once.
     *
     * The frames are lifted here rather than on entering a stage,
     * because there is no stage: the comment composer is one screen and
     * the cover row is inlined on it.
     *
     * EXTRACTION OFFERS; IT NEVER CHOOSES. The frames land in the state
     * and nothing else moves: [CoverChoice.None] is what an author who
     * has not tapped anything has, and it is what they keep — a face
     * nobody picked is a face nobody signed.
     */
    private fun acceptClip(uri: String, clip: VideoInfo) {
        _state.update {
            it.addPick(uri, sourceRatio = clip.aspectRatio, durationMs = clip.durationMs)
        }
        viewModelScope.launch {
            val frames = video.coverFrames(uri, COVER_FRAME_COUNT)
            _state.update { current ->
                if (current.video?.uri != uri) return@update current
                current.copy(coverFrames = frames)
            }
        }
        transcode(uri)
    }

    /**
     * Re-encodes the clip as soon as it is picked, and stops there.
     *
     * **The transcode starts at pick; the upload waits for `Next`.** The
     * cover is still being chosen on this very screen, and the placement
     * cannot be prepared until its id exists. Sending the clip early
     * would mean
     * re-sending fifty megabytes the moment the author tapped a
     * different frame. The slow half runs while they write, which is
     * what makes the gated seal (`ComposeSealUploading`) brief rather
     * than the whole wait.
     */
    private fun transcode(uri: String) {
        transcoded = null
        uploads.remove(uri)?.cancel()
        uploads[uri] = viewModelScope.launch {
            _state.update { it.withUpload(uri, AssetUpload.Transcoding(0)) }
            val processed = video.transcode(uri, scale.videoMaxBytes) { percent ->
                _state.update { it.withUpload(uri, AssetUpload.Transcoding(percent)) }
            }
            if (processed == null) {
                _state.update {
                    it.removePick(uri).copy(refused = it.refused + RefusedPick(uri, UploadFailure.UNREADABLE_FILE))
                }
                return@launch
            }
            // The clip's half of the shared screening (`PickScale.kt`),
            // which is why it runs here rather than at pick time.
            if (scale.refusesVideo(processed.byteCount)) {
                runCatching { File(processed.path).delete() }
                _state.update {
                    it.removePick(uri).copy(refused = it.refused + RefusedPick(uri, scale.tooBigVideo))
                }
                return@launch
            }
            transcoded = processed
            _state.update { it.withUpload(uri, AssetUpload.Idle) }
        }
    }

    fun onRemovePickAt(index: Int) {
        val uri = _state.value.picked.getOrNull(index)?.uri ?: return
        uploads.remove(uri)?.cancel()
        _state.update { it.removePick(uri) }
    }

    fun onRetryUpload(uri: String) {
        val asset = _state.value.picked.firstOrNull { it.uri == uri } ?: return
        if (asset.upload is AssetUpload.Running) return
        // A clip retries its own journey — its face, then its bytes —
        // never the picture pipeline, which cannot read a video and so
        // turned every clip retry into an "unreadable picture".
        if (asset.isVideo) {
            startVideoUpload()
            return
        }
        viewModelScope.launch { upload(uri, asset.sourceRatio ?: processor.aspectRatio(uri)) }
    }

    /**
     * One asset, whole.
     *
     * The crop spec names the picture's **own** ratio, which is how "no
     * crop" is said to a processor whose job is to produce a framed
     * export: a target equal to the source frames nothing away.
     */
    private fun upload(uri: String, ratio: Float?) {
        uploads.remove(uri)?.cancel()
        _state.update { it.withUpload(uri, AssetUpload.Running) }
        uploads[uri] = viewModelScope.launch {
            val result = uploadPicture(uri, CropSpec(targetRatio = ratio ?: 1f), processor, media)
            _state.update { it.withUpload(uri, result) }
        }
    }

    fun onDescribeFirst() = _state.update {
        val next = it.picked.indexOfFirst { asset -> asset.altText.isBlank() }
        it.copy(describingIndex = if (next >= 0) next else 0)
    }

    fun onDescribe(index: Int) = _state.update { it.copy(describingIndex = index) }

    fun onAltTextChange(uri: String, text: String) = _state.update { it.withAltText(uri, text) }

    // -- Stage movement --

    fun onNext() {
        val current = _state.value
        val next = current.advanced() ?: return
        // The clip goes up on the way to the seal, cover first — which
        // is why the seal can be the gated one (`ComposeSealUploading`).
        if (current.isVideoComment) startVideoUpload()
        _state.value = next
        if (next.step == ReplyStep.Seal) readKeyAsTheSealOpens()
    }

    /**
     * The clip's whole journey to the server: its face first when it
     * has one, then the bytes.
     *
     * Two standalone uploads where a cover was chosen, in this order
     * because the cover is the cheap leg: a refused cover is learned at
     * once rather than after fifty megabytes. The placement names the
     * poster's id at prepare, so the id has to exist by then. A clip
     * with no face chosen — the door left shut or the row left untouched
     * alike ([storesFirstFrame]) — stores frame 1 on that leg instead.
     *
     * A NEW FACE NEVER MOVES THE CLIP'S BYTES. A clip already on the
     * server stays there while a face chosen afterwards goes up on its
     * own — which is also why the transcoded copy is only needed when
     * the clip itself still has to be sent: it is dropped once the clip
     * lands, and requiring it stranded a later face unsent.
     */
    private fun startVideoUpload() {
        val clip = _state.value.video ?: return
        val clipLanded = clip.upload is AssetUpload.Done
        if (clipLanded && _state.value.coverSettled) return
        val processed = transcoded
        if (!clipLanded && processed == null) return
        uploads.remove(clip.uri)?.cancel()
        uploads[clip.uri] = viewModelScope.launch { runJourney(clip.uri, clipLanded, processed) }
    }

    /** The face leg, then — unless it already landed — the clip's own. */
    private suspend fun runJourney(uri: String, clipLanded: Boolean, processed: ProcessedVideo?) {
        if (!clipLanded) _state.update { it.withUpload(uri, AssetUpload.Running) }
        val choice = _state.value.coverChoice
        val coverId = when {
            // A clip nobody gave a face: frame 1 is its still.
            choice.storesFirstFrame -> when (val still = firstFrameStill(uri)) {
                is FirstFrameStill.Stored -> still.mediaId
                FirstFrameStill.Absent -> null
                FirstFrameStill.Fault -> return
            }
            choice is CoverChoice.None || choice is CoverChoice.NoStill -> null
            else -> _state.value.coverMediaId ?: uploadCover() ?: return
        }
        // An id belongs to the face it was uploaded for: a face chosen
        // while this one was going up must not inherit its id.
        _state.update { if (it.coverChoice == choice) it.copy(coverMediaId = coverId) else it }
        if (processed == null || _state.value.video?.upload is AssetUpload.Done) return
        sendClip(uri, processed)
    }

    /**
     * Frame 1's id, reusing one already stored (`uploadFirstFrame`). An
     * absent still settles to [CoverChoice.NoStill], silently; a fault
     * lands on the clip's own failure line, where its retry extracts
     * again.
     */
    private suspend fun firstFrameStill(uri: String): FirstFrameStill {
        _state.value.coverMediaId?.let { return FirstFrameStill.Stored(it) }
        val still = uploadFirstFrame(uri, video, media)
        when (still) {
            is FirstFrameStill.Stored -> Unit
            FirstFrameStill.Absent -> _state.update {
                if (it.coverChoice.storesFirstFrame) it.copy(coverChoice = CoverChoice.NoStill) else it
            }
            FirstFrameStill.Fault -> _state.update {
                it.withUpload(uri, AssetUpload.Failed(UploadFailure.TRANSPORT))
            }
        }
        return still
    }

    /** The clip's own leg: its transcoded bytes, onto the resumable upload. */
    private suspend fun sendClip(uri: String, processed: ProcessedVideo) {
        val sending = { progress: UploadProgress ->
            uploadSession = progress.uploadId
            _state.update { it.withUpload(uri, AssetUpload.Sending(progress.percent)) }
        }
        // READY answers here at once — no extra request. `awaitReady`
        // only starts polling for the backstop case, a PROCESSING
        // asset (Android's own uploads are always within target).
        when (val outcome = media.awaitReady(media.uploadVideo(processed, scale.destination, sending))) {
            is Outcome.Success -> {
                val resolved = outcome.value.toResolvedUpload(UploadFailure.REFUSED_VIDEO)
                _state.update { it.withUpload(uri, resolved) }
                clearTranscodedCacheUnlessRetryable(resolved, processed.path)
            }
            is Outcome.Refused -> _state.update {
                it.withUpload(uri, outcome.failedUpload(UploadFailure.REFUSED_VIDEO))
            }
            is Outcome.Failed -> _state.update {
                it.withUpload(uri, AssetUpload.Failed(UploadFailure.TRANSPORT))
            }
        }
    }

    /**
     * A retryable failure keeps the transcoded file for a fast retry;
     * READY and a non-retryable FAILED both have nothing left to retry
     * for, so the cache copy has served its purpose either way.
     */
    private fun clearTranscodedCacheUnlessRetryable(resolved: AssetUpload, path: String) {
        val stillRetryable = resolved is AssetUpload.Failed && resolved.retryable
        if (stillRetryable) return
        runCatching { File(path).delete() }
        transcoded = null
    }

    /**
     * Uploads whatever the author chose as the face, as its own still.
     *
     * A frame arrives already processed — the pipeline shaped it exactly
     * as it shapes a picked picture. A chosen picture is processed here,
     * framed to the clip's own shape: a poster that is not the video's
     * shape would letterbox the thing it stands in for.
     *
     * Never called for [CoverChoice.None] or [CoverChoice.FirstFrame] —
     * [startVideoUpload] routes both elsewhere — so that branch is
     * unreached in practice; it fails loudly rather than silently if
     * that invariant ever breaks.
     */
    private suspend fun uploadCover(): String? {
        val state = _state.value
        val clip = state.video ?: return null
        val picture = when (val choice = state.coverChoice) {
            CoverChoice.None, CoverChoice.FirstFrame, CoverChoice.NoStill -> null
            is CoverChoice.Frame -> state.coverFrames.getOrNull(choice.index)?.picture
            is CoverChoice.Picture -> processor.process(
                choice.uri,
                CropSpec(targetRatio = clip.sourceRatio ?: 1f),
            )
        }
        if (picture == null) {
            _state.update { it.withUpload(clip.uri, AssetUpload.Failed(UploadFailure.UNREADABLE_COVER)) }
            return null
        }
        // READY answers here at once — no extra request. `awaitReady`
        // only starts polling for the backstop case, a PROCESSING cover.
        return when (val outcome = media.awaitReady(media.uploadMedia(picture))) {
            is Outcome.Success -> when (val resolved = outcome.value.toResolvedUpload(UploadFailure.REFUSED_COVER)) {
                is AssetUpload.Done -> resolved.mediaId
                else -> {
                    _state.update { it.withUpload(clip.uri, resolved) }
                    null
                }
            }
            is Outcome.Refused -> {
                _state.update { it.withUpload(clip.uri, outcome.failedUpload(UploadFailure.REFUSED_COVER)) }
                null
            }
            is Outcome.Failed -> {
                _state.update { it.withUpload(clip.uri, AssetUpload.Failed(UploadFailure.TRANSPORT)) }
                null
            }
        }
    }

    // -- The clip's face, inline on the composer (`ReplyVideo`) --

    fun onPickCoverFrame(index: Int) =
        _state.update { it.copy(coverChoice = CoverChoice.Frame(index), coverMediaId = null) }

    /**
     * A vertical clip's "Add a cover": the door gives way to the row it
     * stands in for (`ReplyVideoFailed` → `ReplyVideo`). The frames were
     * lifted at pick, so the row opens already offering them.
     */
    fun onOpenCoverRow() = _state.update { it.copy(coverRowOpen = true) }

    /**
     * A cover of the author's own. The id is dropped with the choice: a
     * cover already uploaded is bytes this clip is no longer covered by.
     */
    fun onPickCoverPicture(uri: String) =
        _state.update { it.copy(coverChoice = CoverChoice.Picture(uri), coverMediaId = null) }

    /** Clears one refusal (`ReplyMediaErrors`, "Remove it"). */
    fun onDismissRefusal(index: Int) = _state.update { it.dismissedRefusal(index) }

    /** False where there is no stage left to step back to — the caller leaves. */
    fun onBack(): Boolean {
        val next = _state.value.retreated() ?: return false
        _state.value = next
        return true
    }

    // A stage back returns the plain commit, as a changed fact does: the bug's
    // notice never stands again before the next press (SealFaultBug.md:17).
    fun onSealBack() = _state.update { it.copy(step = ReplyStep.Compose).plainCommit() }

    /** The notice's `Not now`: it goes, and the seal stands again with the words kept (WriteRuleFailed.md). */
    fun onWriteRuleNotNow() = _state.update { it.copy(writeRuleRefused = false) }

    // -- The seal --

    fun onOpenSheet(sheet: ReplySealSheet) = _state.update { it.copy(sheet = sheet) }

    fun onCloseSheet() = _state.update { it.closedSheets() }

    fun onLicenseChange(license: LicenseChoice) = _state.update { it.copy(license = license).plainCommit() }

    fun onStanceChange(directed: Double, interest: Double) =
        _state.update { it.copy(pDirected = directed, pInterest = interest).plainCommit() }

    /**
     * Unmarking clears the reason with it: a reason without the mark is
     * refused on `["sensitiveReason"]`, and one kept out of sight would
     * come back with the switch as words the author never re-read.
     */
    fun onSensitiveChange(marked: Boolean) = _state.update {
        it.copy(sensitive = marked, sensitiveReason = if (marked) it.sensitiveReason else "").plainCommit()
    }

    /** `Discard the reply` under the bug's notice: it asks first, always (ReplySeal.md:27). */
    fun onDiscardAsked() = _state.update { if (it.outcome == null) it.copy(confirmingDiscard = true) else it }

    fun onSensitiveReasonChange(reason: String) =
        _state.update { it.copy(sensitiveReason = reason).plainCommit() }

    fun onOpenHelp(topic: HelpTopic) = _state.update { it.copy(help = topic) }

    fun onCloseHelp() = _state.update { it.copy(help = null) }

    // -- Topics and citations --

    /** A staged tag leaves on the spot; from the Tags sheet the last removal closes it to the seal (ComposeTags.md). */
    fun onRemoveTag(name: String) {
        sections.onRemoveTag(name)
        _state.update { state ->
            val emptied = state.sheet == ReplySealSheet.Tags && state.tagSection.tags.isEmpty()
            (if (emptied) state.copy(sheet = ReplySealSheet.None) else state).plainCommit()
        }
    }

    fun onTuneTag(name: String) = sections.onTuneTag(name)

    fun onDoneTuningTag() = sections.onDoneTuningTag()

    fun onTagRelevanceChange(name: String, value: Double) = sections.onTagRelevanceChange(name, value)

    fun onTagConfidenceChange(name: String, value: Double) = sections.onTagConfidenceChange(name, value)

    private fun updateTags(block: (TagSectionState) -> TagSectionState) = sections.updateTags(block)

    fun onRemoveReference(targetId: String) {
        sections.onRemoveReference(targetId)
        _state.update { it.plainCommit() }
    }

    fun onTuneReference(targetId: String) = sections.onTuneReference(targetId)

    fun onDoneTuningReference() = sections.onDoneTuningReference()

    fun onReferenceRelevanceChange(targetId: String, value: Double) =
        sections.onReferenceRelevanceChange(targetId, value)

    fun onReferenceSupportChange(targetId: String, value: Double) =
        sections.onReferenceSupportChange(targetId, value)

    private fun updateReferences(block: (ReferenceSectionState) -> ReferenceSectionState) =
        sections.updateReferences(block)

    // -- Signing --

    /**
     * The L1 ids of the node answered and of every cited node, read before
     * anything is staged: the intent check (Intent.kt) binds the reply and
     * its citations to them. Null once the read failed — already reported.
     */
    private suspend fun graphIdsFor(
        parentId: String,
        references: List<ReferenceClaim>,
    ): Map<String, String>? =
        when (val read = content.graphIds(listOf(parentId) + references.map { it.targetId }).faultAsAnswer()) {
            is Outcome.Success -> read.value
            is Outcome.Refused -> null.also { refuse(read.errors) }
            is Outcome.Failed -> null.also { failTransport() }
        }

    /**
     * The request the seal sends — read by the prepare and by the payload
     * expectation alike (PayloadExpectation.kt). The poster rides the clip's
     * own placement, the same way a post's does, so it never enters the
     * gallery.
     */
    private fun sentContent(current: ReplyWizardState): SentContent = SentContent(
        content = current.body,
        attachments = current.picked.mapNotNull { asset ->
            asset.mediaId?.let {
                AttachmentClaim(
                    mediaId = it,
                    altText = asset.altText.ifBlank { null },
                    coverMediaId = current.coverMediaId.takeIf { _ -> asset.isVideo },
                    // TAKEN (frame 1, silently) vs CHOSEN — the fact
                    // `storesFirstFrame` already names, gated the same way as
                    // the id itself so a picture post never claims it.
                    coverTaken = current.coverChoice.storesFirstFrame.takeIf { asset.isVideo } ?: false,
                )
            }
        },
        sensitive = current.sensitive,
        sensitiveReason = wireReason(current.sensitive, current.sensitiveReason.ifBlank { null }),
    )

    /**
     * What the reply orders, as the intent check reads it (Intent.kt), once
     * the prepare named the node: the payload [sent] must decode to — its
     * pictures held to the digests this device computed, the poster read
     * back by id — then the topics and citations. Null once a read failed —
     * already reported.
     */
    @Suppress("LongParameterList") // one parameter per thing the reply seal holds
    private suspend fun expectation(
        current: ReplyWizardState,
        node: String,
        sent: SentContent,
        parentGraphId: String,
        tags: List<TagClaim>,
        references: List<ReferenceClaim>,
        graphIds: Map<String, String>,
    ): Expectation? {
        val own = current.picked.mapNotNull { asset ->
            (asset.upload as? AssetUpload.Done)?.let { done -> done.known?.let { done.mediaId to it } }
        }.toMap()
        val ledger = when (val read = media.ledgerFor(sent.attachments, own).faultAsAnswer()) {
            is Outcome.Success -> read.value
            is Outcome.Refused -> return null.also { refuse(read.errors) }
            is Outcome.Failed -> return null.also { failTransport() }
        }
        return commentExpectation(
            parentGraphId = parentGraphId,
            pDirected = current.pDirected,
            pInterest = current.pInterest,
            license = current.license,
            content = contentExpectation(node, sent, ContentShape.COMMENT, ledger),
            tags = tags,
            references = references,
            graphIds = graphIds,
        )
    }

    /**
     * Stages the batch and signs it. A refusal from the prepare stops
     * before any signature: nothing was signed, so nothing may claim
     * signing failed.
     */
    fun onSign() {
        val current = _state.value
        val target = current.target ?: return
        if (!current.canSign) return
        _state.update {
            it.copy(
                submitting = true,
                refusal = null,
                bugNotice = false,
                writeRuleRefused = false,
                signingFailed = false,
                keyAbsent = false,
                transportFailed = false,
                notThrough = false,
                unverifiedEmail = false,
                limited = false,
            )
        }
        // UNDISPATCHED (kotlinx.coroutines `CoroutineStart`), as the profile
        // seal's act starts (#680): the press reads its account at the press
        // itself, with no dispatch between.
        viewModelScope.launch(start = CoroutineStart.UNDISPATCHED) {
            // THE SIGNING IS THE PRESSING ACCOUNT'S (auth.md "Multi-account
            // device custody"): every leg asks first, and a press with another
            // account active does nothing, leaving any attempt for its own.
            val owner = tokens.current()?.accountId ?: return@launch stand()
            // A remembered attempt is never asked under another account; it stands for its own.
            if (attempt?.let { it.owner != owner } == true) return@launch stand()
            // THE KEY-ABSENT SEAL (ComposeKeyAbsent.md:11): nothing is staged or signed without the key.
            if (identity.actorSeed() == null) {
                return@launch _state.update { it.copy(submitting = false, keyAbsent = true) }
            }
            val tags = current.tagSection.tags.map { it.toClaim() }
            val references = current.referenceSection.references.map { it.toClaim() }
            val graphIds = graphIdsFor(target.id, references) ?: return@launch
            val sent = sentContent(current)
            val parentGraphId = graphIds.getValue(target.id)
            val press = Press(
                owner = owner,
                intent = replyIntent(target.id, current, sent, tags, references),
                prepare = { prepareReply(current, target.id, sent, tags, references) },
                expectedFor = { node -> expectation(current, node, sent, parentGraphId, tags, references, graphIds) },
                holds = { tokens.current()?.accountId == owner },
            )
            try {
                val remembered = attempt
                if (remembered == null || askedAgain(remembered, press)) signFresh(press)
            } catch (_: NoActorKeyException) {
                // `ComposeKeyAbsent`: the write waits on the reader
                // restoring the key. There is no draft to keep, so the
                // card offers the restore and the way out, nothing else.
                _state.update { it.copy(submitting = false, keyAbsent = true) }
            }
        }
    }

    /** ComposeKeyAbsent.md:7: the key's presence is read as the seal opens; absent, no Sign stands. */
    private fun readKeyAsTheSealOpens() {
        viewModelScope.launch { if (identity.actorSeed() == null) _state.update { it.copy(keyAbsent = true) } }
    }

    /**
     * BACK FROM RESTORE (Restore.md:39; jakob 2026-12-16, point 20): with the key
     * on this device again the seal's Sign stands, the reply as it was.
     * Nothing is signed here.
     */
    fun onBackFromRestore(keyOnDevice: Boolean) {
        if (keyOnDevice) _state.update { it.copy(keyAbsent = false) }
    }

    /** The reply's prepare: the request the seal sends, staged as one batch. */
    private suspend fun prepareReply(
        current: ReplyWizardState,
        target: String,
        sent: SentContent,
        tags: List<TagClaim>,
        references: List<ReferenceClaim>,
    ): Outcome<PreparedContentView> = content.prepareComment(
        target = target,
        content = current.body,
        license = current.license,
        tags = tags,
        references = references,
        attachments = sent.attachments,
        pDirected = current.pDirected,
        pInterest = current.pInterest,
        sensitive = sent.sensitive,
        sensitiveReason = sent.sensitiveReason,
    )

    /** One press of Sign comment: who pressed, and what it orders. */
    private class Press(
        val owner: String,
        /** The prepare's request as the attempt's key (`intentOf`). */
        val intent: String,
        val prepare: suspend () -> Outcome<PreparedContentView>,
        val expectedFor: suspend (node: String) -> Expectation?,
        /** Whether the account that pressed is still the active one. */
        val holds: suspend () -> Boolean,
    )

    /**
     * Asks the remembered attempt again (`SameSigning`), and answers whether a
     * fresh prepare may run: only once the attempt is retired.
     */
    private suspend fun askedAgain(remembered: SigningAttempt, press: Press): Boolean {
        val asked = sameSigning.askAgain(remembered, press.intent, { press.expectedFor(remembered.node) }, press.holds)
        when (asked) {
            AskedAgain.Foreign -> stand()
            AskedAgain.Unchecked -> Unit
            is AskedAgain.Unread -> when (val read = asked.outcome.faultAsAnswer()) {
                is Outcome.Refused -> refuse(read.errors)
                else -> failTransport()
            }
            // The first words were approved and are landing: the reply is taken (web #655).
            AskedAgain.Landing -> signed(remembered.node)
            is AskedAgain.Signed -> settle(remembered.node, asked.results)
            // Retired: nothing of it can land, and the fresh prepare may run.
            AskedAgain.Fresh -> attempt = null
        }
        return asked == AskedAgain.Fresh
    }

    /** Stages the reply anew and signs it, remembering the attempt before anything is signed. */
    private suspend fun signFresh(press: Press) {
        if (!press.holds()) return stand()
        val prepared = when (val outcome = press.prepare().faultAsAnswer()) {
            is Outcome.Success -> outcome.value
            is Outcome.Refused -> return refusePrepare(outcome.errors)
            is Outcome.Failed -> return failTransport()
        }
        val expected = press.expectedFor(prepared.node) ?: return
        attempt = SigningAttempt(press.owner, prepared.node, prepared.writes.map { it.id }, press.intent)
        if (!press.holds()) return stand()
        val results = signer.sign(prepared.writes, expected)
        // Answered after a switch: the attempt stays its account's, untouched.
        if (!press.holds()) return stand()
        settle(prepared.node, results)
    }

    /** What the signing's answer makes of the seal: the reply taken, or the fault and Retry. */
    private fun settle(node: String, results: List<WriteResult>) {
        if (results.all { it is WriteResult.Done }) {
            signed(node)
        } else {
            // The attempt is kept, so the Retry — or the bug notice's Try
            // again — asks THIS signing again. A refused act reads by its codes
            // as the post seal's does (`sealFaultOf`): any refusal but the write
            // rule's, an unlanded citation's or the whole act's is the bug
            // (ReplySeal.md:25). What is left was answered no or never answered.
            val refused = results.filterIsInstance<WriteResult.Refused>().firstOrNull()
            val fault = refused?.let { sealFaultOf(it.errors, _state.value.referenceSection.references) }
            val answered = refused != null || results.answeredNo()
            _state.update {
                it.copy(
                    submitting = false,
                    signingFailed = !answered,
                    notThrough = answered && fault !in OWN_READINGS,
                    bugNotice = fault == SealFault.Bug,
                    writeRuleRefused = fault == SealFault.WriteRule,
                    unverifiedEmail = fault == SealFault.UnverifiedEmail,
                )
            }
        }
    }

    private fun signed(node: String) {
        attempt = null
        _state.update { it.copy(submitting = false, outcome = ReplyOutcome.Signed(node)) }
    }

    /** The press stopped before it ran a leg: the seal stands as it was, nothing said. */
    private fun stand() = _state.update { it.copy(submitting = false) }

    /**
     * The way out the author asked for, which is not always the way out
     * they get.
     *
     * The reply composer keeps no draft, so leaving it discards — and a
     * non-empty composer is asked first (`DiscardConfirm`,
     * design/readme.md §13). An empty one leaves at once: a confirm with
     * nothing to lose is noise.
     */
    fun onLeaveRequested() {
        if (_state.value.outcome != null) return
        if (_state.value.hasSomethingToLose) {
            _state.update { it.copy(confirmingDiscard = true) }
        } else {
            onLeave()
        }
    }

    /** "Keep writing" — the dialog closes over the stage it covered. */
    fun onKeepWriting() = _state.update { it.copy(confirmingDiscard = false) }

    fun onLeave() {
        if (_state.value.outcome != null) return
        uploads.values.forEach { it.cancel() }
        uploads.clear()
        // The transcode's cache copy goes with the reply it was for.
        transcoded?.let { runCatching { File(it.path).delete() } }
        transcoded = null
        // And so do the parts already on the server: a discarded reply
        // is not coming back for them, and the store would otherwise
        // hold them for a day.
        uploadSession?.let { session ->
            uploadSession = null
            viewModelScope.launch { media.abortUpload(session) }
        }
        _state.update { it.copy(confirmingDiscard = false, outcome = ReplyOutcome.Left) }
    }

    fun onOutcomeConsumed() = _state.update { it.copy(outcome = null) }

    /**
     * A refusal from the one write whose input carries the whole batch:
     * the server names the offender by path, so `["tags", i, …]` lands on
     * chip i, `["attachments", i, …]` on pick i, and everything else says
     * its piece once.
     */
    private fun refuse(errors: List<UserError>) = _state.update { st ->
        // The write rule is a notice, never the server's words (ReplySeal.md:29);
        // nor is the whole act's: its line and Retry (NetworkError.md:37-43).
        val whole = wholeActFaultOf(errors)
        if (whole != null) {
            return@update st.copy(
                submitting = false,
                writeRuleRefused = whole == SealFault.WriteRule,
                notThrough = whole == SealFault.NotThrough,
                unverifiedEmail = whole == SealFault.UnverifiedEmail,
            )
        }
        var tags = st.tagSection
        var refs = st.referenceSection
        var picks = st.picked
        val unplaced = mutableListOf<String>()
        for (error in errors) {
            val tagIndex = tagFieldIndex(error.field)
            val referenceIndex = referenceFieldIndex(error.field)
            val attachmentIndex = attachmentFieldIndex(error.field)
            when {
                tagIndex != null -> {
                    val (next, left) = tags.withErrorAt(tagIndex, error.message)
                    tags = next
                    left?.let { unplaced += it }
                }
                referenceIndex != null -> {
                    val (next, left) = refs.withErrorAt(referenceIndex, error.message)
                    refs = next
                    left?.let { unplaced += it }
                }
                attachmentIndex != null && attachmentIndex in picks.indices -> {
                    picks = picks.mapIndexed { i, asset ->
                        if (i == attachmentIndex) {
                            asset.copy(upload = AssetUpload.Failed(UploadFailure.REFUSED_PICTURE, error.message))
                        } else {
                            asset
                        }
                    }
                }
                else -> unplaced += error.message
            }
        }
        // NOTHING LANDED ON A PIECE OF ITS OWN, and it is not a refusal of the
        // whole act: a staged act refused whose
        // target landed — the bug's notice, never the server's words
        // (ReplySeal.md:25, SealFaultBug.md:13).
        val bug = unplaced.size == errors.size
        st.copy(
            submitting = false,
            tagSection = tags,
            referenceSection = refs,
            picked = picks,
            refusal = if (bug) null else unplaced.firstOrNull(),
            bugNotice = bug,
        )
    }

    /** The prepare's refusal: the rate limit's reads above Sign comment, nothing signed; any other as [refuse] says. */
    private fun refusePrepare(errors: List<UserError>) {
        if (!stoppedByTheRateLimit(errors)) return refuse(errors)
        _state.update { it.copy(submitting = false, limited = true) }
    }

    private fun failTransport() = _state.update { it.copy(submitting = false, transportFailed = true) }

    // Internal rather than private so the suite can assert against the
    // caps themselves instead of re-typing them.
    internal companion object {

        // The clip cap this surface screens against, named here for the
        // suite. It forwards to the shared screening (`PickScale.kt`),
        // where each number is written once for both composers.
        const val MAX_VIDEO_BYTES = COMMENT_VIDEO_MAX_BYTES

        /** How many frames the inline cover row offers — the board draws four. */
        const val COVER_FRAME_COUNT = 4
    }
}

/**
 * The seal's plain commit again: a stage back or a changed fact takes every
 * refusal reading with it until the next press (SealSigning.md:33). The attempt
 * stays kept, so that press still asks the signing already out.
 */
private fun ReplyWizardState.plainCommit(): ReplyWizardState = copy(
    bugNotice = false,
    writeRuleRefused = false,
    signingFailed = false,
    transportFailed = false,
    notThrough = false,
    unverifiedEmail = false,
    limited = false,
)

/** The refusals of a signing with a reading of their own; any other answered no is `That didn't go through.` */
private val OWN_READINGS = setOf(SealFault.Bug, SealFault.WriteRule, SealFault.UnverifiedEmail)

/**
 * The tag section replaced. A tag added or its weight moved changes what would be
 * signed, so the plain commit is back (SealSigning.md:33); opening a picker or a
 * row's tuning changes nothing.
 */
private fun ReplyWizardState.withTags(next: TagSectionState): ReplyWizardState {
    val changed = next.tags.map { it.toClaim() } != tagSection.tags.map { it.toClaim() }
    return copy(tagSection = next).let { if (changed) it.plainCommit() else it }
}

/** The citation section replaced, a changed fact read as [withTags] reads a tag's. */
private fun ReplyWizardState.withReferences(next: ReferenceSectionState): ReplyWizardState {
    val changed = next.references.map { it.toClaim() } != referenceSection.references.map { it.toClaim() }
    return copy(referenceSection = next).let { if (changed) it.plainCommit() else it }
}

/**
 * The reply's prepare request as its attempt's key (`intentOf`): every field
 * `prepareComment` is sent, and so everything the reply's expectation is built
 * from but the server's own facts about those fields (the cited nodes' L1 ids,
 * the gallery's digests per media id).
 */
internal fun replyIntent(
    target: String,
    current: ReplyWizardState,
    sent: SentContent,
    tags: List<TagClaim>,
    references: List<ReferenceClaim>,
): String =
    intentOf(target, current.body, current.license, tags, references, sent, current.pDirected, current.pInterest)
