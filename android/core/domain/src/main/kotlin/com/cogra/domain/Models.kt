// Domain views of the slice-1 API vocabulary (api-spec.md). Mapped from
// the generated Apollo types by core:network; nothing here depends on
// the transport.

package com.cogra.domain

import com.cogra.crypto.Family
import com.cogra.domain.saved.CommentTarget
import java.time.Instant

/** A fresh access + refresh token pair (auth.md "Tokens"). */
data class AuthTokens(
    val accessToken: String,
    val refreshToken: String,
    /**
     * The account the pair authenticates (`AuthSession.user.id`) — the
     * custody key the identity store scopes its material by (auth.md
     * "Multi-account device custody").
     */
    val accountId: String,
)

/**
 * A successful login's payload: the token pair plus the pending
 * refresh-token-reuse security event, delivered exactly once by the
 * first login after detection (auth.md "Reuse detection").
 */
data class LoginGrant(
    val tokens: AuthTokens,
    val reuseDetectedAt: Instant?,
)

/** An active authentication session — one per refresh token. */
data class SessionInfo(
    val id: String,
    val deviceLabel: String?,
    val createdAt: Instant,
    val lastUsedAt: Instant?,
    val isCurrent: Boolean,
)

/**
 * A user account's service state (auth.md "Account states"): it gates
 * acting, never reading. The client gates acting mutations on MEMBER —
 * a FORBIDDEN from an acting call is a client bug, not a state to
 * render (api-spec.md "Conventions").
 */
enum class AccountState {
    GUEST,
    APPLICANT,
    MEMBER,

    /** A state this client version does not know — gate acting. */
    UNKNOWN,
}

/**
 * How the viewer's own account is deleted from here (api-spec.md
 * `AccountDeletionPath`): the one deletion verb that will answer, as the
 * server computes it. The client never re-derives it from the
 * application.
 */
enum class AccountDeletionPath {
    /** deleteApplicantAccount: removed at once. */
    IMMEDIATE,

    /** requestAccountDeletion: the mailed link and the grace. */
    BY_LINK,

    /** Neither verb opens yet. */
    LOCKED,

    /** A path this client version does not know — treat as locked. */
    UNKNOWN,
}

/** The viewer's own account. */
data class UserProfile(
    val id: String,
    val handle: String,
    val displayName: String?,
    val accountState: AccountState,
    /**
     * Whether the viewer's reciprocal Opinion toward [invitedBy] exists —
     * graph-derived, mirror-confirmed or in flight (auth.md
     * "Reciprocation is the joiner's own act"). Vacuously true without
     * an inviter.
     */
    val hasReciprocated: Boolean,
    /** Landing provenance — the reciprocation target; null for genesis actors. */
    val invitedBy: ActorRef?,
    /**
     * Whether the account put the vouch-back prompt away — for good, on
     * every device (auth.md "Reciprocation is the joiner's own act").
     */
    val vouchBackDismissed: Boolean = false,
    /**
     * The account's sensitive-content threshold (`me.preferences`): 0
     * unveils sensitive content wherever the account reads, null or 1–10
     * keeps the veil ([com.cogra.domain.settings.unveilsSensitive]).
     */
    val contentFilteringSeverityLevel: Int? = null,
    /**
     * The account's attached actor public key (base64), null before the key
     * ceremony — what the device's slot is checked against
     * ([com.cogra.domain.identity.holdsAccountKey]).
     */
    val actorPubkey: String? = null,
)

/** A minimal reference to another actor, as the actor chip renders it. */
data class ActorRef(
    val id: String,
    val handle: String,
    /** The current display name; null when the read did not ask. */
    val displayName: String? = null,
    /**
     * The actor's picture, when they have one and the read asked. Null
     * is the monogram — the designed placeholder, not a gap (D13).
     */
    val avatar: MediaAssetView? = null,
)

/** The anonymous pre-submit view of an invite link. */
data class InviteCheck(
    val usable: Boolean,
    val inviterHandle: String,
    val expiresAt: Instant,
    /** The inviter's written name; null where they have none. */
    val inviterName: String? = null,
    /** The inviter's picture; null is the monogram (redacted or never set). */
    val inviterAvatarUrl: String? = null,
) {
    /** Who Join stands its form under. */
    val inviter: InviterView get() = InviterView(inviterHandle, inviterName, inviterAvatarUrl)
}

/** The link's inviter, as Join draws them: the face, the name, the handle. */
data class InviterView(val handle: String, val displayName: String? = null, val avatarUrl: String? = null) {
    /** The written name, else the bare handle: what the monogram reads. */
    val name: String get() = displayName ?: handle
}

/** The viewer's own application row (`User.application`). */
data class ApplicationView(
    val handle: String,
    /** One of the two approvability proofs. */
    val emailVerified: Boolean,
    /** The other proof: the device-minted key and address are attached. */
    val keyAttached: Boolean,
    val approvedAt: Instant?,
    val landedAt: Instant?,
)

/**
 * The me-driven onboarding status poll (api-spec.md "Auth and
 * accounts"): the account state, the latest application, and the staged
 * Registration riding the ordinary staged-write surface.
 */
