// A legal text's table. The library frames it, sideways scroll included; its
// rows are drawn here because the library's own cut every cell to one line.

package com.cogra.feature.legal

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import com.cogra.core.designsystem.v2.token.Space
import com.mikepenz.markdown.compose.components.MarkdownComponentModel
import com.mikepenz.markdown.compose.elements.MarkdownDivider
import com.mikepenz.markdown.compose.elements.MarkdownTable
import com.mikepenz.markdown.compose.elements.MarkdownTableBasicText
import org.intellij.markdown.ast.ASTNode
import org.intellij.markdown.ast.findChildOfType
import org.intellij.markdown.ast.getTextInNode
import org.intellij.markdown.flavours.gfm.GFMTokenTypes

@Composable
internal fun LegalTable(model: MarkdownComponentModel) {
    val columns = remember(model.node, model.content) { columnAlignments(model.content, model.node) }
    val header = MaterialTheme.typography.labelLarge.copy(
        color = MaterialTheme.colorScheme.onSurface,
        localeList = model.typography.table.localeList,
    )
    MarkdownTable(
        content = model.content,
        node = model.node,
        style = model.typography.table,
        headerBlock = { content, row, _, _ -> LegalRow(content, row, header, columns) },
        rowBlock = { content, row, _, style ->
            LegalRow(content, row, style, columns)
            MarkdownDivider()
        },
    )
}

@Composable
private fun LegalRow(content: String, row: ASTNode, style: TextStyle, columns: List<TextAlign>) {
    val cells = row.children.filter { it.type == GFMTokenTypes.CELL }
    Row(Modifier.fillMaxWidth()) {
        columns.forEachIndexed { index, align ->
            // The cell's words fill its column, or an alignment would have nothing to align in.
            Box(
                modifier = Modifier
                    .weight(1f)
                    .padding(top = Space.x2, bottom = Space.x2, end = Space.x4),
                propagateMinConstraints = true,
            ) {
                val cell = cells.getOrNull(index)
                if (cell == null) {
                    Spacer(Modifier)
                } else {
                    MarkdownTableBasicText(
                        content = content,
                        cell = cell,
                        style = style.copy(textAlign = align),
                        maxLines = Int.MAX_VALUE,
                        overflow = TextOverflow.Clip,
                    )
                }
            }
        }
    }
}

/** One alignment per column, from the colons of the line under the header (`:---`, `:---:`, `---:`). */
internal fun columnAlignments(content: String, table: ASTNode): List<TextAlign> =
    table.findChildOfType(GFMTokenTypes.TABLE_SEPARATOR)
        ?.getTextInNode(content)
        ?.split('|')
        ?.map { it.trim() }
        ?.filter { it.isNotEmpty() }
        ?.map { rule ->
            when {
                rule.startsWith(':') && rule.endsWith(':') -> TextAlign.Center
                rule.endsWith(':') -> TextAlign.End
                else -> TextAlign.Start
            }
        }
        .orEmpty()
