// The tags-and-references sheet (`design/designs/canonical/screens/RefsSheet.jsx`,
// design/readme.md §13): what the card's counts open. Every signed act on the
// node gets a full row — leading mark, name, and the pair the author signed on
// it — one row shape across every node kind.
//
// THIS SHEET IS THE REVEAL, AND THE ONLY ONE (jakob's ruling, the tag round). A
// chip's tap goes to the tag's page on every surface, so there is no expanding
// chip and no second gesture that shows a value: what a node's tags are worth
// is read here, in the list that already exists to hold them.
//
// THE TWO SECTIONS COUNT IN DIFFERENT UNITS, AND THE ROWS SAY SO. A tag's
// confidence is census-bounded to [0, 1] (hashtag.md §4), so it wears no sign —
// `+0.40 / 0.90`. A citation's second axis is support over [-1, +1], so it
// keeps one — `+0.10 / +0.10`. The faces come from two disjoint tables for the
// same reason: the readout must never lie about which family it is reading.
//
// AND THIS SHEET IS WHERE "STILL SETTLING" SHOWS (jakob's ruling, 2026-09-10).
// The chip on the card says nothing about an act still finding its place in the
// order — a tag's word is the tag's word either way — so the honesty lands
// here, on the row that already carries the act's own numbers, and it rides the
// PAIR rather than the name: what has not landed is the ACT, not the node it
// points at.
//
// THE COUNT IS THE LIST'S LENGTH (jakob's ruling, 2026-09-10): a citation whose
// far end this instance cannot type still gets a row, named by its L1
// identifier. A count that quietly dropped a kind would tell a reader the sheet
// holds less than it does, and this sheet is the only place the number can be
// checked.
//
// A CARD CARRIES THE COUNT, AND THE SHEET READS THE ROWS AS IT OPENS
// (api-spec.md "Query budgets"; jakob 2026-11-23). The list is a fold priced at
// fifty rows a card, so a card's read selects `referenceCount` and the rows it
// counts are read by id the moment this sheet rises — afresh on every rise, the
// sheet being composed only while it stands. The detail's own post hands the
// list its read carried, and a count of zero is an empty list already. The
// rows' wait is the house ladder (readme §4, *Loading*; seam 434): nothing
// under 200ms, then `Loading…` where the rows will stand; a read with no answer
// says the house transport line over `Retry` in their place (seam 452). The
// tags are on the card already and never wait. The web's twin is
// `web/src/lib/references/use-references-on-open.ts`.

package com.cogra.feature.content

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.ErrorLine
import com.cogra.core.designsystem.StancePoint
import com.cogra.core.designsystem.TagPoint
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.LoadingState
import com.cogra.core.designsystem.v2.atom.MarkKind
import com.cogra.core.designsystem.v2.atom.NodeMark
import com.cogra.core.designsystem.v2.atom.ReferenceRow
import com.cogra.core.designsystem.v2.atom.RowEdge
import com.cogra.core.designsystem.v2.atom.SectionLabel
import com.cogra.core.designsystem.v2.atom.SheetTitle
import com.cogra.core.designsystem.v2.atom.sheetContainerColor
import com.cogra.core.designsystem.v2.token.Layout
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.CommentView
import com.cogra.domain.Outcome
import com.cogra.domain.PostView
import com.cogra.domain.ReferenceClaimView
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.RemovalAgent
import com.cogra.domain.TopicClaimView
import com.cogra.domain.repo.ReferenceRepository
import com.cogra.domain.saved.REMOVED_BY_THE_PLATFORM
import com.cogra.feature.content.R
import com.cogra.feature.content.edit.rememberSlowAnswer
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject

/** The leading mark's tile, at the small rung (`ReferenceRow.jsx`). */
private val MARK_SIZE = 32.dp

/** The node whose citations a sheet lists: a post or a comment, by its L2 id. */
internal data class CitingNode(val kind: ReferenceContentKind, val id: String)

/** The node a post's sheet lists. */
internal val PostView.citingNode: CitingNode get() = CitingNode(ReferenceContentKind.POST, id)