data class ApplicationStatus(
    val accountState: AccountState,
    /** Null when the account has none (expired and reaped). */
    val application: ApplicationView?,
    /** The unexpired staged Registration; null when none is staged. */
    val stagedRegistration: StagedWriteView?,
    /**
     * The account's attached actor public key (base64), null before the
     * ceremony — what the repair-attach verifies the device slot
     * against (auth.md "Multi-account device custody").
     */
    val actorPubkey: String?,
    /**
     * The acts carried with the application that the landing released —
     * carried, awaiting the pre-signature — which the poll signs without
     * a prompt (auth.md "Application"). Empty before the landing.
     */
    val carriedBatch: List<StagedWriteView> = emptyList(),
)

/** Handshake progress of a staged write (api-spec.md "The write flow"). */
enum class WriteState {
    /** Carried with the application: held server-side until the landing releases it. */
    CARRIED,
    AWAITING_PRE_SIGN,
    SEALING,
    AWAITING_APPROVAL,

    /** The approval was sent and no answer is recorded: the host may order it. Never retired. */
    APPROVAL_UNCONFIRMED,
    RELAYING,
    LANDED,
    EXPIRED,

    /** A state this client version does not know — refuse to act, keep material. */
    UNKNOWN,
}

/** One staged write mid-handshake, as the API serves it. */
data class StagedWriteView(
    val id: String,
    val state: WriteState,
    val family: Family,
    /** The canonical proposal wire bytes, decoded from base64. */
    val canonicalProposal: ByteArray,
    /** The host-sealed verified act wire bytes; null before the seal returns. */
    val verifiedAct: ByteArray?,
    /** L1's record id once LANDED; null before. */
    val recordId: String?,
) {
    override fun equals(other: Any?): Boolean = other is StagedWriteView && other.id == id
    override fun hashCode(): Int = id.hashCode()
}

/** One prepared proposal for the device to verify and pre-sign. */
data class PreparedWriteView(
    val id: String,
    val family: Family,
    /** The canonical proposal wire bytes, decoded from base64. */
    val canonicalProposal: ByteArray,
    val gcAfterEpochs: Int,
    /**
     * Carried with the author's application (`PreparedWrite.carried`): the
     * signer checks it against its form and keeps the verified digest for
     * the landing instead of signing it now (signing/Carried.kt).
     */
    val carried: Boolean = false,
) {
    override fun equals(other: Any?): Boolean = other is PreparedWriteView && other.id == id
    override fun hashCode(): Int = id.hashCode()
}

/** Client mirror of the server's minimum handle length (auth.md "Application"). */
const val MIN_HANDLE_LENGTH = 3

/** The house starting point for a stance dimension — sliders start here. */
const val DEFAULT_STANCE = 0.1

// ---------------------------------------------------------------------
// Content (slice 2 — api-spec.md "Content nodes", "Content authoring")
// ---------------------------------------------------------------------

/**
 * Who removed a node's payload (api-spec.md `RemovalAgent`). AUTHOR is the
 * author's own `removeContent`, ACCOUNT the content sweep their account
 * deletion chose, PLATFORM the sweep of an account CoGra deleted, MODERATION a
 * passed verdict. AUTHOR and ACCOUNT read the same words — the data keeps them
 * distinct, the reader does not.
 *
 * UNKNOWN is the forward-compatible fallback: an agent this build cannot
 * name is never read as a verdict.
 */
enum class RemovalAgent {
    AUTHOR,
    ACCOUNT,
    PLATFORM,
    MODERATION,
    UNKNOWN,
}

/**
 * A node's payload removal, read off the node itself (`Post.removal`,
 * `Comment.removal`). Nodes are never deleted, so a removed node still
 * resolves and wears this mark wherever it appears. [at] is the removal's
 * own moment — the mark's `when` — never the content's age.
 */
data class Removal(
    val at: Instant,
    val by: RemovalAgent,
)

/**
 * Who deleted an account (api-spec.md `AccountRemovalAgent`). HOLDER is the
 * person whose account it was, PLATFORM is CoGra.
 *
 * UNKNOWN is the forward-compatible fallback: an agent this build cannot
 * name is never read as the person's own choice.
 */
enum class AccountRemovalAgent {
    HOLDER,
    PLATFORM,
    UNKNOWN,
}

/**
 * An account's deletion, read off the account itself (`User.removal`), the
 * counterpart of a node's [Removal]. [at] is the deletion's own moment.
 */
data class AccountRemoval(
    val at: Instant,
    val by: AccountRemovalAgent,
)

/**
 * A whole node's moderation state, as against [FieldStatus]'s per-field
 * one. It is what tells a passed proposal's removal from an author's
 * own, which the docs require to stay distinguishable — collapsing them
 * lets a verdict hide behind an author's decision.
 *
 * UNKNOWN is the forward-compatible fallback: a state this build cannot
 * name is never read as a verdict.
 */
enum class ModerationState {
    NORMAL,
    SENSITIVE,
    ILLEGAL,
    UNKNOWN,
}

