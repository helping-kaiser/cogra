package com.cogra.feature.content.reply

import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.core.designsystem.v2.compose.PickedPicture
import com.cogra.core.designsystem.v2.media.MediaItem
import com.cogra.domain.LicenseChoice
import com.cogra.domain.content.isCommentBodyTooLong
import com.cogra.domain.content.isSensitiveReasonTooLong
import com.cogra.domain.media.VideoFrame
import com.cogra.domain.repo.ContentRepository
import com.cogra.feature.content.ReferenceSectionState
import com.cogra.feature.content.TagSectionState
import com.cogra.feature.content.wizard.AssetUpload
import com.cogra.feature.content.wizard.CoverChoice
import com.cogra.feature.content.wizard.PickedAsset
import com.cogra.feature.content.wizard.RefusedPick
import com.cogra.feature.content.wizard.UploadFailure
import com.cogra.feature.content.wizard.inFlight
import com.cogra.feature.content.wizard.pickedPictures
import com.cogra.feature.content.wizard.settledWith
import com.cogra.feature.content.wizard.uploadsRefused
import com.cogra.feature.content.wizard.withAltText
import com.cogra.feature.content.wizard.withSourceRatio
import com.cogra.feature.content.wizard.withUpload

/**
 * The reply wizard's stages, in the order the canonical boards draw
 * them: `ReplyCompose`/`ReplyPictures` → `ReplySeal`.
 *
 * **Two boards, one stage.** `ReplyCompose` and `ReplyPictures` are the
 * same screen in two states — the second is the first once pictures are
 * in the tray, and every edge they carry in `graph.json` is the same
 * edge (back and X to the thread, `Next` to the seal, the words to
 * themselves). Splitting them into two steps would make "the author
 * removed their last picture" a stage transition, which is not what the
 * boards draw.
 *
 * There is no crop stage: comment pictures never crop
 * (design/readme.md §The media slice), so they upload at pick.
 */
enum class ReplyStep { Compose, Seal }

/**
 * Which drawer is open over the seal (`ComposeLicense`, `ReplyPad`, and
 * the two declaring sections). One at a time: each is a drawer the
 * author opened over the same seal.
 *
 * [Sensitive] is `ReplySeal`'s Mark row (graph.json `via=8`), opening
 * the one `ComposeSensitive` sheet every marking surface opens. It
 * waited on a veiled comment having a face — a switch whose result
 * nothing draws is not a control — and design/backlog.md item 25 part 4
 * built that face on 2026-09-02: "the reply-wizard lanes can implement
 * ReplySeal 1:1".
 *
 * The seal's `+ Add a tag` and `+ Cite something` open no sheet: they open
 * the TagPicker and the ReferencePicker in the reply's place (round 27).
 * [Tags] is the staged tags' manager (`TagsSheet`, the post seal's own),
 * behind the Tags row once a tag is staged; [Cited] the citations'.
 */
enum class ReplySealSheet { None, License, Stance, Sensitive, Tags, Cited }

/** Whether the reply answers the post itself or one of its comments. */
enum class ReplyTargetKind { Post, Comment }

/**
 * What the reply answers, as the composer's target card draws it.
 *
 * The card is the same on both entries the thread offers: "Add a
 * comment" pins the post, "Reply" on a comment pins that comment
 * (graph.json `ReplyEntry` 5 and 7). Only [kind] and the labels differ,
 * because `PrepareCommentInput.target` is one id either way.
 */
data class ReplyTarget(
    val id: String,
    val kind: ReplyTargetKind,
    /** The post's title, or the answered comment's opening words. */
    val title: String,
    /** The line under it — the target's own words, clipped to one line. */
    val snippet: String,
    val authorHandle: String,
    val avatarUrl: String? = null,
    /** The post whose thread the reply stands in, which a restore returns over (ReplySealKeyAbsent.md:7). */
    val postId: String? = null,
) {
    /**
     * The seal's act row: "Reply to @ada's post" on the canonical board,
     * and the same sentence about a comment when one is answered.
     */
    val actLabel: String
        get() = when (kind) {
            ReplyTargetKind.Post -> "Reply to @$authorHandle's post"
            ReplyTargetKind.Comment -> "Reply to @$authorHandle's comment"
        }
}

