package com.cogra.feature.content.wizard

import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.core.designsystem.v2.compose.PickedPicture
import com.cogra.core.designsystem.v2.media.MediaItem
import com.cogra.domain.LicenseChoice
import com.cogra.domain.compose.ComposeDraft
import com.cogra.domain.compose.DraftAsset
import com.cogra.domain.compose.DraftBodyKind
import com.cogra.domain.compose.DraftShape
import com.cogra.domain.content.isDescriptionTooLong
import com.cogra.domain.content.isPostBodyTooLong
import com.cogra.domain.content.isSensitiveReasonTooLong
import com.cogra.domain.content.isTitleTooLong
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.DeviceMedia
import com.cogra.domain.media.VideoFrame
import com.cogra.domain.signing.KnownMedia
import com.cogra.feature.content.ReferenceSectionState
import com.cogra.feature.content.TagSectionState
import java.time.Instant

/**
 * The wizard's stages, in the order the canonical boards draw them:
 * `ComposeWords`/`ComposePick` → `ComposeCrop` **or** `ComposeCover` →
 * `ComposeDetails` → `ComposeSeal` (design/readme.md §13).
 *
 * [Crop] and [Cover] are both on the media path and are exclusive: a
 * picture body is cropped, a video body gets a face. The paths differ in
 * length, which is exactly why the boards carry no step counter — the
 * header names the stage instead.
 */
enum class WizardStep { Body, Crop, Cover, Details, Seal }

/**
 * What covers a video (`ComposeCover`).
 *
 * The board offers frames lifted out of the clip and one dashed tile
 * that opens the device's own picker, and the ruling says the same in
 * words: the cover is "either a frame from the video or a chose image"
 * (jakob 2026-09-02) — but a face is not owed: "going without a cover
 * is always possible" (jakob 2026-09-10, the video-cover round), and
 * the contract, the database and the backend all accept a placement
 * naming none. Either a frame or a picture is uploaded as its own
 * still and named on the video's own upload. A clip with no face chosen
 * is still stored with a still — its first frame — whatever path it took
 * ([storesFirstFrame]).
 */
sealed interface CoverChoice {
    /**
     * No face chosen — a settled answer, not a not-yet. A clip that
     * walked the cover step and left without tapping anything keeps
     * this: DECLINED. Declining a face is not declining a still — the
     * clip is stored with its first frame ([storesFirstFrame]).
     */
    data object None : CoverChoice

    /**
     * No face chosen, and no step offered one: SKIPPED — the wizard
     * routed this clip past the cover step because of its shape
     * (design/readme.md "The feed-video rulings — 2026-09-23": "the first
     * frame is stored, not derived"; `ComposeDetailsVideo.jsx`, "THE
     * SKIPPED STEP STILL TAKES FRAME 1").
     *
     * It is a value of its own rather than [None] because the two paths
     * are not the same fact: the details door stands for a skipped clip
     * and never for one that came through the step ("a clip that came
     * through the cover step shows no door"). The wizard sets it at the
     * skip, so the fact is recorded where it happens rather than
     * re-derived. Like [None] it is stored with its first frame.
     *
     * It is not a face the author picked, so nothing draws it as one —
     * the details field stays a door, and a face chosen through that door
     * replaces it.
     */
    data object FirstFrame : CoverChoice

    /**
     * The clip gave no still: frame 1 could not be extracted or kept, so
     * the post ships without one and readers meet the neutral tile
     * (`Cover · no frames came back`). The only still-less outcome, and a
     * settled one — nothing is retried.
     */
    data object NoStill : CoverChoice

    /** One of the offered frames, by index into the offered list. */
    data class Frame(val index: Int) : CoverChoice

    /** A picture of the author's own, by picker URI. */
    data class Picture(val uri: String) : CoverChoice
}

/**
 * WHICH COVER STATES STORE THE CLIP'S FIRST FRAME as its still — the one
 * place that answers it, for both composers.
 *
 * Every clip without a chosen face, skipped or declined alike (design's
 * ruling 2026-09-24 on the feed-video rulings: "reading surfaces are
 * then ALWAYS handed a stored still, coverless or not" — a declined
 * exception would bring back the empty box the ruling exists to remove).
 * Failed extraction ([CoverChoice.NoStill]) is the only still-less clip.
 */
val CoverChoice.storesFirstFrame: Boolean
    get() = this is CoverChoice.None || this is CoverChoice.FirstFrame

/**
 * Whether a clip's face needs nothing more sent: the still it stands on
 * has its id, or it has settled on having none.
 */
fun CoverChoice.settledWith(coverMediaId: String?): Boolean =
    coverMediaId != null || this is CoverChoice.NoStill || (this is CoverChoice.None && !storesFirstFrame)

/**
 * Which half of the body is being authored.
 *
 * A post's body is words **or** media, never both and never neither
 * (D16). Both halves stay in state while the author toggles, so a
 * mis-tap is not a loss — but only the half [ComposeWizardState.mode]
 * names is submitted, which is what makes the XOR true by construction
 * rather than by a validation the composer could forget.
 */
enum class BodyMode { Words, Media }

/** Where one picked asset stands on its way to the server. */
sealed interface AssetUpload {
    /** Picked, not yet sent — the state a fresh pick and a retry share. */
    data object Idle : AssetUpload

    /**
     * A clip is being re-encoded before it can be sent.
     *
     * It carries a percentage because a transcode is long enough that a
     * spinner alone reads as a hang — a picture's own processing is
     * milliseconds and never needs one.
     */
    data class Transcoding(val percent: Int) : AssetUpload