/** Per-field moderation state; UNKNOWN renders like REDACTED (hide). */
enum class FieldStatus {
    NORMAL,
    SENSITIVE,
    REDACTED,
    UNKNOWN,
}

/**
 * Text carrying its own moderation status. `value` is null when the
 * field is redacted or unset — `status` disambiguates; empty is a
 * value, null never is.
 */
data class ModeratedField(
    val value: String?,
    val status: FieldStatus,
)

/**
 * Where a node stands relative to L1 finality (substrate.md §6).
 * PENDING is real content whose place in the order is not yet fixed;
 * LANDED is ordered fact. UNKNOWN is the forward-compatible fallback —
 * a state this build cannot name is never presented as pending.
 */
enum class LandingState {
    PENDING,
    LANDED,
    UNKNOWN,
}

/**
 * A node's landing position. `epoch` is the graph's own clock and is
 * null exactly while `state` is PENDING — a pending write has no causal
 * key yet (api-spec.md "Identity and actor interfaces").
 */
data class Landing(
    val state: LandingState,
    val epoch: Int? = null,
) {
    /** Drives the quiet "still settling" marker (design.md §9). */
    val isPending: Boolean get() = state == LandingState.PENDING

    companion object {
        val Pending = Landing(LandingState.PENDING, null)

        fun landed(epoch: Int) = Landing(LandingState.LANDED, epoch)
    }
}

/**
 * One attachment as a reader needs it (api-spec.md `MediaAttachment`).
 *
 * [aspectRatio] is the server's own derivation from the stored bytes
 * (D11) and it is what reserves the tile's space before the picture
 * loads. The contract serves it as a string, so an unparsable or absent
 * value falls back to square rather than to zero — a zero ratio would
 * collapse the tile and defeat the reservation the field exists for.
 *
 * [altText] is authored, never generated: a null one is a decorative
 * asset and must stay a null content description (D20).
 *
 * [mimeType] is what a gallery branches a player on. The server states
 * it from the bytes it validated, so it is read rather than inferred
 * from the URL — a URL is a store path, not a contract.
 *
 * [cover] is a video's poster and null on a still. It answers with its
 * own [status], so a cover redacted on its own reads REDACTED here
 * while the video it covers still plays.
 *
 * [state] defaults to READY because every context that does not select
 * the field — a feed, a profile, anything reading a parent's gallery —
 * carries only READY assets by contract (schema.graphql
 * `MediaAttachment.state`: "every asset a parent carries is READY");
 * only the upload path itself, which does select it, ever reads
 * anything else. [failureReason] is why, worded for the author, and is
 * set only alongside a FAILED [state].
 */
data class MediaAssetView(
    val id: String,
    val url: String,
    val altText: String?,
    /** NORMAL, or REDACTED once the bytes are gone (D15). */
    val status: FieldStatus,
    val aspectRatio: Float,
    val mimeType: String = "",
    /** The clip's length, null on a still (D11 — derived, never sent). */
    val durationMs: Int? = null,
    val cover: MediaAssetView? = null,
    /**
     * True when [cover] is a frame taken from this clip rather than a
     * still its author chose (schema.graphql `MediaAttachment.coverTaken`).
     * False on a chosen cover, on an asset without one, and outside a
     * placement — never meaningful without [cover].
     */
    val coverTaken: Boolean = false,
    val state: MediaAssetState = MediaAssetState.READY,
    val failureReason: String? = null,
    /**
     * The rendition digest, lowercase hex — selected only on the upload legs
     * (schema.graphql `MediaAttachment.digest`); empty on a gallery read.
     */
    val digest: String = "",
    /**
     * The upload digest this device computed over the bytes it sent, once the
     * server's echo matched it (`MediaRepository.uploadMedia`) — what the
     * intent check holds the manifest's key 5 to. Empty outside an upload.
     */
    val uploadDigest: String = "",
    /**
     * Whether the contract stated the shape at all. False leaves
     * [aspectRatio] the reserving square: a guess that may hold a tile open,
     * never the shape of the picture ([statedRatio]).
     */
    val shapeStated: Boolean = true,
) {
    /**
     * The asset's shape as the contract states it, or null where it states
     * none — what a surface that must not guess reads, asking the player instead.
     */
    val statedRatio: Float? get() = aspectRatio.takeIf { shapeStated }

    /**
     * Whether this asset plays rather than being drawn once.
     *
     * The one accepted moving format is MP4 (rulings 2026-09-02), but
     * the test is the type's family rather than that one value: a
     * second container would arrive as a server change, and a client
     * that hard-codes `video/mp4` would silently draw it as a broken
     * still instead of refusing it loudly.
     */
    val isVideo: Boolean get() = mimeType.startsWith("video/")

    companion object {
        /** What an absent or unparsable `options.aspectRatio` reads as. */
        const val FALLBACK_RATIO = 1f

        /**
         * `MediaOptions.aspectRatio` as a number.
         *
         * THE CONTRACT STATES THE SHAPE AS `"W:H"` in lowest terms
         * (api-spec.md `MediaOptions`) — "4:5", "1:1", "540:283" — so it
         * is read as a ratio and never as a decimal. Read as a decimal
         * every asset in the app fell back to square, which cropped
         * pictures the author framed and stretched a clip's surface to a
         * shape the clip does not have.
         *
         * Exactly two parts: taking the first two of three would accept
         * "4:5:6" as a shape nobody stated. Anything else falls back to
         * square rather than to zero — the field exists to reserve space
         * before the load, and a zero would collapse the tile it is meant
         * to hold open.
         */
        fun ratioOf(raw: String?): Float = statedRatioOf(raw) ?: FALLBACK_RATIO

        /** The shape [raw] states, read as [ratioOf] reads it, or null where it states none. */
        fun statedRatioOf(raw: String?): Float? {
            // A side a shape can be stated in: finite and positive.
            val parts = raw?.split(':')
                ?.map { part -> part.trim().toFloatOrNull()?.takeIf { it.isFinite() && it > 0f } }
                .orEmpty()
            val width = parts.getOrNull(0)
            val height = parts.getOrNull(1)
            return if (parts.size == 2 && width != null && height != null) {
                width / height
            } else {
                null
            }
        }
    }
}

