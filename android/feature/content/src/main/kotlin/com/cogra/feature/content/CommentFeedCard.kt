// THE COMMENT CARD — a slice of its thread (`_shared.jsx` `CommentFeedCard`,
// `CommentCard`'s `thread` shape; FeedCommentShapes.md, FeedKinds.md). web's
// twin is `web/src/lib/ui/comment-feed-card.tsx`.
//
// A comment is the one feed card whose meaning depends on something else, so
// it says what it answers before a word of it is read: the head row — the
// answered thing's mark, its title, its author — and the comment hung under it
// on a connector rule, the way a reply hangs under what it answers.
//
// THE DOUBLE DOOR (jakob 2026-11-23, seam 405). The pointer — the head row, or
// the line shape's `On …` line — opens what it names: a post at its top, a
// reply's comment in its thread. The rest
// of the card opens the comment's own place — the post's comment section,
// scrolled to this comment. Things with their own meaning keep it: the author
// chip, the chips, the row.
//
// THE ROW READS OPINION · SCORE · THE COMMENT GLYPH · SHARE (FeedKinds.md). The
// glyph is the reply: the same comment section at this comment, the composer
// already aimed at it. The score is the comment's own standing (`ScoreSlot`).
// REPLIES NEVER APPEAR IN A FEED: the card carries no view-replies line.
//
// ITS ⋮ IS THE COMMENT'S MENU (`commentMenuRows`), the sheet every comment's ⋮
// opens, never the post card's.

package com.cogra.feature.content

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.DynamicFeed
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.cogra.core.designsystem.CommentStanceTarget
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.LocalCardSettling
import com.cogra.core.designsystem.PendingMarker
import com.cogra.core.designsystem.ProvideRowLineSlot
import com.cogra.core.designsystem.RowLine
import com.cogra.core.designsystem.RowLineSlotLines
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.rememberRowLineSlot
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.hitTarget
import com.cogra.core.designsystem.v2.media.CoverKind
import com.cogra.core.designsystem.v2.media.CoversSurface
import com.cogra.core.designsystem.v2.media.SensitiveSource
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.StateTokens
import com.cogra.core.designsystem.v2.token.TypeTokens
import com.cogra.domain.CommentView
import com.cogra.domain.saved.CommentTarget
import com.cogra.domain.saved.headRowOf
import com.cogra.domain.score.TraceThingKind
import com.cogra.feature.saved.LocalSavedHost

/** A long comment folds at two lines under `More` (FeedCommentShapes.md). */
private const val FEED_COMMENT_CLAMP_LINES = 2

/** The head row's mark: 32dp, the card's darker tile tone (`NodeMark`'s `onCard`). */
private val MARK = 32.dp

/** The connector hangs from the mark's centre; the comment sits beside it (`CommentCard.jsx`). */
private val CONNECTOR_INSET = 15.dp
private val CONNECTOR = 2.dp
private val HUNG_INSET = 25.dp

/** The line shape's pointer glyph (`CommentCard.jsx` `Icon size={14}`). */
private val POINTER_GLYPH = 14.dp

/** The replies line hangs 28dp in under the card, its rule 24dp long (`CommentCard.jsx` 455, 465). */
private val REPLIES_INSET = 28.dp
private val REPLIES_RULE = 24.dp

