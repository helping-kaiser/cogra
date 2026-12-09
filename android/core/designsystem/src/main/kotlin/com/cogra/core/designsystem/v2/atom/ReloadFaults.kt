// THE TWO LINES A LIST SAYS WHEN A READ OF IT DID NOT ARRIVE WITH CONTENT ON
// SCREEN (round 83, part g items 8-10, part h H6): the refresh fault above the
// first thing shown, and the next page's quiet row ending the list. web's
// twins are the `refreshFault` rows of `feed-view.tsx`, `post-view.tsx` and
// `profile-view.tsx`, and the feed's `moreFault` row.

package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.R
import com.cogra.core.designsystem.dataNode

/**
 * A REFRESH THAT DID NOT ARRIVE WITH CONTENT ON SCREEN (`_shared.jsx`
 * `FeedFirstPage`'s `refreshFault`, the shape `PostDetail`, `ChronicleRows`
 * and `ProfileTabRefreshFault` draw with their own nouns): `TransportError`'s
 * line in the failure colour, then an outlined small `Retry`, 12dp apart on one
 * row. It stands above the first thing shown, which stays readable and live
 * under it; the line is announced politely, `TransportError`'s `role="alert"`
 * as this client's other error lines carry it ([com.cogra.core.designsystem.ErrorLine]).
 */
@Composable
fun RefreshFault(
    message: String,
    onRetry: () -> Unit,
    node: DataNode,
    modifier: Modifier = Modifier,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        modifier = modifier.fillMaxWidth().dataNode(node),
    ) {
        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier
                .weight(1f)
                .semantics { liveRegion = LiveRegionMode.Polite },
        )
        CograButton(
            text = stringResource(R.string.row_line_retry),
            onClick = onRetry,
            kind = ButtonKind.Outlined,
            size = ButtonSize.Compact,
            testTag = (node / "retry").tag,
        )
    }
}

/**
 * A NEXT PAGE THAT DID NOT ARRIVE ENDS THE LIST (`Feed`'s `load` = `more`,
 * `ProfileTabNextPage`, `PROFILE_TAB_FAULT`): `Couldn't load more — Retry`,
 * body-medium in the secondary ink, never the failure colour, the dash kept
 * from assistive technology as the board hides it, and `Retry` the master's
 * small inline action. The caller gives the inset its list owes.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MoreFault(
    onRetry: () -> Unit,
    node: DataNode,
    modifier: Modifier = Modifier,
) {
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
        modifier = modifier
            .fillMaxWidth()
            .semantics { liveRegion = LiveRegionMode.Polite }
            .dataNode(node),
    ) {
        val quiet = MaterialTheme.typography.bodyMedium
        val ink = MaterialTheme.colorScheme.onSurfaceVariant
        Text(stringResource(R.string.more_fault_line), style = quiet, color = ink)
        Text("—", style = quiet, color = ink, modifier = Modifier.clearAndSetSemantics {})
        InlineAction(
            text = stringResource(R.string.row_line_retry),
            onClick = onRetry,
            size = InlineSize.Small,
            node = node / "retry",
        )
    }
}