/**
 * How the reply wizard ended.
 *
 * **There is no draft outcome.** Comments keep no drafts (jakob
 * 2026-09-01, "i think we dont need comment drafts"), so leaving
 * discards what was written and the thread is simply where the author
 * lands. The post wizard's `DraftKept` has no counterpart here.
 */
sealed interface ReplyOutcome {
    /** Signed and relaying. [nodeId] is the comment's own id. */
    data class Signed(val nodeId: String) : ReplyOutcome

    /** The author left; the in-progress comment was discarded. */
    data object Left : ReplyOutcome
}

/**
 * Everything the reply wizard's screens read.
 *
 * One immutable value rather than a state per screen, for the reason the
 * post wizard's is: the seal counts acts across topics, references and
 * the body, so a single value is what makes that answerable without one
 * screen reaching into another's state.
 */
data class ReplyWizardState(
    val step: ReplyStep = ReplyStep.Compose,
    /** Null only before the thread has said what is being answered. */
    val target: ReplyTarget? = null,

    // -- The body --
    val body: String = "",
    val picked: List<PickedAsset> = emptyList(),

    // -- The clip's face, when the body is a clip (`ReplyVideo`) --

    /**
     * The frames offered as covers, once they have been lifted out of
     * the clip. The comment composer is one screen, so the face is
     * picked here rather than in a stage of its own — which is why these
     * are loaded when the clip is picked rather than on entering a
     * stage.
     */
    val coverFrames: List<VideoFrame> = emptyList(),
    /**
     * Which cover the author settled on.
     *
     * Starts at [CoverChoice.None]: extraction may still be running, may
     * come back with nothing to offer, or the author may simply move on
     * to the seal before it resolves — every one of those is a settled
     * "no face" rather than a wait, so `Next` never blocks on this
     * (jakob 2026-09-10, the video-cover round). Extraction offers and
     * never chooses. A vertical clip starts at [CoverChoice.FirstFrame]
     * instead: there is no step to skip at comment scale, so the row is
     * what gives way. Either way a clip with no face chosen is stored
     * with its first frame.
     */
    val coverChoice: CoverChoice = CoverChoice.None,
    val coverMediaId: String? = null,

    /**
     * Whether a vertical clip's door has been opened onto the cover row
     * (`ReplyVideoFailed` → `ReplyVideo`: "the row is what the door
     * opens"). A horizontal or square clip wears the row from the start
     * and never reads this.
     */
    val coverRowOpen: Boolean = false,

    /**
     * Files the composer would not take (`ReplyMediaErrors`). Nothing
     * was attached, so the composer is still whatever it was — the
     * refusal sits beside it rather than replacing it.
     */
    val refused: List<RefusedPick> = emptyList(),

    /** The leave the author has been asked to confirm (`DiscardConfirm`). */
    val confirmingDiscard: Boolean = false,

    // -- The seal --
    val tagSection: TagSectionState = TagSectionState(),
    val referenceSection: ReferenceSectionState = ReferenceSectionState(),
    val license: LicenseChoice = LicenseChoice.PublicDomain,
    /** Enthusiasm — the pad's horizontal axis, For against Against. */
    val pDirected: Double = DEFAULT_P,
    /** Effort — the pad's vertical axis, More against Less. */
    val pInterest: Double = DEFAULT_P,
    /**
     * The author's own sensitive mark. On a comment the veil covers the
     * words and pictures as one — there is no description to leave
     * standing (ruling 42).
     */
    val sensitive: Boolean = false,
    /** Shown on the veil; only ever sent under [sensitive]. */
    val sensitiveReason: String = "",
    val sheet: ReplySealSheet = ReplySealSheet.None,

    /** Which picture `DescribeSheet` is describing, by index into [picked]. */
    val describingIndex: Int? = null,

    /** The screen's one `?` (design/readme.md §13: at most one per screen). */
    val help: HelpTopic? = null,

    // -- Flow state --
    val submitting: Boolean = false,
    /** The device holds no actor key — `ComposeKeyAbsent`. */
    val keyAbsent: Boolean = false,
    /** A refusal that named no field of its own, in the server's words. */
    val refusal: String? = null,
    /**
     * `This shouldn't have happened` stands in Sign comment's place: a staged
     * act refused whose target landed, which the picking should have blocked
     * (ReplySeal.md:25, SealFaultBug.md) — no row marked, no server words.
     */
    val bugNotice: Boolean = false,
    /**
     * The write rule refused the reply: the signing limit's notice stands in
     * Sign comment's place, nothing staged or spent, never Retry
     * (ReplySeal.md:29, WriteRuleFailed.md:25-31).
     */
    val writeRuleRefused: Boolean = false,
    val signingFailed: Boolean = false,
    val transportFailed: Boolean = false,
    /** The server, or the signer on this device, refused the whole reply (NetworkError.md:7, :37-41). */
    val notThrough: Boolean = false,
    /** The account's mail address is not verified yet (NetworkError.md:43). */
    val unverifiedEmail: Boolean = false,
    /** The rate limit stopped the prepare: its line above Sign comment, which stays (copy-voice, *Faults by code*). */
    val limited: Boolean = false,
    val outcome: ReplyOutcome? = null,
) {
    /**
     * Whether the body is one clip (`ReplyVideo`).
     *
     * A comment carries up to four pictures **or** one video and its
     * cover, never both kinds — the post's grammar at comment caps. The
     * pick rule below is what makes a mixture unreachable, so this stays
     * a question about the body rather than a search through it.
     */
    val isVideoComment: Boolean get() = picked.singleOrNull()?.isVideo == true

    /** The clip this comment is, when it is one. */
    val video: PickedAsset? get() = picked.singleOrNull()?.takeIf { it.isVideo }

    /** Whether the composer draws its pictures state (`ReplyPictures`). */
    val hasPictures: Boolean get() = picked.isNotEmpty() && !isVideoComment

    /** Every pick that has an id on the server. */
    val uploadedIds: List<String> get() = picked.mapNotNull { it.mediaId }

    /** Uploads landed, for `UploadStatusLine`'s "n of m". */
    val uploadsDone: Int get() = uploadedIds.size

    /**
     * Anything still on its way. A transcode counts: it is the clip's
     * own leg of the same journey, and a composer that called it idle
     * would let the seal look reachable while the encoder is working.
     */
    val uploadsRunning: Boolean
        get() = picked.any {
            it.upload.inFlight
        }

    val uploadsFailed: Boolean get() = picked.any { it.upload is AssetUpload.Failed }

    /** Every failure is one no retry can change: the seal's gate reads the fact alone. */
    val uploadsRefused: Boolean get() = picked.uploadsRefused()

    /**
     * Every pick has an id: the gallery can be attached as it stands.
     *
     * A clip's face is optional, but its still is not: a chosen face, or
     * the first frame a face-less clip is stored with, has to land before
     * the clip counts as complete — the placement cannot name an id that
     * does not exist yet. The wait always ends: a still that cannot be
     * made settles to [CoverChoice.NoStill].
     */
    val uploadsComplete: Boolean
        get() = uploadedIds.size == picked.size && (!isVideoComment || coverSettled)

    /** Whether the clip's still needs nothing more sent (`settledWith`). */
    val coverSettled: Boolean
        get() = coverChoice.settledWith(coverMediaId)

    /**
     * Whether the clip's cover field is the door rather than the row —
     * a vertical clip's default at comment scale (design/readme.md §13
     * "Comment scale inherits at its scale"), until the author opens it.
     */
    val coverDoorShowing: Boolean
        get() = video?.isVerticalClip == true && !coverRowOpen

    /**
     * The stance pad is parked over the page, not a drawer.
     *
     * It is `position: fixed` at the lower centre of the viewport, the
     * same place every time, because muscle memory is part of the
     * control (design/readme.md §"Fixed elements"). Riding the sheet
     * host would draw a second sheet chrome around it — the doubled
     * surface F2-10 reports — and would park it wherever the drawer
     * happened to stop.
     */
    val padOpen: Boolean get() = sheet == ReplySealSheet.Stance

    /** Any drawer open over the current stage — the pad is not one. */
    val anySheetOpen: Boolean
        get() = (sheet != ReplySealSheet.None && !padOpen) || describingIndex != null

    /**
     * How many picks carry a description — `DescribeCounter`'s count.
     *
     * A clip counts as one: it takes **one** description for the whole
     * thing (jakob 2026-09-02), and its cover takes none of its own —
     * the cover is the video's face, not a second picture.
     */
    val describedCount: Int get() = picked.count { it.altText.isNotBlank() }

    /**
     * What the add control says, or null where the composer carries
     * none at all.
     *
     * The three states are the boards': an empty composer offers both
     * kinds, a tray of pictures counts them, and a clip **removes the
     * control** — a comment is pictures or a video, and an add button
     * that could only refuse is worse than no button.
     */
    val addLabel: String?
        get() = when {
            isVideoComment -> null
            picked.isEmpty() -> "+ Add pictures or a video"
            else -> "+ Add pictures · ${picked.size} of $MAX_PICTURES"
        }

    /** Whether another picture may be picked (`+ Add pictures · n of 4`). */
    val canAddPicture: Boolean get() = !isVideoComment && picked.size < MAX_PICTURES

    /**
     * A comment is words **plus** optional pictures, deliberately
     * asymmetric to a post's exclusive-or: an answer is words first
     * (D16). So the words alone decide whether the composer may advance
     * — a picture never stands in for them.
     */
    val bodyReady: Boolean get() = body.isNotBlank() && !bodyTooLong

    /** The reply body's own cap. */
    val bodyTooLong: Boolean get() = isCommentBodyTooLong(body)

    /** The sensitive mark's reason, capped the same way every authored field is. */
    val sensitiveReasonTooLong: Boolean get() = sensitive && isSensitiveReasonTooLong(sensitiveReason)

    /**
     * What this submit stages, counted the way the batch is priced —
     * each record its own signed act. A gallery adds none: attaching
     * media mints nothing (api-spec.md `PrepareContentPayload`), which
     * is why the canonical board reads "1 thing, signed" beside two
     * pictures.
     */
    val signedActionCount: Int
        get() = 1 + tagSection.tags.size + referenceSection.references.size

    /**
     * The seal's caption: `Reply to "The long way home" — 89 characters.`
     */
    val sealSummary: String
        get() {
            val name = target?.title.orEmpty()
            val count = if (body.length == 1) "1 character" else "${body.length} characters"
            return if (name.isBlank()) count else "Reply to \"$name\" — $count"
        }

    /**
     * Whether the seal may be signed. Every pick must have landed an id
     * first — attaching an asset that is still uploading would send a
     * gallery entry naming nothing, which is what `ComposeSealUploading`
     * holds the button for.
     */
    val canSign: Boolean
        get() = !submitting && !keyAbsent && bodyReady && uploadsComplete && !sensitiveReasonTooLong

    /**
     * Whether leaving would lose something, and so has to ask first.
     *
     * The reply composer keeps no draft: "leaving them discards, so a
     * non-empty composer is asked first… An empty composer leaves at
     * once — a confirm with nothing to lose is noise"
     * (design/readme.md §13).
     *
     * A refused file is **not** content: it never joined the composer,
     * so a composer carrying only refusals has nothing to lose and
     * leaves without a question.
     */
    val hasSomethingToLose: Boolean get() = body.isNotBlank() || picked.isNotEmpty()

    companion object {
        /**
         * api-spec.md `PrepareCommentInput`: at most four per comment
         * (D9). A comment gallery is a supporting picture, not an album
         * — which is why it is four where a post's is ten.
         */
        const val MAX_PICTURES = ContentRepository.MAX_COMMENT_ATTACHMENTS

        /** The low-defaults policy value both parameters start at. */
        const val DEFAULT_P = 0.1
    }
}