    /**
     * The bytes are going up, part by part.
     *
     * It carries a percentage where [Running] cannot: a resumable
     * upload knows how many of its parts have landed, and a hundred
     * megabytes is long enough that a ring with no number reads as a
     * hang — which is exactly what a dropped part being retried behind
     * the scenes would otherwise look like.
     */
    data class Sending(val percent: Int) : AssetUpload

    data object Running : AssetUpload

    /**
     * On the server and READY. [known] is what the intent check holds this
     * asset's manifest entry to — the upload digest this device computed and
     * the server echoed, and the rendition digest at READY. Null on an asset
     * the load found standing (an edit's kept picture), which the sign path
     * reads back by id instead (`ledgerFor`).
     */
    data class Done(val mediaId: String, val known: KnownMedia? = null) : AssetUpload

    /**
     * The upload failed or was refused.
     *
     * [reason] names what happened and the screen resolves it to copy,
     * so the words live in `strings.xml` like every other line the app
     * shows. [serverMessage] is the server's own words where it gave
     * any — deliberately preferred, so a refusal that names the file
     * says so rather than reading as a generic fault.
     *
     * [retryable] is false for an asset the server accepted, held as
     * PROCESSING, and only then refused: the bytes already made the
     * round trip once, so asking again sends the identical bytes into
     * the identical answer. The way out is picking a different file, not
     * a retry link that is certain to fail the same way twice.
     *
     * [limited] is the server's RATE_LIMITED past the client's bounded
     * re-sends, read off the refusal's code ([failedUpload]): a fault that
     * waiting mends, so [reason] is [UploadFailure.TRANSPORT] and Retry
     * stays, and every host reads `Limit reached for now.` in the place of
     * its didn't-upload fact (ComposeUploading.md:37, jakob 2026-12-16,
     * point 25, in its short form).
     */
    data class Failed(
        val reason: UploadFailure,
        val serverMessage: String? = null,
        val retryable: Boolean = true,
        val limited: Boolean = false,
    ) : AssetUpload
}

/**
 * Every failure in this set is the rate limit's: a seal's gate then reads
 * `Limit reached for now. Signing waits for it.` with Retry
 * (ComposeSealUploading.md:45). A mixed set keeps the board's fact.
 */
internal fun List<PickedAsset>.uploadsLimited(): Boolean {
    val failures = mapNotNull { it.upload as? AssetUpload.Failed }
    return failures.isNotEmpty() && failures.all { it.limited }
}

/**
 * Something failed, and every failure is one no retry can change (a clip
 * whose re-encode failed, `retryable` false): a seal's gate reads the
 * refusal's fact alone, with no `Signing waits for it.` and no `Retry`
 * (ComposeSealUploading.md:17, :27; ReplySealUploadFailed.md:9). A mixed set
 * keeps the fault reading, whose Retry still has work to do.
 */
internal fun List<PickedAsset>.uploadsRefused(): Boolean {
    val failures = mapNotNull { it.upload as? AssetUpload.Failed }
    return failures.isNotEmpty() && failures.none { it.retryable }
}

/**
 * Whether this asset is still on its way.
 *
 * One predicate rather than a chain repeated at every reading: a clip
 * is transcoding, then sending its parts, and both are "not there yet"
 * to every surface that gates on it. Adding a third leg to the journey
 * should not mean finding ten places that forgot about it.
 */
val AssetUpload.inFlight: Boolean
    get() = this is AssetUpload.Running ||
        this is AssetUpload.Transcoding ||
        this is AssetUpload.Sending

/** How far along, where the state can say — a ring needs a number. */
val AssetUpload.percentOrNull: Int?
    get() = when (this) {
        is AssetUpload.Transcoding -> percent
        is AssetUpload.Sending -> percent
        else -> null
    }

/**
 * One picked asset, from the grid to the gallery.
 *
 * [uri] is identity: the picker's content URI is stable for the
 * session, survives the crop step, and is what the pipeline reads. Two
 * picks of the same asset are the same asset — the contract refuses a
 * gallery carrying one twice, so the picker never stages a duplicate.
 */
data class PickedAsset(
    val uri: String,
    /** The asset's own ratio, for the crop preview. Null until read. */
    val sourceRatio: Float? = null,
    val altText: String = "",
    val upload: AssetUpload = AssetUpload.Idle,
    /** The clip's length; null on a picture, which is what tells them apart. */
    val durationMs: Int? = null,
    /**
     * The clip's own cover, carried through unchanged.
     *
     * The edit surfaces draw no cover picker, so this is only ever the
     * id the load found already standing — never authored here. Losing
     * it on the way to the signed attachment claim is what silently
     * erases a covered clip's cover on edit.
     */
    val coverMediaId: String? = null,
    /**
     * Whether [coverMediaId] is a frame the load found taken rather than
     * a still its author chose — carried through exactly like
     * [coverMediaId] itself: the edit surfaces draw no cover picker, so
     * this is only ever the fact the load read, never authored here.
     */
    val coverTaken: Boolean = false,
) {
    val mediaId: String? get() = (upload as? AssetUpload.Done)?.mediaId

    val isVideo: Boolean get() = durationMs != null

    /**
     * A clip TALLER THAN WIDE — the shape whose cover step is skipped.
     *
     * The drawn rule (design/readme.md §13 "The video-cover round";
     * `ComposeDetailsVideo.jsx`; `FeedShapes.jsx`'s three shapes "in the
     * order a clip grows taller"): a vertical clip defaults to no cover,
     * horizontal and square keep the frame picker, and SHAPE ALONE
     * DECIDES, never length. So the test is height over width on the
     * displayed dimensions — [sourceRatio] is width ÷ height after
     * rotation — with no band around square: an exact 1:1 keeps the step.
     *
     * A shape not known yet (or not a usable ratio) is NOT vertical, so
     * the step stands: the step existing is the conservative default,
     * and the author can always leave it without a face.
     */
    val isVerticalClip: Boolean
        get() = isVideo && sourceRatio?.let { it.isFinite() && it > 0f && it < 1f } == true
}

