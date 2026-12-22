// THE PAD'S THREE READOUTS — the masters `StanceStanding` and
// `StanceLandingLine` (StanceReadout.jsx; readme §11 *The stance control*).
//
// TWO DIFFERENT NUMBERS, NEVER MERGED INTO ONE LINE. `Current opinion` sits
// above the field — the bundle as it stands; `Your pick` sits between it and
// the field — the edge being authored, never the bundle it joins; `Resulting
// opinion` sits below the field — the bundle after the pick. Each is a label
// over its own face and pair, formatted identically so the eye compares them
// without reading.
//
// FACE AND PAIR — NEVER THE ANCHOR'S WORDS AS WELL. Three encodings of one
// value is two too many, and the words were the redundant one. They move to
// the accessibility tree: every block is one node whose name is the spoken
// twin (`Current opinion: Like this, For or against +0.55, How much reaches
// you +0.20`), because an emoji's own name is "slightly smiling face", never
// "Like this".
//
// THE FACE IS THE DEFAULT READING; THE PAIR IS THE GEEK ONE (readme §13). The
// pair is drawn only while the reader asked for exact values
// ([LocalShowExactValues]); what is spoken is the same in both paintings.
//
// THEY SPEAK WHEN THE PICK SETTLES (the K13 round): what is drawn follows the
// knob at once, what is spoken only once the pick has rested 500ms, politely.

package com.cogra.core.designsystem

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.style.TextOverflow
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.TypeTokens
import kotlinx.coroutines.delay

/** How long a readout's value has to rest before it is spoken (`SETTLE_MS`). */
internal const val SETTLE_MS = 500L

/**
 * What a readout says aloud: [value] once it has stopped changing for
 * [SETTLE_MS] (`useSettled`). The first composition says the value as it
 * stands, so nothing is withheld; only a run of changes is held back.
 */
@Composable
internal fun rememberSettled(value: String): String {
    var settled by remember { mutableStateOf(value) }
    LaunchedEffect(value) {
        if (value != settled) {
            delay(SETTLE_MS)
            settled = value
        }
    }
    return settled
}

/**
 * WHAT A CONTROL STANCES, AS THE SURFACE AROUND IT NAMES IT — `this comment`
 * on every comment (`CommentCard.jsx` `targetLabel`). A surface that draws a
 * kind of thing provides the words once around the control it hands a
 * host-supplied stance slot, so no slot signature has to carry them; an
 * explicit `targetLabel` on the control still wins.
 */
val LocalStanceTargetLabel = staticCompositionLocalOf<String?> { null }

/**
 * The target as the face's names and the dialog speak it — the host's, the
 * surface's ([LocalStanceTargetLabel]), or the master's default `this post`.
 */
@Composable
internal fun targetWords(targetLabel: String?): String =
    targetLabel ?: LocalStanceTargetLabel.current ?: stringResource(R.string.stance_target_default)

/**
 * The spoken twin of a readout: `Label: Word, For or against +x, How much
 * reaches you +y` (copy-voice *The readouts, spoken*).
 */
@Composable
internal fun spokenReadout(label: String, anchor: StanceAnchor, point: StancePoint, axes: StanceAxes): String =
    stringResource(R.string.stance_readout_spoken, label, stringResource(anchor.label), point.reading(axes))

/**
 * The `cg-exact` span: [text] drawn only while the reader asked for exact
 * values. Out of the semantics tree either way — the block it sits in
 * speaks the whole fact.
 */
@Composable
internal fun ExactSpan(text: String, color: Color, testTag: String? = null) {
    if (!LocalShowExactValues.current) return
    Text(
        text = text,
        style = MaterialTheme.typography.bodySmall,
        color = color,
        maxLines = 1,
        softWrap = false,
        overflow = TextOverflow.Visible,
        modifier = Modifier.semantics {
            hideFromAccessibility()
            if (testTag != null) this.testTag = testTag
        },
    )
}

/**
 * One labelled readout (`ReadoutBlock`): the label in `label-small` on
 * `onSurfaceVariant`, then the face and the pair on the line below — the
 * pick's face a step larger and its pair in `onSurface` ([big]).
 */
