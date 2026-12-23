// THE PAIR SHEETS — `TagPadCompose` over a staged tag and `RefPair` over a
// staged citation on the composers, `TagPad` and `RefPairEdit` over the same
// two on the edits (ComposeDetails.md, EditCompose.md, CommentEdit.md: the
// pair "opens in a sheet over" the surface). The web built the same sheet
// (#234's `PairSheet`); this mirrors it.
//
// ONE SHEET, TWO FAMILIES. The boards are the same gesture: a sheet titled by
// what it edits, the pick's readout above a two-axis field, `Done` at the foot.
// They differ only in what the census gives each family — a tag's field runs
// from its +0.01 relevance floor and its confidence from 0, a citation's is the
// signed square — and in how the readout speaks: a tag's nearest of its
// thirteen objects with the anchor's words, a citation's stance face with the
// two axes named and no anchor word.
//
// THE SHEET HOLDS ITS OWN COPY UNTIL DONE. `Done` hands the pair over once;
// the scrim, a swipe down and Back close it and nothing staged in it applies.
//
// AN EDIT ADDS TWO THINGS. The foot's line names what opened the sheet, the
// post or the comment; and over a tag or a citation that already stands, the
// foot carries its removal, the act its × stages.
//
// A STANDING CITATION'S SHEET IS ANOTHER SUM (`RefPairEdit`). Its records net,
// so the edit's sheet picks the one record to add, from the origin, between
// what stands and what it comes to; the other three set a pair outright.

package com.cogra.feature.content

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.EMPTY_PICK_LABEL
import com.cogra.core.designsystem.LocalShowExactValues
import com.cogra.core.designsystem.PairAxes
import com.cogra.core.designsystem.PairField
import com.cogra.core.designsystem.PairPoint
import com.cogra.core.designsystem.PairRanges
import com.cogra.core.designsystem.PairSliders
import com.cogra.core.designsystem.StancePoint
import com.cogra.core.designsystem.TagPoint
import com.cogra.core.designsystem.UNREACHABLE_EMOJI
import com.cogra.core.designsystem.bundleReadout
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.hundredth
import com.cogra.core.designsystem.pair
import com.cogra.core.designsystem.tagReadout
import com.cogra.core.designsystem.twoPlaces
import com.cogra.core.designsystem.twoPlacesUnsigned
import com.cogra.core.designsystem.unreachableHeadLabel
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograSheetHost
import com.cogra.core.designsystem.v2.atom.CograSheetSurface
import com.cogra.core.designsystem.v2.atom.Hairline
import com.cogra.core.designsystem.v2.atom.SheetTitle
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.TypeTokens
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.stance.StancePair
import java.util.Locale
import com.cogra.core.designsystem.R as DesignR

/** The foot's line on both boards: nothing signs here; the pair rides its own act at the seal. */
const val PAIR_SHEET_FOOT = "Signed with the post, as its own action."

/** What opened the sheet; the foot's line takes its noun (TagPad.md:17-23, RefPairEdit.md:5-11). */
internal enum class PairOpener(val signedWith: String) {
    Post(PAIR_SHEET_FOOT),
    Comment("Signed with the comment, as its own action."),
}

/** The foot's left control over something that already stands; [cost] follows the foot's line. */
private class PairRemoval(val label: String, val testTag: String, val onRemove: () -> Unit, val cost: String? = null)

/** The pick's label, as every pair board draws it. */
private const val PICK_LABEL = "Your pick"

/** The standing citation's two readouts beside the pick's, never "opinion" (RefPairEdit.jsx; copy-voice). */
private const val CURRENT_LABEL = "Current"
private const val RESULTING_LABEL = "Resulting"

/** What a readout draws and says for one pick. */
private data class PairReading(val face: String, val pair: String, val spoken: String)

/**
 * `TagPadCompose` — a staged tag's pair, titled `#name`, its field floored at
 * +0.01 — and `TagPad`, the same sheet over a tag that already stands, where
 * [onUntag] draws `Un-tag`.
 */