/**
 * A file the pick step would not take (`ComposePickedErrors`).
 *
 * It is not a [PickedAsset]: a refused file never joined the batch, so
 * it cannot appear in the tray or in the Show-all sheet, and the accepted
 * picks carry on to the next stage without it. The refusal is drawn where
 * the file was offered, and its only way out is removing it — retrying
 * cannot make a file smaller or a format readable.
 *
 * [uri] is null for a file nothing here can read: there is no preview to
 * draw, so the tile is deliberately empty.
 */
data class RefusedPick(
    val uri: String?,
    /** Why, as a reason the screen resolves to copy. */
    val reason: UploadFailure,
    /** Draws the clip marker on the refused tile. */
    val isVideo: Boolean = false,
)

/**
 * Which sheet is open over the seal (`ComposeLicense`, `ComposePad`,
 * `ComposeSensitive`, `ComposeCitations`). One at a time: each is a drawer the
 * reader opened over the same screen.
 */
enum class SealSheet { None, License, Stance, Sensitive, Cited, Tags }

/**
 * How the wizard ended.
 *
 * [Landed] and [Expired] are not screens of the wizard — the canonical
 * boards draw them on the surfaces the author returns to (the feed
 * carries the "didn't land" card; the signed post carries the snackbar)
 * — so they are signals the route acts on, not stages to render.
 */
sealed interface WizardOutcome {
    /** Signed and relaying. [nodeId] is the post's own id once it lands. */
    data class Landed(val nodeId: String) : WizardOutcome

    /**
     * A staged act was garbage-collected before it landed: nothing was
     * spent, and the draft is kept (`ComposeExpired`). Its feed card was
     * written with the pressing account's rows, so the route only leaves.
     */
    data object Expired : WizardOutcome

    /** The author left without publishing; the draft is kept. */
    data object DraftKept : WizardOutcome

    /** `Discard it` on the seal's ask: the draft is gone and the flow is left (SealDiscardConfirm.md). */
    data object Discarded : WizardOutcome
}

/**
 * Everything the wizard's screens read.
 *
 * Deliberately one immutable value rather than a state per screen: the
 * seal has to count acts across topics, references and the body, and
 * the body step has to know whether a crop is still ahead — so a single
 * value is what makes those questions answerable without a screen
 * reaching into another screen's state.
 */
