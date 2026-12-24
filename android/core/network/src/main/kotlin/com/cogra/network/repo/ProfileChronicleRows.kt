// THE EVERYTHING TAB'S READ (Profile.md:29-39; `profile.graphql`
// `ProfileChronicle`): the person's chronicle, one act to a row, in the
// server's order — the posts and comments still settling first, newest
// signed first, then the landed records newest first (Profile.md:31, :33).
// web's twin is `web/src/lib/api/profile-api.ts` `fetchProfileChronicle`.

package com.cogra.network.repo

import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.Optional
import com.cogra.domain.ActFamily
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.RecordAbout
import com.cogra.domain.RecordAct
import com.cogra.domain.RecordLink
import com.cogra.domain.RecordOpinion
import com.cogra.domain.RecordRow
import com.cogra.domain.RemovalAgent
import com.cogra.domain.map
import com.cogra.domain.removal.removalMark
import com.cogra.network.fetch
import com.cogra.network.graphql.ProfileChronicleQuery
import com.cogra.network.graphql.fragment.ChronicleRecordFields
import com.cogra.network.graphql.fragment.ChronicleSettlingCommentFields
import com.cogra.network.graphql.fragment.ChronicleSettlingPostFields
import com.cogra.network.graphql.type.LandingState
import com.cogra.network.graphql.type.RecordFamily
import com.cogra.network.toDomain

/**
 * One page of the chronicle, every entry in the order served — no
 * client-side merge or sort. A person the server does not know reads empty;
 * an entry of a kind this build does not read is left out.
 */
internal suspend fun readProfileChronicle(
    client: ApolloClient,
    authorId: String,
    first: Int,
    after: String?,
): Outcome<Page<RecordRow>> = client.query(
    ProfileChronicleQuery(id = authorId, first = first, after = Optional.presentIfNotNull(after)),
).fetch().map { data ->
    val chronicle = data.user?.chronicle ?: return@map Page(emptyList(), endCursor = null, hasNextPage = false)
    Page(
        items = chronicle.edges.mapNotNull { edge ->
            val node = edge.node
            node.chronicleRecordFields?.toRow()
                ?: node.chronicleSettlingPostFields?.toRow()
                ?: node.chronicleSettlingCommentFields?.toRow()
        },
        endCursor = chronicle.pageInfo.endCursor,
        hasNextPage = chronicle.pageInfo.hasNextPage,
    )
}

/**
 * A STILL-SETTLING POST as its act's row: the row its genesis record will
 * draw (`Published a post`), its own words as the snippet (its title, else
 * its words), the post itself as its door, aged by its signing, keyed by the
 * record it lands as.
 */
private fun ChronicleSettlingPostFields.toRow(): RecordRow = RecordRow(
    id = genesisRecordId,
    family = ActFamily.PUBLISH,
    genesis = true,
    // A removed one reads its mark where its words were (Profile.md:39).
    snippet = removalMark(removal?.by?.toDomain()) ?: title.value ?: content.value,
    link = RecordLink.ToPost(postId),
    act = RecordAct.GENESIS,
    pending = landing.state == LandingState.PENDING,
    signedAt = createdAt,
)

/**
 * A STILL-SETTLING COMMENT as its act's row (`Commented`): its own words,
 * opening its thread over its post, landed on it, as every `Commented` row
 * opens (Profile.md:91).
 */
private fun ChronicleSettlingCommentFields.toRow(): RecordRow = RecordRow(
    id = genesisRecordId,
    family = ActFamily.REVIEW,
    genesis = true,
    snippet = removalMark(removal?.by?.toDomain()) ?: content.value,
    link = post?.id?.let { RecordLink.ToComment(it, commentId) },
    act = RecordAct.GENESIS,
    pending = landing.state == LandingState.PENDING,
    signedAt = createdAt,
)

/**
 * One landed act: family + genesis mark, the touched content's snippet,
 * and the post it opens. A record is a genesis exactly when its target
 * (binary) or terminal (hyper) is the mint of its own act.
 */
private fun ChronicleRecordFields.toRow(): RecordRow {
    val mint = "mint:$id"
    val kind = family.toActFamily()
    // A citation is about its terminal leg — the cited thing — while every
    // other family is about its target (a Review's terminal being the
    // comment it minted, whose words are the row's).
    val reading = if (kind == ActFamily.REFERENCE) citedReading() else touchedReading(tag = kind == ActFamily.TAG)
    // The row's own thing — the node its second line quotes: a comment's or a
    // citation's terminal, anything else's target. Once that thing is removed
    // its mark stands where its words were, and no other node's words ever
    // fall through in their place (Profile.md:37, :39; ProfileDeleted.md:25).
    val removed = removalMark(
        if (kind == ActFamily.REVIEW || kind == ActFamily.REFERENCE) terminalRemoval() else targetRemoval(),
    )
    // The server's reading of what the record did (`Record.act`); a value
    // this client does not know reads ordinary.
    val did = runCatching { RecordAct.valueOf(act.rawValue) }.getOrDefault(RecordAct.ORDINARY)
    return RecordRow(
        id = id,
        family = kind,
        genesis = did == RecordAct.GENESIS || targetId == mint || terminalId == mint,
        snippet = removed ?: reading.snippet,
        link = reading.link,
        landedAt = landedAt,
        // Both stance families wear their own face (the chronicle's opinion card).
        opinion = RecordOpinion(pDirected, pInterest, severed == true)
            .takeIf { kind == ActFamily.OPINION || kind == ActFamily.AFFINITY },
        targetHandle = reading.handle,
        act = did,
        about = reading.about,
        topic = topic?.name?.value?.takeIf { it.isNotBlank() },
        untag = kind == ActFamily.TAG && pDirected == 0.0 && pInterest == 0.0,
    )
}