/**
 * Where an uploaded asset stands between its upload and its first use
 * (api-spec.md "Media"; schema.graphql `MediaAttachmentState`).
 *
 * PROCESSING is a correctness backstop on Android, not the shipped path:
 * the on-device pipeline re-encodes every video to the upload target
 * before it ever leaves, so the server has nothing left to transcode and
 * an upload answers READY at once in practice.
 */
enum class MediaAssetState {
    /** Uploaded; the server is re-encoding it. Not attachable yet. */
    PROCESSING,

    /** The bytes are final — safe to attach to a placement. */
    READY,

    /** Could not be made servable; see the asset's own `failureReason`. */
    FAILED,

    /** A state this client version does not know — treated as still not ready. */
    UNKNOWN,
}

/**
 * One placement in a gallery being authored (api-spec.md
 * `AttachmentInput`).
 *
 * `displayOrder` and `isCover` are not free values: the contract
 * refuses an entry whose stated index contradicts its array position,
 * so the list's own order decides both and the claim states neither.
 *
 * [altText] and [coverMediaId] are authored here rather than at the
 * upload because both are facts about this placement: the same asset can
 * read differently in two posts, and correcting a description or naming
 * another poster is a new version of the post rather than a re-upload.
 * Blank is not a description — an undescribed picture carries null.
 *
 * [coverMediaId] is the id a prior upload returned for the still that
 * fronts a clip, never a URI and never bytes. Null on a picture and on a
 * clip the author left faceless: going without a cover is always
 * possible. It is a different question from the gallery's own cover,
 * which the list's order decides.
 *
 * [coverTaken] says whether [coverMediaId] names a frame taken from the
 * clip rather than a still the author chose (schema.graphql
 * `AttachmentInput.coverTaken`) — the bytes cannot say which, so the
 * client states it. Meaningless without a cover, so it rides only
 * alongside a non-null [coverMediaId]; the server refuses it otherwise.
 */
data class AttachmentClaim(
    val mediaId: String,
    val altText: String? = null,
    val coverMediaId: String? = null,
    val coverTaken: Boolean = false,
)

/**
 * A three-valued profile media field: omitted = untouched, explicit
 * null = cleared, a value = replaced (api-spec.md "Content authoring",
 * D13).
 *
 * This differs from the content-edit two-valued rule and is easy to get
 * wrong, so it is a type rather than a nullable string — "leave it
 * alone" and "clear it" are not the same absence.
 */
sealed interface MediaFieldUpdate {
    data object Untouched : MediaFieldUpdate

    data object Clear : MediaFieldUpdate

    data class Set(val mediaId: String) : MediaFieldUpdate
}

