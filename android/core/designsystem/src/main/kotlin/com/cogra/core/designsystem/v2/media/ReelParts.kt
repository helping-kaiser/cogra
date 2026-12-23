package com.cogra.core.designsystem.v2.media

import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.hitTarget
import com.cogra.core.designsystem.v2.token.StreamOverlay
import androidx.compose.ui.graphics.shadow.Shadow as DropShadow

/**
 * THE STREAM'S PLATE (`design/components/media/ReelRail.jsx:55-88`, jakob
 * 2026-10-12): a line the stream owes the reader — here the last clip's — has
 * no row to stand on over a clip, so it stands on a pill of the wash's own
 * black at 60 %, the one surface a word can be read on over any frame. It is a
 * line, not a snackbar: it stands until it is answered and never fades on a
 * timer (`Reel.md:217`). The words keep their own ink; the plate only gives
 * them ground. [action] is the line's own answer standing after its words on
 * the same plate, 8 apart (`gap: var(--space-2)`, `:72`) — the load that did
 * not come and its `Retry` (`Reel.jsx:186-193`).
 */
@Composable
fun ReelPlate(
    text: String,
    modifier: Modifier = Modifier,
    node: DataNode? = null,
    action: (@Composable () -> Unit)? = null,
) {
    if (action != null) {
        Row(
            modifier = modifier
                .dataNode(node)
                .clip(CircleShape)
                .background(StreamOverlay.Plate)
                .padding(horizontal = PLATE_X, vertical = PLATE_Y),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(PLATE_GAP),
        ) {
            Text(
                text = text,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
            action()
        }
        return
    }
    Text(
        text = text,
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        maxLines = 1,
        modifier = modifier
            // Named on the whole pill, its padding included.
            .dataNode(node)
            .clip(CircleShape)
            .background(StreamOverlay.Plate)
            .padding(horizontal = PLATE_X, vertical = PLATE_Y),
    )
}

/**
 * THE STREAM'S CAPTION (`design/components/media/ReelCaption.jsx`): the post's
 * words along the bottom of the clip in the card's own budget, white under a
 * text shadow and no plate (`:10-12`); the line the stream owes stands at its
 * head ([notice]).
 *
 * FOLDED (Reel.md:67-69): the handle on one line, the title on one line cut
 * with "…", the description clamped to two lines, and `More` standing where
 * the title OR the description is cut — nowhere where both stand whole.
 *
 * UNFOLDED (Reel.md:71-79; jakob 2026-12-16, points 5b and 13): the title
 * wraps onto as many lines as it needs and the description stands in full
 * below it, both in ONE column that scrolls once the caption reaches
 * [maxHeight] (half the stage); the handle and a kept pick's line stay above
 * it, `Less` and the tags line below it. A drag inside that column never pages
 * the stream, at the text's end included: the column takes every leftover of
 * its own scroll and fling (Compose's nested scroll,
 * developer.android.com/develop/ui/compose/touch-input/pointer-input/scroll#nested-scrolling),
 * so the pager above it hears nothing; a swipe on the stage outside the
 * caption still pages. [foldKey] changing folds it back — a swipe to another
 * clip (Reel.md:79).
 *
 * Placing it is the caller's (left 16, right 76, the bar plus 66).
 */
@Composable
fun ReelCaption(
    handle: String?,
    title: String?,
    description: String?,
    moreLabel: String,
    modifier: Modifier = Modifier,
    notice: (@Composable () -> Unit)? = null,
    descriptionVeil: @Composable (content: @Composable () -> Unit) -> Unit = { it() },
    node: DataNode? = null,
    /**
     * `reel.caption.pending`, on its own line directly above the title
     * (`Reel.md:83-89`): what a pick kept on the post waits on.
     */
    pending: (@Composable () -> Unit)? = null,
    /**
     * `reel.caption.tagsLine`, closing the caption under its words and `More`
     * (`Reel.md:91`): the post card's own tags-and-references line.
     */
    tagsLine: (@Composable () -> Unit)? = null,
    /** `Less`, the unfolded caption's control (`Reel.md:71`). */
    lessLabel: String = moreLabel,
    /** Half the stage (`Reel.md:73`); unspecified leaves the caption unbounded. */
    maxHeight: Dp = Dp.Unspecified,
    /** A change folds the caption back (`Reel.md:79`): the clip on the stage. */
    foldKey: Any? = null,
) {
    var unfolded by remember(foldKey, title, description) { mutableStateOf(false) }
    var titleCut by remember(title) { mutableStateOf(false) }
    var descriptionCut by remember(description) { mutableStateOf(false) }
    val bounded = if (unfolded && maxHeight != Dp.Unspecified) Modifier.heightIn(max = maxHeight) else Modifier
    Column(
        modifier = modifier.then(bounded).dataNode(node),
        verticalArrangement = Arrangement.spacedBy(CAPTION_GAP),
    ) {
        notice?.invoke()
        if (handle != null) {
            Text(
                text = "@$handle",
                style = MaterialTheme.typography.labelLarge.onStream(),
                color = StreamOverlay.Ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                // A line of the caption's column, its width the column's (`:72`).
                modifier = Modifier.fillMaxWidth().dataNode(node?.div("handle")),
            )
        }
        pending?.invoke()
        CaptionWords(
            title = title,
            description = description,
            unfolded = unfolded,
            descriptionVeil = descriptionVeil,
            node = node,
            onTitleCut = { titleCut = it },
            onDescriptionCut = { descriptionCut = it },
        )
        if (unfolded || titleCut || descriptionCut) {
            CaptionToggle(
                label = if (unfolded) lessLabel else moreLabel,
                node = node?.div("more"),
                onToggle = { unfolded = !unfolded },
            )
        }
        tagsLine?.invoke()
    }
}

/**
 * The title and the description: one column, which scrolls when unfolded past
 * the caption's bound and takes every leftover of its own drag ([TakeLeftover]).
 */
@Composable
private fun ColumnScope.CaptionWords(
    title: String?,
    description: String?,
    unfolded: Boolean,
    descriptionVeil: @Composable (content: @Composable () -> Unit) -> Unit,
    node: DataNode?,
    onTitleCut: (Boolean) -> Unit,
    onDescriptionCut: (Boolean) -> Unit,
) {
    val scroll = rememberScrollState()
    val words = if (unfolded) {
        Modifier
            .weight(1f, fill = false)
            .nestedScroll(TakeLeftover)
            .verticalScroll(scroll)
    } else {
        Modifier
    }
    Column(modifier = words, verticalArrangement = Arrangement.spacedBy(CAPTION_GAP)) {
        if (!title.isNullOrBlank()) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall.onStream(),
                color = StreamOverlay.Ink,
                maxLines = if (unfolded) Int.MAX_VALUE else 1,
                overflow = TextOverflow.Ellipsis,
                onTextLayout = { layout -> if (!unfolded) onTitleCut(layout.hasVisualOverflow) },
                modifier = Modifier.fillMaxWidth().dataNode(node?.div("title")),
            )
        }
        if (!description.isNullOrBlank()) {
            descriptionVeil {
                Text(
                    text = description,
                    style = MaterialTheme.typography.bodySmall.onStream(),
                    color = StreamOverlay.Ink,
                    maxLines = if (unfolded) Int.MAX_VALUE else DESCRIPTION_CLAMP_LINES,
                    overflow = TextOverflow.Ellipsis,
                    onTextLayout = { layout -> if (!unfolded) onDescriptionCut(layout.hasVisualOverflow) },
                    modifier = Modifier.fillMaxWidth().dataNode(node?.div("description")),
                )
            }
        }
    }
}