data class ComposeWizardState(
    val step: WizardStep = WizardStep.Body,
    /**
     * The composer opens on the pictures. `ComposeDraft` draws its offer
     * over the picker grid and captions the stage behind it "Or start
     * fresh —", which is the board saying which half a fresh composer
     * starts on; `ComposeWords` is the half reached by "Write words
     * instead".
     */
    val mode: BodyMode = BodyMode.Media,

    // -- The body --
    val body: String = "",
    val picked: List<PickedAsset> = emptyList(),
    /** The device's newest pictures, once a media permission allows them. */
    val deviceMedia: List<DeviceMedia> = emptyList(),

    /**
     * Files the step would not take, listed under the tray
     * (`ComposePickedErrors`). What was accepted goes on regardless —
     * `Next` never waits on a refusal being cleared.
     */
    val refused: List<RefusedPick> = emptyList(),
    val shape: DraftShape = DraftShape.Tall,
    /** Which pick the crop step is framing, by index into [picked]. */
    val framingIndex: Int = 0,

    /**
     * The framing each pick was left at, by asset URI.
     *
     * It lives in the state rather than only in the crop stage's own
     * saveable holder because the stage is *left*: walking on to the
     * details stage tears its composition down, and a saveable dies with
     * it. Re-entering — backwards from a later stage, or forwards again
     * from an earlier one — must show the author the crop they made
     * rather than a reset one (jakob 2026-09-01), and the previews on
     * every later stage have to draw that same framing, so this is also
     * what they read.
     */
    val crops: Map<String, CropSpec> = emptyMap(),

    // -- The video's face (`ComposeCover`) --

    /**
     * The frames offered as covers, oldest first, once they have been
     * lifted out of the clip. Empty until then — the board draws the
     * tiles from this, so an empty list is the loading state.
     */
    val coverFrames: List<VideoFrame> = emptyList(),

    /**
     * Whether the extraction behind [coverFrames] has answered. An empty
     * [coverFrames] means two things — still reading, or the device cut
     * nothing (`ComposeCoverNoFrames`) — and only the second draws the
     * neutral tile and the strip's failure line.
     */
    val coverFramesRead: Boolean = false,

    /**
     * Which cover the author settled on.
     *
     * Starts at [CoverChoice.None]: extraction may still be running, may
     * come back with nothing to offer, or the author may simply move on
     * before it resolves — every one of those is a settled "no cover"
     * rather than a wait, so `Next` never blocks on this (D5;
     * jakob 2026-09-10). Extraction offers and never chooses. A clip the
     * wizard routes past the cover step takes [CoverChoice.FirstFrame]
     * at that moment instead (see [advanced]).
     */
    val coverChoice: CoverChoice = CoverChoice.None,

    /** The cover's asset id once it has been uploaded on its own. */
    val coverMediaId: String? = null,

    // -- Details --
    val title: String = "",
    val description: String = "",
    val tagSection: TagSectionState = TagSectionState(),
    val referenceSection: ReferenceSectionState = ReferenceSectionState(),

    // -- The seal --
    val license: LicenseChoice = LicenseChoice.PublicDomain,
    /** The author's own attachment to the post (`ComposePad`). */
    val pDirected: Double = DEFAULT_P_DIRECTED,

    /**
     * What the open pad has under the finger — staged, not set, until Set.
     *
     * The board's own line: "release never commits, Set does". A pad that
     * wrote through on every drag would leave Cancel with nothing to
     * cancel, so the drag moves this and only Set moves [pDirected].
     */
    val stagedPDirected: Double = DEFAULT_P_DIRECTED,

    /**
     * `Start it unreachable?` stands over the parked pad: Set was pressed
     * at exactly 0.00 (ComposePad.md). It warns, never refuses.
     */
    val confirmingUnreachable: Boolean = false,

    /**
     * The author's own sensitive mark (`ComposeSensitive`).
     *
     * It veils the pictures and the words until a reader chooses
     * to look; the title stays readable, so choosing is informed.
     */
    val sensitive: Boolean = false,

    /** Shown on the veil when the author gave one; blank counts as none. */
    val sensitiveReason: String = "",

    val sheet: SealSheet = SealSheet.None,

    /**
     * The Show all sheet (`PickedSheet`) — the per-picture manager, opened
     * by the pick step's "Show all" and by the details step's picked row.
     * Order, cover, remove and describe live there and nowhere else.
     */
    val pickedSheetOpen: Boolean = false,

    /**
     * Which picture `DescribeSheet` is describing, by index into [picked].
     *
     * Alt text is authored here and never on the crop step: a geometry
     * step is no place for a keyboard
     * (`design/components/compose/DescribeSheet.prompt.md`).
     */
    val describingIndex: Int? = null,

    /**
     * The screen's one `?`, open (design/readme.md §13: at most one per
     * screen, and every one opens the house plain dialog).
     */
    val help: HelpTopic? = null,

    // -- Flow state --
    /** A held draft offered back before anything is authored. */
    val draftOffer: ComposeDraft? = null,
    val submitting: Boolean = false,
    /** The device holds no actor key — `ComposeKeyAbsent`. */
    val keyAbsent: Boolean = false,
    /**
     * What became of the last press, when it did not leave the seal
     * ([SealFault]). Going a stage back or changing a fact clears it: the
     * seal shows its plain commit again until the next press (SealSigning.md).
     */
    val fault: SealFault? = null,
    /**
     * Sign and publish was pressed while the uploads ran: the press is HELD
     * and signs the moment the last upload lands, or drops when one fails
     * (ComposeSealUploading.md). Nothing is signed while it is held.
     */
    val heldPress: Boolean = false,
    /** `Discard this post?` stands over the seal (SealDiscardConfirm). */
    val discardingPost: Boolean = false,
    /**
     * The half the body would switch to, while `Discard the words?` (or the
     * pictures, or the video) asks first — a body holding something never
     * switches before the ask is answered (ComposeBodyDiscard.md).
     */
    val askingBodySwitch: BodyMode? = null,
    /** `Discard your draft?`, raised by a tap on the dimmed roll (ComposeDraftDiscard). */
    val askingDraftDiscard: Boolean = false,
    val outcome: WizardOutcome? = null,
    /**
     * The already-published marker's last answer (ComposeDetailsReused.md),
     * TAGGED with the uploads it was asked for — see [publishedMarker].
     */
    val published: PublishedMarker? = null,
) {
    /** Every pick that has an id on the server. */
    val uploadedIds: List<String> get() = picked.mapNotNull { it.mediaId }

    /**
     * The marker the details stage draws: the answer for the media on the
     * stage NOW, so an answer for media since removed or added to is never
     * read (a fresh read follows every change). Null draws the stage at rest.
     */
    val publishedMarker: PublishedMarker?
        get() = published?.takeIf { mode == BodyMode.Media && it.mediaIds == uploadedIds }

    /**
     * The opinion pad is parked over the page, not a drawer.
     *
     * It sits at the lower centre of the viewport, the same place every
     * time, because muscle memory is part of the control
     * (design/readme.md §"Fixed elements"). Riding the sheet host would
     * draw a second sheet chrome around it — the doubled surface F2-10
     * reports — and would park it wherever the drawer happened to stop.
     */
    val padOpen: Boolean get() = sheet == SealSheet.Stance

    /** Any drawer open over the current stage — the pad is not one. */
    val anySheetOpen: Boolean
        get() = (sheet != SealSheet.None && !padOpen) || pickedSheetOpen || describingIndex != null

    /** How many picks carry a description — `DescribeCounter`'s count. */
    val describedCount: Int get() = picked.count { it.altText.isNotBlank() }

    /** Uploads still in flight, for `UploadStatusLine`'s "n of m". */
    val uploadsDone: Int get() = uploadedIds.size

    /**
     * Anything still on its way. A transcode counts: it is the clip's
     * own leg of the same journey, and a stage that called it idle would
     * let the seal look reachable while the encoder is still working.
     */
    val uploadsRunning: Boolean
        get() = picked.any {
            it.upload.inFlight
        }

    /** How far the clip's re-encode has got, when one is running. */
    val transcodingPercent: Int?
        get() = picked.firstNotNullOfOrNull { it.upload.percentOrNull }

    val uploadsFailed: Boolean get() = picked.any { it.upload is AssetUpload.Failed }

    /** Every failure is one no retry can change: the seal's gate reads the fact alone. */
    val uploadsRefused: Boolean get() = picked.uploadsRefused()

    /** Every failure is the rate limit's: the gate reads the short limit line (ComposeSealUploading.md:45). */
    val uploadsLimited: Boolean get() = picked.uploadsLimited()

    /**
     * Every pick has an id: the gallery can be attached as it stands.
     *
     * A video's face is optional, but its still is not: a chosen face,
     * or the first frame a face-less clip is stored with, has to land
     * before the body counts as complete — the placement cannot name an
     * id that does not exist yet. The wait always ends: a still that
     * cannot be made settles to [CoverChoice.NoStill].
     */
    val uploadsComplete: Boolean
        get() = picked.isNotEmpty() &&
            uploadedIds.size == picked.size &&
            (!isVideoPost || coverSettled)

    /** Whether the clip's still needs nothing more sent (see [settledWith]). */
    val coverSettled: Boolean
        get() = coverChoice.settledWith(coverMediaId)

    /**
     * The body carries something publishable. The XOR is read here
     * rather than validated at submit, so the header's `Next` is the
     * only thing that has to know about it.
     */
    val bodyReady: Boolean
        get() = when (mode) {
            BodyMode.Words -> body.isNotBlank() && !bodyTooLong
            BodyMode.Media -> picked.size in 1..MAX_POST_ASSETS
        }

    /** The words body's own cap — a media post's body is never this field. */
    val bodyTooLong: Boolean
        get() = mode == BodyMode.Words && isPostBodyTooLong(body)

    /**
     * Whether the body is one clip.
     *
     * A video is the whole body — "one video plus a cover" (jakob
     * 2026-09-02) — so this reads the single pick rather than asking
     * whether *any* pick is a video: the toggle rule below is what makes
     * a mixed body unreachable, and this stays a question about the body
     * rather than a search through it.
     */
    val isVideoPost: Boolean get() = picked.singleOrNull()?.isVideo == true

    /**
     * Whether the media path's crop stage stands between body and
     * details. A video is not cropped — it takes the cover stage
     * instead, and the two are exclusive.
     */
    val hasCropStep: Boolean get() = mode == BodyMode.Media && !isVideoPost

    /**
     * Whether the video path's cover stage stands before details — for
     * a horizontal or square clip, and for one whose shape is not known
     * yet; never for a vertical one ([PickedAsset.isVerticalClip]).
     *
     * The shape is known in time: a picked clip's ratio is read from its
     * header in the same step that stages it (`onTogglePick`), before
     * `Next` can be pressed, so the decision is made on it at the
     * moment the author leaves the body.
     */
    val hasCoverStep: Boolean
        get() = mode == BodyMode.Media && video?.isVerticalClip == false

    /**
     * Whether this clip goes pick → details, the cover step skipped for
     * its shape (`publish-a-vertical-video`). Its details field is the
     * door, and the door is the step's only entrance.
     */
    val skipsCoverStep: Boolean
        get() = mode == BodyMode.Media && video?.isVerticalClip == true

    /** The clip this post is, when it is one. */
    val video: PickedAsset? get() = picked.singleOrNull()?.takeIf { it.isVideo }

    /**
     * What this submit stages, counted the way the batch is priced —
     * each record its own signed act. A gallery adds none: attaching
     * media mints nothing, so a ten-photo post is still one Publish
     * (api-spec.md `PrepareContentPayload`).
     */
    val signedActionCount: Int
        get() = 1 + tagSection.tags.size + referenceSection.references.size

    /**
     * The one line the seal and its sheets show above the act list —
     * "Salt maps of the coast road — 2 pictures." on the canonical
     * boards.
     */
    val sealSummary: String
        get() {
            val name = title.ifBlank {
                when (mode) {
                    BodyMode.Words -> body.lineSequence().firstOrNull()?.take(SUMMARY_CHARS).orEmpty()
                    BodyMode.Media -> ""
                }
            }
            val bodyNote = when {
                mode == BodyMode.Words -> "words"
                isVideoPost -> "video"
                else -> pictureCount(picked.size)
            }
            return if (name.isBlank()) bodyNote else "$name — $bodyNote"
        }

    /**
     * Whether the seal's commit answers a press. It stays ENABLED while the
     * uploads run — a press there is held ([heldPress]) — and is disabled
     * only while a failed upload stands, the gate line saying why
     * (`SealFooter.jsx`; ComposeSealUploading.md).
     */
    val signEnabled: Boolean
        get() = !keyAbsent &&
            !titleTooLong &&
            !descriptionTooLong &&
            !bodyTooLong &&
            !sensitiveReasonTooLong &&
            when (mode) {
                BodyMode.Words -> body.isNotBlank()
                BodyMode.Media -> picked.isNotEmpty() && !uploadsFailed
            }

    /**
     * The commit was pressed and has not answered — signing, or held on the
     * uploads. The 200ms label swap and the 5s slow line count from it, and
     * the ways out refuse a press while it stands (SealSigning.md).
     */
    val pressed: Boolean get() = submitting || heldPress

    /**
     * Whether the seal may be signed NOW. Every pick must have landed an
     * id first — attaching an asset that is still uploading would send
     * a gallery entry naming nothing.
     */
    val canSign: Boolean
        get() = !submitting &&
            !keyAbsent &&
            !titleTooLong &&
            !descriptionTooLong &&
            !bodyTooLong &&
            !sensitiveReasonTooLong &&
            when (mode) {
                BodyMode.Words -> body.isNotBlank()
                BodyMode.Media -> uploadsComplete
            }

    /**
     * The one details field with a cap the write side refuses past
     * (post.md §1). It blocks the seal as well as the details screen: the
     * seal is the boundary the server sees, and a draft that reached it
     * over-titled would sign a refusal.
     */
    val titleTooLong: Boolean
        get() = isTitleTooLong(title)

    /** The description's own cap — blocks the seal the same way the title does. */
    val descriptionTooLong: Boolean
        get() = mode == BodyMode.Media && isDescriptionTooLong(description)

    /**
     * The description the post carries, or null. THE WORDS PATH COMPOSES
     * NONE (K8.1/D4; design/readme.md:8179-8181): a description is how
     * words stand beside pictures, so on the words side it is neither drawn
     * nor sent — the server refuses one at `["description"]`. A description
     * typed beside the pictures rides with them: swapping to words drops it
     * from the post, and it comes back only with the pictures it stood
     * beside.
     */
    val descriptionContent: String?
        get() = description.takeIf { mode == BodyMode.Media && it.isNotBlank() }

    /** The sensitive mark's reason, capped the same way every authored field is. */
    val sensitiveReasonTooLong: Boolean
        get() = sensitive && isSensitiveReasonTooLong(sensitiveReason)

    /** The draft this state would be kept as. */
    fun toDraft(): ComposeDraft = ComposeDraft(
        bodyKind = when (mode) {
            BodyMode.Words -> DraftBodyKind.Words
            BodyMode.Media -> DraftBodyKind.Media
        },
        body = body,
        title = title,
        description = description,
        assets = picked.map { DraftAsset(it.uri, it.altText) },
        shape = shape,
    )

    companion object {
        /** api-spec.md `PreparePostInput`: at most ten per post (D9). */
        const val MAX_POST_ASSETS = 10

        /** The low-defaults policy value the author's attachment starts at. */
        const val DEFAULT_P_DIRECTED = 0.1

        private const val SUMMARY_CHARS = 60

        fun pictureCount(n: Int): String = if (n == 1) "1 picture" else "$n pictures"

        /** Restores a held draft into a fresh wizard. */
        fun from(draft: ComposeDraft): ComposeWizardState = ComposeWizardState(
            mode = when (draft.bodyKind) {
                DraftBodyKind.Words -> BodyMode.Words
                DraftBodyKind.Media -> BodyMode.Media
            },
            body = draft.body,
            title = draft.title,
            description = draft.description,
            // Every restored pick starts un-uploaded: an id from a
            // previous session may have been swept as an orphan (D5),
            // so the wizard re-uploads rather than attaching an asset
            // that might no longer exist.
            picked = draft.assets.map { PickedAsset(it.uri, altText = it.altText) },
            shape = draft.shape,
        )
    }
}