/** One post with its current display version. */
data class PostView(
    val id: String,
    val title: ModeratedField,
    val description: ModeratedField,
    val content: ModeratedField,
    /** Null when no account fronts the author (system actors). */
    val author: ActorRef?,
    val createdAt: Instant,
    val updatedAt: Instant,
    /** Where this post stands relative to L1 finality. */
    val landing: Landing,
    /** The qualifiers the minting Publish record carried. */
    val license: LicenseChoice,
    /**
     * This post's current topics — the author's own declarations only
     * (hashtag.md §4, §5): third-party tag claims reach a viewer only
     * through the tagger, at a forward-path weight the ranker computes,
     * and the ranker arrives in slice 3.
     */
    val topics: List<TopicClaimView> = emptyList(),
    /**
     * This post's current references — the same author-owned channel as
     * [topics] (D12) — where the read carried them: the detail's own post
     * (`PostDetail`). NULL ON A CARD: a card read carries only
     * [referenceCount] (api-spec.md "Query budgets"), and a surface that
     * shows the rows reads them by id as it opens. Null is "not read",
     * never "none" — [citationCount] is the number either way.
     */
    val references: List<ReferenceClaimView>? = null,
    /** How many citations stand — the card read's `referenceCount`, the rows [references] would list. */
    val referenceCount: Int = 0,
    /**
     * The gallery, in the author's order, the first entry the cover.
     * Empty on a words post — a post's body is words XOR media (D16),
     * so exactly one of [content]`.value` and this carries it.
     */
    val attachments: List<MediaAssetView> = emptyList(),
    /** The gallery's state — one for the whole set, never per asset (D12). */
    val attachmentsStatus: FieldStatus = FieldStatus.NORMAL,
    /**
     * This post's own moderation state — what names a removal's reason where
     * the node carries no [removal] of its own.
     */
    val moderation: ModerationState = ModerationState.NORMAL,
    /** The node's removal mark; null while its payload stands. */
    val removal: Removal? = null,
    /**
     * The act that minted this post, pending included — what the author's
     * Remove names (`removeContent`'s `record`). Null only where a surface
     * read the post without it.
     */
    val genesisRecordId: String? = null,
    /**
     * How many comments this post holds, across every page — the number
     * the card's comment affordance states, on the feed and the detail
     * alike. Cursor-independent, so it is the thread's size and not the
     * page's.
     */
    val commentCount: Int = 0,
    /**
     * When the reader saved this post; null when it is not kept. What the
     * menu's first row reads (`Save` / `Unsave`) — and nothing else does:
     * the card shows no saved mark anywhere.
     */
    val viewerBookmarkedAt: Instant? = null,
) {
    /** The body is media rather than words (D16). */
    val isMediaPost: Boolean get() = attachments.isNotEmpty()

    /** The number the line prints: the list's length where it was read, else the count. */
    val citationCount: Int get() = references?.size ?: referenceCount
}

/** One comment with its current display version. */
data class CommentView(
    val id: String,
    val content: ModeratedField,
    val author: ActorRef?,
    val createdAt: Instant,
    val updatedAt: Instant,
    /** Where this comment stands relative to L1 finality. */
    val landing: Landing,
    /** The qualifiers the minting Review record carried. */
    val license: LicenseChoice,
    /**
     * How many direct replies this comment holds, across every page —
     * the number behind the "View n replies" line (Q49).
     *
     * The thread read **counts** replies rather than carrying them: a
     * prefetched page multiplied the corpus's heaviest document for
     * branches nobody had asked to open, and the count is what the
     * collapsed line actually needs. Expanding one fires its own read.
     */
    val replyCount: Int = 0,
    /** This comment's current topics — the same author-owned channel as [PostView.topics]. */
    val topics: List<TopicClaimView> = emptyList(),
    /**
     * This comment's current references — the same author-owned channel
     * (D12) — where the read carried them: the edit's own read
     * (`CommentForEdit`). Null on every card, as [PostView.references].
     */
    val references: List<ReferenceClaimView>? = null,
    /** How many citations stand — `referenceCount`, the rows [references] would list. */
    val referenceCount: Int = 0,
    /**
     * The gallery, at most four and with no cover: a comment is text
     * **plus** optional media, never instead of it (D16).
     */
    val attachments: List<MediaAssetView> = emptyList(),
    val attachmentsStatus: FieldStatus = FieldStatus.NORMAL,
    /**
     * This comment's own moderation state — what names a removal's reason
     * where the node carries no [removal] of its own.
     */
    val moderation: ModerationState = ModerationState.NORMAL,
    /** The comment's removal mark, as a post's; its replies stay readable beneath it. */
    val removal: Removal? = null,
    /** The act that minted this comment — what the author's Remove names. */
    val genesisRecordId: String? = null,
    /**
     * The author's **own** sensitive mark, alone — not the veil.
     *
     * The field statuses carry the veil, which is the OR of this mark
     * and a moderator's verdict. It is what tells the veil whose mark it
     * is: an author's warning and the platform's verdict read back as
     * the same veil, so the face has to name which one a reader met.
     */
    val sensitiveSelfMark: Boolean = false,
    /**
     * The public reason the author gave for their own mark — shown on
     * the veil, so a reader chooses whether to look knowing what they
     * would be looking at. Null when unmarked, when the mark carries no
     * reason, and when the payload is gone.
     */
    val sensitiveReason: String? = null,
    /** When the reader saved this comment; null when not kept — the comment menu's first row. */
    val viewerBookmarkedAt: Instant? = null,
) {
    /** The number the line prints: the list's length where it was read, else the count. */
    val citationCount: Int get() = references?.size ?: referenceCount
}

/**
 * One standing citation on a piece of content — a chip in the
 * reference row (D16). The bundle key is (author, citing artifact,
 * target) and its records *net*: a bundle reaching `(0, 0)` is
 * withdrawn and never appears here.
 */
