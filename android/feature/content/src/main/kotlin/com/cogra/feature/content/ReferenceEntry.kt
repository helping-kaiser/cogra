// The reference section every authoring surface carries, and the
// finder behind its add action (D18, D20).
//
// Deliberately plain: jakob is designing the finder's real interface,
// so 2.4 ships the structure — a stable picker surface bound once to a
// stable lookup query — and the look arrives with that design. What
// populates the finder before anything is typed is part of it, which
// is why an untouched finder shows nothing rather than guessing.

package com.cogra.feature.content

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.ErrorLine
import com.cogra.core.designsystem.ReferenceChip
import com.cogra.core.designsystem.ReferenceParameterSliders
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.InlineAction
import com.cogra.core.designsystem.v2.atom.InlineSize
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.references.MAX_REFERENCES
import com.cogra.domain.saved.REMOVED_BY_AUTHOR
import com.cogra.feature.content.R

/**
 * The references section, on every authoring surface: staged chips
 * with the same tap-for-parameters affordance tags carry, an add
 * action that opens the finder, remove-before-send, capped at ten
 * (D7). Each chip carries the server's own words when a write was
 * refused on it.
 *
 * Unlike the tag section there is no free-text field here: a citation
 * names its target by id, so the finder is the only way in (D15).
 */
@Composable
internal fun ReferenceEntry(
    section: ReferenceSectionState,
    testTagPrefix: String,
    /** The finder's gestures — unused where [onOpenPicker] gives the section its door. */
    onOpenFinder: () -> Unit = {},
    onCloseFinder: () -> Unit = {},
    onFinderQueryChange: (String) -> Unit = {},
    onPickReference: (ReferenceCandidateRow) -> Unit = {},
    onRemoveReference: (String) -> Unit,
    onTuneReference: (String) -> Unit,
    onDoneTuningReference: () -> Unit,
    onReferenceRelevanceChange: (String, Double) -> Unit,
    onReferenceSupportChange: (String, Double) -> Unit,
    /** The comment surfaces sit inside a card; the heading would only repeat. */
    showHeading: Boolean = true,
    /**
     * A chip opens its pair in `RefPair`'s sheet, staged until Done, rather
     * than the write-through dialog. The compose Details stage opts in
     * (ComposeDetails.md); the other surfaces keep the dialog until their
     * own boards are built.
     */
    pairSheet: Boolean = false,
    /**
     * The composer's own drawing (`ComposeDetailsBody`): `FieldLabel`
     * `References`, each staged citation a [StagedReferenceRow], 6 apart, and
     * `+ Cite something` as the bare `sm` word (the door [onOpenPicker] opens).
     */
    staged: Boolean = false,
    /**
     * The section's data-node on a registered screen
     * (`composeDetails.references`): the section, its heading (`label`), each
     * staged chip (`stagedReference`, keyed by its position counted from 1)
     * and the add action then wear the registered paths. The finder and the
     * refusals keep their [testTagPrefix] tags.
     */
    node: DataNode? = null,
    /** The pair sheet's data-node where its board registers it (`composeDetails.pairSheet`, RefPair). */
    pairSheetNode: DataNode? = null,
    /**
     * `+ Cite something` opens the citation picker in the composer's place
     * (ReferencePicker; web #312/#341): given a door, the section draws it —
     * always, the cap being the picker's own line — and never the finder.
     * Null keeps the finder, on the surfaces whose boards draw no picker yet.
     */
    onOpenPicker: (() -> Unit)? = null,
    /** False where the host's own group wears [node] — its label and lines beside the section (the edit). */
    wearsRoot: Boolean = true,
) {
    Column(
        verticalArrangement = Arrangement.spacedBy(sectionGap(staged)),
        modifier = Modifier.fillMaxWidth().dataNode(node.takeIf { wearsRoot }),
    ) {
        if (showHeading) {
            SectionHeading(stringResource(R.string.content_references_heading), staged, node?.div("label"))
        }
        if (staged) {
            section.references.forEachIndexed { index, row ->
                StagedReferenceRow(
                    row = row,
                    onEdit = { onTuneReference(row.targetId) },
                    onRemove = { onRemoveReference(row.targetId) },
                    node = node?.div("stagedReference")?.keyed("${index + 1}"),
                    testTag = "${testTagPrefix}_reference_${row.targetId}",
                )
            }
            ReferenceErrors(section, testTagPrefix)
        } else if (section.references.isNotEmpty()) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.testTag("${testTagPrefix}_references"),
            ) {
                section.references.forEachIndexed { index, row ->
                    ReferenceChip(
                        label = referenceLabel(row.target),
                        supporting = referenceSupporting(row.target),
                        onClick = { onTuneReference(row.targetId) },
                        onRemove = { onRemoveReference(row.targetId) },
                        testTag = "${testTagPrefix}_reference_${row.targetId}",
                        node = node?.div("stagedReference")?.keyed("${index + 1}"),
                    )
                }
            }
            ReferenceErrors(section, testTagPrefix)
        }
        if (onOpenPicker != null) {
            InlineAction(
                text = "+ Cite something",
                onClick = onOpenPicker,
                size = InlineSize.Small,
                testTag = node?.div("add")?.tag ?: "${testTagPrefix}_reference_add",
            )
        } else if (section.capReached) {
            Text(
                stringResource(R.string.content_references_cap_reached, MAX_REFERENCES),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.testTag("${testTagPrefix}_references_cap"),
            )
        } else if (staged) {
            InlineAction(
                text = "+ Cite something",
                onClick = onOpenFinder,
                size = InlineSize.Small,
                testTag = node?.div("add")?.tag ?: "${testTagPrefix}_reference_add",
            )
        } else {
            TextButton(
                onClick = onOpenFinder,
                modifier = Modifier.testTag(node?.div("add")?.tag ?: "${testTagPrefix}_reference_add"),
            ) {
                Text(stringResource(R.string.content_references_add))
            }
        }
    }
    section.finder?.let { finder ->
        ReferenceFinderSheet(
            finder = finder,
            testTagPrefix = testTagPrefix,
            onQueryChange = onFinderQueryChange,
            onPick = onPickReference,
            onDismiss = onCloseFinder,
        )
    }
    section.references.firstOrNull { it.targetId == section.tuning }?.let { row ->
        if (pairSheet) {
            ReferencePairSheet(
                row = row,
                testTagPrefix = testTagPrefix,
                node = pairSheetNode,
                onDone = { relevance, support ->
                    onReferenceRelevanceChange(row.targetId, relevance)
                    onReferenceSupportChange(row.targetId, support)
                    onDoneTuningReference()
                },
                onDismiss = onDoneTuningReference,
            )
        } else {
            ReferenceParametersDialog(
                row = row,
                testTagPrefix = testTagPrefix,
                onRelevanceChange = { onReferenceRelevanceChange(row.targetId, it) },
                onSupportChange = { onReferenceSupportChange(row.targetId, it) },
                onDone = onDoneTuningReference,
            )
        }
    }
}