@Composable
private fun ReadoutBlock(
    label: String,
    emoji: String,
    pair: String,
    spoken: String,
    big: Boolean,
    testTag: String,
    exactTag: String,
    modifier: Modifier = Modifier,
    node: DataNode? = null,
) {
    val said = rememberSettled(spoken)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {
                contentDescription = said
                liveRegion = LiveRegionMode.Polite
            }
            .testTag(testTag),
    ) {
        ReadoutLabel(label, node?.div("label"))
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(Space.x2)) {
            Text(
                text = emoji,
                style = (if (big) MaterialTheme.typography.titleLarge else MaterialTheme.typography.titleMedium)
                    .copy(lineHeight = TypeTokens.FaceLineHeight),
                modifier = Modifier.semantics { hideFromAccessibility() }.dataNode(node?.div("face")),
            )
            ExactSpan(
                text = pair,
                color = if (big) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                testTag = node?.div("exact")?.tag ?: exactTag,
            )
        }
    }
}

@Composable
private fun ReadoutLabel(label: String, node: DataNode? = null) {
    Text(
        text = label,
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.fillMaxWidth().semantics { hideFromAccessibility() }.dataNode(node),
    )
}

/** A readout that reads as a sentence, not a value — `🤷 No opinion on this post yet.`, `Adding it up…`. */
@Composable
private fun ReadoutSentence(sentence: String, testTag: String, modifier: Modifier = Modifier) {
    val said = rememberSettled(sentence)
    // TEXT THAT WRAPS (NamesLong.md; round 63): a `#tag` or `@handle` it
    // names is one unit, whole on a line or cut past one.
    NameInText(
        text = sentence,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier
            .fillMaxWidth()
            .semantics {
                contentDescription = said
                liveRegion = LiveRegionMode.Polite
            }
            .testTag(testTag),
    )
}

/**
 * The current opinion and the pick — everything that sits above the field
 * (`StanceStanding`, `standingParts`). [standing] null means nothing was ever
 * signed toward the target; [severed] is a bundle walked back to nothing,
 * read as a sentence. Any other standing is a readout, faces following the
 * value — a `(0, 0)` there is an empty sign's, and it says nothing.
 */
@Composable
internal fun StanceStanding(
    pick: StancePoint,
    standing: StancePoint?,
    severed: Boolean,
    testTagPrefix: String,
    axes: StanceAxes,
    zeroWords: StanceZeroWords,
    targetLabel: String?,
    modifier: Modifier = Modifier,
    node: DataNode? = null,
) {
    val target = targetWords(targetLabel)
    val current = stringResource(R.string.stance_current)
    val pickLabel = stringResource(R.string.stance_pick)
    Column(
        verticalArrangement = Arrangement.spacedBy(Space.x2),
        // A block, as the master's `StanceStanding` div: the whole row wide,
        // its readouts clear of the `?` inside it.
        modifier = Modifier.fillMaxWidth().dataNode(node).then(modifier),
    ) {
        val currentTag = node?.div("current")?.tag ?: "${testTagPrefix}_stance_standing"
        when {
            standing == null -> ReadoutSentence(
                "${ZERO_BUNDLE_READOUT.emoji} ${stringResource(R.string.stance_standing_none, target)}",
                currentTag,
            )
            severed -> ReadoutSentence(
                "${ZERO_BUNDLE_READOUT.emoji} ${stringResource(zeroWords.standingZero, target)}",
                currentTag,
            )
            else -> {
                // Severed is answered above, so a standing at exactly (0, 0)
                // here is an empty sign's: it says nothing.
                val anchor = bundleReadout(standing, EMPTY_PICK_LABEL)
                ReadoutBlock(
                    label = current,
                    emoji = anchor.emoji,
                    pair = standing.pair(),
                    spoken = spokenReadout(current, anchor, standing, axes),
                    big = false,
                    testTag = currentTag,
                    exactTag = "${testTagPrefix}_stance_standing_pair",
                    // A registered pad names the current standing's parts as
                    // the pick's (`standing.current.label/face/exact`, TagPageHeldPad).
                    node = node?.div("current"),
                )
            }
        }
        // The pick's own readout — above the field, never under the knob,
        // because a thumb on the control covers exactly where feedback would
        // otherwise sit. It wears the face every pair wears: a pick with one
        // number at zero thinks, and a pick of (0, 0) says nothing.
        val anchor = bundleReadout(pick, EMPTY_PICK_LABEL)
        ReadoutBlock(
            label = pickLabel,
            emoji = anchor.emoji,
            pair = pick.pair(),
            spoken = spokenReadout(pickLabel, anchor, pick, axes),
            big = true,
            testTag = node?.div("pick")?.tag ?: "${testTagPrefix}_stance_readout",
            exactTag = "${testTagPrefix}_stance_exact_pair",
            node = node?.div("pick"),
        )
    }
}