data class ReferenceClaimView(
    /**
     * The cited node, typed. Null when CoGra carries no display row for
     * it — the fold reads the record mirror, which reaches further than
     * the display store — in which case [targetId] still names it.
     */
    val target: ReferenceTargetView?,
    /** The cited node's raw L1 identifier, present whether or not [target] resolved. */
    val targetId: String,
    /** How load-bearing the cited thing is here — effort `f`, folded and clipped. */
    val relevance: Double,
    /** Endorsing versus refuting — enthusiasm `e`, folded and clipped. */
    val support: Double,
    /**
     * How many counter-records withdrawing this citation stages — one
     * priced act each (B4). Read off the RAW bundle sums, which is why
     * [relevance] and [support] cannot imply it: the clip has already
     * lost how far past `1` the bundle reaches, and that distance is
     * exactly what decides whether one record can walk it back.
     */
    val withdrawalCost: Int,
    val pending: Boolean,
    /**
     * The raw sums that cost is read off — what a withdrawal's
     * counter-records must net to `(0, 0)`, and so what the device checks
     * them against (signing/Intent.kt). The clipped pair is the raw pair
     * for any bundle inside the census range, which is what the defaults
     * state.
     */
    val rawRelevance: Double = relevance,
    val rawSupport: Double = support,
)

/**
 * What a citation points at. The target's node class is the whole
 * distinction between quoting, embedding and mentioning (D2), so the
 * render reads this and nothing else to decide which chip to draw.
 *
 * Topics are deliberately absent: tagging is what a topic is for, and
 * referencing covers every other passive node (D21).
 */
sealed interface ReferenceTargetView {
    /** A person — the citation is a mention, and the chip opens their profile. */
    data class Profile(
        val id: String,
        val handle: String,
        val displayName: String?,
    ) : ReferenceTargetView

    /** A post or a comment — a quote or an embed, which differ only in the render. */
    data class Content(
        val kind: ReferenceContentKind,
        val id: String,
        val title: String?,
        val snippet: String?,
        val authorHandle: String?,
        val authorDisplayName: String?,
        /**
         * For a comment, the post that carries it — a comment is read
         * inside its post and has no permalink, so this is where its
         * chip lands. Null when the walk ran out of levels; the chip
         * then renders without a destination.
         */
        val containingPostId: String? = null,
        /**
         * When the post or comment was made — read only where the citation
         * picker's lookup selects it (`ReferenceCandidates`), for the row's
         * `@handle · 3d` line; null everywhere else.
         */
        val createdAt: Instant? = null,
        /**
         * A post's cover, the picker row's mark — a picture itself, a clip's
         * still, null for a text post or a veiled gallery. Read only by the
         * picker's lookup.
         */
        val coverUrl: String? = null,
        /**
         * The post or comment was removed. Its [title] and [snippet] are gone
         * with it: the citation still stands, and every surface draws the
         * removal's line where the name stood
         * (RefsSheet.md:11, EditCompose.md:55, RefPairEdit.md:17-21).
         */
        val removed: Boolean = false,
        /**
         * Who removed it, where [removed]: CoGra's removal reads the platform's
         * line on every surface, a passed proposal's on the reference row
         * (seam 546); the staged and picked rows keep `Removed by its author`
         * for a passed proposal's.
         */
        val removedBy: RemovalAgent? = null,
    ) : ReferenceTargetView
}

/** Which content class a [ReferenceTargetView.Content] names. */
enum class ReferenceContentKind {
    POST,
    COMMENT,
}

/**
 * One offer from the reference finder (D20): the typed node for the
 * chip and the L2 id a `ReferenceInput` names it by. The target is
 * non-null where a claim's is nullable — a candidate is only ever
 * built from what CoGra can display.
 */
data class ReferenceCandidateView(
    val target: ReferenceTargetView,
    val targetId: String,
)

/**
 * One current topic claim on a piece of content — a chip in the chip
 * row (hashtag.md §4). The bundle key is (author, content, Type); the
 * newest record in it wins, and (0,0) is a withdrawal that never
 * appears here.
 */
data class TopicClaimView(
    val hashtag: HashtagView,
    /** Relevance `r` — how much the topic is the content's. */
    val relevance: Double,
    /** Confidence `c` — how firmly the claim is held. */
    val confidence: Double,
    val pending: Boolean,
)

/**
 * A topic: the naming service's canonical Type (hashtag.md §1). Not a
 * `Node` — a Type is anchored vacuously, with no minting record and no
 * author (D2).
 */
data class HashtagView(
    val id: String,
    /** The canonical tag — lowercase, without `#`. */
    val name: ModeratedField,
)

/** Which kind of node a [TaggedContentView] entry names — the topic screen's list. */
enum class TaggedContentKind {
    POST,
    COMMENT,

    /** A node class this build does not yet render on the topic screen. */
    UNKNOWN,
}

/**
 * One node currently tagged with a topic — an entry in
 * [HashtagView]'s content list (`Hashtag.taggedContent`), read from the
 * Type's side of the same current-topics fold.
 */
data class TaggedContentView(
    val kind: TaggedContentKind,
    val id: String,
    val title: String?,
    val snippet: String?,
    val authorHandle: String?,
    val authorDisplayName: String?,
    val relevance: Double,
    val confidence: Double,
    val pending: Boolean,
    /**
     * The thing itself, as its own card reads it (TagPage.md:15): the tag
     * page draws the feed's post or comment card under the claim, so the read
     * carries the whole node. Null for a node class this build does not draw.
     */
    val node: TaggedNode? = null,
)