@Composable
internal fun CommentFeedCard(
    comment: CommentView,
    /** What the comment answers — its head row; null draws the card without one. */
    target: CommentTarget?,
    /** The registered card (`saved.commentCard`), keyed by the comment's id here. */
    node: DataNode,
    testTagPrefix: String,
    revealed: Boolean,
    onReveal: () -> Unit,
    /** The pointer's door, in either shape: what it names ([openPointer]). */
    onOpenTarget: () -> Unit,
    /** The card's own door: the thread, landed on this comment. */
    onOpenPlace: () -> Unit,
    /** The comment glyph: the same landing, the reply composer aimed at it. */
    onReply: () -> Unit,
    onShare: () -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    /** A cited post, from the tags-and-references sheet its count opens (RefsSheet.md:15). */
    onOpenPost: (String) -> Unit,
    onCite: () -> Unit,
    onLicense: () -> Unit,
    /** The ⋮'s Cited by row: what cites the comment, over the host (CommentMenu.md:25). */
    onCitedBy: () -> Unit,
    /** The ⋮'s Opinions on this row: the comment's opinions sheet, over the host (CommentMenu.md:23). */
    onOpinions: () -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
    /** What the card's ⋮ holds and where it registers: the own rows or another's, and their doors. */
    menu: CommentCardMenu = CommentCardMenu(),
    /** How the card names what it answers: the feed's head row, or the line a listed comment leads with. */
    shape: CommentCardShape = CommentCardShape.Thread,
    /** The card stands on its author's own page — a profile's comments view — so the chip is inert. */
    authorHere: Boolean = false,
    /** A row flag stands attached above the card: its top-left corner squares ([cardShape]). */
    attach: Boolean = false,
) {
    val card = node.keyed(comment.id)
    val line = shape as? CommentCardShape.Line
    Card(
        shape = cardShape(attach),
        modifier = Modifier
            .fillMaxWidth()
            // THE CARD'S OWN DOOR IN EITHER SHAPE: tapped outside its pointer
            // or head row and its own controls, it opens the thread at this
            // comment (FeedKinds.md; ProfileComments.md:43, ProfileCommentsOwn.md:15).
            .clickable(onClick = onOpenPlace)
            .dataNode(card),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(Space.x4),
            verticalArrangement = Arrangement.spacedBy(Space.x3),
        ) {
            val ownPart: @Composable () -> Unit = {
                OwnPart(
                    comment = comment,
                    node = card,
                    testTagPrefix = testTagPrefix,
                    revealed = revealed,
                    onReveal = onReveal,
                    onOpenActor = onOpenActor,
                    onOpenTopic = onOpenTopic,
                    onOpenPost = onOpenPost,
                    onCite = onCite,
                    onLicense = onLicense,
                    onCitedBy = onCitedBy,
                    onOpinions = onOpinions,
                    menu = menu,
                    // A profile's list draws the words whole (`CommentCard`'s
                    // `clampLines`, off outside the feed).
                    clamped = line == null,
                    authorHere = authorHere,
                )
            }
            if (line != null) {
                target?.let { LinePointer(it, card / "target", onOpenTarget) }
                ownPart()
            } else if (target != null) {
                HeadRow(target, testTagPrefix, onOpenTarget)
                HungOnTheConnector(ownPart)
            } else {
                ownPart()
            }
            if (comment.landing.isPending) PendingMarker(testTag = "${testTagPrefix}_pending")
            // ONE ROW-LINE SLOT UNDER THE ROW (RowSigning.md:25, :37; History.md
            // :149-151, Saved.md:137-139; jakob 2026-12-07, point 5 (a)): the
            // marker and every row line stand under the comment's action row,
            // the row and its slot one child of the card.
            CommentRowAndSlot(comment, line, card, testTagPrefix, onReply, onShare, stanceControl)
        }
    }
}

/**
 * The comment's row and its line slot, one child of the card: the marker and
 * every row line stand under the row, and the card's own `Still settling` is
 * its one (PadPendingReview.md:23).
 */
@Composable
private fun CommentRowAndSlot(
    comment: CommentView,
    line: CommentCardShape.Line?,
    card: DataNode,
    testTagPrefix: String,
    onReply: () -> Unit,
    onShare: () -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
) {
    val slot = rememberRowLineSlot()
    Column {
        CompositionLocalProvider(LocalCardSettling provides comment.landing.isPending) {
            ProvideRowLineSlot(slot) {
                if (line != null) {
                    LineCommentRow(comment, testTagPrefix, line.reply, onReply, stanceControl, card / "actionRow")
                } else {
                    FeedCommentRow(comment, testTagPrefix, onReply, onShare, stanceControl, card / "actionRow")
                }
            }
        }
        // The card's own line: a save or unsave of this comment that did not go through.
        val comfort = LocalSavedHost.current?.comfortLine(comment.id)
        RowLineSlotLines(slot, hostLine = comfort?.let { { RowLine(it, "${testTagPrefix}_row_line") } })
    }
}

/**
 * THE CONNECTOR: a hairline rule down from the head's mark — centred on its
 * 32dp tile — to the comment, hung inset beside it. Drawn behind the hung part
 * rather than sized by an intrinsic pass: the part holds the tags line, whose
 * measured fold reads its constraints and so answers no intrinsic query.
 */
@Composable
private fun HungOnTheConnector(part: @Composable () -> Unit) {
    val rule = MaterialTheme.colorScheme.outlineVariant
    Column(
        modifier = Modifier
            .padding(start = CONNECTOR_INSET)
            .drawBehind {
                val x = CONNECTOR.toPx() / 2
                drawLine(rule, Offset(x, 0f), Offset(x, size.height), strokeWidth = CONNECTOR.toPx())
            }
            .padding(start = CONNECTOR + HUNG_INSET),
        verticalArrangement = Arrangement.spacedBy(Space.x3),
    ) {
        part()
    }
}

