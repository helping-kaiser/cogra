// The words inside one block of a legal text. The library's own inline pass
// leaves some out (raw HTML, a picture's description, a lone asterisk), and a
// legal text may lose its look but never a word, so this one stands in its
// annotator hook and answers for every node.

package com.cogra.feature.legal

import android.text.Html
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import com.mikepenz.markdown.utils.getUnescapedTextInNode
import org.intellij.markdown.MarkdownElementTypes
import org.intellij.markdown.MarkdownTokenTypes
import org.intellij.markdown.ast.ASTNode
import org.intellij.markdown.ast.findChildOfType
import org.intellij.markdown.ast.getTextInNode

/** The schemes a link leaves the app by: the browser's and the mail app's. */
private val OUTSIDE = setOf("http", "https", "mailto")

private const val STRONG_MARKS = 2

/** Writes a block's inline nodes; [definitions] are the text's own link definitions, by label. */
internal class LegalInline(
    private val definitions: Map<String, String>,
    private val linkStyles: TextLinkStyles,
) {
    /** [inLink]: the words already belong to a link, and a link holds no other. */
    fun write(into: AnnotatedString.Builder, content: String, node: ASTNode, inLink: Boolean = false) {
        when (node.type) {
            MarkdownElementTypes.EMPH ->
                into.withStyle(SpanStyle(fontStyle = FontStyle.Italic)) {
                    writeAll(into, content, node.children.inside(1), inLink)
                }
            MarkdownElementTypes.STRONG ->
                into.withStyle(SpanStyle(fontWeight = FontWeight.Bold)) {
                    writeAll(into, content, node.children.inside(STRONG_MARKS), inLink)
                }
            MarkdownElementTypes.CODE_SPAN ->
                into.append(node.getTextInNode(content).trim('`').trim().toString().replace('\n', ' '))
            // Nothing is loaded for a legal text: a picture is its description.
            MarkdownElementTypes.IMAGE ->
                writeAll(into, content, node.children.lastOrNull()?.linkWords().orEmpty(), inLink = true)
            MarkdownElementTypes.AUTOLINK -> writeAutolink(into, content, node, inLink)
            MarkdownElementTypes.INLINE_LINK,
            MarkdownElementTypes.FULL_REFERENCE_LINK,
            MarkdownElementTypes.SHORT_REFERENCE_LINK,
            -> writeLink(into, content, node, inLink)
            else ->
                if (node.children.isEmpty()) {
                    into.append(node.leafWords(content))
                } else {
                    writeAll(into, content, node.children, inLink)
                }
        }
    }

    private fun writeAll(into: AnnotatedString.Builder, content: String, nodes: List<ASTNode>, inLink: Boolean) =
        nodes.forEach { write(into, content, it, inLink) }

    private fun writeAutolink(into: AnnotatedString.Builder, content: String, node: ASTNode, inLink: Boolean) {
        val address = node.getTextInNode(content).toString().removeSurrounding("<", ">")
        val target = if (':' in address) address else "mailto:$address"
        writeLinked(into, target.takeUnless { inLink }) { into.append(address) }
    }

    private fun writeLink(into: AnnotatedString.Builder, content: String, node: ASTNode, inLink: Boolean) {
        val target = target(content, node)
        // A label nothing defines is no link at all: its brackets are the writer's own.
        val words = if (target == null) node.children else node.linkWords()
        writeLinked(into, target.takeUnless { inLink }) { writeAll(into, content, words, inLink = target != null) }
    }

    /**
     * A target inside the page (`#section`) or of any other scheme is plain
     * words: the page has no anchors to go to, and only the browser and the
     * mail app are handed an address.
     */
    private fun writeLinked(into: AnnotatedString.Builder, target: String?, words: () -> Unit) {
        if (target != null && target.substringBefore(':', "").lowercase() in OUTSIDE) {
            into.withLink(LinkAnnotation.Url(target, linkStyles)) { words() }
        } else {
            words()
        }
    }

    private fun target(content: String, node: ASTNode): String? =
        if (node.type == MarkdownElementTypes.INLINE_LINK) {
            node.findChildOfType(MarkdownElementTypes.LINK_DESTINATION)?.destination(content).orEmpty()
        } else {
            node.findChildOfType(MarkdownElementTypes.LINK_LABEL)?.let { definitions[it.label(content)] }
        }
}

/** Every link definition of the text by its label; the first of a label stands, as CommonMark rules. */
internal fun linkDefinitions(content: String, root: ASTNode): Map<String, String> = buildMap {
    root.children.filter { it.type == MarkdownElementTypes.LINK_DEFINITION }.forEach { definition ->
        val label = definition.findChildOfType(MarkdownElementTypes.LINK_LABEL)?.label(content)
        val target = definition.findChildOfType(MarkdownElementTypes.LINK_DESTINATION)?.destination(content)
        if (label != null && target != null && label !in this) put(label, target)
    }
}

private fun ASTNode.destination(content: String): String =
    getUnescapedTextInNode(content).removeSurrounding("<", ">")

private fun ASTNode.label(content: String): String =
    getTextInNode(content).toString().removeSurrounding("[", "]").trim().lowercase().replace(Regex("\\s+"), " ")

/** A link's words without their brackets. */
private fun ASTNode.linkWords(): List<ASTNode> =
    (findChildOfType(MarkdownElementTypes.LINK_TEXT) ?: findChildOfType(MarkdownElementTypes.LINK_LABEL))
        ?.children?.inside(1).orEmpty()

private fun List<ASTNode>.inside(marks: Int): List<ASTNode> = drop(marks).dropLast(marks)

/**
 * A single token as it reads. A line of the source ends in a space, unless the
 * writer broke the line on purpose; the spaces around a break and at either
 * end of the block are the source's layout and not the text's.
 */
private fun ASTNode.leafWords(content: String): String = when (type) {
    MarkdownTokenTypes.HARD_LINE_BREAK -> "\n"
    MarkdownTokenTypes.EOL -> if (sibling(-1)?.type == MarkdownTokenTypes.HARD_LINE_BREAK) "" else " "
    MarkdownTokenTypes.WHITE_SPACE -> if (sibling(-1).endsLine() || sibling(1).endsLine()) "" else " "
    MarkdownTokenTypes.BLOCK_QUOTE -> ""
    MarkdownTokenTypes.HTML_TAG -> getTextInNode(content).toString()
    else -> getUnescapedTextInNode(content).withEntitiesRead()
}

/** One character reference (`&nbsp;`, `&#167;`), which CommonMark reads as its character. */
private val ENTITY = Regex("&(?:#\\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);")

/** A name the platform does not know stays as typed. */
private fun String.withEntitiesRead(): String =
    replace(ENTITY) { Html.fromHtml(it.value, Html.FROM_HTML_MODE_LEGACY).toString() }

private val LINE_ENDS = setOf(
    MarkdownTokenTypes.EOL,
    MarkdownTokenTypes.HARD_LINE_BREAK,
    MarkdownTokenTypes.BLOCK_QUOTE,
)

private fun ASTNode?.endsLine(): Boolean = this == null || type in LINE_ENDS

private fun ASTNode.sibling(step: Int): ASTNode? =
    parent?.children?.let { siblings -> siblings.getOrNull(siblings.indexOf(this) + step) }
