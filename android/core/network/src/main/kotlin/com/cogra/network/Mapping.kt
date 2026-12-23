// Generated-type → domain mapping, and the response-tier translation
// (api-spec.md "Errors are tiered"): the GraphQL errors array and
// transport faults become Outcome.Failed; payload userErrors become
// Outcome.Refused; everything else is Success.
//
// Two deliberate translations: the backend emits UNAUTHENTICATED and
// RATE_LIMITED only as errors-array entries (transport tier per
// api-spec.md), but both are deliberate refusals the client must act
// on — AuthGuard refresh-and-replays on UNAUTHENTICATED, and a
// rate-limited verb needs the "too many attempts" copy, never the
// connectivity error — so each is synthesized into a refusal here.
// RATE_LIMITED deliberately does NOT share UNAUTHENTICATED's code:
// AuthGuard matches the code, so a rate limit never triggers a
// refresh-and-replay.

package com.cogra.network

import com.apollographql.apollo.ApolloCall
import com.apollographql.apollo.api.Operation
import com.cogra.crypto.Family
import com.cogra.domain.AccountDeletionPath
import com.cogra.domain.AccountRemoval
import com.cogra.domain.AccountRemovalAgent
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.ApplicationView
import com.cogra.domain.CograLog
import com.cogra.domain.CommentView
import com.cogra.domain.ErrorCode
import com.cogra.domain.FieldStatus
import com.cogra.domain.HashtagView
import com.cogra.domain.Landing
import com.cogra.domain.LandingState
import com.cogra.domain.LicenseChoice
import com.cogra.domain.MediaAssetState
import com.cogra.domain.MediaAssetView
import com.cogra.domain.ModeratedField
import com.cogra.domain.ModerationState
import com.cogra.domain.Outcome
import com.cogra.domain.PostView
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ProfileComment
import com.cogra.domain.ProfileView
import com.cogra.domain.ReferenceCandidateView
import com.cogra.domain.ReferenceClaimView
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.Removal
import com.cogra.domain.RemovalAgent
import com.cogra.domain.StagedWriteView
import com.cogra.domain.TaggedContentKind
import com.cogra.domain.TaggedContentView
import com.cogra.domain.TaggedNode
import com.cogra.domain.TopicClaimView
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.flatMap
import com.cogra.domain.media.MediaReadiness
import com.cogra.network.graphql.CompleteMediaUploadMutation
import com.cogra.network.graphql.HashtagQuery
import com.cogra.network.graphql.MediaAttachmentQuery
import com.cogra.network.graphql.ReferenceCandidatesQuery
import com.cogra.network.graphql.TaggedCommentsQuery
import com.cogra.network.graphql.UploadMediaMutation
import com.cogra.network.graphql.fragment.ApplicationFields
import com.cogra.network.graphql.fragment.CommentFields
import com.cogra.network.graphql.fragment.HashtagFields
import com.cogra.network.graphql.fragment.MediaFields
import com.cogra.network.graphql.fragment.PostFields
import com.cogra.network.graphql.fragment.PreparedWriteFields
import com.cogra.network.graphql.fragment.ProfileFields
import com.cogra.network.graphql.fragment.ReferenceClaimFields
import com.cogra.network.graphql.fragment.ReferenceTargetFields
import com.cogra.network.graphql.fragment.StagedWriteFields
import com.cogra.network.graphql.fragment.UserErrorFields
import com.cogra.network.graphql.type.LicenseInput
import com.cogra.network.graphql.type.RecordFamily
import com.cogra.network.graphql.type.StagedWriteState
import com.cogra.network.repo.toTarget
import java.util.Base64

/** The GraphQL errors array — transport tier, never a business outcome. */
class GraphQlFaultException(messages: List<String>, val codes: List<String> = emptyList()) :
    Exception("GraphQL fault: ${messages.joinToString("; ")}")

/**
 * The refusal a null viewer read and an errors-array UNAUTHENTICATED
 * share — AuthGuard treats a stale access token and an explicit
 * refusal the same way.
 */