@Composable
internal fun TagPairSheet(
    row: TagRow,
    testTagPrefix: String,
    onDone: (relevance: Double, confidence: Double) -> Unit,
    onDismiss: () -> Unit,
    opener: PairOpener = PairOpener.Post,
    /** `postEdit.pairSheet` where the edit's board registers it (TagPad.jsx); else the prefix tags. */
    node: DataNode? = null,
    onUntag: (() -> Unit)? = null,
) {
    val prefix = "${testTagPrefix}_tag_pair"
    PairSheet(
        title = "#${row.name}",
        initial = PairPoint(row.relevance, row.confidence),
        ranges = PairRanges.Tag,
        axes = PairAxes.Tag,
        reading = { pick ->
            val at = TagPoint(pick.directed, pick.interest)
            val anchor = tagReadout(at)
            PairReading(
                face = anchor.emoji,
                pair = at.pair(),
                spoken = "$PICK_LABEL: ${stringResource(anchor.label)}. " +
                    "${PairAxes.Tag.directed} ${twoPlaces(pick.directed)}, " +
                    "${PairAxes.Tag.interest} ${twoPlacesUnsigned(pick.interest)}",
            )
        },
        onDone = { onDone(it.directed, it.interest) },
        onDismiss = onDismiss,
        testTagPrefix = prefix,
        opener = opener,
        node = node,
        removal = onUntag?.let { PairRemoval("Un-tag", node?.div("untag")?.tag ?: "${prefix}_untag", it) },
    )
}

/**
 * `RefPair` — the pair of a citation nobody has signed yet, titled by what it
 * cites, on the signed square. The pair is the whole of its first record, so
 * the sheet opens at it; a citation that already stands opens
 * [StandingCitationSheet] instead.
 */
@Composable
internal fun ReferencePairSheet(
    row: ReferenceRow,
    testTagPrefix: String,
    onDone: (relevance: Double, support: Double) -> Unit,
    onDismiss: () -> Unit,
    /** `composeDetails.pairSheet` where the composer's board registers it (RefPair.jsx); else the prefix tags. */
    node: DataNode? = null,
    opener: PairOpener = PairOpener.Post,
) {
    PairSheet(
        title = citationTitle(row.target),
        initial = PairPoint(row.relevance, row.support),
        ranges = PairRanges.Signed,
        axes = PairAxes.Citation,
        reading = { pick -> citationReading(PICK_LABEL, pick) },
        onDone = { onDone(it.directed, it.interest) },
        onDismiss = onDismiss,
        testTagPrefix = "${testTagPrefix}_reference_pair",
        opener = opener,
        node = node,
        removal = null,
    )
}