/**
 * A comment card's ⋮ off the thread (CommentMenu.md:5, CommentMenuOwn.md:7):
 * the own rows or another's, the doors its rows open over the host, and the
 * host's registered sheet. The default stands the rows inert under their tags.
 */
internal data class CommentCardMenu(
    val own: Boolean = false,
    val onEdit: () -> Unit = {},
    val onRemove: () -> Unit = {},
    val onReport: (() -> Unit)? = null,
    val placement: CommentMenuPlacement? = null,
)

/**
 * HOW A COMMENT CARD NAMES WHAT IT ANSWERS (`CommentCard`'s `targetShape`).
 * [Thread] is the feed's: the post as a head row, the comment hung under it.
 * [Line] is a comment listed away from its thread — a profile's comments
 * view (ProfileComments): the one-line `On …` pointer leading, the words
 * whole, the thread's text Reply in the row, and no score and no share.
 */
sealed interface CommentCardShape {
    data object Thread : CommentCardShape

    data class Line(val reply: LineReply) : CommentCardShape
}

/** What the line shape's text Reply does for this reader (`CommentCard`'s `replyOpacity`, `signedIn`). */
enum class LineReply {
    /** A member: the thread opens, its composer aimed at the comment (ProfileComments.md:25). */
    Open,

    /** An applicant: the locked look, still tappable, its tap answered in the snackbar (:29). */
    Locked,

    /** A guest: no Reply, as the thread draws none for one. */
    None,
}

/**
 * A LISTED COMMENT, AND ITS COLLAPSED BRANCH UNDER IT (`CommentCard`'s line
 * shape; ProfileComments.md): the card, then — 12dp below, outside its
 * surface — the "View n replies" line, its door the thread (:27). The line
 * wears [repliesNode] keyed by the comment's id, the card's sibling path.
 */
@Composable
internal fun ListedCommentCard(
    comment: CommentView,
    repliesNode: DataNode,
    testTagPrefix: String,
    onOpenReplies: () -> Unit,
    card: @Composable () -> Unit,
) {
    val replies = rememberThreadCount(comment.id, comment.replyCount)
    Column(verticalArrangement = Arrangement.spacedBy(Space.x3)) {
        card()
        if (replies > 0) ViewRepliesLine(comment, replies, repliesNode, testTagPrefix, onOpenReplies)
    }
}

/** The collapsed branch: a short rule and the count, indented under the card (`CommentCard.jsx` 437-468). */
@Composable
private fun ViewRepliesLine(
    comment: CommentView,
    replies: Int,
    node: DataNode,
    testTagPrefix: String,
    onOpen: () -> Unit,
) {
    val rule = MaterialTheme.colorScheme.outlineVariant
    Row(
        modifier = Modifier
            .padding(start = REPLIES_INSET)
            .clip(RoundedCornerShape(Space.x2))
            .dataNode(node.keyed(comment.id))
            .clickable(role = Role.Button, onClick = onOpen)
            .padding(top = Space.x1, bottom = Space.x1, end = Space.x2),
        horizontalArrangement = Arrangement.spacedBy(Space.x3),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(width = REPLIES_RULE, height = 1.dp)
                .drawBehind { drawRect(rule) },
        )
        Text(
            text = pluralStringResource(R.plurals.content_comment_view_replies, replies, replies),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.testTag("${testTagPrefix}_replies"),
        )
    }
}

/**
 * THE TARGET POINTER (`CommentCard`'s line shape; ProfileComments.md:7): one
 * line, one tap — the target kind's glyph, then `On …` in the quiet ink at
 * label-small, ellipsized. Its ink keeps its line in the card and its target
 * answers at 48dp around it (`cg-hit` on the master's button; [hitTarget]).
 */