/** The node a comment's sheet lists. */
internal val CommentView.citingNode: CitingNode get() = CitingNode(ReferenceContentKind.COMMENT, id)

/**
 * The read behind the sheet's rows. Provided by [ReferenceReadsViewModel] in
 * the app; a test provides its own, and a read it does not script fails
 * rather than answering for it.
 */
@Stable
class ReferenceReads(
    val referencesOf: suspend (kind: ReferenceContentKind, id: String) -> Outcome<List<ReferenceClaimView>?> =
        { _, _ -> Outcome.Failed(UnsupportedOperationException("read not provided")) },
)

/** The surface's reads; null falls back to the destination's [ReferenceReadsViewModel]. */
val LocalReferenceReads = compositionLocalOf<ReferenceReads?> { null }

/** The process's reference reads, for a sheet a card's counts raise. */
@HiltViewModel
class ReferenceReadsViewModel @Inject constructor(references: ReferenceRepository) : ViewModel() {
    val reads = ReferenceReads(referencesOf = references::referencesOf)
}

@Composable
private fun referenceReads(): ReferenceReads =
    LocalReferenceReads.current ?: hiltViewModel<ReferenceReadsViewModel>().reads

/**
 * What the sheet has of its rows: null while their read is out, [failed] when
 * it got no answer. [count] is the card's reference count, the rows' place
 * while they are out.
 */
internal data class CitationsOnOpen(
    val references: List<ReferenceClaimView>?,
    val failed: Boolean,
    val retry: () -> Unit,
    val count: Int = references?.size ?: 0,
)

/** One answer of the rows' read: still out, the rows, or no answer. */
private sealed interface RowsRead {
    data object Out : RowsRead

    data class Rows(val rows: List<ReferenceClaimView>) : RowsRead

    data object Failed : RowsRead
}

/**
 * The sheet's rows, read by id as it opens unless [held] carries them. Every
 * composition of the sheet — every rise — reads afresh; a retry reads again.
 */
@Composable
internal fun citationsOnOpen(node: CitingNode, count: Int, held: List<ReferenceClaimView>?): CitationsOnOpen {
    if (held != null) return CitationsOnOpen(held, failed = false, retry = {})
    if (count == 0) return CitationsOnOpen(emptyList(), failed = false, retry = {})
    val reads = referenceReads()
    var attempt by remember { mutableIntStateOf(0) }
    val read by produceState<RowsRead>(RowsRead.Out, node, attempt) {
        value = RowsRead.Out
        // A node gone since the card was drawn has nothing left to list.
        value = when (val outcome = reads.referencesOf(node.kind, node.id)) {
            is Outcome.Success -> RowsRead.Rows(outcome.value.orEmpty())
            is Outcome.Refused, is Outcome.Failed -> RowsRead.Failed
        }
    }
    val retry = { attempt += 1 }
    return when (val answer = read) {
        RowsRead.Out -> CitationsOnOpen(null, failed = false, retry = retry, count = count)
        is RowsRead.Rows -> CitationsOnOpen(answer.rows, failed = false, retry = retry)
        RowsRead.Failed -> CitationsOnOpen(null, failed = true, retry = retry, count = count)
    }
}

/**
 * The sheet for [node]: its [topics] from the card, its citations [held] where
 * the opener's read carried them, else read by id as it rises ([citationsOnOpen]).
 */
@Composable
internal fun RefsSheet(
    topics: List<TopicClaimView>,
    node: CitingNode,
    referenceCount: Int,
    held: List<ReferenceClaimView>?,
    onDismiss: () -> Unit,
    onOpenTopic: (String) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenPost: (String) -> Unit,
    testTagPrefix: String,
    /** Over another sheet — a comment's tags and references, raised over the thread. */
    stacked: Boolean = false,
    /** The registered sheet where a board draws one (`postDetail.refsSheet`); null keeps the prefix's tags. */
    registered: DataNode? = null,
) {
    RefsSheetContent(
        topics = topics,
        cited = citationsOnOpen(node, referenceCount, held),
        onDismiss = onDismiss,
        onOpenTopic = onOpenTopic,
        onOpenActor = onOpenActor,
        onOpenPost = onOpenPost,
        testTagPrefix = testTagPrefix,
        stacked = stacked,
        registered = registered,
    )
}

