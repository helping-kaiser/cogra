// How a legal text is put together on its page (`LegalPageBody`): the blocks
// before its sections, the sections, and the place each heading is addressed by.

package com.cogra.feature.legal

import org.intellij.markdown.MarkdownElementTypes
import org.intellij.markdown.MarkdownTokenTypes
import org.intellij.markdown.ast.ASTNode
import org.intellij.markdown.ast.findChildOfType
import org.intellij.markdown.flavours.gfm.GFMElementTypes

internal val SECTIONS = setOf(
    MarkdownElementTypes.ATX_1,
    MarkdownElementTypes.ATX_2,
    MarkdownElementTypes.SETEXT_1,
    MarkdownElementTypes.SETEXT_2,
)

internal val SUBHEADINGS = setOf(
    MarkdownElementTypes.ATX_3,
    MarkdownElementTypes.ATX_4,
    MarkdownElementTypes.ATX_5,
    MarkdownElementTypes.ATX_6,
)

private val LISTS = setOf(MarkdownElementTypes.ORDERED_LIST, MarkdownElementTypes.UNORDERED_LIST)

/** The nodes that hold no words of the text: its layout, its rules, and where its links point. */
internal val WORDLESS = setOf(
    MarkdownTokenTypes.EOL,
    MarkdownTokenTypes.WHITE_SPACE,
    MarkdownTokenTypes.BLOCK_QUOTE,
    MarkdownTokenTypes.LIST_BULLET,
    MarkdownTokenTypes.LIST_NUMBER,
    MarkdownTokenTypes.HORIZONTAL_RULE,
    MarkdownElementTypes.LINK_DEFINITION,
)

internal fun ASTNode.drawn(): List<ASTNode> = children.filterNot { it.type in WORDLESS }

/**
 * One top-level block. [name] is its registered one and [key] its place among
 * its own kind (`nodes.json`); [anchor] is a heading's place among all headings,
 * what a jump goes to.
 */
internal class LegalBlock(val node: ASTNode, val name: String?, val key: String, val anchor: Int?)

internal class LegalSection(val heading: LegalBlock, val blocks: List<LegalBlock>)

/** [anchors]: each heading's address in the page, as a link writes it after its `#`. */
internal class LegalOutline(
    val head: List<LegalBlock>,
    val sections: List<LegalSection>,
    val anchors: Map<String, Int>,
)

/**
 * What of the page stands above a text: how many blocks of each registered name,
 * and how many headings. A page of two texts counts through both.
 */
internal class LegalAbove(val blocks: Map<String, Int> = emptyMap(), val headings: Int = 0) {
    operator fun plus(outline: LegalOutline): LegalAbove {
        val counts = blocks.toMutableMap()
        val all = outline.head + outline.sections.flatMap { listOf(it.heading) + it.blocks }
        all.forEach { block -> block.name?.let { counts.merge(it, 1, Int::plus) } }
        return LegalAbove(counts, headings + outline.anchors.size)
    }
}

/**
 * The text's own list of contents is left out: the page's folded row stands in
 * its place (Terms.md:41). [words] are a heading's, without its marks.
 */
internal fun outlineOf(
    content: String,
    root: ASTNode,
    above: LegalAbove = LegalAbove(),
    words: (ASTNode) -> String,
): LegalOutline {
    val all = root.drawn()
    val own = all.indices.firstOrNull { index ->
        all[index].type in SECTIONS &&
            all.getOrNull(index + 1)?.listsOnlyJumps(content) == true &&
            all.getOrNull(index + 2).let { it == null || it.type in SECTIONS }
    }
    val counts = above.blocks.toMutableMap()
    val anchors = LinkedHashMap<String, Int>()
    val addresses = Addresses()
    val blocks = all.mapIndexedNotNull { index, node ->
        // Addressed even where it is not drawn, so a repeated heading keeps its number.
        val address = if (node.isHeading()) addresses.of(words(node)) else null
        if (own != null && (index == own || index == own + 1)) return@mapIndexedNotNull null
        val anchor = address?.let { (above.headings + anchors.size).also { place -> anchors[address] = place } }
        val name = node.registeredName()
        LegalBlock(node, name, key = name?.let { counts.merge(it, 1, Int::plus) }.toString(), anchor)
    }
    val starts = blocks.indices.filter { blocks[it].node.type in SECTIONS }
    return LegalOutline(
        head = blocks.take(starts.firstOrNull() ?: blocks.size),
        sections = starts.mapIndexed { index, start ->
            LegalSection(blocks[start], blocks.subList(start + 1, starts.getOrNull(index + 1) ?: blocks.size))
        },
        anchors = anchors,
    )
}

private fun ASTNode.isHeading(): Boolean = type in SECTIONS || type in SUBHEADINGS

private fun ASTNode.registeredName(): String? = when (type) {
    in SECTIONS -> "heading"
    in SUBHEADINGS -> "subheading"
    in LISTS -> "list"
    MarkdownElementTypes.PARAGRAPH -> "paragraph"
    MarkdownElementTypes.BLOCK_QUOTE -> "quote"
    GFMElementTypes.TABLE -> "table"
    else -> null
}

/** A list whose every item is a link into this page, and nothing beside it. */
private fun ASTNode.listsOnlyJumps(content: String): Boolean = type in LISTS && drawn().all { item ->
    val parts = item.drawn()
    parts.isNotEmpty() && parts.all { it.isOnlyAJump(content) || it.listsOnlyJumps(content) }
}

private fun ASTNode.isOnlyAJump(content: String): Boolean {
    if (type != MarkdownElementTypes.PARAGRAPH) return false
    val link = drawn().singleOrNull()?.takeIf { it.type == MarkdownElementTypes.INLINE_LINK } ?: return false
    return link.findChildOfType(MarkdownElementTypes.LINK_DESTINATION)?.destination(content)?.startsWith("#") == true
}

/**
 * The address GitHub gives a heading, the form the texts are drafted in: lower
 * case, its punctuation dropped, a hyphen for each space, and a number after a
 * heading that repeats (docs.github.com, "Basic writing and formatting syntax",
 * "Section links").
 */
private class Addresses {
    private val given = mutableSetOf<String>()

    fun of(words: String): String {
        val plain = words.lowercase().replace(PUNCTUATION, "").replace(' ', '-')
        val free = generateSequence(0) { it + 1 }
            .map { if (it == 0) plain else "$plain-$it" }
            .first { it !in given }
        given += free
        return free
    }

    private companion object {
        val PUNCTUATION = Regex("""[^\p{L}\p{M}\p{N}\p{Pc} -]""")
    }
}
