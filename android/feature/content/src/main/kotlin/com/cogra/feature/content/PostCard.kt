package com.cogra.feature.content

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.LocalCardSettling
import com.cogra.core.designsystem.PendingMarker
import com.cogra.core.designsystem.ProvideRowLineSlot
import com.cogra.core.designsystem.RowLine
import com.cogra.core.designsystem.RowLineSlotLines
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.rememberRowLineSlot
import com.cogra.core.designsystem.v2.media.CoverKind
import com.cogra.core.designsystem.v2.media.CoversSurface
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.LicenseChoice
import com.cogra.domain.PostView
import com.cogra.domain.removal.RemovalKind
import com.cogra.domain.removal.marked
import com.cogra.domain.score.TraceThingKind
import com.cogra.feature.content.R
import com.cogra.feature.saved.LocalSavedHost
import com.cogra.feature.saved.asHiddenPerson

/**
 * The summary card's heading.
 *
 * It stays outside the veil (D12): a reader has to be able to tell what
 * they are choosing not to look at. And it clamps to ONE line — the
 * collapse order gives the title away before media or the affordance
 * row ever shrink.
 */
@Composable
private fun SummaryTitle(post: PostView, node: DataNode) {
    post.title.value?.takeIf { it.isNotEmpty() }?.let { title ->
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.dataNode(node),
        )
    }
}

/**
 * Where a post card stands: the card's registered node, the sheets its ⋮
 * raises, the scope its fallback tags read under (`<tag>_post_<id>`,
 * `<tag>_<id>`), and which menu rows the host's board registers. The feed's
 * is [FEED_PLACEMENT]; Saved places the same card (Saved.md: "the same card
 * the feed draws, fully live").
 */
internal data class CardPlacement(
    val card: DataNode,
    val menuSheet: DataNode?,
    val licenseSheet: DataNode?,
    val tag: String,
    val menuRows: Set<PostMenuRow>,
    /** The own menu's think-twice dialog, where the surface's board registers one (`feed.dialog`). */
    val dialog: DataNode? = null,
    /** The card stands on its author's own page, a profile's posts view: the chip is inert (ProfilePosts.md:25). */
    val authorHere: Boolean = false,
    /** A row flag stands attached above the card — the tag page's claim — so its top-left corner squares. */
    val attach: Boolean = false,
)

/**
 * The rows a host's post menus register under its sheet: the reader's and the
 * author's own — `feed.menuSheet.*` (FeedPostMenu, FeedPostMenuOwn), and the
 * same set under `history.`, `saved.` and `profile.menuSheet` (HistoryPostMenu,
 * SavedPostMenu, ProfilePostsMenu and their own boards).
 */
internal val POST_MENU_ROWS = setOf(
    PostMenuRow.Save,
    PostMenuRow.Cite,
    PostMenuRow.Hide,
    PostMenuRow.CitedBy,
    PostMenuRow.Opinions,
    PostMenuRow.License,
    PostMenuRow.Report,
    PostMenuRow.Edit,
    PostMenuRow.MarkSensitive,
    PostMenuRow.Remove,
)