internal fun unauthenticatedRefusal(): Outcome.Refused = Outcome.Refused(
    listOf(UserError(ErrorCode.UNAUTHENTICATED, "no viewer for this request")),
)

/** The code every write of a frozen account is refused with (auth.md "A frozen account"). */
internal const val ACCOUNT_FROZEN = "ACCOUNT_FROZEN"

/**
 * An errors-array ACCOUNT_FROZEN as a refusal, for a caller that acts on it.
 * [fetch] leaves it a fault on purpose: a refusal lets a writer drop what it
 * keeps for a retry, and a frozen account's kept things stay.
 */
internal fun <T> Outcome<T>.frozenAsRefusal(): Outcome<T> {
    val fault = (this as? Outcome.Failed)?.cause as? GraphQlFaultException ?: return this
    if (ACCOUNT_FROZEN !in fault.codes) return this
    return Outcome.Refused(listOf(UserError(ErrorCode.ACCOUNT_FROZEN, "the account is frozen")))
}

/** The refusal an errors-array RATE_LIMITED maps to. */
internal fun rateLimitedRefusal(): Outcome.Refused = Outcome.Refused(
    listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts")),
)

/**
 * Executes the call and splits the transport tier off: Failed for
 * exceptions and the errors array — except an errors-array
 * UNAUTHENTICATED or RATE_LIMITED, each of which becomes a Refused —
 * Success(data) otherwise.
 */
internal suspend fun <D : Operation.Data> ApolloCall<D>.fetch(): Outcome<D> {
    val name = operation.name()
    val response = execute()
    response.exception?.let {
        // The one place the cause exists. Above here every state
        // collapses it to a flag, so a TLS trust failure, a dead host
        // and a DNS failure all become the same connectivity notice —
        // and without this line they are indistinguishable in logcat too.
        CograLog.w(TAG, it) { "$name failed in transport" }
        return Outcome.Failed(it)
    }
    val errors = response.errors
    if (!errors.isNullOrEmpty()) {
        if (errors.any { it.extensions?.get("code") == "UNAUTHENTICATED" }) return unauthenticatedRefusal()
        if (errors.any { it.extensions?.get("code") == "RATE_LIMITED" }) return rateLimitedRefusal()
        val fault = GraphQlFaultException(
            messages = errors.map { it.message },
            codes = errors.mapNotNull { it.extensions?.get("code") as? String },
        )
        CograLog.w(TAG, fault) { "$name answered with a GraphQL errors array" }
        return Outcome.Failed(fault)
    }
    val data = response.data ?: run {
        CograLog.w(TAG) { "$name answered with neither data nor errors" }
        return Outcome.Failed(IllegalStateException("response carried no data"))
    }
    return Outcome.Success(data)
}

/**
 * The payload tier: refuse when userErrors is non-empty, otherwise
 * unwrap the named result field — which the convention nulls exactly
 * when userErrors is non-empty, so a null here is a server fault.
 */
internal fun <T> payload(errors: List<UserError>, value: () -> T?): Outcome<T> {
    if (errors.isNotEmpty()) return Outcome.Refused(errors)
    val v = value() ?: run {
        CograLog.w(TAG) { "payload carried a null result with no userErrors" }
        return Outcome.Failed(IllegalStateException("null result without userErrors"))
    }
    return Outcome.Success(v)
}

/** Every line from this tier, under one tag. */
private const val TAG = "Apollo"

/** Chains [fetch] and [payload] for the common single-payload mutation. */
internal suspend fun <D : Operation.Data, T> ApolloCall<D>.payloadOutcome(
    errorsOf: (D) -> List<UserErrorFields>,
    valueOf: (D) -> T?,
): Outcome<T> = fetch().flatMap { data -> payload(errorsOf(data).toDomain()) { valueOf(data) } }

internal fun List<UserErrorFields>.toDomain(): List<UserError> = map {
    UserError(
        code = runCatching { ErrorCode.valueOf(it.code.rawValue) }.getOrDefault(ErrorCode.UNKNOWN),
        message = it.message,
        field = it.field,
    )
}

