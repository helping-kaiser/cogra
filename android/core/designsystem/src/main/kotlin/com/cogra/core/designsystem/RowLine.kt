// THE ROW LINE (design/components/honesty/TransportError.jsx, `SigningPending`'s
// `row` form; RowSigning.md; the failure pack, jakob 2026-09-30 and
// 2026-10-01): the one line a target's own row carries for what happened to a
// gesture made on it — under the face, in the slot the pending marker uses, on
// one line, because the row is one line of controls by rule. web's twin is
// `web/src/lib/ui/row-line.tsx`.

package com.cogra.core.designsystem

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.atom.InlineAction
import com.cogra.core.designsystem.v2.atom.InlineSize

/**
 * The line in one of its [RowLineState]s. A failure is announced as an alert (an assertive live region), NEVER a
 * snackbar — the Snackbar charter keeps that for confirmations — and it
 * stands until Retry, another act on the same anchor, or the surface's next
 * fresh load, never on a timer.
 *
 * On an olive notice card the failure and its `Retry` read in the card's own
 * [ink], never the error colour (`TaskCard`'s `NOTICE_INKS`; ApplicantFeed.md:55,
 * :63); elsewhere [ink] is left unspecified and the failure voice stands.
 */
@Composable
fun RowLine(
    state: RowLineState,
    testTag: String,
    modifier: Modifier = Modifier,
    ink: Color = Color.Unspecified,
    /** The tag `Retry` wears; a registered surface passes its own path. */
    retryTag: String = "${testTag}_retry",
) {
    when (state) {
        RowLineState.Signing -> QuietLine(stringResource(R.string.row_line_signing), testTag, modifier)

        RowLineState.Removing -> QuietLine(stringResource(R.string.row_line_removing), testTag, modifier)

        is RowLineState.Waiting -> QuietLine(state.words, testTag, modifier)

        is RowLineState.DidntSign ->
            FailureLine(stringResource(R.string.row_line_didnt_sign), state.onRetry, testTag, retryTag, modifier, ink)

        is RowLineState.DidntGoThrough -> {
            val words = stringResource(R.string.row_line_didnt_go_through)
            FailureLine(words, state.onRetry, testTag, retryTag, modifier, ink)
        }
    }
}

/** A wait on the row: the pending marker's quiet register, one line, announced politely. */
@Composable
private fun QuietLine(words: String, testTag: String, modifier: Modifier) {
    Text(
        text = words,
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        maxLines = 1,
        modifier = modifier
            .testTag(testTag)
            .semantics { liveRegion = LiveRegionMode.Polite },
    )
}

@Composable
private fun FailureLine(
    words: String,
    onRetry: () -> Unit,
    testTag: String,
    retryTag: String,
    modifier: Modifier,
    ink: Color,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        modifier = modifier
            .testTag(testTag)
            .semantics(mergeDescendants = false) { liveRegion = LiveRegionMode.Assertive },
    ) {
        Text(
            text = words,
            style = MaterialTheme.typography.labelSmall,
            color = ink.takeOrElse { MaterialTheme.colorScheme.error },
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        // `Retry` is the master's small inline action: the line's own type,
        // answering at 48 without growing the line (`SigningPending` `row`).
        InlineAction(
            text = stringResource(R.string.row_line_retry),
            onClick = onRetry,
            size = InlineSize.Small,
            testTag = retryTag,
            color = ink,
        )
    }
}