/**
 * The picks as the composer's components see them.
 *
 * The mapping is explicit and lives here rather than in the design system,
 * which carries no domain dependency (android/CLAUDE.md).
 */
fun ComposeWizardState.pickedPictures(): List<PickedPicture> =
    picked.pickedPictures { crops[it.uri].toFraming() }

// ---------------------------------------------------------------------
// Transitions. Pure functions on the state, so every branch of the
// wizard is a JVM test rather than a UI one.
// ---------------------------------------------------------------------

/**
 * The `Next` action of whichever stage is showing, or null when the
 * stage is not ready to advance. Returning null rather than throwing is
 * what lets the header disable the pill from the same rule that moves
 * the wizard.
 */
fun ComposeWizardState.advanced(): ComposeWizardState? = when (step) {
    WizardStep.Body -> when {
        !bodyReady -> null
        hasCropStep -> copy(step = WizardStep.Crop, framingIndex = 0)
        // `ComposePick` → `ComposeCover` for "a horizontal or square
        // video — its face".
        hasCoverStep -> copy(step = WizardStep.Cover)
        // `ComposePick` → `ComposeDetailsVideo` for "a vertical video —
        // no cover step, the door waits on details". The skip is where
        // the clip takes its first frame as its still; a face already
        // chosen through the door survives a walk back to the pick.
        skipsCoverStep -> copy(
            step = WizardStep.Details,
            coverChoice = if (coverChoice == CoverChoice.None) CoverChoice.FirstFrame else coverChoice,
        )
        else -> copy(step = WizardStep.Details)
    }
    WizardStep.Crop -> copy(step = WizardStep.Details)
    WizardStep.Cover -> copy(step = WizardStep.Details)
    WizardStep.Details -> copy(step = WizardStep.Seal)
    // The seal advances by signing, never by `Next`.
    WizardStep.Seal -> null
}