/**
 * `RefPairEdit` — the pair of a citation the edited content already carries.
 *
 * Not `RefPair`: a citation's records net, so the pick here is ONE MORE RECORD
 * added to what stands, never the pair to reach. That is why it opens at the
 * origin on every opening, and why three readouts say it: `Current`, `Your
 * pick` and, under the field, `Resulting`. `Done` over a pick still at the
 * origin stages nothing, as every other way out does.
 *
 * [standing] is the citation as the edit loaded it, whatever this edit has
 * picked on it since: one record is staged, so a later pick takes an earlier
 * one's place and is read over the same standing pair.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun StandingCitationSheet(
    standing: ReferenceRow,
    testTagPrefix: String,
    opener: PairOpener,
    onDone: (relevance: Double, support: Double) -> Unit,
    onRemove: () -> Unit,
    onDismiss: () -> Unit,
) {
    val prefix = "${testTagPrefix}_reference_pair"
    val title = citationTitle(standing.target)
    var directed by rememberSaveable(standing.targetId) { mutableDoubleStateOf(0.0) }
    var interest by rememberSaveable(standing.targetId) { mutableDoubleStateOf(0.0) }
    val pick = PairPoint(directed, interest)
    val tags = PairSheetTags(null, prefix)
    CograSheetHost(onDismissRequest = onDismiss) {
        CograSheetSurface(
            modifier = Modifier.heightIn(max = sheetShareHeight(SHEET_RAISED_SHARE)),
            testTag = tags.sheet,
            gap = Space.x2,
        ) {
            SheetTitle(text = title)
            // The three readouts and the field outgrow a short screen, so they
            // scroll and the foot stays (BottomSheet.jsx, `foot`).
            Column(
                modifier = Modifier
                    .weight(1f, fill = false)
                    .verticalScroll(rememberScrollState())
                    .testTag(tags.body)
                    .padding(bottom = Space.x2),
                verticalArrangement = Arrangement.spacedBy(Space.x3),
            ) {
                AddedPickBody(standing, title, pick, prefix) {
                    directed = it.directed
                    interest = it.interest
                }
            }
            Column(Modifier.padding(bottom = Space.x1).testTag("${prefix}_foot")) {
                Hairline()
                PairSheetFoot(
                    opener = opener,
                    removal = PairRemoval(
                        label = "Remove citation",
                        testTag = "${prefix}_remove",
                        onRemove = onRemove,
                        cost = removalCostLine(standing.withdrawalCost),
                    ),
                    tags = tags,
                    note = null,
                    onDone = {
                        val moved = pick.directed != 0.0 || pick.interest != 0.0
                        if (moved) onDone(pick.directed, pick.interest) else onDismiss()
                    },
                )
            }
        }
    }
}

/** `RefPairEdit`'s column: what stands and the pick, the field or its exact route, what the pick comes to. */
@Composable
private fun AddedPickBody(
    standing: ReferenceRow,
    title: String,
    pick: PairPoint,
    prefix: String,
    onPick: (PairPoint) -> Unit,
) {
    var exact by rememberSaveable(standing.targetId) { mutableStateOf(false) }
    val landing = standing.landingOf(StancePair(pick.directed, pick.interest))
    val current = pairReading(CURRENT_LABEL, PairPoint(standing.relevance, standing.support))
    Column(verticalArrangement = Arrangement.spacedBy(Space.x2)) {
        StandingReadout(current, "${prefix}_current", live = false)
        StandingReadout(pairReading(PICK_LABEL, pick), "${prefix}_readout", big = true)
    }
    if (exact) {
        ExactPick(pick, onPick, prefix)
    } else {
        PairField(
            value = pick,
            onValueChange = onPick,
            ranges = PairRanges.Signed,
            axes = PairAxes.Citation,
            exactValuesLabel = "Set exact values for $title",
            onExactValues = { exact = true },
            testTag = "${prefix}_field",
        )
    }
    StandingReadout(landingReading(landing), "${prefix}_landing")
}

/**
 * The exact route in the field's place (RefPairEdit.md:13-15): the two tracks,
 * and typing one tap away. One control at a time (`StanceAlternates.jsx`).
 */
@Composable
private fun ExactPick(pick: PairPoint, onPick: (PairPoint) -> Unit, prefix: String) {
    var typed by rememberSaveable { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(Space.x2)) {
        if (typed) {
            TypedAxis(PairAxes.Citation.directed, pick.directed, "${prefix}_typed_directed") {
                onPick(pick.copy(directed = it))
            }
            TypedAxis(PairAxes.Citation.interest, pick.interest, "${prefix}_typed_interest") {
                onPick(pick.copy(interest = it))
            }
        } else {
            PairSliders(
                value = pick,
                onValueChange = onPick,
                ranges = PairRanges.Signed,
                axes = PairAxes.Citation,
                testTagPrefix = "${prefix}_exact",
            )
        }
        CograButton(
            text = stringResource(
                if (typed) DesignR.string.stance_alternates_slide else DesignR.string.stance_alternates_type,
            ),
            onClick = { typed = !typed },
            kind = ButtonKind.Text,
            size = ButtonSize.Compact,
            testTag = "${prefix}_exact_swap",
        )
    }
}

