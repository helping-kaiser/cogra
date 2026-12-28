// THE GROUP WITH A "?" (Settings.md:25; `SettingsGroup`'s `help` in
// `SettingsRow.jsx`): `Giving an opinion` and `Reading`, the two sections
// whose background stands behind a mark instead of on the page.

package com.cogra.feature.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.HelpDialog
import com.cogra.core.designsystem.v2.atom.HelpDot
import com.cogra.core.designsystem.v2.atom.QuietNote
import com.cogra.core.designsystem.v2.atom.SettingsGroup
import com.cogra.core.designsystem.v2.token.Space

/**
 * A settings group whose heading ends in the house "?". The mark opens
 * [help] in a plain dialog titled by the heading, and is named by it.
 *
 * The shared [SettingsGroup] draws its heading alone, so the heading's row
 * and the footnote are drawn here, on the shared group's own insets, and it
 * draws the rows.
 */
@Composable
internal fun SettingsHelpGroup(
    label: String,
    help: String,
    rows: List<@Composable () -> Unit>,
    node: DataNode,
    dialogTag: String,
    footnote: String? = null,
) {
    var open by rememberSaveable { mutableStateOf(false) }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(node)
            .semantics { isTraversalGroup = true },
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(bottom = Space.x2),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.x2),
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .weight(1f)
                    .padding(horizontal = Space.x4)
                    .semantics { heading() }
                    .dataNode(node / "label"),
            )
            HelpDot(onHelp = { open = true }, contentDescription = label, testTag = (node / "help").tag)
        }
        SettingsGroup(rows = rows)
        if (footnote != null) {
            QuietNote(
                text = footnote,
                modifier = Modifier
                    .padding(start = Space.x4, end = Space.x4, top = Space.x2)
                    .dataNode(node / "footnote"),
            )
        }
    }
    if (open) {
        HelpDialog(title = label, paragraphs = listOf(help), onClose = { open = false }, testTag = dialogTag)
    }
}