/**
 * The finder (D20). A query field and what resolved — nothing more,
 * because the interface itself is being designed. Resolution is
 * exact-match today and slice 2.7 replaces it behind the same query,
 * so the copy says what the field accepts rather than promising
 * search.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ReferenceFinderSheet(
    finder: ReferenceFinderState,
    testTagPrefix: String,
    onQueryChange: (String) -> Unit,
    onPick: (ReferenceCandidateRow) -> Unit,
    onDismiss: () -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier.testTag("${testTagPrefix}_finder"),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                stringResource(R.string.content_references_finder_title),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.testTag("${testTagPrefix}_finder_title"),
            )
            OutlinedTextField(
                value = finder.query,
                onValueChange = onQueryChange,
                label = { Text(stringResource(R.string.content_references_finder_field)) },
                supportingText = {
                    Text(stringResource(R.string.content_references_finder_hint))
                },
                singleLine = true,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("${testTagPrefix}_finder_query"),
            )
            when {
                finder.searching -> CircularProgressIndicator(
                    modifier = Modifier
                        .align(Alignment.CenterHorizontally)
                        .testTag("${testTagPrefix}_finder_searching"),
                )
                finder.failed -> ErrorLine(
                    R.string.content_references_finder_failed,
                    "${testTagPrefix}_finder_failed",
                )
                finder.foundNothing -> Text(
                    stringResource(R.string.content_references_finder_empty),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.testTag("${testTagPrefix}_finder_empty"),
                )
                else -> LazyColumn(modifier = Modifier.heightIn(max = 320.dp)) {
                    items(finder.candidates, key = { it.targetId }) { candidate ->
                        ListItem(
                            headlineContent = { Text(referenceLabel(candidate.target)) },
                            supportingContent = referenceSupporting(candidate.target)?.let {
                                { Text(it) }
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .clickable { onPick(candidate) }
                                .testTag("${testTagPrefix}_finder_candidate_${candidate.targetId}"),
                        )
                    }
                }
            }
            Row(
                horizontalArrangement = Arrangement.End,
                modifier = Modifier.fillMaxWidth(),
            ) {
                TextButton(
                    onClick = onDismiss,
                    modifier = Modifier.testTag("${testTagPrefix}_finder_cancel"),
                ) {
                    Text(stringResource(R.string.content_references_finder_cancel))
                }
            }
        }
    }
}

/**
 * One chip's two parameters. The dialog only closes the editor — every
 * change is already in the draft, and nothing here signs.
 *
 * Shared with [CitedSheet], which re-pairs a staged citation from the seal:
 * one pair editor, or the two surfaces would drift into two ways of moving
 * one pair.
 */