/** The state an unreachable landing reads as, by the sign of the number that stands (`unreachableHead`). */
@Composable
internal fun unreachableHead(net: StancePoint): String = stringResource(unreachableHeadLabel(net))

/**
 * The landing — the one readout below the field (`StanceLandingLine`).
 *
 * ONE ZERO IS A DELIBERATE STATE, NOT A LOSS (jakob 2026-10-20, seam 240): a
 * landing with exactly one number at zero is held and shapes no feed. It
 * wears 🤔 and reads its state in words where the pair would stand, and
 * handed [onExplainZero] the 🤔 is a door named by the state, whose three
 * lines replace the pad's body in place. Only `(0, 0)` is severance, which
 * keeps its own line. While the reader still borrows a view, an unreachable
 * or severed landing carries the borrowed-view warning beneath it.
 */
@Composable
internal fun StanceLandingLine(
    landing: StanceLanding?,
    testTagPrefix: String,
    axes: StanceAxes,
    zeroWords: StanceZeroWords,
    modifier: Modifier = Modifier,
    borrowed: Boolean = false,
    onExplainZero: (() -> Unit)? = null,
    node: DataNode? = null,
) {
    val tag = node?.tag ?: "${testTagPrefix}_stance_landing"
    val keepsBorrowed = borrowed && landing != null &&
        (landing.severance || landing.inertDirected || landing.inertInterest)
    Column(verticalArrangement = Arrangement.spacedBy(Space.x1), modifier = modifier.fillMaxWidth()) {
        when {
            landing == null -> ReadoutSentence(stringResource(R.string.stance_landing_working), tag)
            landing.empty -> EmptyLanding(tag)
            landing.severance -> ReadoutSentence(stringResource(zeroWords.reached), tag)
            landing.inertDirected || landing.inertInterest ->
                UnreachableLanding(landing.net, tag, testTagPrefix, onExplainZero)
            else -> {
                val resulting = stringResource(R.string.stance_resulting)
                val anchor = bundleReadout(landing.net, zeroWords.zeroLabel)
                ReadoutBlock(
                    label = resulting,
                    emoji = anchor.emoji,
                    pair = landing.net.pair(),
                    spoken = spokenReadout(resulting, anchor, landing.net, axes),
                    big = false,
                    testTag = tag,
                    exactTag = "${testTagPrefix}_stance_landing_pair",
                    node = node,
                )
            }
        }
        if (keepsBorrowed) {
            Text(
                text = stringResource(R.string.stance_borrowed_kept),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.testTag("${testTagPrefix}_stance_landing_borrowed"),
            )
        }
    }
}

/** `Resulting opinion` over 🤔 and the state: `Interested, no side taken — this won't shape anyone's feed.` */
@Composable
private fun UnreachableLanding(
    net: StancePoint,
    tag: String,
    testTagPrefix: String,
    onExplainZero: (() -> Unit)?,
) {
    val head = unreachableHead(net)
    val words = stringResource(R.string.stance_unreachable_line, head, stringResource(R.string.stance_unreachable_tail))
    val door = onExplainZero?.let { open -> ZeroDoor(head, "${testTagPrefix}_stance_landing_zero", open) }
    WordsLanding(UNREACHABLE_EMOJI, words, tag, door)
}

/**
 * A (0, 0) LANDING WITH NOTHING STANDING SAYS NOTHING (round 20, seam 245
 * ask 20; EmptySignConfirm.md): over a bundle that holds no record, or one
 * already walked back, the walk-back's `This takes you back to zero.` is
 * false — there is nothing to go back from. It reads in the unreachable
 * line's shape: `Resulting opinion`, the shrug, and `Says nothing.` — no
 * door on the 🤷.
 */
@Composable
private fun EmptyLanding(tag: String) {
    val words = stringResource(R.string.stance_landing_empty, stringResource(EMPTY_PICK_LABEL))
    WordsLanding(ZERO_BUNDLE_READOUT.emoji, words, tag, door = null)
}

