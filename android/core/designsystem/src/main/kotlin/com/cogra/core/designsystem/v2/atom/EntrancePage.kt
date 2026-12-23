package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.CornerSize
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.Layout
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.ThemePreviews

/**
 * THE ENTRANCE'S PAGE (`SignIn.jsx`, `InviteEntry.jsx`, `JoinInvalid.jsx`;
 * jakob 2026-12-21, N6): [TaskPage]'s anatomy wearing the wash. The full
 * entry head stands behind the header, and the body is a sheet on `surface`
 * laid over the wash's foot.
 *
 * THE SHEET SCROLLS, THE HEADER AND THE WASH STAY. The ceremonies pin their
 * header (`design/readme.md` §4, *Browse collapses, task pins*), and the
 * header has no ground of its own here, so the sheet slides up over the wash
 * and is cut under the header instead of running through it. A sheet shorter
 * than the screen reaches its foot.
 *
 * A null [onBack] draws no arrow: the signed-out first screen has nothing
 * behind it.
 */
@Composable
fun EntrancePage(
    node: DataNode,
    title: String,
    onBack: (() -> Unit)?,
    lead: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Scaffold(
        modifier = Modifier.dataNodeSurface(),
        topBar = { PageHeader(onBack = onBack, node = node / "header") },
    ) { padding ->
        Box(Modifier.fillMaxSize()) {
            EntryHeadFull()
            BoxWithConstraints(
                Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .imePadding(),
            ) {
                val sheetHeight = (maxHeight - EntrySheetTop).coerceAtLeast(0.dp)
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                    Spacer(Modifier.height(EntrySheetTop))
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = sheetHeight)
                            .clip(
                                MaterialTheme.shapes.extraLarge.copy(
                                    bottomStart = CornerSize(0.dp),
                                    bottomEnd = CornerSize(0.dp),
                                ),
                            )
                            .background(MaterialTheme.colorScheme.surface)
                            .padding(start = Space.x6, end = Space.x6, top = Space.x6, bottom = Space.x8),
                    ) {
                        EntranceWords(node, title, lead)
                        content()
                    }
                }
            }
        }
    }
}

@Composable
private fun EntranceWords(node: DataNode, title: String, lead: String?) {
    Text(
        text = title,
        style = MaterialTheme.typography.headlineSmall,
        color = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier
            .fillMaxWidth()
            .semantics { heading() }
            .dataNode(node / "title"),
    )
    if (lead != null) {
        Text(
            text = lead,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = Space.x2)
                .dataNode(node / "body"),
        )
    }
}

/**
 * A way out of an entrance: the board's text button laid full width with its
 * words at the start and no padding (`SignIn.jsx`, `InviteEntry.jsx`:
 * `justifyContent: flex-start, padding: 0`), in the text button's ink. Its
 * drawn 40dp stays in the layout and it answers at 48 (`cg-hit`,
 * [hitTarget]), so the rows stand flush as the boards stack them instead of
 * each growing to its touch target.
 */
@Composable
fun EntranceWayOut(text: String, onClick: () -> Unit, testTag: String, modifier: Modifier = Modifier) {
    Box(
        contentAlignment = Alignment.CenterStart,
        modifier = modifier
            .fillMaxWidth()
            .testTag(testTag)
            .hitTarget(
                interactive = Modifier
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClick = onClick),
                drawnHeight = Layout.ButtonHeight,
            )
            .defaultMinSize(minHeight = Layout.ButtonHeight),
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.primary,
        )
    }
}

@ThemePreviews
@Composable
private fun EntrancePageDoor() {
    Cogra2PreviewTheme {
        EntrancePage(DataNode("inviteEntry"), "Enter your invite", onBack = {}, lead = "CoGra is invite-only.") {
            Spacer(Modifier.height(Space.x6))
            EntranceWayOut("Already have an account? Sign in", {}, testTag = "inviteEntry.signInDoor")
        }
    }
}