/**
 * One axis typed: its question beside the field, as the stance pad's own
 * direct entry. The field keeps what is typed while it is typed, the pick takes
 * the nearest hundredth in range, and text that holds no number moves nothing:
 * reading it as 0 would land the pick on a value that means something.
 */
@Composable
private fun TypedAxis(question: String, value: Double, testTag: String, onChange: (Double) -> Unit) {
    var typed by rememberSaveable { mutableStateOf(typedText(value)) }
    var focused by remember { mutableStateOf(false) }
    LaunchedEffect(value, focused) {
        if (!focused) typed = typedText(value)
    }
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.x3),
    ) {
        Text(
            text = question,
            style = MaterialTheme.typography.labelLarge,
            modifier = Modifier.weight(1f).clearAndSetSemantics { },
        )
        OutlinedTextField(
            value = typed,
            onValueChange = { text ->
                typed = text
                text.trim().toDoubleOrNull()?.takeIf { it.isFinite() }?.let { onChange(hundredth(it)) }
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier
                .width(96.dp)
                .onFocusChanged { focused = it.isFocused }
                .semantics { contentDescription = question }
                .testTag(testTag),
        )
    }
}

/** A typed field's text. Root locale: it goes back through [toDoubleOrNull], which reads no decimal comma. */
private fun typedText(value: Double): String = String.format(Locale.ROOT, "%.2f", value)

/** One of the edit's readouts: a label over a face and its numbers, or the words that stand where no pair does. */
private class StandingReading(
    val spoken: String,
    val label: String? = null,
    val face: String? = null,
    val pair: String? = null,
    val words: String? = null,
)

/** A pair as the edit's sheet reads it, under the bundle's own name for it. */
@Composable
private fun pairReading(label: String, pair: PairPoint): StandingReading {
    val reading = citationReading(label, pair)
    return StandingReading(reading.spoken, label, reading.face, reading.pair)
}

/**
 * What the pick comes to, in the master's order (`StanceReadout.jsx`,
 * `landingParts`): nothing left, then one number at zero, then the pair.
 */
@Composable
private fun landingReading(landing: StancePair): StandingReading {
    val directedZero = landing.pDirected == 0.0
    val interestZero = landing.pInterest == 0.0
    if (directedZero && interestZero) {
        val words = stringResource(DesignR.string.stance_severance_reached)
        return StandingReading(spoken = words, words = words)
    }
    if (directedZero || interestZero) {
        val head = stringResource(unreachableHeadLabel(StancePoint(landing.pDirected, landing.pInterest)))
        val tail = stringResource(DesignR.string.stance_unreachable_tail)
        val words = stringResource(DesignR.string.stance_unreachable_line, head, tail)
        return StandingReading("$RESULTING_LABEL: $words", RESULTING_LABEL, UNREACHABLE_EMOJI, words = words)
    }
    return pairReading(RESULTING_LABEL, PairPoint(landing.pDirected, landing.pInterest))
}

/**
 * A readout as the stance pad draws its three (`StanceReadout.jsx`), ranged
 * left: the quantity's name over the face, and the numbers in geek mode. The
 * pick's reads one rung larger.
 */
@Composable
private fun StandingReadout(
    reading: StandingReading,
    testTag: String,
    big: Boolean = false,
    /** Said again as the pick moves; what stands never moves. */
    live: Boolean = true,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {
                contentDescription = reading.spoken
                if (live) liveRegion = LiveRegionMode.Polite
            }
            .testTag(testTag),
    ) {
        reading.label?.let {
            Text(
                text = it,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.clearAndSetSemantics { },
            )
        }
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(Space.x2)) {
            reading.face?.let { ReadoutFace(it, big) }
            reading.pair?.takeIf { LocalShowExactValues.current }?.let { pair ->
                Text(
                    text = pair,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.run { if (big) onSurface else onSurfaceVariant },
                    maxLines = 1,
                    softWrap = false,
                    modifier = Modifier.clearAndSetSemantics { this.testTag = "${testTag}_pair" },
                )
            }
            reading.words?.let {
                Text(
                    text = it,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.clearAndSetSemantics { },
                )
            }
        }
    }
}

