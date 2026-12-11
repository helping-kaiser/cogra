// THE `Didn't sign` PAGE (DidntSign.md; `DidntSign.jsx`; nodes.json
// `DidntSign`). Every signed act whose surface was closed while it signed,
// and that did not go through, stands here as one row, and nowhere else. Its
// one door is the feed head's card (DidntSign.md:53).
//
// - THE TWIN OF `KeptPicksReview`: its header, its row's anatomy and its
//   spacing. A row is the staged row's shape (`StagedReference`): the mark of
//   what the act was about, its name, its kind and age, a state line when
//   there is something to say, and `Retry` in the trailing slot.
// - NEWEST FIRST, PER ACCOUNT (DidntSign.md:5; SignOutConfirm.md:41): the
//   signed-in account's rows alone, keyed by place from 1.
// - RETRY (DidntSign.md:25-31, :45; `DidntSignRetries`): past 200ms with no
//   answer the row reads `Signing…` and its Retry goes until it answers;
//   taken, the row leaves and the act's own landing snackbar shows; not
//   through again, `That didn't sign.` and Retry stands again, never a
//   snackbar. One Retry at a time.
// - NO CONTROL GIVES A ROW UP (DidntSign.md:47): Back signs nothing and
//   drops nothing; the last row leaving leaves `Nothing here yet.` (:49).
//
// web's twin is `web/src/app/(app)/didnt-sign/didnt-sign-view.tsx`.

package com.cogra.feature.content.didntsign

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.LineFace
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.atom.EmptyState
import com.cogra.core.designsystem.v2.atom.InlineAction
import com.cogra.core.designsystem.v2.atom.InlineSize
import com.cogra.core.designsystem.v2.atom.MarkKind
import com.cogra.core.designsystem.v2.atom.NodeMark
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.feature.content.R
import com.cogra.core.designsystem.R as DesignR

/** The page's registered prefix (`nodes.json` `DidntSign`). */
internal val DIDNT_SIGN = DataNode("didntSign")

/** A row's mark: 32, the staged row's (`NodeMark`'s default). */
private val MARK = 32.dp

/** The kept batch's face in its tile (`Icon name="sentiment_neutral" size={18}`). */
private val KEPT_FACE = 18.dp

/** What the page hands back up: the way out, a row's door, and the act's own landing snackbar. */
class DidntSignActions(
    val onBack: () -> Unit,
    val onRetry: (rowId: String) -> Unit,
    val onOpen: (DidntSignDoor) -> Unit,
)

@Composable
fun DidntSignRoute(
    onBack: () -> Unit,
    onOpenEditProfile: () -> Unit,
    onAnnounce: (String) -> Unit,
    viewModel: DidntSignViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    // The act's own landing snackbar, said on the shell's snackbar so it
    // outlives the page (DidntSign.md:29); consumed once.
    LaunchedEffect(state.snackbar) {
        val line = state.snackbar ?: return@LaunchedEffect
        onAnnounce(line)
        viewModel.onSnackbarShown()
    }
    DidntSignScreen(
        state = state,
        actions = DidntSignActions(
            onBack = onBack,
            onRetry = viewModel::onRetry,
            onOpen = { door ->
                when (door) {
                    DidntSignDoor.EDIT_PROFILE -> onOpenEditProfile()
                }
            },
        ),
    )
}

/**
 * The page. The header's arrow and the system's Back close it to where it was
 * opened from, and nothing is signed or dropped (DidntSign.md:51).
 */