@Composable
private fun LinePointer(target: CommentTarget, node: DataNode, onOpen: () -> Unit) {
    val row = headRowOf(target)
    val words = stringResource(R.string.content_card_on, row.label)
    val style = MaterialTheme.typography.labelSmall
    val line = with(LocalDensity.current) { style.lineHeight.toDp() }
    Row(
        modifier = Modifier
            // The pointer stands across the card, a block in its column
            // (`CommentCard.jsx`: the button stretches in the card's flex column).
            .fillMaxWidth()
            .dataNode(node)
            .hitTarget(
                interactive = Modifier
                    .clip(RoundedCornerShape(Space.x2))
                    .clickable(role = Role.Button, onClick = onOpen),
                drawnHeight = maxOf(line, POINTER_GLYPH),
            ),
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            imageVector = if (row.comment) Icons.Filled.ChatBubble else Icons.Filled.DynamicFeed,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(POINTER_GLYPH),
        )
        Text(
            text = words,
            style = style,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/**
 * THE LINE SHAPE'S ROW (`CommentCard` without `replyGlyph`, `score` or
 * `onShare`): the opinion, then the thread's text `Reply`, spread across the
 * card. A removed comment keeps its Reply, as in its thread (CommentRemoved.md).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LineCommentRow(
    comment: CommentView,
    testTagPrefix: String,
    reply: LineReply,
    onReply: () -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
    node: DataNode,
) {
    FlowRow(
        modifier = Modifier.fillMaxWidth().dataNode(node),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalArrangement = Arrangement.spacedBy(Space.x1),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        CommentStanceTarget { stanceControl(comment.id, testTagPrefix, node / "stance") }
        if (reply != LineReply.None) {
            CograButton(
                text = stringResource(R.string.content_comment_reply),
                onClick = onReply,
                kind = ButtonKind.Text,
                size = ButtonSize.Compact,
                modifier = Modifier
                    .dataNode(node / "reply")
                    .alpha(if (reply == LineReply.Locked) StateTokens.DISABLED else 1f),
            )
        }
    }
}

/** OPINION · SCORE · THE COMMENT GLYPH · SHARE — the card's one row (FeedKinds.md:3). */
@Composable
private fun FeedCommentRow(
    comment: CommentView,
    testTagPrefix: String,
    onReply: () -> Unit,
    onShare: () -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
    /** The row's registered node (`saved.commentCard.actionRow`): its stance, reply and share wear its parts. */
    node: DataNode,
) {
    Row(
        modifier = Modifier.fillMaxWidth().dataNode(node),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CommentStanceTarget { stanceControl(comment.id, testTagPrefix, node / "stance") }
        ScoreSlot(
            targetId = comment.id,
            kind = TraceThingKind.COMMENT,
            pending = comment.landing.isPending,
            cover = commentCover(comment),
            node = node / "score",
            testTag = "${testTagPrefix}_score",
        )
        val handle = comment.author?.handle
        GlyphAffordance(
            icon = Icons.Filled.ChatBubble,
            description = handle?.let { stringResource(R.string.content_card_reply_to, "@$it") }
                ?: stringResource(R.string.content_comment_reply),
            testTag = (node / "reply").tag,
            onClick = onReply,
        )
        GlyphAffordance(
            icon = Icons.Filled.Share,
            description = stringResource(R.string.content_share_comment),
            testTag = (node / "share").tag,
            onClick = onShare,
        )
    }
}

/**
 * THE HEAD ROW — its own door, to what it names. A removed target keeps its
 * row: its tile keeps its space empty and the title's place reads the removal
 * line in the system's voice, over the author, who stays.
 */
@Composable
private fun HeadRow(target: CommentTarget, testTagPrefix: String, onOpen: () -> Unit) {
    val row = headRowOf(target)
    val door = stringResource(R.string.content_card_on, row.label)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .testTag("${testTagPrefix}_head")
            .clip(RoundedCornerShape(Space.x2))
            .clickable(onClick = onOpen)
            // ONE DOOR, ONE NAME: the row is heard as `On <what it names>`,
            // never as its title and sub-line read apart.
            .clearAndSetSemantics {
                contentDescription = door
                role = Role.Button
            },
        horizontalArrangement = Arrangement.spacedBy(Space.x3),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        NodeMark(
            comment = row.comment,
            coverUrl = row.coverUrl,
            removed = row.removed,
            testTag = "${testTagPrefix}_head_mark",
        )
        // A removed comment's title stays its author's handle; its mark is the
        // second line, already in the quiet ink.
        val quietTitle = row.removed && !row.comment
        Column(Modifier.weight(1f)) {
            Text(
                text = row.title,
                style = MaterialTheme.typography.labelLarge,
                fontWeight = if (quietTitle) TypeTokens.SystemVoiceWeight else null,
                color = quietIf(quietTitle),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.testTag("${testTagPrefix}_head_title"),
            )
            Text(
                text = row.sub,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** The system's voice where [quiet] — a removal's line, a deleted account's name — else the plain ink. */
@Composable
internal fun quietIf(quiet: Boolean): Color =
    if (quiet) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface

/**
 * A kind's mark (`ReferenceRow.jsx` `NodeMark`) where the head row draws it: a
 * post's cover, else the text post's `T`; a comment's glyph; a removed
 * target's empty tile.
 */
@Composable
internal fun NodeMark(comment: Boolean, coverUrl: String?, removed: Boolean, testTag: String) {
    Box(
        modifier = Modifier
            .size(MARK)
            .clip(RoundedCornerShape(Space.x2))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh)
            .testTag(testTag),
        contentAlignment = Alignment.Center,
    ) {
        when {
            removed -> Unit
            !comment && coverUrl != null -> AsyncImage(
                model = coverUrl,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.size(MARK),
            )
            !comment -> Text(
                text = "T",
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            else -> Icon(
                imageVector = Icons.Filled.ChatBubble,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}

/** The comment's own part — who, what, its topics — standing straight or hung on the connector. */
@Composable
private fun OwnPart(
    comment: CommentView,
    /** The card (`saved.commentCard`, keyed): its author chip, ⋮ and media wear its parts. */
    node: DataNode,
    testTagPrefix: String,
    revealed: Boolean,
    onReveal: () -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    onOpenPost: (String) -> Unit,
    onCite: () -> Unit,
    onLicense: () -> Unit,
    onCitedBy: () -> Unit,
    onOpinions: () -> Unit,
    menu: CommentCardMenu,
    /** The words fold at two lines under `More` — in the feed, never on a listed comment. */
    clamped: Boolean,
    authorHere: Boolean,
) {
    ContentCardHeader(
        author = comment.author,
        at = comment.createdAt,
        onOpenActor = onOpenActor,
        authorHere = authorHere,
        testTagPrefix = testTagPrefix,
        // A REMOVED COMMENT KEEPS ITS ⋮ ON A LISTED CARD (ProfileComments.md:9,
        // ProfileCommentsOwn.md:11): the rows themselves drop Edit and Remove.
        menu = commentMenuRows(
            comment = comment,
            own = menu.own,
            onCite = onCite,
            onLicense = onLicense,
            onCitedBy = onCitedBy,
            onOpinions = onOpinions,
            onEdit = menu.onEdit,
            onRemove = menu.onRemove,
            onReport = menu.onReport,
            placement = menu.placement,
        ),
        menuContentDescription = stringResource(R.string.content_menu_comment),
        // UNSTACKED OVER ITS HOST (CommentMenu.md:5): the host's registered sheet.
        menuSheetNode = menu.placement?.sheet,
        node = node,
    )
    // THE COMPACT VEIL TAKES THE WORDS (FeedCommentShapes.md); the head row
    // above stays readable.
    PostBody(
        content = comment.content,
        description = null,
        attachments = comment.attachments,
        attachmentsStatus = comment.attachmentsStatus,
        moderation = comment.moderation,
        removal = comment.removal,
        testTagPrefix = testTagPrefix,
        collapsed = clamped,
        wordsClampLines = FEED_COMMENT_CLAMP_LINES,
        surface = BodySurface.Comment,
        revealed = revealed,
        onReveal = onReveal,
        sensitiveSource = if (comment.sensitiveSelfMark) SensitiveSource.Author else SensitiveSource.Platform,
        sensitiveReason = comment.sensitiveReason,
        node = node,
    )
    CommentTopicsLine(comment, testTagPrefix, onOpenTopic, onOpenActor, onOpenPost)
}

/**
 * THE COUNT IS A DOOR on every card, a comment's too (TopicsLine.jsx:202-212;
 * graph.json FeedKinds 27): the one tags-and-references sheet every node kind
 * opens, over the host as the post card's is.
 */
@Composable
private fun CommentTopicsLine(
    comment: CommentView,
    testTagPrefix: String,
    onOpenTopic: (String) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenPost: (String) -> Unit,
) {
    var refsOpen by rememberSaveable(comment.id) { mutableStateOf(false) }
    CoversSurface(open = refsOpen, kind = CoverKind.Suspend)
    TopicsLine(
        topics = comment.topics,
        referenceCount = comment.citationCount,
        onOpenTopic = onOpenTopic,
        testTagPrefix = testTagPrefix,
        onOpenReferences = { refsOpen = true },
    )
    if (refsOpen) {
        // The card carries the count; the sheet reads the rows as it rises.
        RefsSheet(
            topics = comment.topics,
            node = comment.citingNode,
            referenceCount = comment.citationCount,
            held = comment.references,
            onDismiss = { refsOpen = false },
            onOpenTopic = onOpenTopic,
            onOpenActor = onOpenActor,
            onOpenPost = onOpenPost,
            testTagPrefix = testTagPrefix,
            // One sheet wherever a card raises it (FeedKinds.md:41, History.md:67, Saved.md:41, TagPage.md:37).
            registered = POST_DETAIL / "refsSheet",
        )
    }
}