@Composable
internal fun PostCard(
    post: PostView,
    onClick: () -> Unit,
    /** The count's own destination: the comments sheet, over the feed. */
    onOpenComments: () -> Unit,
    /** A post cited from the tags-and-references sheet. */
    onOpenPost: (String) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    /** The platform's own share sheet, for this post. */
    onShare: (String) -> Unit,
    /** The viewer's account id; picks the own-post rows over the reader's. */
    viewerId: String?,
    /** The ⋮'s Edit and Mark-as-sensitive rows, both doors into the edit flow. */
    onEdit: (String) -> Unit,
    /** The ⋮'s Cite row — the composer, with this post staged. */
    onCite: (String) -> Unit,
    /** The ⋮'s Report row — the feed's confirm, or the guest gate. */
    onReport: () -> Unit,
    revealed: Boolean,
    onReveal: () -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
    placement: CardPlacement = FEED_PLACEMENT,
    /** A stream clip's media tap ([mediaDoor]); null opens the post. */
    onOpenStream: ((postId: String) -> Unit)? = null,
) {
    // The instance the board keys by author handle is keyed here by the
    // post's id — the same key the web's card carries, so the harness pairs
    // both platforms' cards with one live post.
    // THE CARD AS THIS DEVICE KNOWS IT NOW: a removal taken since the post was
    // read — on this card or anywhere — stands as its mark in place (RM-G9),
    // remembered pages included.
    val shown = post.marked(rememberRemovedMarks())
    val card = placement.card
    val tag = "${placement.tag}_post_${post.id}"
    Card(
        shape = cardShape(placement.attach),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = wordsDoor(shown, onOpenStream, onClick))
            .dataNode(card.keyed(shown.id)),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            // THE CARD'S ONE RHYTHM (`Card.jsx` `--card-gap`): 12dp between
            // its children, and the 4dp seam only inside a words post's text
            // block (`TitledBody`).
            verticalArrangement = Arrangement.spacedBy(Space.x3),
        ) {
            CardMenuHeader(
                post = shown,
                viewerId = viewerId,
                onOpenActor = onOpenActor,
                onOpenPost = onOpenPost,
                onEdit = onEdit,
                onCite = onCite,
                onReport = onReport,
                onShare = onShare,
                node = card,
                placement = placement,
            )
            TitledBody(shown, title = { SummaryTitle(shown, card / "title") }) {
                PostBody(
                    content = shown.content,
                    description = shown.description,
                    attachments = shown.attachments,
                    attachmentsStatus = shown.attachmentsStatus,
                    moderation = shown.moderation,
                    removal = shown.removal,
                    testTagPrefix = tag,
                    node = card,
                    collapsed = true,
                    bleed = Space.x4,
                    // The whole gallery is one target opening the post: a
                    // reader scrolling the feed is choosing between posts,
                    // not looking at one picture. Which page they were on is
                    // the DETAIL's question — "the card's tap opens the post,
                    // the post's tap opens the frame"
                    // (`ViewerPicture.jsx:2-3`) — so it is dropped here.
                    onOpenMedia = mediaDoor(shown, onOpenStream, onClick).open,
                    openMediaLabel = mediaDoor(shown, onOpenStream, onClick).label,
                    revealed = revealed,
                    onReveal = onReveal,
                )
            }
            CardTopicsLine(
                post = shown,
                onOpenTopic = onOpenTopic,
                onOpenActor = onOpenActor,
                onOpenPost = onOpenPost,
                node = card / "tagsLine",
                testTagPrefix = tag,
            )
            // `Still settling` stands after the tags line, directly above the
            // row, and never in the row's line slot (`PostCard.jsx`).
            if (shown.landing.isPending) PendingMarker(testTag = "${placement.tag}_post_pending_${shown.id}")
            CardRow(shown, card, tag, onOpenComments, onShare, stanceControl)
        }
    }
}

/** Where a card's media tap goes, and the door's own name where it is not the card's. */
private class MediaDoor(val open: (page: Int) -> Unit, val label: String?)

/**
 * THE CARD'S MEDIA DOOR: the card's own tap opens the post — except a stream
 * clip's (`Reel.md:3`, [isStreamClip]) where the list has a stream to open,
 * whose tap opens the stream on it, its door named `Open the stream`
 * (FeedShapes.md:15). A wide clip still opens its post; so does every list
 * that hands no [onOpenStream].
 */
@Composable
private fun mediaDoor(post: PostView, onOpenStream: ((String) -> Unit)?, onClick: () -> Unit): MediaDoor {
    val stream = onOpenStream?.takeIf { post.isStreamClip() }
        ?: return MediaDoor(open = { onClick() }, label = null)
    return MediaDoor(open = { stream(post.id) }, label = stringResource(R.string.content_reel_open_stream))
}

