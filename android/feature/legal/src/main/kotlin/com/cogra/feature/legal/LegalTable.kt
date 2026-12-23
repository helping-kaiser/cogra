// A legal text's table, stacked at every width (`_shared.jsx` `LegalTable`;
// Privacy.md:61-63): the library's own sets its columns side by side.

package com.cogra.feature.legal

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import com.cogra.core.designsystem.v2.atom.Hairline
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.TypeTokens
import com.mikepenz.markdown.compose.components.MarkdownComponentModel
import org.intellij.markdown.ast.ASTNode
import org.intellij.markdown.ast.findChildOfType
import org.intellij.markdown.flavours.gfm.GFMElementTypes
import org.intellij.markdown.flavours.gfm.GFMTokenTypes

/** Each row a block: its first cell a bold line, every other cell under its column's name. */
@Composable
internal fun LegalTable(model: MarkdownComponentModel, inline: LegalInline) {
    val body = model.typography.table
    val lead = body.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = TypeTokens.LabelInTextWeight)
    val name = MaterialTheme.typography.labelMedium.copy(color = body.color, localeList = body.localeList)
    fun words(cell: ASTNode): AnnotatedString = inline.words(model.content, cell)
    val names = model.node.findChildOfType(GFMElementTypes.HEADER)?.cells().orEmpty().map(::words)
    Column(Modifier.fillMaxWidth()) {
        Hairline()
        model.node.children.filter { it.type == GFMElementTypes.ROW }.forEach { row ->
            val cells = row.cells()
            Column(
                modifier = Modifier.padding(vertical = Space.x3),
                verticalArrangement = Arrangement.spacedBy(Space.x2),
            ) {
                cells.firstOrNull()?.let { Text(words(it), style = lead) }
                // Heard as one: the column's name and what this row has under it.
                cells.drop(1).forEachIndexed { index, cell ->
                    Column(Modifier.semantics(mergeDescendants = true) {}) {
                        Text(names.getOrElse(index + 1) { AnnotatedString("") }, style = name)
                        Text(words(cell), style = body)
                    }
                }
            }
            Hairline()
        }
    }
}

private fun ASTNode.cells(): List<ASTNode> = children.filter { it.type == GFMTokenTypes.CELL }
