package com.cogra.core.designsystem.v2.atom

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.token.Layout
import com.cogra.core.designsystem.v2.token.Space

/**
 * A row that folds, the words behind it opening under it (`_shared.jsx`
 * `FoldRow`). The WHOLE row is the control, title and chevron together; a
 * hairline closes the row under whatever is open. It says whether it is open
 * through the platform's expand and collapse actions, which TalkBack reads.
 *
 * [node] names the row's parts: `row` with its `title` and `chevron`.
 * [body] stands while the row is [open] and names itself.
 */
@Composable
fun FoldRow(
    title: String,
    open: Boolean,
    onToggle: () -> Unit,
    node: DataNode,
    modifier: Modifier = Modifier,
    /** The title's own language where it is not the app's: a screen reader reads it in that voice. */
    titleLocales: LocaleList? = null,
    body: @Composable () -> Unit,
) {
    val turn by animateFloatAsState(if (open) HALF_TURN else 0f, label = "foldChevron")
    Column(modifier.fillMaxWidth().dataNode(node)) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = Layout.TouchTargetMin)
                .clickable(role = Role.Button, onClick = onToggle)
                .semantics {
                    heading()
                    val toggle = {
                        onToggle()
                        true
                    }
                    if (open) collapse(action = toggle) else expand(action = toggle)
                }
                .dataNode(node / "row")
                .padding(vertical = Space.x2),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.x3),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall.copy(localeList = titleLocales),
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier
                    .weight(1f)
                    .dataNode(node / "row" / "title"),
            )
            Icon(
                imageVector = Icons.Filled.ExpandMore,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .size(20.dp)
                    .rotate(turn)
                    .dataNode(node / "row" / "chevron"),
            )
        }
        if (open) body()
        Hairline()
    }
}

private const val HALF_TURN = 180f
