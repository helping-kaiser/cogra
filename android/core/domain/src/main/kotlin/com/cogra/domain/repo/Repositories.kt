// The slice-1 API surface as repository interfaces (api-spec.md "Auth
// and accounts", "The write flow"). core:network implements them over
// the generated Apollo client (android/CLAUDE.md "Auth / tokens").

package com.cogra.domain.repo

import com.cogra.domain.ActorRef
import com.cogra.domain.ApplicationStatus
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.AuthTokens
import com.cogra.domain.CommentForEdit
import com.cogra.domain.CommentPage
import com.cogra.domain.CommentView
import com.cogra.domain.HashtagView
import com.cogra.domain.InviteCheck
import com.cogra.domain.LicenseChoice
import com.cogra.domain.LoginGrant
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostBacking
import com.cogra.domain.PostDetail
import com.cogra.domain.PostView
import com.cogra.domain.PreparedContentView
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ProfileComment
import com.cogra.domain.ProfileFigures
import com.cogra.domain.ProfileView
import com.cogra.domain.RecordRow
import com.cogra.domain.ReferenceCandidateView
import com.cogra.domain.ReferenceClaimView
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.SelfMarkView
import com.cogra.domain.StagedWriteView
import com.cogra.domain.TaggedContentView
import com.cogra.domain.ThreadComment
import com.cogra.domain.UserProfile
import com.cogra.domain.feed.FeedKind
import com.cogra.domain.references.ReferenceClaim
import com.cogra.domain.stance.BorrowedStance
import com.cogra.domain.stance.HeldOpinion
import com.cogra.domain.stance.OpinionDirection
import com.cogra.domain.stance.SeveranceQuote
import com.cogra.domain.stance.StanceKind
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceProjection
import com.cogra.domain.stance.StanceStanding
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.topics.TagClaim

/**
 * The joining flow (auth.md "Application"): registration creates the
 * account and returns an ordinary session; every later step is
 * session-authorized — there is no applicant token.
 */
interface OnboardingRepository {
    /** Null when the id references no link. */
    suspend fun checkInviteLink(id: String): Outcome<InviteCheck?>

    /**
     * Creates the account in the applicant state; the first session.
     * [dateOfBirth] is `YYYY-MM-DD`, checked by the server and stored nowhere.
     */
    suspend fun register(
        inviteLink: String,
        handle: String,
        email: String,
        password: String,
        dateOfBirth: String,
        deviceLabel: String?,
    ): Outcome<AuthTokens>

    suspend fun verifyEmail(verificationToken: String): Outcome<Unit>

    suspend fun resendVerificationEmail(email: String): Outcome<Unit>

    /** The key ceremony's server half; replaceable until approval. */
    suspend fun attachActorKey(actorPubkeyBase64: String, realizationAddress: String): Outcome<Unit>

    /** The me-driven status poll — also the crash-repair hook. */
    suspend fun applicationStatus(): Outcome<ApplicationStatus>
}

/** Login, refresh, and session management — the L2 half of auth. */
interface SessionRepository {
    suspend fun logIn(email: String, password: String, deviceLabel: String?): Outcome<LoginGrant>

    /** Consumes the current refresh token; the caller replaces the stored pair. */
    suspend fun refresh(refreshToken: String): Outcome<AuthTokens>

    /** Revokes the given session, or the current one when null. */
    suspend fun revokeSession(id: String?): Outcome<Unit>

    suspend fun revokeOtherSessions(): Outcome<Int>
}

/** The client legs of the write path (architecture.md "The write path"). */
interface WriteRepository {
    /** The host key seals verify against; cached per process. */
    suspend fun hostPublicKey(): Outcome<ByteArray>

    suspend fun prepareStance(targetId: String, pDirected: Double, pInterest: Double): Outcome<List<PreparedWriteView>>