/** The 🤔's door: named by the state it explains, its own test tag. */
private class ZeroDoor(val name: String, val testTag: String, val onOpen: () -> Unit)

/** `Resulting opinion` over a face and the state in words, where the pair would stand. */
@Composable
private fun WordsLanding(emoji: String, words: String, tag: String, door: ZeroDoor?) {
    val resulting = stringResource(R.string.stance_resulting)
    val said = rememberSettled("$resulting: $words")
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {
                contentDescription = said
                liveRegion = LiveRegionMode.Polite
            }
            .testTag(tag),
    ) {
        ReadoutLabel(resulting)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.x2)) {
            val face = Modifier.then(
                if (door == null) {
                    Modifier.semantics { hideFromAccessibility() }
                } else {
                    // The door, named by the state it explains; 48dp of aim
                    // around a title-medium face (readme §10).
                    // The name replaces the emoji's own ("thinking face").
                    Modifier
                        .semantics {
                            contentDescription = door.name
                            this.testTag = door.testTag
                        }
                        .minimumInteractiveComponentSize()
                        .clickable(role = Role.Button, onClick = door.onOpen)
                },
            )
            Text(
                text = emoji,
                style = MaterialTheme.typography.titleMedium.copy(lineHeight = TypeTokens.FaceLineHeight),
                modifier = face,
            )
            Text(
                text = words,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.semantics { hideFromAccessibility() },
            )
        }
    }
}

/**
 * Lines that replace a body in place — the pad's `?` and the 🤔's — then the
 * way back (`Back to the pad`). Never a dialog: the pad is parked, and a
 * panel that grew below it would push Set away from the thumb.
 */
@Composable
internal fun HelpInPlace(
    lines: List<String>,
    back: String,
    onBack: () -> Unit,
    testTag: String,
    backTag: String,
    modifier: Modifier = Modifier,
    /** Lines after [lines] whose spoken twin is not their drawn text. */
    tail: @Composable () -> Unit = {},
) {
    Column(
        verticalArrangement = Arrangement.spacedBy(Space.x2),
        modifier = modifier
            .fillMaxWidth()
            .testTag(testTag),
    ) {
        // Help shown in place is selectable, as every text a `?` shows; the
        // pad's controls stay chrome (design/readme.md §4, jakob 2026-12-11, b2).
        SelectionContainer {
            Column(verticalArrangement = Arrangement.spacedBy(Space.x2)) {
                lines.forEach { line ->
                    // A pad's help line wraps; the tag or handle it names is one unit (round 63).
                    NameInText(
                        text = line,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                tail()
            }
        }
        CograButton(
            text = back,
            onClick = onBack,
            kind = ButtonKind.Text,
            size = ButtonSize.Compact,
            testTag = backTag,
        )
    }
}

/** The pad's four help lines, the fourth the family's own (`padHelp`). */
@Composable
internal fun padHelp(zeroWords: StanceZeroWords): List<String> = listOf(
    stringResource(R.string.stance_explain_field),
    stringResource(R.string.stance_explain_commit),
    stringResource(R.string.stance_explain_adds),
    stringResource(zeroWords.help),
)

/**
 * What the 🤔 opens on an unreachable landing (`unreachableHelp`): still
 * held, shaping no feed, and not the family's way out. The first line names
 * the list the target stays on, by the label's kind (round 21, ask 18): a
 * person under `Your people`, a topic on `Your topics`; a post or a comment
 * sits on no list of the reader's, so its line stops at the opinion.
 */
@Composable
internal fun unreachableHelp(zeroWords: StanceZeroWords, targetLabel: String?): List<String> = listOf(
    when {
        targetLabel?.startsWith("@") == true -> stringResource(R.string.stance_zero_help_held_person, targetLabel)
        targetLabel?.startsWith("#") == true -> stringResource(R.string.stance_zero_help_held_topic, targetLabel)
        else -> stringResource(R.string.stance_zero_help_held)
    },
    stringResource(R.string.stance_zero_help_feed),
    stringResource(R.string.stance_zero_help_way_out, stringResource(zeroWords.open)),
)

/** [content] — a comment's stance slot — names its target `this comment` (`CommentCard.jsx`). */
@Composable
fun CommentStanceTarget(content: @Composable () -> Unit) {
    val label = stringResource(R.string.stance_target_comment)
    CompositionLocalProvider(LocalStanceTargetLabel provides label, content = content)
}