/**
 * One stage back — the header's arrow, the system gesture, and the
 * seal's own `Back` pill alike (jakob 2026-08-31: back "always goes back
 * one step").
 *
 * Null where there is no earlier stage to reach, which is what makes the
 * first stage the one place back leaves from. The draft is kept either
 * way; it is written continuously rather than at the exit.
 */
fun ComposeWizardState.retreated(): ComposeWizardState? = when {
    // A sheet is a drawer over the stage and the pad is parked above it:
    // either closes before the stage moves, and closing the pad stages
    // nothing, exactly as Cancel does not.
    anySheetOpen || padOpen -> closedSheets()
    step == WizardStep.Body -> null
    step == WizardStep.Crop -> copy(step = WizardStep.Body)
    // The cover stage is reached from the pick, so back returns there —
    // unless the clip skipped it and the details door opened it, in
    // which case the stage one back is the details that asked
    // (`give-a-vertical-clip-a-cover`).
    step == WizardStep.Cover -> copy(step = if (skipsCoverStep) WizardStep.Details else WizardStep.Body)
    step == WizardStep.Details -> when {
        hasCropStep -> copy(step = WizardStep.Crop)
        hasCoverStep -> copy(step = WizardStep.Cover)
        else -> copy(step = WizardStep.Body)
    }
    // A refusal reading never stands again before the next press (SealSigning.md).
    else -> copy(step = WizardStep.Details, fault = null)
}