/** A tagged thing as the card that draws it reads it. */
sealed interface TaggedNode {
    /** A post, as the feed's post card reads it, its comment count included. */
    data class Post(val post: PostView) : TaggedNode

    /** A comment listed away from its thread: what it answers and its thread's post (`CommentCard`'s line shape). */
    data class Comment(val listed: ProfileComment) : TaggedNode
}

/** One forward page of a keyset connection. */
data class Page<T>(
    val items: List<T>,
    /** The cursor to continue from; null when the page is empty. */
    val endCursor: String?,
    val hasNextPage: Boolean,
)

/**
 * One page of a post's thread, and the whole thread's size.
 *
 * The size is not the page's: the sheet states the count the reader
 * tapped to raise it, which is cursor-independent and does not shrink
 * as pages arrive. It rides the page because the thread read is the
 * only place both are known at once.
 */
data class CommentPage(val page: Page<CommentView>, val total: Int)

/**
 * One comment as its thread wears it, read by id: [parentId] the comment it
 * answers, null when it answers the post itself, and [postId] the post whose
 * thread it stands in.
 */
data class ThreadComment(val comment: CommentView, val parentId: String?, val postId: String?)

/**
 * One comment plus the author-only state an edit needs.
 *
 * The author's own sensitive mark on the node is not part of
 * [PostView]: the veil a reader sees is the OR of this mark and a
 * moderator's verdict, and only this half is a thing an edit may carry
 * (api-spec.md "Two states, and the statuses are their OR"). The edit
 * form reads it so the record it prepares re-states it.
 *
 * The mark rides beside the comment rather than on it because it is not
 * thread-readable: a card never shows it, and only its author's edit
 * screen reads it — which is also the one screen that must re-state it
 * or clear it by omission.
 */
data class CommentForEdit(
    val comment: CommentView,
    val selfMark: SelfMarkView,
)

data class SelfMarkView(
    val sensitive: Boolean,
    /** Null when unmarked, and when the mark carries no reason. */
    val reason: String?,
)

/**
 * The post's BACKING as its author's own Publish bundle folds it: the
 * mint's attachment plus every edit's pick, summed then clipped (post.md
 * §4). One number — the census pins `p_i` at 1. Never the face's opinion,
 * which is a bundle of its own.
 */
data class PostBacking(
    /** The bundle's net, clipped to the axis — `Current backing`. */
    val net: Double,
    /** The raw sum, unclipped — what `Backing after` and the walk-back fold from. */
    val rawSum: Double,
)

/** A post with its first page of comments — the detail read. */
data class PostDetail(
    val post: PostView,
    val comments: Page<CommentView>,
)

/**
 * License qualifiers, declared at authoring and immutable
 * (platform-guidelines.md §5): attribution `a` and provenance `o`, each
 * a degree on [0, 1]. Both are terms over downstream use, never a
 * statement about how the content was made. The declaration is
 * mandatory at authoring time.
 */
data class LicenseChoice(
    val attribution: Double,
    val provenance: Double,
) {
    companion object {
        /**
         * Public Domain: the unique point of zero severity, where a use
         * carries no downstream obligation whatever. CoGra's default.
         */
        val PublicDomain = LicenseChoice(0.0, 0.0)

        /**
         * The degrees CoGra publishes a reading for. The composer
         * offers these and nothing between them — a degree with no
         * published reading is a term no reader could check.
         */
        val TIERS = listOf(0.0, 0.5, 1.0)
    }
}

/**
 * A prepared content write: the node id the content will serve under
 * once landed, plus the writes for this device to sign.
 */
data class PreparedContentView(
    val node: String,
    val writes: List<PreparedWriteView>,
)

// ---------------------------------------------------------------------
// Profiles (slice 2.1 — api-spec.md "Actors", roadmap "Slice 2.1")
// ---------------------------------------------------------------------

/** An actor's public profile — the newest profile version's fields. */
data class ProfileView(
    val id: String,
    val handle: String,
    val displayName: ModeratedField,
    val bio: ModeratedField,
    val websiteUrl: ModeratedField,
    /** Null for an account that has never set one — the monogram (D13). */
    val avatar: MediaAssetView? = null,
    /**
     * The newest profile version's authoring instant — what says *which*
     * version this is. A profile edit lands asynchronously, and the read
     * serves only what has landed, so this is how a screen tells the
     * version it asked for from the one it already had.
     */
    val updatedAt: Instant = Instant.EPOCH,
    /** When the reader saved this person; null when not kept — the profile menu's first row. */
    val viewerBookmarkedAt: Instant? = null,
    /**
     * The account's deletion, read on the profile page alone. Null while the
     * account stands, and on a [deleted] one while its deletion still runs or
     * where the record does not say who deleted it.
     */
    val removal: AccountRemoval? = null,
) {
    /**
     * A deleted account: the wire serves null values and the REDACTED mark
     * (ER-G10, design digest item 19), and every surface reads it off that.
     */
    val deleted: Boolean get() = displayName.status == FieldStatus.REDACTED
}

