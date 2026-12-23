package com.cogra.feature.legal

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.style.TextDecoration
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.FoldRow
import com.cogra.core.designsystem.v2.atom.hitTarget
import com.cogra.core.designsystem.v2.token.Layout
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.legal.LegalText

/** Its own words follow the text it stands on, never the app's language. */
internal fun isGerman(language: String): Boolean = language.substringBefore('-').equals("de", ignoreCase = true)

/** One quiet line naming the other language in that language (Terms.md:29-31). */
@Composable
internal fun LegalLanguageLine(other: LegalText, onClick: () -> Unit, node: DataNode) = DisableSelection {
    val style = MaterialTheme.typography.bodyMedium
    Text(
        text = stringResource(if (isGerman(other.language)) R.string.legal_in_german else R.string.legal_in_english),
        style = style.copy(localeList = LocaleList(other.language), textDecoration = TextDecoration.Underline),
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .padding(top = Space.x2)
            .hitTarget(
                interactive = Modifier.clickable(role = Role.Button, onClick = onClick).dataNode(node),
                drawnHeight = Space.x5,
            ),
    )
}

/** The text's contents in one folded row: each of its [sections] is a way to it (Terms.md:39-47). */
@Composable
internal fun LegalContents(
    sections: List<String>,
    language: String,
    open: Boolean,
    onToggle: () -> Unit,
    onJump: (Int) -> Unit,
    node: DataNode,
) = DisableSelection {
    val locales = LocaleList(language)
    FoldRow(
        title = stringResource(if (isGerman(language)) R.string.legal_contents_german else R.string.legal_contents),
        open = open,
        onToggle = onToggle,
        node = node,
        titleLocales = locales,
    ) {
        Column(Modifier.fillMaxWidth().dataNode(node / "list")) {
            sections.forEachIndexed { index, heading ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .defaultMinSize(minHeight = Layout.TouchTargetMin)
                        .clickable(role = Role.Button) { onJump(index) }
                        .dataNode((node / "list" / "jump").keyed("${index + 1}"))
                        .padding(vertical = Space.x1),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = heading,
                        style = MaterialTheme.typography.bodyMedium.copy(localeList = locales),
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                }
            }
        }
    }
}