/**
 * The details door's "Add a cover": the step the clip skipped, opened on
 * purpose (`ComposeDetailsVideo` → `ComposeCover`,
 * `give-a-vertical-clip-a-cover`). Its `Next` comes back to details.
 *
 * Null anywhere the door does not stand: a clip that walked the cover
 * step shows no door — its step is one Back away.
 */
fun ComposeWizardState.openedCoverStep(): ComposeWizardState? =
    if (step == WizardStep.Details && skipsCoverStep) copy(step = WizardStep.Cover) else null

/** Drops every drawer without moving the stage. */
fun ComposeWizardState.closedSheets(): ComposeWizardState =
    copy(sheet = SealSheet.None, pickedSheetOpen = false, describingIndex = null, confirmingUnreachable = false)

/**
 * Switches the body's half. Both halves survive the switch — the
 * author who wrote a paragraph, changed their mind, and changed it back
 * finds the paragraph — but only the named half is ever submitted.
 */
fun ComposeWizardState.withMode(next: BodyMode): ComposeWizardState =
    if (next == mode) this else copy(mode = next)

/**
 * Adds or removes a pick, the way a picker grid's tile toggles.
 *
 * Order is selection order, and the first pick is the cover — the
 * canonical board says so in as many words ("The first one is the
 * cover"), and the contract derives `displayOrder`/`isCover` from the
 * list's own order, so nothing here carries an index that could
 * disagree with itself.
 *
 * **A pick the body cannot take is REFUSED IN WORDS, never dropped and
 * never swapped in** (`ComposePick.md`, `ComposePickedErrors.md`; copy-voice
 * "Refused files"): one line per file, listed under the tray.
 *
 * - An eleventh picture: `That's more than a post carries — up to ten
 *   pictures.` — NEVER a picture dropped in silence.
 * - A clip beside pictures, or a picture beside a staged clip: `A post
 *   carries pictures or one video, not both.` — the pictures (or the clip)
 *   stay. A body is a video *or* a gallery, never a mixture.
 * - A clip over a staged clip: `A post carries one video.` — the staged clip
 *   stays (round 22, ask 13 H). The grid is dead then, so only a photos-app
 *   batch carrying two clips reaches this, and its first clip is the body.
 */
fun ComposeWizardState.togglePick(
    uri: String,
    sourceRatio: Float? = null,
    durationMs: Int? = null,
): ComposeWizardState {
    if (picked.any { it.uri == uri }) return removePick(uri)
    val picking = PickedAsset(uri, sourceRatio, durationMs = durationMs)
    return when {
        picking.isVideo && picked.isEmpty() -> copy(picked = listOf(picking)).clearedCover()
        picking.isVideo && isVideoPost -> refusing(uri, UploadFailure.POST_ONE_VIDEO, true)
        picking.isVideo || isVideoPost -> refusing(uri, UploadFailure.POST_MIXED_BODY, picking.isVideo)
        picked.size >= ComposeWizardState.MAX_POST_ASSETS -> refusing(uri, UploadFailure.POST_PICTURE_COUNT, false)
        else -> copy(picked = picked + picking)
    }
}

/** One more line under the tray, for a file that never joined the batch. */
private fun ComposeWizardState.refusing(uri: String, reason: UploadFailure, isVideo: Boolean): ComposeWizardState =
    copy(refused = refused + RefusedPick(uri, reason, isVideo))

/**
 * Forgets a previous clip's face.
 *
 * Frames belong to the clip they were lifted from, and an id belongs to
 * bytes already on the server — carrying either across a change of body
 * would cover one video with another's face.
 */
fun ComposeWizardState.clearedCover(): ComposeWizardState = copy(
    coverFrames = emptyList(),
    coverFramesRead = false,
    coverChoice = CoverChoice.None,
    coverMediaId = null,
)

/**
 * Records the id a face landed as — only while that face still stands.
 *
 * AN ID BELONGS TO THE FACE IT WAS UPLOADED FOR. Choosing a new face
 * drops the id, but the upload of the old one may still be in flight
 * and land after it; written unconditionally, the old id would then
 * pose as the new face's, and the next journey would skip uploading the
 * face the author actually chose.
 */
fun ComposeWizardState.withCoverIdFor(choice: CoverChoice, id: String?): ComposeWizardState =
    if (coverChoice == choice) copy(coverMediaId = id) else this

/**
 * Frame 1 could not be made: the clip ships without a still, silently
 * (`Cover · no frames came back` is what readers meet). A face chosen
 * meanwhile is left alone.
 */
fun ComposeWizardState.withoutFirstFrame(): ComposeWizardState =
    if (coverChoice.storesFirstFrame) copy(coverChoice = CoverChoice.NoStill) else this