/** The sheet over its rows as read: [CitationsOnOpen.references] null while the read is out. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun RefsSheetContent(
    topics: List<TopicClaimView>,
    cited: CitationsOnOpen,
    onDismiss: () -> Unit,
    onOpenTopic: (String) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenPost: (String) -> Unit,
    testTagPrefix: String,
    stacked: Boolean = false,
    registered: DataNode? = null,
) {
    val late = rememberSlowAnswer(cited.references == null && !cited.failed)
    // THE SHEET IS THE DOOR, NOT THE DESTINATION — `CograOverflowMenu`'s own
    // rule, which this sheet did not keep. Its opener remembers `refsOpen`
    // across the trip (`rememberSaveable`), so a row that navigated while the
    // sheet was still open left it open: Back restored the surface AND raised
    // the sheet over it again, with no way out but a second Back. Dropping
    // the sheet as the row acts is what makes Back land where the reader
    // opened it from.
    val leaving: ((String) -> Unit) -> (String) -> Unit = { go ->
        { id ->
            onDismiss()
            go(id)
        }
    }
    val openTopic = leaving(onOpenTopic)
    val openActor = leaving(onOpenActor)
    val openPost = leaving(onOpenPost)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        // `--surface-dialog` is `surface-container-high` (design/tokens/semantic.css:9-12),
        // which the board draws and Material's own default does not: its
        // `surfaceContainerLow` reads a rung too dark, most of all in the dark theme.
        containerColor = sheetContainerColor(
            stacked,
            MaterialTheme.colorScheme,
            MaterialTheme.colorScheme.surfaceContainerHigh,
        ),
        // The board's grip is the registered sheet's `dragHandle` part.
        dragHandle = { BottomSheetDefaults.DragHandle(Modifier.dataNode(registered?.div("dragHandle"))) },
        modifier = Modifier.testTag(registered?.tag ?: "${testTagPrefix}_refs_sheet"),
    ) {
        Column(Modifier.fillMaxWidth()) {
            SheetTitle(
                text = stringResource(R.string.content_refs_sheet_title),
                modifier = Modifier
                    .padding(horizontal = Space.x6, vertical = Space.x1)
                    .dataNode(registered?.div("title")),
            )
            LazyColumn(
                // `fill = false`: the sheet is sized by its rows up to the
                // screen's own limit, the way the board draws it (`maxHeight`
                // rather than a pinned height).
                modifier = Modifier.weight(1f, fill = false),
                contentPadding = PaddingValues(bottom = Space.x6),
            ) {
                if (topics.isNotEmpty()) {
                    item { SectionLabel(stringResource(R.string.content_refs_section_tags)) }
                }
                items(topics, key = { it.hashtag.id }) { claim ->
                    TagRow(claim, openTopic, testTagPrefix, registered)
                }
                citationRows(cited, late, openActor, openPost, testTagPrefix, registered)
            }
        }
    }
}

/**
 * The citations' section: the rows once read, else the wait or the fault in
 * their place.
 *
 * THE SHEET STANDS AT ITS FINAL HEIGHT FROM THE MOMENT IT RISES AND NEVER GROWS
 * (jakob's ruling 6, seam 513: "the references sheet opens at its final height
 * from the card's count, `Loading…` in the rows' place … it never grows"). The
 * count is the rows' number (`RefsSheet.md`: "the References section's rows
 * are as many as the card's reference count") and every row stands at the
 * touch floor ([NodeRow]), so while the rows are out their caption stands and
 * one block holds the count's height of rows — the wait, then `Loading…` or
 * the fault, inside it (readme §4, *Loading*: "nothing moves when it
 * arrives"). The web's twin is `web/src/lib/ui2/refs-sheet.tsx`.
 */