/** An unknown state is not actionable by this build; the signer refuses it. */
internal fun StagedWriteState.toDomain(): WriteState =
    runCatching { WriteState.valueOf(rawValue) }.getOrDefault(WriteState.UNKNOWN)

/** An unknown state gates acting, like every non-member state. */
internal fun com.cogra.network.graphql.type.AccountState.toDomain(): AccountState =
    runCatching { AccountState.valueOf(rawValue) }.getOrDefault(AccountState.UNKNOWN)

/** An unknown path is treated as locked: neither verb is offered. */
internal fun com.cogra.network.graphql.type.AccountDeletionPath.toDomain(): AccountDeletionPath =
    runCatching { AccountDeletionPath.valueOf(rawValue) }.getOrDefault(AccountDeletionPath.UNKNOWN)

/** An unknown family is never signed; the signer refuses it. */
internal fun RecordFamily.toDomain(): Family =
    runCatching { Family.valueOf(rawValue) }.getOrDefault(Family.UNKNOWN)

internal fun StagedWriteFields.toDomain(): StagedWriteView = StagedWriteView(
    id = id,
    state = state.toDomain(),
    family = family.toDomain(),
    canonicalProposal = Base64.getDecoder().decode(canonicalProposal),
    verifiedAct = verifiedAct?.let { Base64.getDecoder().decode(it) },
    recordId = record?.id,
)

/**
 * A prepared write for the signer. [carried] is read by the two prepares that
 * can carry — the post and the stance (`PreparedWrite.carried`); every other
 * prepare stages for signing now.
 */
internal fun PreparedWriteFields.toDomain(carried: Boolean = false): PreparedWriteView = PreparedWriteView(
    id = id,
    family = family.toDomain(),
    canonicalProposal = Base64.getDecoder().decode(canonicalProposal),
    gcAfterEpochs = gcAfterEpochs,
    carried = carried,
)

/** The viewer's own application row. */
internal fun ApplicationFields.toView(): ApplicationView = ApplicationView(
    handle = handle,
    emailVerified = emailVerified,
    keyAttached = keyAttached,
    approvedAt = approvedAt,
    landedAt = landedAt,
)

/** An unknown status hides the value, like REDACTED. */
internal fun com.cogra.network.graphql.type.FieldModerationStatus.toDomain(): FieldStatus =
    runCatching { FieldStatus.valueOf(rawValue) }.getOrDefault(FieldStatus.UNKNOWN)

/** A state this build cannot name is never read as a verdict. */
internal fun com.cogra.network.graphql.type.ModerationStatus.toDomain(): ModerationState =
    runCatching { ModerationState.valueOf(rawValue) }.getOrDefault(ModerationState.UNKNOWN)

/** An agent this build cannot name is never read as a verdict. */
internal fun com.cogra.network.graphql.type.RemovalAgent.toDomain(): RemovalAgent =
    runCatching { RemovalAgent.valueOf(rawValue) }.getOrDefault(RemovalAgent.UNKNOWN)

/** A node's mark, from whichever selection read it. */
internal fun removalOf(at: java.time.Instant, by: com.cogra.network.graphql.type.RemovalAgent): Removal =
    Removal(at = at, by = by.toDomain())

/** An agent this build cannot name is never read as the person whose account it was. */
internal fun com.cogra.network.graphql.type.AccountRemovalAgent.toDomain(): AccountRemovalAgent =
    runCatching { AccountRemovalAgent.valueOf(rawValue) }.getOrDefault(AccountRemovalAgent.UNKNOWN)

/** An account's deletion, from whichever profile read carried it. */
internal fun accountRemovalOf(
    at: java.time.Instant,
    by: com.cogra.network.graphql.type.AccountRemovalAgent,
): AccountRemoval = AccountRemoval(at = at, by = by.toDomain())

/** A state this client version does not know is never read as READY. */
internal fun com.cogra.network.graphql.type.MediaAttachmentState.toDomain(): MediaAssetState =
    runCatching { MediaAssetState.valueOf(rawValue) }.getOrDefault(MediaAssetState.UNKNOWN)