/**
 * Stance, score, comment, share — the master's row (see `PostAffordanceRow`)
 * — and the row line under the face. THE COUNT RAISES THE THREAD
 * (graph.json: every `comment count` edge advances to `ReplyEntry`), which
 * is the master's own destination — the card's tap, its fallback, opens the
 * post instead.
 */
@Composable
private fun CardRow(
    post: PostView,
    card: DataNode,
    tag: String,
    onOpenComments: () -> Unit,
    onShare: (String) -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
) {
    // ONE ROW-LINE SLOT UNDER THE ROW (RowSigning.md:25, :37; PadPending.md:5):
    // the row and its slot are one child of the card, so the slot stands its
    // own 4dp under the row rather than the card's 12dp seam.
    val slot = rememberRowLineSlot()
    Column {
        ProvideRowLineSlot(slot) {
            PostAffordanceRow(
                commentCount = rememberThreadCount(post.id, post.commentCount),
                onOpenComments = onOpenComments,
                onShare = { onShare(post.id) },
                testTagPrefix = tag,
                node = card / "actionRow",
                score = {
                    ScoreSlot(
                        targetId = post.id,
                        kind = TraceThingKind.POST,
                        pending = post.landing.isPending,
                        cover = postCover(post),
                        node = card / "actionRow" / "score",
                        testTag = "${tag}_score",
                    )
                },
            ) {
                // One `Still settling` per card (PadPendingReview.md:23): the card's own.
                CompositionLocalProvider(LocalCardSettling provides post.landing.isPending) {
                    stanceControl(post.id, tag, card / "actionRow" / "stance")
                }
            }
        }
        // The card's own line: a save or unsave of this post that did not go
        // through, or its removal closed on (FeedRemoveConfirm.md:23-31).
        val removal = rememberRemovalLine(post.id)
        val own = LocalSavedHost.current?.comfortLine(post.id) ?: removal
        RowLineSlotLines(slot, hostLine = own?.let { { RowLine(it, "${tag}_row_line") } })
    }
}

/**
 * THE CARD'S HEADER AND THE ⋮ IT CARRIES, with the sheets its rows raise.
 *
 * The menu OWNS ITS OWN STATE here rather than the screen's, the way
 * `CardTopicsLine` owns the refs sheet beside it: a feed is a list of cards,
 * and the terms a reader asked for belong to the card they asked from — a
 * screen-level sheet would show one card's license over another's. Only one
 * card's sheet is ever composed, so every card's wears the one registered
 * `feed.menuSheet` (FeedPostMenu.md) without two ever standing at once.
 */