/**
 * The picks as the composer's components see them.
 *
 * Mapped here rather than in the design system, which carries no domain
 * dependency (android/CLAUDE.md). Comment pictures never crop, so every
 * item carries its own ratio and no framing.
 */
fun ReplyWizardState.pickedPictures(): List<PickedPicture> = picked.pickedPictures()

/**
 * Forgets a previous clip's face.
 *
 * Frames belong to the clip they were lifted from, and an id belongs to
 * bytes already on the server — carrying either across a change of body
 * would cover one video with another's face.
 */
fun ReplyWizardState.clearedCover(): ReplyWizardState = copy(
    coverFrames = emptyList(),
    coverChoice = CoverChoice.None,
    coverMediaId = null,
    coverRowOpen = false,
)

// ---------------------------------------------------------------------
// Transitions. Pure functions on the state, so every branch of the
// wizard is a JVM test rather than a UI one.
// ---------------------------------------------------------------------

/**
 * The `Next` of whichever stage is showing, or null when the stage is
 * not ready to advance. Returning null rather than throwing is what lets
 * the footer disable the pill from the same rule that moves the wizard.
 */
fun ReplyWizardState.advanced(): ReplyWizardState? = when (step) {
    ReplyStep.Compose -> if (bodyReady) copy(step = ReplyStep.Seal) else null
    // The seal advances by signing, never by `Next`.
    ReplyStep.Seal -> null
}