internal fun ProfileFields.toDomain(): ProfileView = ProfileView(
    id = id,
    handle = handle,
    displayName = ModeratedField(displayName.value, displayName.status.toDomain()),
    bio = ModeratedField(bio.value, bio.status.toDomain()),
    websiteUrl = ModeratedField(websiteUrl.value, websiteUrl.status.toDomain()),
    avatar = avatar?.mediaFields?.toDomain(),
    updatedAt = updatedAt,
    viewerBookmarkedAt = viewerBookmarkedAt,
)

/**
 * One attachment.
 *
 * `options.aspectRatio` is a string on the wire, and an unparsable one
 * falls back to square rather than to zero — the field exists to
 * reserve space before the load, and a zero would collapse the tile it
 * is meant to hold open.
 */
internal fun MediaFields.toDomain(): MediaAssetView = MediaAssetView(
    id = id,
    url = url,
    altText = altText,
    status = status.toDomain(),
    aspectRatio = MediaAssetView.ratioOf(options.aspectRatio),
    shapeStated = MediaAssetView.statedRatioOf(options.aspectRatio) != null,
    mimeType = mimeType,
    durationMs = options.durationMs,
    cover = coverMedia?.toDomain(),
    coverTaken = coverTaken,
)

/**
 * A video's poster.
 *
 * It carries no `altText` of its own by selection: the words that
 * describe a video describe the frame that stands in for it, so the
 * poster inherits the video's rather than holding a second one. It
 * keeps its own `status` — a cover redacted alone reads REDACTED here
 * while the video it covers still plays.
 */
internal fun MediaFields.CoverMedia.toDomain(): MediaAssetView = MediaAssetView(
    id = id,
    url = url,
    altText = null,
    status = status.toDomain(),
    aspectRatio = MediaAssetView.ratioOf(options.aspectRatio),
    shapeStated = MediaAssetView.statedRatioOf(options.aspectRatio) != null,
    mimeType = "",
)

/**
 * The upload path's own answer — the shared fragment plus the two
 * fields only it selects (`media.graphql`'s own comment explains why
 * they are not on [MediaFields] itself).
 */
internal fun UploadMediaMutation.Media.toDomain(): MediaAssetView =
    mediaFields.toDomain().copy(
        state = state.toDomain(),
        failureReason = failureReason,
        digest = digest,
        uploadDigest = uploadDigest,
    )

/** See [UploadMediaMutation.Media.toDomain] — same shape, the resumable path's payload. */
internal fun CompleteMediaUploadMutation.Media.toDomain(): MediaAssetView =
    mediaFields.toDomain().copy(
        state = state.toDomain(),
        failureReason = failureReason,
        digest = digest,
        uploadDigest = uploadDigest,
    )

/** The poll's own lean answer — the gate's question and the intent check's, per `media.graphql`. */
internal fun MediaAttachmentQuery.MediaAttachment.toDomain(): MediaReadiness = MediaReadiness(
    id = id,
    state = state.toDomain(),
    failureReason = failureReason,
    digest = digest,
    uploadDigest = uploadDigest,
    mimeType = mimeType,
)

internal fun PostFields.Title.toDomain() = ModeratedField(value, status.toDomain())
internal fun PostFields.Description.toDomain() = ModeratedField(value, status.toDomain())
internal fun PostFields.Content.toDomain() = ModeratedField(value, status.toDomain())
internal fun CommentFields.Content.toDomain() = ModeratedField(value, status.toDomain())

internal fun HashtagFields.toDomain(): HashtagView = HashtagView(
    id = id,
    name = ModeratedField(name.value, name.status.toDomain()),
)

internal fun PostFields.Topic.toDomain(): TopicClaimView = TopicClaimView(
    hashtag = hashtag.hashtagFields.toDomain(),
    relevance = relevance,
    confidence = confidence,
    pending = pending,
)

internal fun CommentFields.Topic.toDomain(): TopicClaimView = TopicClaimView(
    hashtag = hashtag.hashtagFields.toDomain(),
    relevance = relevance,
    confidence = confidence,
    pending = pending,
)