@Composable
private fun ReadoutFace(face: String, big: Boolean) {
    val style = MaterialTheme.typography.run { if (big) titleLarge else titleMedium }
    Text(
        text = face,
        style = style.copy(lineHeight = TypeTokens.FaceLineHeight),
        modifier = Modifier.clearAndSetSemantics { },
    )
}

/**
 * How a citation's pair is drawn and said. The face survives the change of
 * family; the anchor's WORD names a feeling about a stance, and this record is
 * a citation, so the spoken reading names the two axes instead.
 */
@Composable
private fun citationReading(label: String, pair: PairPoint): PairReading {
    val at = StancePoint(pair.directed, pair.interest)
    return PairReading(
        face = bundleReadout(at, EMPTY_PICK_LABEL).emoji,
        pair = at.pair(),
        spoken = "$label: ${PairAxes.Citation.directed} ${twoPlaces(pair.directed)}, " +
            "${PairAxes.Citation.interest} ${twoPlaces(pair.interest)}",
    )
}

/**
 * What a citation's sheet is titled by. A removed target is its kind and the
 * mark, never its name (RefPairEdit.md:17-21); the exact-values route reads
 * the same.
 */
@Composable
private fun citationTitle(target: ReferenceTargetView?): String {
    val label = referenceLabel(target)
    return removedCitationName(target) ?: referenceSupporting(target)?.let { "$label — $it" } ?: label
}

/** What taking a citation off signs (copy-voice, "Removing a citation says its cost where the control is"). */
private fun removalCostLine(cost: Int): String =
    if (cost == 1) "Removing it signs 1 thing." else "Removing it signs $cost things."

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PairSheet(
    title: String,
    initial: PairPoint,
    ranges: PairRanges,
    axes: PairAxes,
    reading: @Composable (PairPoint) -> PairReading,
    onDone: (PairPoint) -> Unit,
    onDismiss: () -> Unit,
    testTagPrefix: String,
    opener: PairOpener,
    node: DataNode?,
    removal: PairRemoval?,
) {
    // The sheet's own copy: it survives a configuration change, and nothing
    // outside the sheet sees it until Done.
    var directed by rememberSaveable(title) { mutableDoubleStateOf(ranges.directed.clamp(initial.directed)) }
    var interest by rememberSaveable(title) { mutableDoubleStateOf(ranges.interest.clamp(initial.interest)) }
    var exact by rememberSaveable(title) { mutableStateOf(false) }
    val pick = PairPoint(directed, interest)
    val set: (PairPoint) -> Unit = {
        directed = it.directed
        interest = it.interest
    }
    val tags = PairSheetTags(node, testTagPrefix)
    CograSheetHost(onDismissRequest = onDismiss) {
        // TagPadCompose.jsx and RefPair.jsx: `SheetTitle`'s `0 24 8`, then one
        // column at `gap: 16` (readout, pad, foot) padded `0 24`. The surface
        // stands its children 8 apart, so the readout sits 8 under the title.
        CograSheetSurface(testTag = tags.sheet, handleTestTag = tags.handle, gap = Space.x2) {
            SheetTitle(text = title, modifier = Modifier.dataNode(node?.div("title")))
            PairReadout(reading(pick), "${testTagPrefix}_readout", node?.div("pick"))
            // The column's 16 on each side of the field's block: the surface's 8
            // and these 8, so it stands 16 under the readout and 16 over the
            // foot's hairline (BottomSheet.jsx:121-131).
            Column(Modifier.padding(vertical = Space.x2).testTag(tags.body)) {
                if (exact) {
                    PairSliders(
                        value = pick,
                        onValueChange = set,
                        ranges = ranges,
                        axes = axes,
                        testTagPrefix = "${testTagPrefix}_exact",
                    )
                } else {
                    PairField(
                        value = pick,
                        onValueChange = set,
                        ranges = ranges,
                        axes = axes,
                        exactValuesLabel = "Set exact values for $title",
                        onExactValues = { exact = true },
                        testTag = "${testTagPrefix}_field",
                        node = node?.let { it / "pad" / "field" },
                    )
                }
            }
            // THE FOOT: its hairline, then 10dp over the line and Done, as every
            // pair board draws it (`borderTop`, `paddingTop: 10`; TagPadCompose,
            // RefPair, RefPairEdit), so the controls stand 11 under the
            // hairline's top (round 88, H8). The surface's 24 alone stands under
            // it (jakob 2026-12-21, point m).
            Column(Modifier.testTag("${testTagPrefix}_foot")) {
                Hairline()
                PairSheetFoot(opener, removal, tags, note = node?.div("note"), onDone = { onDone(pick) })
            }
        }
    }
}