    /**
     * The same prepare addressed by NAME rather than by id — the topic
     * leg of `PrepareStanceInput`, whose `target` and `topicName` are
     * exactly-one-of.
     *
     * Its own method rather than a nullable id beside the existing one,
     * because the two are not two spellings of one address: a Type is
     * anchored vacuously and its id derives one-way from its name, so a
     * topic nobody has tagged yet has no id at all and is followable
     * anyway. Naming it here registers the name, as any record that
     * references it does.
     */
    suspend fun prepareTopicStance(
        topicName: String,
        pDirected: Double,
        pInterest: Double,
    ): Outcome<List<PreparedWriteView>>

    suspend fun submitProposal(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView>

    suspend fun approveAct(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView>

    /** The confirm-side observation read; null when not the viewer's. */
    suspend fun stagedWrite(id: String): Outcome<StagedWriteView?>
}

/** The viewer's own account: profile, key backup, credentials. */
interface AccountRepository {
    /** Null when the session is gone. */
    suspend fun me(): Outcome<UserProfile?>

    /**
     * Whose view this reader browses from — their inviter through the
     * applicant days, the Genesis Moderator for a signed-out reader,
     * and null once their own view exists (api-spec.md "Queries").
     * The one account read that answers without a session.
     */
    suspend fun borrowedView(): Outcome<ActorRef?>

    /** The uploaded backup blob (decoded from base64); null when none. */
    suspend fun keyBackup(): Outcome<ByteArray?>

    /** The challenge an upload must spend (auth.md "Key recovery"). */
    suspend fun keyBackupChallenge(): Outcome<ByteArray>

    /**
     * Uploads (or replaces) the client-encrypted blob. The signature is
     * the actor key's proof over the challenge and these exact bytes —
     * a session alone must not be able to overwrite the blob.
     */
    suspend fun uploadKeyBackup(blob: ByteArray, challenge: ByteArray, signature: ByteArray): Outcome<Unit>

    suspend fun changePassword(currentPassword: String, newPassword: String): Outcome<Unit>

    suspend fun changeHandle(handle: String): Outcome<Unit>

    /** Puts the vouch-back prompt away for good, on every device — account state. */
    suspend fun dismissVouchBack(): Outcome<Unit>

    suspend fun requestPasswordReset(email: String): Outcome<Unit>

    /**
     * The anonymous, read-only check of a reset link (`passwordResetLinkCheck`):
     * true while the link is live. Used, expired and unknown all answer false
     * alike; a tripped token-confirmation rate limit is a RATE_LIMITED refusal.
     */
    suspend fun passwordResetLinkCheck(token: String): Outcome<Boolean>

    suspend fun confirmPasswordReset(resetToken: String, newPassword: String): Outcome<Unit>
}

/**
 * The content surface (api-spec.md "Content authoring"; roadmap
 * "Slice 2"): prepare verbs stage device-signed writes; reads serve
 * the display store.
 */
@Suppress("TooManyFunctions") // the content surface's reads and prepares, plus the two reads the intent check binds to
interface ContentRepository {
    /**
     * The raw L1 identifier of every node in [ids] (L2 ids), read through
     * the read surface — never the prepare it is checking — before a
     * gesture's batch is prepared: the intent check (signing/Intent.kt)
     * binds every act's endpoints to them. Content first, in one batch;
     * whatever that leaves is read as a person. An id that resolves to
     * neither fails the whole read: an act toward a node the device cannot
     * name is an act it cannot check. A node's L1 id never changes once
     * minted, so reading it at signing time is reading what was on screen.
     */
    suspend fun graphIds(ids: List<String>): Outcome<Map<String, String>>

    /** One post with its first comments page; null for an unknown id. */
    suspend fun post(
        id: String,
        commentsFirst: Int,
        commentsAfter: String?,
        includePending: Boolean = true,
    ): Outcome<PostDetail?>

    /**
     * One post's thread, on its own — the read the comments sheet makes.
     *
     * Thread-scoped rather than a slice of [post]: the sheet is raised
     * over the feed as well as over the detail, and there the post is
     * already on the device. Null for an unknown post.
     */
    suspend fun comments(
        postId: String,
        first: Int,
        after: String?,
        includePending: Boolean = true,
    ): Outcome<CommentPage?>

    /**
     * [tags] are the topics declared at creation (post.md §3, D15: no
     * autocomplete). The server stages one Tag write per claim, at the
     * parameters the claim carries (api-spec.md `TagInput`).
     */
    suspend fun preparePost(
        title: String?,
        description: String?,
        content: String?,
        license: LicenseChoice,
        tags: List<TagClaim> = emptyList(),
        references: List<ReferenceClaim> = emptyList(),
        /**
         * The gallery in the author's order — the array position is the
         * order and the first entry is the cover, so nothing here
         * carries an index that could disagree with itself (D16, D9).
         * Exactly one of [content] and this is non-empty.
         */
        attachments: List<AttachmentClaim> = emptyList(),
        /**
         * The author's own sensitive mark, and the reason that rides the
         * veil with it. Omitted means unmarked; a reason without the mark
         * is refused on `["sensitiveReason"]`, and a blank one counts as
         * none.
         */
        sensitive: Boolean = false,
        sensitiveReason: String? = null,
        /**
         * Where the author stands on their own post — the genesis
         * Publish's `pDirected`, exactly as the seal's stance pad
         * (`ComposeSeal`) shows it. Required: the contract never fills a
         * stance in, so the pre-filled +0.1 is the UI's to state.
         * `pInterest` is census-fixed at 1 for a Publish and so is not a
         * parameter.
         */
        pDirected: Double,
    ): Outcome<PreparedContentView>

    /**
     * The author's own sensitive mark on one post; null for an unknown
     * id. Read on its own rather than off [post] — the detail read's
     * fragment is priced per feed entry and per comment, and this is
     * wanted once, when an edit opens.
     */
    suspend fun postSelfMark(id: String): Outcome<SelfMarkView?>

    /**
     * The full intended field set — the edit form holds every field, so
     * all of them ride as present values; a null title/description
     * clears.
     *
     * [content] is the words half of the body, under the same
     * exclusive-or a creation carries: a media post sends null, because
     * words beside media are refused on `["content"]` (api-spec.md "The
     * body XOR").
     *
     * [attachments] is the gallery the edit leaves standing — complete,
     * not a delta, and carries **no default** for the same reason the
     * mark does not: an omitted gallery is an empty gallery on the wire,
     * so an edit that forgot to re-state it would replace a media post's
     * body with the words in the form and destroy the pictures.
     *
     * [sensitive] and [sensitiveReason] are the author's own mark, and
     * they are not optional here: an edit record carries the complete
     * content state, so a mark the edit does not re-state is a mark the
     * edit removes. The caller passes what it read from [postSelfMark],
     * unchanged, unless the author moved the switch.
     *
     * [pDirected] is the author's attachment pick riding the edit's own
     * record — THE RECORD'S OWN VALUE, `0` (inert) unless the backing pad
     * moved it; it adds to the post's backing bundle, and the client never
     * computes it as a delta toward a target (PICK-IS-THE-EDGE, seam 233).
     * `pInterest` stays census-fixed at 1 for Publish, so it is no
     * parameter.
     */
    suspend fun preparePostEdit(
        id: String,
        title: String?,
        description: String?,
        content: String?,
        attachments: List<AttachmentClaim>,
        sensitive: Boolean = false,
        sensitiveReason: String? = null,
        pDirected: Double = 0.0,
    ): Outcome<PreparedContentView>

    /**
     * The post's BACKING — the author's own Publish bundle toward it (the
     * mint and every edit's pick, summed then clipped) — for the edit pad's
     * `Current backing`, `Backing after` and `Walk it all back` (EditPad.md).
     * Off `Post.viewerBacking`, never `viewerStance`, which folds the face's
     * Opinion bundle. Pending records count, so an edit signed a moment ago
     * is part of the backing the next edit reads.
     *
     * Null when the server serves none — the post does not resolve, or the
     * viewer is not its creator; the pad then draws the backing unread, and
     * nothing here estimates it.
     */
    suspend fun postBacking(id: String): Outcome<PostBacking?>

    /**
     * [tags] are the topics declared at creation, exactly as on a post
     * (F9): the server stages one Tag write per claim beside the minting
     * Review, and the whole batch is signed in the one pass.
     */
    suspend fun prepareComment(
        target: String,
        content: String,
        license: LicenseChoice,
        tags: List<TagClaim> = emptyList(),
        references: List<ReferenceClaim> = emptyList(),
        /**
         * The gallery, in the author's order — at most
         * [MAX_COMMENT_ATTACHMENTS]. A comment is text **plus** optional
         * media, deliberately asymmetric to a post's exclusive-or: an
         * answer is words first (D16). There is no cover, because a
         * comment's set never leads anything.
         */
        attachments: List<AttachmentClaim> = emptyList(),
        /**
         * Where the author stands on what they answer, exactly as the
         * reply seal's own pad (`ReplyPad`) shows it. Required: the
         * contract never fills a stance in, so the pre-filled +0.1 each
         * is the UI's to state.
         */
        pDirected: Double,
        pInterest: Double,
        /**
         * The author's own sensitive mark, and the reason that rides the
         * veil with it — the reply seal's Mark row (`ReplySeal`), the
         * same switch a post's seal carries. Omitted means unmarked; a
         * reason without the mark is refused on `["sensitiveReason"]`,
         * and a blank one counts as none.
         */
        sensitive: Boolean = false,
        sensitiveReason: String? = null,
    ): Outcome<PreparedContentView>

    /**
     * Everything `CommentEdit` opens on: the comment as it stands, and
     * the author's own mark beside it. Null for an unknown id.
     *
     * One read rather than the thread's card plus a mark lookup — the
     * edit is complete-state on every axis, so it has to start from what
     * the comment actually carries.
     */
    suspend fun commentForEdit(id: String): Outcome<CommentForEdit?>

    /**
     * [attachments] is the gallery the edit leaves standing — complete,
     * not a delta, exactly like the words beside it. An edit that sends
     * an empty list therefore *clears* the gallery, which is what makes
     * removing a picture expressible at all.
     *
     * [sensitive] and [sensitiveReason] are complete-state for the same
     * reason, and so are **not optional**: a mark the edit does not
     * re-state is a mark the edit removes. `CommentEdit` draws no switch
     * (design/backlog.md item 25 part 2 is the open question), so the
     * caller passes what it read from [commentSelfMark], unchanged.
     */
    suspend fun prepareCommentEdit(
        id: String,
        content: String,
        attachments: List<AttachmentClaim> = emptyList(),
        sensitive: Boolean = false,
        sensitiveReason: String? = null,
    ): Outcome<PreparedContentView>

    /** A further page of one comment's direct replies (expand). */
    suspend fun commentReplies(
        commentId: String,
        first: Int,
        after: String?,
        includePending: Boolean = true,
    ): Outcome<Page<CommentView>>

    /**
     * One step up a comment's chain — the comment it answers, or null when it
     * answers the post itself. What landing on a comment walks (Saved.md "tap a
     * comment's row"): a reply sits behind its parent's collapsed count.
     */
    suspend fun commentParent(commentId: String): Outcome<String?> = Outcome.Success(null)

    /**
     * The node a comment answers — its post or its parent comment, by L2
     * id; null for an unknown comment. A comment edit's record keeps its
     * A leg there, so the edit's expectation names it (signing/Intent.kt).
     */
    suspend fun commentAnswers(commentId: String): Outcome<String?>

    /**
     * One comment by id, as a page of its thread would carry it. What a landing
     * stands in the thread when no page serves the comment: a hidden person's is
     * out of every page and still opens by id (ReplyEntry.md:67, :69). Null for
     * an unknown comment.
     */
    suspend fun threadComment(commentId: String, includePending: Boolean = true): Outcome<ThreadComment?> =
        Outcome.Success(null)

    /**
     * How many comments stand under each of [ids], posts and comments alike, by
     * id: at most [MAX_THREAD_COUNTS]. An id that resolves to nothing is left out.
     */
    suspend fun threadCounts(ids: List<String>): Outcome<Map<String, Int>> = Outcome.Success(emptyMap())

    companion object {
        /**
         * api-spec.md `PrepareCommentInput`: at most four per comment
         * (D9). A comment gallery is a supporting picture, not an album
         * — which is why it is four where a post's is ten.
         */
        const val MAX_COMMENT_ATTACHMENTS = 4

        /** The most ids one [threadCounts] read carries (its literal `first: 20`). */
        const val MAX_THREAD_COUNTS = 20
    }
}

/**
 * Everything the stance control needs (roadmap "Slice 2.2"; design.md
 * §8): the pick it stages, the bundle fold it *shows* — current
 * standing, where a pick lands it, the severance quote — and severance's
 * own staging, the one gesture stated as an intent rather than as a
 * pair.
 *
 * Every read defaults to counting records that have not landed on L1:
 * a stance still settling is one the author already made.
 */
interface StanceRepository {
    /**
     * Stages the stance record for [pick] toward [target]. The record
     * carries the two values verbatim — the client never computes a
     * delta against the bundle (design.md §8.1).
     */
    suspend fun prepareStance(target: StanceTarget, pick: StancePair): Outcome<List<PreparedWriteView>>

    /** The viewer's current netted stance toward [target]. */
    suspend fun standing(target: StanceTarget, includePending: Boolean = true): Outcome<StanceStanding>

    /**
     * Where [pick] would land the viewer's bundle toward [target] — the
     * backend's fold, and the authority.
     *
     * The stance pad no longer asks this under the thumb: a round trip
     * per pick put the landing about a second behind the face, so the
     * pad folds the served raw sums locally for display instead
     * (design.md §8.3, `localLanding`). This stays as the authoritative
     * answer for any surface that needs one rather than a live readout.
     */
    suspend fun projection(
        target: StanceTarget,
        pick: StancePair,
        includePending: Boolean = true,
    ): Outcome<StanceProjection>

    /** What reaching `(0, 0)` toward [target] would take — the confirm's read side. */
    suspend fun severanceQuote(target: StanceTarget, includePending: Boolean = true): Outcome<SeveranceQuote>

    /**
     * Stages the severance batch: the counter-records that net the
     * viewer's bundle toward [target] to `(0, 0)`, each its own priced
     * act for this device to sign.
     */
    suspend fun prepareSeverance(target: StanceTarget): Outcome<List<PreparedWriteView>>

    /**
     * The raw L1 identifier of the node [target] names — what a stance or
     * severance toward it must point at (signing/Intent.kt). The one the
     * last bundle read for [target] served, or read now.
     */
    suspend fun targetGraphId(target: StanceTarget): Outcome<String>

    /**
     * What [target] is, as far as this process has learned it without a
     * read of its own: a topic is always one, a node is whatever root its
     * standing read answered from, or null before any read did. A kept pick
     * names its kind by this (KeptPicksReview.md:13).
     */
    suspend fun kindOf(target: StanceTarget): StanceKind? = (target as? StanceTarget.Topic)?.let { StanceKind.TOPIC }
}

/**
 * A GUEST'S FACES (FeedBare.md:7, GuestGate.md:11): the borrowed view's own
 * stance, read-only. Its own seam rather than a [StanceRepository] call, so
 * nothing that signs, projects or severs can reach it — and it shares no
 * memory with that repository: nothing it answers feeds
 * [StanceRepository.targetGraphId], a standing, a projection or a kept pick.
 */
interface BorrowedStanceRepository {
    /**
     * The borrowed view's own stance toward [target], for a reader with no
     * session — null where that view holds none (the hollow face), and for
     * any session. Asked only while signed out, sent without a token, never
     * through the refresh guard, and never cached.
     */
    suspend fun borrowedStance(target: StanceTarget): Outcome<BorrowedStance?>
}

/**
 * The profile surface (api-spec.md "Actors"; roadmap "Slice 2.1"):
 * public reads by handle, the viewer's own profile, the authored
 * chronicle, and the parallel-Registration update.
 */
interface ProfileRepository {
    /** Null when the handle resolves to no user. */
    suspend fun profileByHandle(handle: String): Outcome<ProfileView?>

    /** The viewer's own profile; null when the session is gone. */
    suspend fun myProfile(): Outcome<ProfileView?>

    /**
     * Whether the viewer's last profile or picture change has landed
     * (`User.landing`: an unlanded update leaves it pending), read afresh;
     * null when the session is gone.
     */
    suspend fun myProfileLanded(): Outcome<Boolean?>

    /**
     * The actor's chronicle (`User.chronicle`; the tab row's right-most tab,
     * Everything: Profile.md:23) in the server's order — their posts and
     * comments still settling first, newest signed first, then every landed
     * record newest first (Profile.md:31, :33). A settling entry's row is
     * keyed by the record it lands as, so it and that record are one row.
     */
    suspend fun chronicle(
        authorId: String,
        first: Int,
        after: String?,
    ): Outcome<Page<RecordRow>>

    /**
     * THE POSTS VIEW (ProfilePosts.md:3): the person's posts as their post
     * cards read them — each post's own genesis Publish record, never an
     * edit, a still-settling one among the landed (:5) — newest first, a
     * page at a time. A record whose post CoGra does not carry is skipped,
     * never drawn as a blank card.
     */
    suspend fun profilePosts(authorId: String, after: String?): Outcome<Page<PostView>>

    /**
     * THE COMMENTS VIEW (ProfileComments.md:3): the person's comments as
     * their cards read them — each comment's own genesis Review, whatever
     * it answers — newest first, a page at a time; a record whose comment
     * CoGra does not carry is skipped.
     */
    suspend fun profileComments(authorId: String, after: String?): Outcome<Page<ProfileComment>>

    /**
     * The header's three figures (`ProfileFigures`; open-questions Q35,
     * ruled 2026-11-10): bundles, never records, each labelled and never
     * merged.
     */
    suspend fun figures(actorId: String): Outcome<ProfileFigures>

    /**
     * One direction of a person's opinions page (`ProfileStances`), read whole
     * and folded: one row per person, strongest first (`foldHeldOpinions`).
     * The opinion figures count exactly these people (open-questions Q35).
     */
    suspend fun opinions(actorId: String, direction: OpinionDirection): Outcome<List<HeldOpinion>>

    /**
     * The full intended field set — the edit form holds every field.
     * The display name always carries a value (the clear is refused
     * server-side); a null bio/websiteUrl clears.
     */
    suspend fun prepareProfileUpdate(
        displayName: String,
        bio: String?,
        websiteUrl: String?,
        /**
         * Three-valued, unlike the fields above: untouched, cleared, or
         * replaced (D13). The distinction is the whole reason it is a
         * type — "leave the picture alone" and "go back to the
         * monogram" are different requests, and a nullable id cannot
         * say which one it means.
         */
        avatar: MediaFieldUpdate = MediaFieldUpdate.Untouched,
    ): Outcome<List<PreparedWriteView>>
}

/**
 * The topic surface (hashtag.md; roadmap "Slice 2.3"): the naming
 * service's own read (a topic's name and its tagged content), the
 * standalone Tag gesture the chip row's add/remove rides, and the
 * follow control — Affinity toward a Type, addressed by name rather
 * than by id, since a Type anchors vacuously and a topic nobody has
 * tagged yet has no id to look up (D4).
 *
 * Following reuses the generic stance machinery `StanceRepository`
 * already exposes for posts, comments, and profiles — the same ceremony,
 * the same pad, the same face table — through
 * [StanceTarget.Topic]. The difference is the address (a name, not a
 * UUID) and the words at the axes' edges, which belong to the Affinity
 * family rather than to the control.
 */
interface TopicRepository {
    /** Null only for a name the substrate cannot carry (D3's ASCII charset). */
    suspend fun hashtag(name: String): Outcome<HashtagView?>

    /**
     * The content currently tagged with this topic — the author-owned
     * channel only, same as [ContentRepository]'s post/comment reads
     * (hashtag.md §5, D8).
     */
    suspend fun taggedContent(
        name: String,
        limit: Int? = null,
        includePending: Boolean = true,
    ): Outcome<List<TaggedContentView>>

    /**
     * Stages one standalone Tag on existing content — the chip row's
     * add gesture and, at `pDirected = 0`, its remove gesture
     * (hashtag.md §4). Never reachable from the post/comment editor
     * (post.md §3, D14). Both values are required, as the chip shows
     * them: the contract never fills a stance in.
     */
    suspend fun prepareTag(
        target: String,
        name: String,
        pDirected: Double,
        pInterest: Double,
    ): Outcome<List<PreparedWriteView>>
}

/**
 * The reference surface (roadmap "Slice 2.4"): the finder that turns
 * what an author types into a citable target (D20), the standalone
 * gesture that hangs a citation off already-published content (D10),
 * and the withdrawal that nets one away (D11).
 *
 * References declared at creation ride the content write's own input
 * instead — [ContentRepository.preparePost] and
 * [ContentRepository.prepareComment] carry them, exactly as tags do.
 */
interface ReferenceRepository {
    /**
     * What the finder offers for [query] — the one search matcher's names
     * and titles, a leading `@` narrowing to people, or a UUID. Topics are
     * not offered (D21).
     * An empty or unresolvable query yields an empty list rather than an error,
     * because a finder runs on every keystroke and most of what it is
     * asked is a prefix of something still being typed.
     *
     * [kinds] is the citation picker's filter (api-spec.md
     * `referenceCandidates(kinds:)`): kinds subtract, and none narrows
     * nothing — so a narrowed answer is a whole answer of its kinds, never
     * a ten-row answer trimmed here.
     */
    suspend fun referenceCandidates(
        query: String,
        limit: Int? = null,
        kinds: Set<FeedKind> = emptySet(),
    ): Outcome<List<ReferenceCandidateView>>

    /**
     * One node's standing citations, read by id when a surface that shows
     * them opens (api-spec.md "Query budgets"): a card carries only the
     * count, and the rows it counts arrive here — the same default view the
     * card's read used. Null: the id names no node any more.
     */
    suspend fun referencesOf(kind: ReferenceContentKind, id: String): Outcome<List<ReferenceClaimView>?>

    /**
     * Stages one standalone citation on existing content — the edit
     * screen's add gesture. Citations are never edit fields: changing
     * what a post cites is its own priced act (post.md §3). Both values
     * are required, as the row shows them: the contract never fills a
     * stance in.
     */
    suspend fun prepareReference(
        artifact: String,
        target: String,
        relevance: Double,
        support: Double,
    ): Outcome<List<PreparedWriteView>>

    /**
     * Stages the counter-records that net one citation bundle to
     * `(0, 0)` (D11). Both parameters are signed, so a withdrawal is
     * the severance shape rather than the tag rule beside it — the
     * returned batch length *is* the gesture's cost, which is why the
     * server assembles it instead of the client authoring a single
     * negating record that would silently under-net.
     */
    suspend fun prepareReferenceWithdrawal(
        artifact: String,
        target: String,
    ): Outcome<List<PreparedWriteView>>
}