/** Null for a node class this build does not yet render on the topic screen. */
internal fun HashtagQuery.TaggedContent.toDomain(): TaggedContentView? {
    val post = node.onPost
    val comment = node.onComment
    return when {
        post != null -> {
            val view = post.postFields.toDomain().copy(commentCount = post.commentCount.totalCount)
            TaggedContentView(
                kind = TaggedContentKind.POST,
                id = view.id,
                title = view.title.value,
                snippet = view.content.value,
                authorHandle = view.author?.handle,
                authorDisplayName = view.author?.displayName,
                relevance = relevance,
                confidence = confidence,
                pending = pending,
                node = TaggedNode.Post(view),
            )
        }
        // Only named here; its card arrives from `TaggedComments` ([withCard]).
        comment != null -> TaggedContentView(
            kind = TaggedContentKind.COMMENT,
            id = comment.id,
            title = null,
            snippet = null,
            authorHandle = null,
            authorDisplayName = null,
            relevance = relevance,
            confidence = confidence,
            pending = pending,
        )
        else -> null
    }
}

/** One tagged comment as its card reads it, or null for a slot that resolved to no comment. */
internal fun TaggedCommentsQuery.Node.toListed(): ProfileComment? = onComment?.let { comment ->
    ProfileComment(
        comment = comment.commentFields.toDomain(),
        target = comment.target?.commentHeadFields?.toTarget(),
        threadPostId = comment.post?.id,
    )
}

/** A comment row with its card filled in from the `TaggedComments` read. */
internal fun TaggedContentView.withCard(listed: ProfileComment): TaggedContentView = copy(
    snippet = listed.comment.content.value,
    authorHandle = listed.comment.author?.handle,
    authorDisplayName = listed.comment.author?.displayName,
    node = TaggedNode.Comment(listed),
)

/**
 * The typed far end of a citation, or null for a node class this
 * build does not render — which is also what a target the display
 * store cannot type arrives as, so both collapse to the same plain
 * chip (D16).
 */
internal fun ReferenceTargetFields.toDomain(): ReferenceTargetView? {
    val post = onPost
    val comment = onComment
    val user = onUser
    return when {
        // A removed target's words are never carried on: the sheet never
        // says the removed name (RefPairEdit.md:21).
        post != null -> ReferenceTargetView.Content(
            kind = ReferenceContentKind.POST,
            id = post.id,
            title = post.title.value.takeIf { post.removal == null },
            snippet = post.content.value.takeIf { post.removal == null },
            authorHandle = post.author?.handle,
            authorDisplayName = post.author?.displayName?.value,
            removed = post.removal != null,
            removedBy = post.removal?.by?.toDomain(),
        )
        comment != null -> ReferenceTargetView.Content(
            kind = ReferenceContentKind.COMMENT,
            id = comment.id,
            title = null,
            removed = comment.removal != null,
            removedBy = comment.removal?.by?.toDomain(),
            snippet = comment.content.value.takeIf { comment.removal == null },
            authorHandle = comment.author?.handle,
            authorDisplayName = comment.author?.displayName?.value,
            // The post that carries it, walked up: directly, or through
            // one further comment for a reply to a reply.
            containingPostId = comment.target?.onPost?.id
                ?: comment.target?.onComment?.target?.onPost?.id,
        )
        user != null -> ReferenceTargetView.Profile(
            id = user.id,
            handle = user.handle,
            displayName = user.displayName.value,
        )
        else -> null
    }
}

internal fun ReferenceClaimFields.toDomain(): ReferenceClaimView = ReferenceClaimView(
    target = target?.referenceTargetFields?.toDomain(),
    targetId = targetId,
    relevance = relevance,
    support = support,
    withdrawalCost = withdrawalCost,
    rawRelevance = rawRelevance,
    rawSupport = rawSupport,
    pending = pending,
)

/**
 * Null for a candidate whose class this build cannot render — the
 * finder never offers it rather than showing a chip with no far end.
 */