private fun LazyListScope.citationRows(
    cited: CitationsOnOpen,
    late: Boolean,
    openActor: (String) -> Unit,
    openPost: (String) -> Unit,
    testTagPrefix: String,
    registered: DataNode?,
) {
    val references = cited.references
    if (references != null) {
        if (references.isNotEmpty()) {
            item { ReferencesCaption(testTagPrefix) }
        }
        // The board keys a reference row by its place from 1 (`nodeKey="1"`).
        itemsIndexed(references, key = { _, claim -> claim.targetId }) { at, claim ->
            val node = registered?.div("reference")?.keyed("${at + 1}")
            CitationRow(claim, openActor, openPost, testTagPrefix, node)
        }
        return
    }
    if (cited.count <= 0) return
    item { ReferencesCaption(testTagPrefix) }
    item {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = Layout.TouchTargetMin * cited.count)
                .testTag("${testTagPrefix}_refs_rows_place"),
        ) {
            when {
                cited.failed -> RowsFault(cited.retry, testTagPrefix, registered?.div("fault"))
                late -> LoadingState(
                    testTag = registered?.div("loading")?.tag ?: "${testTagPrefix}_refs_loading",
                    modifier = Modifier.padding(horizontal = Space.x6, vertical = Space.x3),
                )
            }
        }
    }
}

/** The References section's caption, standing as soon as the count says rows are coming. */
@Composable
private fun ReferencesCaption(testTagPrefix: String) {
    SectionLabel(
        text = stringResource(R.string.content_refs_section_references),
        modifier = Modifier.testTag("${testTagPrefix}_refs_references_caption"),
    )
}

/**
 * The rows' read got no answer: the line naming the references over `Retry`,
 * at the top of the rows' place (RefsSheet.md:41, CommentRefsSheet.md:21).
 * `RefsSheetRows` pads it 12 above and nothing below, and the pill stands its
 * drawn box, so the fault asks no more height than it is drawn with.
 */
@Composable
private fun RowsFault(onRetry: () -> Unit, testTagPrefix: String, node: DataNode?) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(node)
            .padding(start = Space.x6, top = Space.x3, end = Space.x6),
        verticalArrangement = Arrangement.spacedBy(Space.x3),
    ) {
        ErrorLine(R.string.content_refs_fault, "${testTagPrefix}_refs_error")
        CograButton(
            text = stringResource(R.string.content_retry),
            onClick = onRetry,
            kind = ButtonKind.Outlined,
            size = ButtonSize.Compact,
            testTag = node?.div("retry")?.tag ?: "${testTagPrefix}_refs_retry",
            drawnBox = true,
        )
    }
}

/**
 * A tag's row on the shared result row (`ReferenceRow.jsx`, kind `topic`): the
 * `#` tile, the tag's name, and its pair in the tag family — the thirteen
 * objects' glyph, the digits only in geek mode, heard as the anchor's word and
 * the pair either way ([RowEdge.Tag]).
 */
@Composable
private fun TagRow(
    claim: TopicClaimView,
    onOpenTopic: (String) -> Unit,
    testTagPrefix: String,
    registered: DataNode?,
) {
    val name = claim.hashtag.name.value.orEmpty()
    ReferenceRow(
        kind = MarkKind.TOPIC,
        name = name,
        edge = RowEdge.Tag(TagPoint(claim.relevance, claim.confidence)),
        pending = claim.pending,
        // `RefsSheet` 1: a tag row goes to the tag's page, the one destination
        // a chip's tap already has on every other surface — a plain row over
        // that tag's own page, which is already open ([LocalTagHere]).
        onOpen = if (name == LocalTagHere.current) null else ({ onOpenTopic(name) }),
        testTag = "${testTagPrefix}_refs_topic_$name",
        // The board keys a tag row by its name (`nodeKey="photography"`).
        node = registered?.div("tag")?.keyed(name),
    )
}

/**
 * A citation's row on the shared result row: the target's mark, its name (or
 * its removal mark, the row then opening nothing), and the pair in the
 * citation family — the twenty faces' glyph, the digits only in geek mode,
 * heard as the pair alone ([RowEdge.Citation]). The kind's word is heard after
 * the name and never painted (the board passes no `sub`).
 */