/** `More` / `Less`, 20dp of ink answering at 48dp around it without growing the caption (`:26-28`). */
@Composable
private fun CaptionToggle(label: String, node: DataNode?, onToggle: () -> Unit) {
    // Named on the drawn box, which its reach does not grow.
    Box(Modifier.dataNode(node)) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium.onStream(),
            color = StreamOverlay.Ink,
            modifier = Modifier
                .hitTarget(
                    interactive = Modifier.clickable(role = Role.Button, onClick = onToggle),
                    drawnHeight = MORE_HEIGHT,
                )
                .padding(vertical = MORE_PAD),
        )
    }
}

/**
 * THE CAPTION'S DRAG STAYS IN THE CAPTION (Reel.md:75): whatever its own scroll
 * or fling leaves over — at the text's end, or with nothing to scroll — is
 * taken here, so the stream's pager never pages from it.
 */
private object TakeLeftover : NestedScrollConnection {
    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset = available

    override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity = available
}

/**
 * `reel.caption.pending` (`Reel.md:71`, `:73`): one line of label-small in the
 * caption's white under its shadow, standing directly above the title.
 */
@Composable
fun ReelCaptionPending(text: String, node: DataNode?, modifier: Modifier = Modifier) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelSmall.onStream(),
        color = StreamOverlay.Ink,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier.fillMaxWidth().dataNode(node),
    )
}

/**
 * THE STREAM'S RAIL (`design/components/media/ReelRail.jsx:149-218`): the
 * card's acts on their side over the clip, in the ruled order top to bottom —
 * author, opinion, comments, share, score, ⋮ (`Reel.md:95`). It reads over any
 * frame: white, 16dp apart, the column growing upward from the placer's
 * bottom. The caller hands only the items it draws.
 */
@Composable
fun ReelRail(modifier: Modifier = Modifier, node: DataNode? = null, items: @Composable () -> Unit) {
    Column(
        modifier = modifier.width(RAIL_WIDTH).dataNode(node),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(RAIL_GAP),
    ) {
        items()
    }
}

/**
 * The rail's author (`ReelRail.jsx:184-193`): the 44dp avatar, the door to the
 * author's profile, named by their display name. It wears the rail's shadow,
 * which the master lays on the whole column (`:181`, seam 525). The disc keeps
 * its drawn 44 and answers through an unseen 48 target centred on it
 * (`Reel.md:297`, jakob 2026-12-21, point 41).
 */