@Composable
internal fun ReferenceParametersDialog(
    row: ReferenceRow,
    testTagPrefix: String,
    onRelevanceChange: (Double) -> Unit,
    onSupportChange: (Double) -> Unit,
    onDone: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDone,
        modifier = Modifier.testTag("${testTagPrefix}_reference_params"),
        title = { Text(removedCitationName(row.target) ?: referenceLabel(row.target)) },
        text = {
            ReferenceParameterSliders(
                relevance = row.relevance,
                support = row.support,
                onRelevanceChange = onRelevanceChange,
                onSupportChange = onSupportChange,
                testTagPrefix = "${testTagPrefix}_reference_params",
            )
        },
        confirmButton = {
            TextButton(
                onClick = onDone,
                modifier = Modifier.testTag("${testTagPrefix}_reference_params_done"),
            ) {
                Text(stringResource(R.string.content_references_params_done))
            }
        },
    )
}

/**
 * What a target reads as. A mention shows the handle — it must resolve
 * against the actor's *current* one, which is why the body is never
 * parsed for it (D15) — and a quote shows its title or, lacking one, a
 * snippet.
 */
@Composable
internal fun referenceLabel(target: ReferenceTargetView?): String = when (target) {
    is ReferenceTargetView.Profile ->
        stringResource(R.string.reference_chip_mention, target.handle)
    // A removed target: the mark stands where the name stood (RefsSheet.md:11).
    is ReferenceTargetView.Content -> if (target.removed) {
        REMOVED_BY_AUTHOR
    } else {
        target.title?.takeIf { it.isNotBlank() }
            ?: target.snippet?.takeIf { it.isNotBlank() }
            ?: stringResource(R.string.reference_chip_untitled)
    }
    // The citation stands as a substrate fact whether or not this
    // instance can type its far end.
    null -> stringResource(R.string.reference_chip_unresolved)
}

/**
 * What a removed target's controls and its pair's sheet call it: its kind and
 * the mark, `Post, Removed by its author` — never the removed name
 * (RefPairEdit.md:17-21; copy-voice "A standing citation whose target was
 * removed"). Null for every live target.
 */
internal fun removedCitationName(target: ReferenceTargetView?): String? {
    if (target !is ReferenceTargetView.Content || !target.removed) return null
    val kind = when (target.kind) {
        ReferenceContentKind.POST -> "Post"
        ReferenceContentKind.COMMENT -> "Comment"
    }
    return "$kind, $REMOVED_BY_AUTHOR"
}

/** The author beside a quoted artifact; a mention is already its own name. */
@Composable
internal fun referenceSupporting(target: ReferenceTargetView?): String? = when (target) {
    is ReferenceTargetView.Content ->
        target.authorHandle?.takeUnless { target.removed }?.let { stringResource(R.string.reference_chip_mention, it) }
    else -> null
}

/**
 * Which destination a reference chip opens, or null when none exists — a
 * removed target opens nothing, because its name was the page's address
 * (RefsSheet.md:11).
 */
internal fun referenceRoute(target: ReferenceTargetView?): ReferenceDestination? = when (target) {
    is ReferenceTargetView.Profile -> ReferenceDestination.Profile(target.handle)
    is ReferenceTargetView.Content -> when {
        target.removed -> null
        target.kind == ReferenceContentKind.POST -> ReferenceDestination.Post(target.id)
        // A comment has no permalink — it is read inside the post that
        // carries it, so the chip lands there. When the walk ran out of
        // levels the chip renders without a destination rather than
        // guessing at one.
        else -> target.containingPostId?.let { ReferenceDestination.Post(it) }
    }
    null -> null
}

/** Where a reference chip's tap lands. */
internal sealed interface ReferenceDestination {
    data class Profile(val handle: String) : ReferenceDestination
    data class Post(val id: String) : ReferenceDestination
}

/** Verbatim, under the citations, on the one the server named — staged or as chips. */
@Composable
private fun ReferenceErrors(section: ReferenceSectionState, testTagPrefix: String) {
    section.references.forEach { row ->
        row.error?.let { message ->
            ErrorLine(message, "${testTagPrefix}_reference_error_${row.targetId}")
        }
    }
}