/**
 * Drops a pick from the tray without touching the rest of the order.
 *
 * **THE LAST × GIVES THE PICK STEP BACK** (the video path's ruling,
 * `design/designs/canonical/screens/ComposeDetailsVideo.jsx:23-32`, and
 * jakob's 2026-09-23 ruling applying it to the manager,
 * `ComposePicked.jsx`/`ComposeDetails.jsx`). A wizard stage never stands
 * on a body that is gone: emptying the tray — the video's own ×, or the
 * last picture in the Show-all manager — returns [WizardStep.Body] with
 * the manager closed, so an empty Details or Seal is never reachable.
 * [BodyMode] is untouched: the stage does not become the words path,
 * only the picked media picker's own toggle does that.
 */
fun ComposeWizardState.removePick(uri: String): ComposeWizardState {
    val remaining = picked.filterNot { it.uri == uri }
    val emptied = remaining.isEmpty() && picked.isNotEmpty()
    return copy(
        picked = remaining,
        // The framing cursor must not point past the end after a removal.
        framingIndex = framingIndex.coerceAtMost((remaining.size - 1).coerceAtLeast(0)),
        // A framing describes a picture that is no longer in the post. Kept,
        // it would be handed to a re-pick of the same asset as if the author
        // had framed it this time.
        crops = crops - uri,
        // A sheet describing the removed picture has nothing left to describe.
        describingIndex = null,
        step = if (emptied) WizardStep.Body else step,
        pickedSheetOpen = if (emptied) false else pickedSheetOpen,
    )
}

/**
 * Moves one pick in the order — `PickedSheet`'s drag, and its move-earlier
 * / move-later accessibility actions.
 *
 * **The first one is the cover, and the badge travels with reorder**: there
 * is no separate cover flag to keep in step, because the order *is* the
 * answer. The contract derives `displayOrder` and `isCover` from this list,
 * so nothing here carries an index that could disagree with itself.
 */
fun ComposeWizardState.movedPick(from: Int, to: Int): ComposeWizardState {
    if (from !in picked.indices || to !in picked.indices || from == to) return this
    val reordered = picked.toMutableList().apply { add(to, removeAt(from)) }
    return copy(picked = reordered)
}

fun ComposeWizardState.withUpload(uri: String, upload: AssetUpload): ComposeWizardState =
    copy(picked = picked.withUpload(uri, upload))

/**
 * The picks [crops] frames differently from the framing their upload was
 * started at — or finished with.
 *
 * A NEW FRAMING MAKES A SENT PICTURE THE WRONG PICTURE: a pick framed again
 * after its upload started — back from the details stage, or re-shaped by a
 * chip — has to be sent again when the crop is left, or the post publishes
 * the framing the author moved away from (jakob's A1, 2026-11-13; the avatar
 * flow's own rule, `AvatarFlowViewModel.onCropCommitted`).
 */
fun ComposeWizardState.reframedBy(crops: Map<String, CropSpec>): List<String> =
    picked.filter { it.upload !is AssetUpload.Idle && this.crops[it.uri] != crops[it.uri] }.map { it.uri }

/** The framings the crop stage reports, each re-framed pick's upload back to `Idle` so it is sent again. */
fun ComposeWizardState.withCrops(crops: Map<String, CropSpec>): ComposeWizardState {
    if (this.crops == crops) return this
    return reframedBy(crops).fold(copy(crops = crops)) { next, uri -> next.withUpload(uri, AssetUpload.Idle) }
}

fun ComposeWizardState.withSourceRatio(uri: String, ratio: Float): ComposeWizardState =
    copy(picked = picked.withSourceRatio(uri, ratio))

fun ComposeWizardState.withAltText(uri: String, text: String): ComposeWizardState =
    copy(picked = picked.withAltText(uri, text))

/**
 * `Discard` on the body-switch ask (ComposeBodyDiscard.md): the half being
 * left goes and the other opens empty — a post's body is words or pictures,
 * never both — while the rest of the draft (title, description, tags,
 * citations) stays.
 */
fun ComposeWizardState.discardedHalf(next: BodyMode): ComposeWizardState = when (next) {
    BodyMode.Media -> copy(body = "", mode = BodyMode.Media, askingBodySwitch = null)
    BodyMode.Words -> copy(
        picked = emptyList(),
        crops = emptyMap(),
        refused = emptyList(),
        coverChoice = CoverChoice.None,
        coverMediaId = null,
        coverFrames = emptyList(),
        mode = BodyMode.Words,
        askingBodySwitch = null,
    )
}

/**
 * `Add pictures instead` / `Write words instead` (ComposeBodyDiscard.md): a
 * body holding something asks first; an empty one switches silently.
 */
fun ComposeWizardState.switchedOrAsked(next: BodyMode): ComposeWizardState = when {
    next == mode -> this
    mode == BodyMode.Words && body.isNotBlank() -> copy(askingBodySwitch = next)
    mode == BodyMode.Media && picked.isNotEmpty() -> copy(askingBodySwitch = next)
    else -> withMode(next)
}

/**
 * After a staged tag or citation leaves: a changed fact clears a refusal
 * reading, and the last removal from an editing sheet closes it to the seal
 * (ComposeTags.md, ComposeCitations.md).
 */
fun ComposeWizardState.afterRemoval(): ComposeWizardState {
    val emptied = (sheet == SealSheet.Tags && tagSection.tags.isEmpty()) ||
        (sheet == SealSheet.Cited && referenceSection.references.isEmpty())
    return copy(fault = null, sheet = if (emptied) SealSheet.None else sheet)
}

/**
 * The earliest of the author's own published posts carrying media on the
 * stage (`ownPublishedPlacement`), keyed by the [mediaIds] it answered.
 */
data class PublishedMarker(val mediaIds: List<String>, val postId: String, val publishedAt: Instant)