internal fun ReferenceCandidatesQuery.ReferenceCandidate.toDomain(): ReferenceCandidateView? {
    val view = when (val base = target.referenceTargetFields.toDomain()) {
        // The picker's row reads the age and, for a post, the cover its
        // mark wears (ReferencePicker.jsx) — selected by this lookup only.
        is ReferenceTargetView.Content -> base.copy(
            createdAt = target.onPost?.createdAt ?: target.onComment?.createdAt,
            coverUrl = target.onPost?.cover(),
        )
        else -> base
    } ?: return null
    return ReferenceCandidateView(view, targetId)
}

private const val NORMAL_STATUS = "NORMAL"

/**
 * A candidate post's cover, unless its media is classified: then the text
 * tile, as a search row reads it (`SearchRepositoryImpl`). A clip shows its
 * still; a picture itself.
 */
private fun ReferenceCandidatesQuery.OnPost.cover(): String? {
    if (attachmentsStatus.rawValue != NORMAL_STATUS) return null
    val first = attachments.firstOrNull()?.takeIf { it.status.rawValue == NORMAL_STATUS } ?: return null
    first.coverMedia?.let { cover -> return cover.url.takeIf { cover.status.rawValue == NORMAL_STATUS } }
    return first.url.takeIf { first.mimeType.startsWith("image/") }
}

/** An unknown state is never presented as pending. */
internal fun com.cogra.network.graphql.type.LandingState.toDomain(): LandingState =
    runCatching { LandingState.valueOf(rawValue) }.getOrDefault(LandingState.UNKNOWN)

internal fun PostFields.Landing.toDomain() = Landing(state.toDomain(), epoch)
internal fun CommentFields.Landing.toDomain() = Landing(state.toDomain(), epoch)

/**
 * A post as its read drew it. [references] is the list where the read
 * selected it beside the fragment (`PostDetail`); every card read leaves it
 * null and carries only the count.
 */
internal fun PostFields.toDomain(references: List<ReferenceClaimView>? = null): PostView = PostView(
    id = id,
    title = title.toDomain(),
    description = description.toDomain(),
    content = content.toDomain(),
    author = author?.let {
        ActorRef(it.id, it.handle, it.displayName.value, it.avatar?.mediaFields?.toDomain())
    },
    createdAt = createdAt,
    updatedAt = updatedAt,
    landing = landing.toDomain(),
    license = LicenseChoice(license.attribution, license.provenance),
    topics = topics.map { it.toDomain() },
    references = references,
    referenceCount = referenceCount,
    attachments = attachments.map { it.mediaFields.toDomain() },
    attachmentsStatus = attachmentsStatus.toDomain(),
    moderation = moderationStatus.toDomain(),
    removal = removal?.let { removalOf(it.at, it.by) },
    genesisRecordId = genesisRecordId,
    viewerBookmarkedAt = viewerBookmarkedAt,
)

/** A comment as its read drew it; [references] as [PostFields.toDomain]'s (`CommentForEdit`). */
internal fun CommentFields.toDomain(references: List<ReferenceClaimView>? = null): CommentView = CommentView(
    id = id,
    content = content.toDomain(),
    author = author?.let {
        ActorRef(it.id, it.handle, it.displayName.value, it.avatar?.mediaFields?.toDomain())
    },
    createdAt = createdAt,
    updatedAt = updatedAt,
    landing = landing.toDomain(),
    license = LicenseChoice(license.attribution, license.provenance),
    topics = topics.map { it.toDomain() },
    references = references,
    referenceCount = referenceCount,
    attachments = attachments.map { it.mediaFields.toDomain() },
    attachmentsStatus = attachmentsStatus.toDomain(),
    moderation = moderationStatus.toDomain(),
    removal = removal?.let { removalOf(it.at, it.by) },
    genesisRecordId = genesisRecordId,
    sensitiveSelfMark = sensitiveSelfMark,
    sensitiveReason = sensitiveReason,
    viewerBookmarkedAt = viewerBookmarkedAt,
)

internal fun LicenseChoice.toInput(): LicenseInput = LicenseInput(
    attribution = attribution,
    provenance = provenance,
)