/** A family the chronicle has no words for, or one this build does not know, reads [ActFamily.OTHER]. */
internal fun RecordFamily.toActFamily(): ActFamily = when (this) {
    RecordFamily.PUBLISH -> ActFamily.PUBLISH
    RecordFamily.REVIEW -> ActFamily.REVIEW
    RecordFamily.REGISTRATION -> ActFamily.REGISTRATION
    RecordFamily.OPINION -> ActFamily.OPINION
    RecordFamily.AFFINITY -> ActFamily.AFFINITY
    RecordFamily.TAG -> ActFamily.TAG
    RecordFamily.REFERENCE -> ActFamily.REFERENCE
    else -> ActFamily.OTHER
}

/** Who removed the record's target, when it is a removed post or comment. */
private fun ChronicleRecordFields.targetRemoval(): RemovalAgent? =
    (target?.onPost?.removal?.by ?: target?.onComment?.removal?.by)?.toDomain()

/** Who removed the record's terminal — a Review's comment, a citation's cited thing. */
private fun ChronicleRecordFields.terminalRemoval(): RemovalAgent? =
    (terminal?.onPost?.removal?.by ?: terminal?.onComment?.removal?.by)?.toDomain()

/** What a chronicle row reads of the node its act is about. */
private class RowReading(
    val snippet: String?,
    val link: RecordLink?,
    val about: RecordAbout?,
    val handle: String?,
)

/** A citation's row reads its terminal leg, the cited thing: a post, a comment, or a person mentioned. */
private fun ChronicleRecordFields.citedReading(): RowReading {
    val post = terminal?.onPost
    val comment = terminal?.onComment
    val person = terminal?.onUser
    return RowReading(
        snippet = post?.title?.value ?: post?.content?.value ?: comment?.content?.value,
        // A CITED COMMENT OPENS IN ITS THREAD, LANDED ON (Profile.md:85,
        // ProfileOther.md:93); a removed one lands the same way, as its mark
        // (:87). A comment answering a comment carries no post id in this
        // read, so its row stays inert.
        link = post?.let { RecordLink.ToPost(it.id) }
            ?: comment?.let { cited -> cited.target?.onPost?.id?.let { RecordLink.ToComment(it, cited.id) } },
        about = when {
            person != null -> RecordAbout.PERSON
            post != null -> RecordAbout.POST
            comment != null -> RecordAbout.COMMENT
            else -> null
        },
        handle = person?.handle,
    )
}

/**
 * Every other row reads what its act touched: a Review's minted comment
 * (its terminal), else the target post or comment, or the person an
 * opinion was given on. [tag]: a tag of a comment opens the comment in its
 * thread, landed on (Profile.md:85, ProfileOther.md:93); any other act on a
 * comment opens its post.
 */
private fun ChronicleRecordFields.touchedReading(tag: Boolean): RowReading {
    val minted = terminal?.onComment
    val post = target?.onPost
    val comment = target?.onComment
    val person = target?.onUser
    return RowReading(
        snippet = minted?.content?.value ?: post?.title?.value ?: post?.content?.value ?: comment?.content?.value,
        link = touchedLink(tag),
        about = when {
            person != null -> RecordAbout.PERSON
            post != null -> RecordAbout.POST
            comment != null -> RecordAbout.COMMENT
            else -> null
        },
        handle = person?.handle,
    )
}

/**
 * Where a touched row opens. A Review's comment, first or edited, opens in its
 * thread over its parent post, landed on, when the parent is a post CoGra
 * carries. A tag of a comment opens the comment in
 * that thread, landed on ([tag]); any other act on a comment opens its post.
 * A comment answering a comment carries no post id in this read, so its row
 * stays inert.
 */
private fun ChronicleRecordFields.touchedLink(tag: Boolean): RecordLink? {
    val minted = terminal?.onComment
    val post = target?.onPost
    val comment = target?.onComment
    val onPost = comment?.target?.onPost?.id
    return when {
        // Commented, and Edited a comment, land on the comment in its thread
        // (Profile.md:91, :95; ProfileOther.md:97, :101; ProfileDeleted.md:75, :79).
        minted != null -> minted.target?.onPost?.id?.let { RecordLink.ToComment(it, minted.id) }
        post != null -> RecordLink.ToPost(post.id)
        comment == null || onPost == null -> null
        tag -> RecordLink.ToComment(onPost, comment.id)
        else -> RecordLink.ToPost(onPost)
    }
}