/**
 * One stage back — the header's arrow, the system gesture, and the
 * seal's own `Back` pill alike (graph.json `ReplySeal` 1 and 10 reach
 * the same place).
 *
 * Null where there is no earlier stage to reach, which is what makes the
 * composer the one place back leaves the flow from. Leaving discards:
 * comments keep no drafts.
 */
fun ReplyWizardState.retreated(): ReplyWizardState? = when {
    // A drawer sits over the stage, and so does the parked pad: either
    // closes before the stage moves. Backing out of the pad stages
    // nothing, exactly as its own Cancel does.
    anySheetOpen || padOpen -> closedSheets()
    step == ReplyStep.Compose -> null
    else -> copy(step = ReplyStep.Compose)
}

/** Drops every drawer without moving the stage. */
fun ReplyWizardState.closedSheets(): ReplyWizardState =
    copy(sheet = ReplySealSheet.None, describingIndex = null)

/**
 * Adds one pick from the platform picker.
 *
 * A pick past the cap is refused rather than dropped silently, and a
 * second pick of the same asset is ignored: the contract refuses a
 * gallery carrying one twice.
 */
fun ReplyWizardState.addPick(
    uri: String,
    sourceRatio: Float? = null,
    durationMs: Int? = null,
): ReplyWizardState {
    if (picked.any { it.uri == uri }) return this
    val picking = PickedAsset(uri, sourceRatio, durationMs = durationMs)
    // Pictures **or** one video, never both kinds — the post's grammar
    // at comment caps. A clip is the whole body, so it replaces whatever
    // was there rather than being refused beside it: the file the author
    // just chose is the one they meant.
    // A vertical clip carries its first frame as its still from the
    // moment it is staged: the composer opens on the door, and there is
    // no step to skip, so staging is where the skip happens.
    if (picking.isVideo) {
        return copy(picked = listOf(picking)).clearedCover().let {
            if (picking.isVerticalClip) it.copy(coverChoice = CoverChoice.FirstFrame) else it
        }
    }
    if (isVideoComment) return copy(picked = listOf(picking)).clearedCover()
    if (!canAddPicture) return this
    return copy(picked = picked + picking)
}