@Composable
fun DidntSignScreen(state: DidntSignUiState, actions: DidntSignActions) {
    BackHandler(onBack = actions.onBack)
    Column(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.surface)
            .dataNodeSurface(),
    ) {
        PageHeader(
            title = stringResource(R.string.content_didnt_sign_header),
            onBack = actions.onBack,
            backContentDescription = stringResource(R.string.content_didnt_sign_back),
            node = DIDNT_SIGN / "header",
        )
        // The board's body: 8 24 24, its list 8 apart.
        val rows = state.rows ?: return@Column
        Column(
            verticalArrangement = Arrangement.spacedBy(Space.x2),
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(start = Space.x6, end = Space.x6, top = Space.x2, bottom = Space.x6),
        ) {
            if (rows.isEmpty()) {
                // `DidntSign.jsx` draws the empty state once per `rows` value, keyed `empty`.
                EmptyState(
                    testTag = (DIDNT_SIGN / "empty").tag,
                    title = stringResource(R.string.content_didnt_sign_empty),
                    node = (DIDNT_SIGN / "empty").keyed("empty"),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            rows.forEachIndexed { index, row ->
                UnsignedRow(
                    row = row,
                    busy = row.id == state.running,
                    node = (DIDNT_SIGN / "unsigned").keyed("${index + 1}"),
                    actions = actions,
                )
            }
        }
    }
}

/**
 * ONE ROW (`DidntSignRow`): min 48, `8 12` padding, 8 between the mark, the
 * name over its kind and age and its state line, and `Retry`; the highest
 * tone. A row whose body opens something is one button that adds no name of
 * its own (`StagedReference`'s pressable form), `Retry` its own control.
 */
@Composable
private fun UnsignedRow(row: DidntSignRowUi, busy: Boolean, node: DataNode, actions: DidntSignActions) {
    // Past 200ms with no answer the row reads `Signing…` and Retry goes (:27).
    val waiting = rememberParticiple(busy)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(node)
            .defaultMinSize(minHeight = 48.dp)
            .clip(MaterialTheme.shapes.small)
            .background(MaterialTheme.colorScheme.surfaceContainerHighest)
            .padding(horizontal = Space.x3, vertical = Space.x2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        val door = row.door
        val body = Modifier.weight(1f).let { base ->
            if (door == null) {
                base
            } else {
                base.clip(MaterialTheme.shapes.small).clickable(role = Role.Button) { actions.onOpen(door) }
            }
        }
        Row(
            modifier = body,
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.x2),
        ) {
            RowBody(row, waiting, node)
        }
        if (row.retry && !waiting) {
            InlineAction(
                text = stringResource(DesignR.string.row_line_retry),
                // The running row's Retry is inert until it answers, never dimmed.
                onClick = { actions.onRetry(row.id) },
                enabled = !busy,
                size = InlineSize.Small,
                node = node / "retry",
            )
        }
    }
}

@Composable
private fun RowScope.RowBody(row: DidntSignRowUi, waiting: Boolean, node: DataNode) {
    Mark(row.mark, row.name, node / "mark")
    Column(Modifier.weight(1f)) {
        Text(
            text = row.name,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.fillMaxWidth().dataNode(node / "name"),
        )
        Text(
            text = row.kindLine,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.fillMaxWidth().dataNode(node / "kind"),
        )
        StateLine(if (waiting) DidntSignLine.SIGNING else row.line, node / "state")
    }
}

/**
 * `didntSign.unsigned.state`: drawn only when there is something to say —
 * the row's own wait in the pending marker's quiet register, announced as a
 * status; a failure in the failure voice, announced as an alert.
 */
@Composable
private fun StateLine(line: DidntSignLine?, node: DataNode) {
    line ?: return
    val quiet = line == DidntSignLine.SIGNING
    Text(
        text = stringResource(line.words),
        style = MaterialTheme.typography.bodySmall,
        color = if (quiet) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(node)
            .semantics { liveRegion = if (quiet) LiveRegionMode.Polite else LiveRegionMode.Assertive },
    )
}

/**
 * The row's mark (`DidntSign.jsx`): a post's cover, a comment's glyph, a
 * person's circle — each `NodeMark` on the staged row's ground — or the kept
 * batch's tile, the neutral face on the card tone. Decorative: the name says
 * what the act was about.
 */
@Composable
private fun Mark(mark: DidntSignMark, name: String, node: DataNode) {
    val decorative = Modifier.dataNode(node).clearAndSetSemantics { }
    when (mark) {
        is DidntSignMark.Cover -> NodeMark(MarkKind.POST, name, mark.url, decorative, onCard = true)
        DidntSignMark.Comment -> NodeMark(MarkKind.COMMENT, name, null, decorative, onCard = true)
        is DidntSignMark.Person ->
            NodeMark(MarkKind.PERSON, mark.handle.removePrefix("@"), mark.avatarUrl, decorative, onCard = true)
        DidntSignMark.KeptBatch -> Box(
            contentAlignment = Alignment.Center,
            modifier = decorative
                .size(MARK)
                .clip(MaterialTheme.shapes.small)
                .background(MaterialTheme.colorScheme.surfaceContainerHigh),
        ) {
            LineFace(ink = MaterialTheme.colorScheme.onSurfaceVariant, size = KEPT_FACE)
        }
    }
}