@Composable
private fun CardMenuHeader(
    post: PostView,
    viewerId: String?,
    onOpenActor: (String) -> Unit,
    /** A Cited by row's door: the post a citing artifact opens (CitedBy.md:15). */
    onOpenPost: (String) -> Unit,
    onEdit: (String) -> Unit,
    onCite: (String) -> Unit,
    onReport: () -> Unit,
    onShare: (String) -> Unit,
    node: DataNode,
    placement: CardPlacement,
) {
    var licenseShown by remember { mutableStateOf<LicenseChoice?>(null) }
    var removeOpen by remember { mutableStateOf(false) }
    var reading by remember { mutableStateOf<Reading?>(null) }
    CoversSurface(open = licenseShown != null, kind = CoverKind.Suspend)
    CoversSurface(open = removeOpen, kind = CoverKind.Suspend)
    val menuSheet = placement.menuSheet
    val tag = "${placement.tag}_${post.id}"
    // A REMOVED POST KEEPS ITS ⋮ ON EVERY HOST (FeedRemoved.md:9,
    // FeedRemovedMenu.md:5, FeedRemovedMenuOwn.md:5): the reader's menu
    // whole, the author's less Edit, Mark as sensitive and Remove.
    val own = viewerId != null && post.author?.id == viewerId
    // THE NARROW PHONE'S MENU HOLDS THE SHARE IT TOOK (design/readme.md,
    // jakob 2026-09-17, sharpened 2026-09-22 — PR #794): only the reader's
    // menu gains it, and only where the row itself sheds it (`isNarrowShareWidth`).
    val narrow = isNarrowShareWidth()
    val shareRow: (() -> Unit)? = if (!own && narrow) {
        { onShare(post.id) }
    } else {
        null
    }
    ContentCardHeader(
        author = post.author,
        at = post.createdAt,
        onOpenActor = onOpenActor,
        authorHere = placement.authorHere,
        testTagPrefix = tag,
        menu = postMenuRows(
            own = own,
            handle = post.author?.handle,
            license = post.license,
            onEdit = { onEdit(post.id) },
            onCite = { onCite(post.id) },
            onRemove = { removeOpen = true },
            onLicense = { licenseShown = post.license },
            onCitedBy = { reading = Reading.CitedBy },
            onOpinions = { reading = Reading.Opinions },
            onShare = shareRow,
            // The rows sit under the trigger's own tag, which
            // `ContentCardHeader` derives the same way.
            testTagPrefix = "${tag}_menu",
            onReport = onReport,
            rowNode = { row -> menuSheet?.div(row.nodeName)?.takeIf { row in placement.menuRows } },
            saveRow = LocalSavedHost.current?.menuRow(
                post.id,
                post.viewerBookmarkedAt,
                "${tag}_menu_save",
            ),
            hideRow = post.author?.let {
                LocalSavedHost.current?.hideRow(it.asHiddenPerson(), post.id, "${tag}_menu_hide")
            },
            removed = post.removed,
        ),
        menuContentDescription = stringResource(R.string.content_menu_post),
        menuSheetNode = menuSheet,
        node = node,
    )
    licenseShown?.let { license ->
        LicenseSheet(license = license, onDismiss = { licenseShown = null }, node = placement.licenseSheet)
    }
    if (removeOpen) CardRemoveConfirm(post, placement, tag, onClose = { removeOpen = false })
    // A READING, over the host, the list still open beneath it (CitedBy.md:5).
    ReadingSheet(reading, post.id, postReadings(onOpenPost, onOpenActor, tag)) { reading = null }
}

/**
 * THE OWN MENU OFF THE DETAIL (RM-G9; FeedRemoveConfirm on the feed): the same
 * confirm as the detail's, over the surface the menu was opened from. Taken,
 * the card stands as its mark in place — NEVER the post leaves without a mark
 * (RemoveConfirm.md:11) — its ⋮ kept, less Edit, Mark as sensitive and Remove.
 */
@Composable
private fun CardRemoveConfirm(post: PostView, placement: CardPlacement, tag: String, onClose: () -> Unit) {
    RemoveConfirm(
        kind = RemovalKind.Post,
        nodeId = post.id,
        record = post.genesisRecordId,
        onClose = onClose,
        testTag = "${tag}_remove_confirm",
        node = placement.dialog,
    )
}

/**
 * The card's one line for tags and citations, and the sheet its counts open.
 *
 * THE COUNTS ARE THE WAY IN on a summary card (graph.json: every `reference
 * count` edge advances to `RefsSheet`), and the chips still reach the topic
 * screen beside them — the master's own split against a detail surface, where
 * the whole line is the opener instead.
 */
@Composable
private fun CardTopicsLine(
    post: PostView,
    onOpenTopic: (String) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenPost: (String) -> Unit,
    node: DataNode,
    testTagPrefix: String,
) {
    var refsOpen by rememberSaveable { mutableStateOf(false) }
    // A sheet over the feed like any other (Feed.md:31).
    CoversSurface(open = refsOpen, kind = CoverKind.Suspend)
    TopicsLine(
        topics = post.topics,
        referenceCount = post.citationCount,
        onOpenTopic = onOpenTopic,
        testTagPrefix = testTagPrefix,
        onOpenReferences = { refsOpen = true },
        node = node,
    )
    if (refsOpen) {
        // The card carries the count; the sheet reads the rows as it rises.
        RefsSheet(
            topics = post.topics,
            node = post.citingNode,
            referenceCount = post.citationCount,
            held = post.references,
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
