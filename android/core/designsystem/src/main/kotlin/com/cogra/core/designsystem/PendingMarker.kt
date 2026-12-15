package com.cogra.core.designsystem

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource

/**
 * The honesty surface for content that has been authored and signed but
 * is not yet L1-final (design.md §9). Content shows in full to every
 * reader — nothing is greyed out or held back, only its place in the
 * order is not yet fixed — so this is a quiet line beside it and never
 * `error` colouring. It is words, not a colour: the meaning survives a
 * reader who sees no colour at all (design.md §10).
 */
@Composable
fun PendingMarker(
    testTag: String,
    modifier: Modifier = Modifier,
) {
    PendingMarker(text = stringResource(R.string.pending_settling), testTag = testTag, modifier = modifier)
}

/**
 * The same quiet line saying what something else waits on — the master's
 * `label` (`PendingMarker.jsx`): a kept pick's `Waiting for your key`, or
 * `Waiting for your review` (PadPending.md:5, PadPendingReview.md:5).
 */
@Composable
fun PendingMarker(
    text: String,
    testTag: String,
    modifier: Modifier = Modifier,
) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.testTag(testTag),
    )
}

/**
 * ONE `Still settling` PER CARD (PadPendingReview.md:23, KeptPicksSeal.md:35;
 * jakob 2026-12-11, A2 (b)): true inside a card whose own thing is itself
 * still settling, which wears its own marker; the opinion anchor's settling
 * line then never stands as a second. Provided by the card around its row.
 */
val LocalCardSettling = compositionLocalOf { false }