/**
 * The foot under its hairline. With nothing to remove, the line stands beside
 * `Done` (TagPadCompose.jsx, RefPair.jsx); with a removal it stands over the
 * row, 10 apart, the removal pushed left and `Done` kept right (TagPad.jsx,
 * RefPairEdit.jsx).
 */
@Composable
private fun PairSheetFoot(
    opener: PairOpener,
    removal: PairRemoval?,
    tags: PairSheetTags,
    note: DataNode?,
    onDone: () -> Unit,
) {
    if (removal == null) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            FootLine(opener.signedWith, Modifier.weight(1f).dataNode(note))
            CograButton("Done", onDone, testTag = tags.done, drawnBox = true)
        }
        return
    }
    Column(
        modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        FootLine(listOfNotNull(opener.signedWith, removal.cost).joinToString(" "), Modifier.dataNode(note))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            CograButton(
                text = removal.label,
                onClick = removal.onRemove,
                // The cost is the control's spoken description (RefPairEdit.jsx, `describedBy`).
                modifier = Modifier.semantics { removal.cost?.let { stateDescription = it } },
                kind = ButtonKind.Text,
                testTag = removal.testTag,
                drawnBox = true,
            )
            CograButton("Done", onDone, testTag = tags.done, drawnBox = true)
        }
    }
}

@Composable
private fun FootLine(text: String, modifier: Modifier) = Text(
    text = text,
    style = MaterialTheme.typography.bodySmall,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
    modifier = modifier,
)

/**
 * The sheet's tags: the registered paths where its board registers it
 * (`composeDetails.pairSheet`, RefPair; `postEdit.pairSheet`, TagPad), the
 * prefix tags everywhere else.
 */
private class PairSheetTags(node: DataNode?, prefix: String) {
    val sheet: String = node?.tag ?: "${prefix}_sheet"
    val handle: String? = node?.div("dragHandle")?.tag
    val body: String = node?.div("pad")?.tag ?: "${prefix}_body"
    val done: String = node?.div("done")?.tag ?: "${prefix}_done"
}

/** The pick's readout above the field: the label, then the face and the exact pair; spoken whole. */
@Composable
private fun PairReadout(reading: PairReading, testTag: String, node: DataNode?) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {
                contentDescription = reading.spoken
                liveRegion = LiveRegionMode.Polite
            }
            .testTag(node?.tag ?: testTag),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = PICK_LABEL,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.clearAndSetSemantics { node?.let { this.testTag = (it / "label").tag } },
        )
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = reading.face,
                // RefPair.jsx:118, TagPadCompose.jsx: the face at `lineHeight: 1.2`.
                style = MaterialTheme.typography.titleLarge.copy(lineHeight = TypeTokens.FaceLineHeight),
                modifier = Modifier.clearAndSetSemantics { node?.let { this.testTag = (it / "face").tag } },
            )
            // The pair is a `cg-exact` span: painted only in geek mode (readme
            // §13, "One markup, two paintings"); the spoken reading keeps it.
            if (LocalShowExactValues.current) {
                Text(
                    text = reading.pair,
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 1,
                    softWrap = false,
                    modifier = Modifier
                        .clearAndSetSemantics { this.testTag = node?.let { (it / "exact").tag } ?: "${testTag}_pair" },
                )
            }
        }
    }
}