/**
 * Drops a pick from the tray without touching the rest of the order.
 *
 * Removing the clip returns the composer to words (`ReplyVideo` 5, "the
 * video leaves — the composer is words again"), which is what dropping
 * its face along with it means.
 */
fun ReplyWizardState.removePick(uri: String): ReplyWizardState = copy(
    picked = picked.filterNot { it.uri == uri },
    // A sheet describing the removed picture has nothing left to describe.
    describingIndex = null,
).let { if (it.picked.isEmpty()) it.clearedCover() else it }

/** Clears one refusal (`ReplyMediaErrors`, "Remove it"). */
fun ReplyWizardState.dismissedRefusal(index: Int): ReplyWizardState =
    if (index !in refused.indices) {
        this
    } else {
        copy(refused = refused.filterIndexed { at, _ -> at != index })
    }

fun ReplyWizardState.withUpload(uri: String, upload: AssetUpload): ReplyWizardState =
    copy(picked = picked.withUpload(uri, upload))

fun ReplyWizardState.withSourceRatio(uri: String, ratio: Float): ReplyWizardState =
    copy(picked = picked.withSourceRatio(uri, ratio))

fun ReplyWizardState.withAltText(uri: String, text: String): ReplyWizardState =
    copy(picked = picked.withAltText(uri, text))