/**
 * THE PROFILE HEADER'S FIGURES (design/readme.md §7 `ProfileHeader`;
 * open-questions Q35, ruled by jakob 2026-11-10). Each counts BUNDLES, never
 * records: [posts] the person's posts — one genesis Publish record each,
 * never an edit; [opinionsOn] the people holding an opinion on the person;
 * [opinionsBy] the people they hold one on. One person's opinions toward one
 * target are one, however often revised.
 * A figure the server did not serve is null, and the header draws it not
 * at all — never a false zero (the master draws each figure it is handed).
 */
data class ProfileFigures(val posts: Int?, val opinionsOn: Int?, val opinionsBy: Int?)

/**
 * ONE CARD OF A PROFILE'S COMMENTS VIEW (ProfileComments.md:3): the person's
 * comment as the comment card draws it listed away from its thread — the
 * comment itself (its `replyCount` the "View n replies" line), what it
 * answers (the card's `On …` pointer) and its thread's post, where every one
 * of the card's doors lands.
 */
data class ProfileComment(
    val comment: CommentView,
    /** What the comment answers; null when nothing resolves, and the card draws no pointer. */
    val target: CommentTarget?,
    /** The thread's root post: where the pointer, Reply and the replies line land. */
    val threadPostId: String?,
)

/** A tappable link from a chronicle row into the content it touched. */
sealed interface RecordLink {
    /** The row opens this post. */
    data class ToPost(val postId: String) : RecordLink

    /**
     * The row opens [commentId] in its thread over [postId], landed on: a tag
     * or a citation of a comment (Profile.md:85, ProfileOther.md:93).
     */
    data class ToComment(val postId: String, val commentId: String) : RecordLink
}

/** The families an actor's chronicle tells apart; [OTHER] is every one it has no words for. */
enum class ActFamily { PUBLISH, REVIEW, REGISTRATION, OPINION, AFFINITY, TAG, REFERENCE, OTHER }

/**
 * One row of an actor's chronicle — the `User.chronicle` read rendered
 * as an honest labelled history (roadmap "Slice 2.1"). The label derives
 * from family + [act]; the snippet is the touched content's current
 * text, when CoGra carries a display row for it — or, once that content is
 * removed, its removal mark, never another node's words. A post or comment
 * still settling is the row its genesis record will draw, [pending] and aged
 * by [signedAt].
 */
data class RecordRow(
    /**
     * L1's record identifier — the list key. A settling entry carries the
     * record it lands as (`genesisRecordId`), so it and that record are one
     * row by key.
     */
    val id: String,
    val family: ActFamily,
    /** True when the record minted its node (created), false on updates. */
    val genesis: Boolean,
    val snippet: String?,
    val link: RecordLink?,
    /** When the record landed — the age on the chronicle card's trailing edge. */
    val landedAt: Instant? = null,
    /**
     * An opinion record's own pair, for the face its disc wears; null on
     * every other family.
     */
    val opinion: RecordOpinion? = null,
    /**
     * The person the row is about — an opinion's or a vouch's target, or the
     * person a citation mentions (`on @mira`, `@rafa`); null when it is not a
     * person.
     */
    val targetHandle: String? = null,
    /**
     * What the record did beyond its family (`Record.act`, api-spec.md): the
     * chronicle verbs' data — a genesis, a walk-back, the vouch that landed
     * someone, or ordinary (round 22's verbs; #324).
     */
    val act: RecordAct = RecordAct.ORDINARY,
    /**
     * The kind of thing the row's act is about — an opinion's or a tag's
     * target, a citation's cited thing — for the verb and aside that name it
     * (`Tagged a post`, `on a comment`); null where no node CoGra carries is.
     */
    val about: RecordAbout? = null,
    /**
     * The topic the record ends at, without its `#` — a Tag's, or an
     * opinion's on a topic (`Record.topic`); null on every other record.
     */
    val topic: String? = null,
    /** A tag signed at `(0, 0)` — the un-tag, read as withdrawn (hashtag.md §4). */
    val untag: Boolean = false,
    /**
     * A post or comment signed and still settling (its `landing` PENDING):
     * the row reads `Still settling` under its age (Profile.md:31). One read
     * LANDED in the instant its record is mirrored keeps its row, unmarked.
     */
    val pending: Boolean = false,
    /** A settling entry's signing instant (`createdAt`) — its age, as it has no landing. */
    val signedAt: Instant? = null,
)

/** What one record did beyond its family (`RecordAct`, api-spec.md). */
enum class RecordAct { GENESIS, WALK_BACK, WITHDRAWAL, VOUCH, ORDINARY }

/** The kind of node a chronicle row's act is about. */
enum class RecordAbout { POST, COMMENT, PERSON }

/**
 * An opinion record's pair as signed, and whether the bundle it lands in was
 * walked back to nothing ([severed]) — which (0, 0) its face reads.
 */
data class RecordOpinion(val directed: Double, val interest: Double, val severed: Boolean)