@Composable
fun ReelRailAuthor(
    name: String,
    avatarUrl: Any?,
    onOpenProfile: () -> Unit,
    modifier: Modifier = Modifier,
    node: DataNode? = null,
) {
    val presses = remember { MutableInteractionSource() }
    CograAvatar(
        name = name,
        size = RAIL_AVATAR,
        url = avatarUrl,
        modifier = modifier
            .hitTarget(
                interactive = Modifier
                    // Its own ripple is drawn on the disc below, never on the target.
                    .clickable(presses, indication = null, role = Role.Button, onClick = onOpenProfile)
                    .semantics(mergeDescendants = true) { contentDescription = name }
                    .dataNode(node),
                drawnWidth = RAIL_AVATAR,
                drawnHeight = RAIL_AVATAR,
            )
            // Before the clip, which would cut the shadow off. The avatar's own
            // circle is its silhouette, so the shape-shadow reads as the
            // master's `filter: drop-shadow` does
            // (developer.android.com/develop/ui/compose/graphics/draw/shadows).
            .dropShadow(shape = CircleShape, shadow = RAIL_SHADOW)
            .clip(CircleShape)
            .indication(presses, LocalIndication.current),
    )
}

/**
 * One glyph control of the rail (`ReelRail.jsx` `ReelRailItem`): the 28dp
 * white glyph under the rail's shadow, its [count] beneath it in label-small,
 * 56 wide, named by [label] — the count is heard in the name, never twice.
 * Without a count (share, the ⋮) it draws 40 high and answers through an unseen
 * 48 target centred on it (`Reel.md:297`, jakob 2026-12-21, point 41); the
 * rail's 16 gap keeps the targets apart. With one it already draws over 48.
 */
@Composable
fun ReelRailItem(
    label: String,
    glyph: ImageVector,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    count: String? = null,
    node: DataNode? = null,
) {
    val presses = remember { MutableInteractionSource() }
    Column(
        modifier = modifier
            .hitTarget(
                interactive = Modifier
                    .clickable(presses, indication = null, role = Role.Button, onClick = onClick)
                    .semantics(mergeDescendants = true) { contentDescription = label }
                    .dataNode(node),
                drawnHeight = RAIL_BARE_ITEM.takeIf { count == null },
            )
            .width(RAIL_WIDTH)
            .clip(CircleShape)
            .indication(presses, LocalIndication.current)
            .padding(vertical = RAIL_ITEM_PAD),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(RAIL_ITEM_GAP),
    ) {
        Icon(
            imageVector = glyph,
            contentDescription = null,
            tint = StreamOverlay.Ink,
            // The glyph wears no shadow, as the score's graph glyph does not: a
            // shape shadow would draw a disc, not the glyph's outline.
            modifier = Modifier.size(RAIL_GLYPH),
        )
        if (count != null) {
            Text(
                text = count,
                style = MaterialTheme.typography.labelSmall.onStream(),
                color = StreamOverlay.Ink,
                maxLines = 1,
                modifier = Modifier.clearAndSetSemantics {},
            )
        }
    }
}

/** The caption's shadow (`ReelCaption.jsx:65`, `0 1px 4px rgba(0,0,0,0.6)`). */
private fun TextStyle.onStream(): TextStyle =
    copy(shadow = Shadow(color = StreamOverlay.CaptionShadow, offset = Offset(0f, 1f), blurRadius = 4f))

/** `ReelCaption.jsx:36`. */
private const val DESCRIPTION_CLAMP_LINES = 2

/** `gap: 4` (`ReelCaption.jsx:63`). */
private val CAPTION_GAP = 4.dp

/** `More`'s `padding: "2px 0"` around its 16dp line: 20dp of ink (`ReelCaption.jsx:121`). */
private val MORE_PAD = 2.dp
private val MORE_HEIGHT = 20.dp

/** `ReelRailItem`: a 28px glyph, `padding: "6px 0"`, `gap: 2` (`ReelRail.jsx:113-131`). */
private val RAIL_GLYPH = 28.dp
private val RAIL_ITEM_PAD = 6.dp
private val RAIL_ITEM_GAP = 2.dp

/** An item with no count under its glyph: the glyph and its padding, 40. */
private val RAIL_BARE_ITEM = RAIL_GLYPH + RAIL_ITEM_PAD * 2

/** The rail's column: each item is 56 wide (`ReelRail.jsx:129`). */
private val RAIL_WIDTH = 56.dp

/** `gap: 16` (`ReelRail.jsx:179`). */
private val RAIL_GAP = 16.dp

/** `size={44}` (`ReelRail.jsx:192`). */
private val RAIL_AVATAR = 44.dp

/** `gap: "var(--space-2)"` between a plate's words and its answer (`ReelRail.jsx:72`). */
private val PLATE_GAP = 8.dp

/** `RAIL_SHADOW`, `drop-shadow(0 1px 6px rgba(0,0,0,0.75))` (`ReelRail.jsx:53`). */
internal val RAIL_SHADOW = DropShadow(
    radius = 6.dp,
    offset = DpOffset(0.dp, 1.dp),
    color = StreamOverlay.Ground,
    alpha = 0.75f,
)

/** `padding: "4px 10px"` (`ReelRail.jsx:73`). */
private val PLATE_X = 10.dp
private val PLATE_Y = 4.dp