@Composable
private fun CitationRow(
    claim: ReferenceClaimView,
    onOpenActor: (String) -> Unit,
    onOpenPost: (String) -> Unit,
    testTagPrefix: String,
    node: DataNode?,
) {
    val target = claim.target
    val removed = (target as? ReferenceTargetView.Content)?.removed == true
    // A passed proposal's removal reads the platform's line in the name's
    // place (copy-voice, *Two removal marks, never interchangeable*; seam 546).
    val moderated = removed && (target as ReferenceTargetView.Content).removedBy == RemovalAgent.MODERATION
    val label = if (moderated) REMOVED_BY_THE_PLATFORM else referenceLabel(target)
    // `RefsSheet` 2: the referenced node's own surface. A comment has no
    // permalink, so it lands on the post carrying it; a claim this instance
    // cannot type has no destination and stays a plain row.
    val open: (() -> Unit)? = when (val route = referenceRoute(target)) {
        is ReferenceDestination.Profile -> ({ onOpenActor(route.handle) })
        is ReferenceDestination.Post -> ({ onOpenPost(route.id) })
        null -> null
    }
    ReferenceRow(
        kind = markKind(target),
        name = label,
        edge = RowEdge.Citation(StancePoint(claim.relevance, claim.support)),
        pending = claim.pending,
        onOpen = open,
        testTag = "${testTagPrefix}_refs_reference_${claim.targetId}",
        node = node,
        // RefsSheet.md:11: a removed target's mark stands in the name's place
        // in the system's voice, and the row opens nothing.
        removed = label.takeIf { removed },
        mark = referenceMark(target, label),
        spokenKind = stringResource(referenceKind(target)),
    )
}

/** The kind the target's mark draws; a claim this client cannot type draws its own tile ([referenceMark]). */
private fun markKind(target: ReferenceTargetView?): MarkKind = when (target) {
    is ReferenceTargetView.Profile -> MarkKind.PERSON
    is ReferenceTargetView.Content -> when (target.kind) {
        ReferenceContentKind.POST -> MarkKind.POST
        ReferenceContentKind.COMMENT -> MarkKind.COMMENT
    }
    null -> MarkKind.POST
}

/**
 * Where the citation's mark is not [NodeMark]'s own for its kind:
 * - a person keeps their avatar, named by their display name before the label;
 * - a removed post's or comment's cover and words left with it, so its tile
 *   keeps its space, fills with nothing and wears the reserved ring
 *   (`NodeMark` `redacted`: `REDACTED_RING`, 1px `--border-field`);
 * - the board draws no mark for a kind it does not know, so the tile of a
 *   claim this client cannot type carries none rather than claiming a class.
 *
 * A MEDIA POST WEARS ITS COVER IN THE MASTER AND ITS TILE HERE. The cover is
 * not on the wire — the reference target's selection carries the title, the
 * body and the author — so a cited post takes the master's own no-cover path,
 * which is the letter tile.
 */
private fun referenceMark(target: ReferenceTargetView?, label: String): (@Composable (Modifier) -> Unit)? =
    when (target) {
        is ReferenceTargetView.Profile -> { modifier ->
            NodeMark(MarkKind.PERSON, target.displayName?.takeIf { it.isNotBlank() } ?: label, null, modifier)
        }
        is ReferenceTargetView.Content ->
            if (target.removed) ({ modifier -> EmptyTile(modifier, ringed = true) }) else null
        null -> { modifier -> EmptyTile(modifier, ringed = false) }
    }

@Composable
private fun EmptyTile(modifier: Modifier, ringed: Boolean) {
    val shape = MaterialTheme.shapes.small
    Box(
        modifier
            .size(MARK_SIZE)
            .clip(shape)
            .background(MaterialTheme.colorScheme.surfaceContainerHighest)
            .then(if (ringed) Modifier.border(1.dp, MaterialTheme.colorScheme.outline, shape) else Modifier),
    )
}

/** The kind in words, which is what makes the leading mark decorative. */
private fun referenceKind(target: ReferenceTargetView?): Int = when (target) {
    is ReferenceTargetView.Profile -> R.string.content_refs_kind_mention
    is ReferenceTargetView.Content -> when (target.kind) {
        ReferenceContentKind.POST -> R.string.content_refs_kind_post
        ReferenceContentKind.COMMENT -> R.string.content_refs_kind_comment
    }
    null -> R.string.content_refs_kind_reference
}
