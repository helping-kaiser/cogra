// The task card, shared by every surface that stands one at a list's head:
// the shell's account cards (`feature:home`) and the feed's own (`feature:content`).

package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.NameInText
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.token.Space

/**
 * `TaskCard` (`_shared.jsx:622-671`): the task ring around the card's ground,
 * the title beside the mark, the body under it where there is one, then
 * [content]. [notice] puts it on the account-notice register (`tone="notice"`,
 * the olive split): the `tertiaryContainer` ground, and every ink inside the
 * panel's own — the board scopes `--primary`, `--outline`, `--on-surface` and
 * `--on-surface-variant` to `on-tertiary-container` (`_shared.jsx:633-641`), so
 * an outlined button, a field or a retry drawn inside reads in that pair.
 * Without it, the feed card's own ground (a card that only says how things
 * stand). [fallbackTag] names the card where no registered [node] does.
 */
@Composable
fun TaskCard(
    title: String,
    body: String?,
    node: DataNode?,
    notice: Boolean = true,
    fallbackTag: String? = null,
    content: @Composable () -> Unit = {},
) {
    val colors = MaterialTheme.colorScheme
    val ink = if (notice) colors.onTertiaryContainer else colors.onSurface
    val scoped = if (notice) {
        colors.copy(primary = ink, outline = ink, onSurface = ink, onSurfaceVariant = ink)
    } else {
        colors
    }
    val named = node ?: fallbackTag?.let { DataNode(it) }
    Column(
        verticalArrangement = Arrangement.spacedBy(Space.x3),
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(named)
            .clip(MaterialTheme.shapes.medium)
            .background(if (notice) colors.tertiaryContainer else colors.surfaceContainerHighest)
            .taskRing(taskRingColors(), MaterialTheme.shapes.medium)
            // The ring's 2dp stands inside the card's own 16 (`--ring-task-width`).
            .padding(Space.x4 + 2.dp),
    ) {
        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.x3)) {
            // TEXT THAT WRAPS (`_shared.jsx:803`, `:809`): a handle in the title or the
            // body is one unit.
            NameInText(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = ink,
                modifier = Modifier.weight(1f).dataNode(node?.div("title")),
            )
            CograMark(size = 20.dp, tint = if (notice) ink else colors.primary)
        }
        body?.let {
            NameInText(
                text = it,
                style = MaterialTheme.typography.bodyMedium,
                color = if (notice) ink else colors.onSurfaceVariant,
                modifier = Modifier.dataNode(node?.div("body")),
            )
        }
        MaterialTheme(colorScheme = scoped) { content() }
    }
}
