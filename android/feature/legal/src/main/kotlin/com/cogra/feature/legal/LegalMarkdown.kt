// A legal text drawn from its Markdown: CommonMark plus GFM's tables, the set
// the web draws. Parsing and drawing are the library's; its blocks are styled
// here, and what a legal text has no drawing for keeps its words as plain text.

package com.cogra.feature.legal

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.legal.LegalText
import com.mikepenz.markdown.compose.LocalMarkdownComponents
import com.mikepenz.markdown.compose.Markdown
import com.mikepenz.markdown.compose.MarkdownElement
import com.mikepenz.markdown.compose.components.MarkdownComponentModel
import com.mikepenz.markdown.compose.components.MarkdownComponents
import com.mikepenz.markdown.compose.components.markdownComponents
import com.mikepenz.markdown.compose.elements.MarkdownBulletList
import com.mikepenz.markdown.compose.elements.MarkdownOrderedList
import com.mikepenz.markdown.compose.elements.MarkdownParagraph
import com.mikepenz.markdown.compose.elements.listDepth
import com.mikepenz.markdown.model.DefaultMarkdownColors
import com.mikepenz.markdown.model.DefaultMarkdownTypography
import com.mikepenz.markdown.model.MarkdownTypography
import com.mikepenz.markdown.model.State
import com.mikepenz.markdown.model.markdownAnimations
import com.mikepenz.markdown.model.markdownAnnotator
import com.mikepenz.markdown.model.markdownDimens
import com.mikepenz.markdown.model.markdownPadding
import org.intellij.markdown.MarkdownElementTypes
import org.intellij.markdown.MarkdownTokenTypes
import org.intellij.markdown.ast.ASTNode
import org.intellij.markdown.ast.getTextInNode
import org.intellij.markdown.flavours.commonmark.CommonMarkFlavourDescriptor
import org.intellij.markdown.flavours.gfm.GFMMarkerProcessor
import org.intellij.markdown.parser.MarkdownParser
import org.intellij.markdown.parser.MarkerProcessor
import org.intellij.markdown.parser.MarkerProcessorFactory
import org.intellij.markdown.parser.ProductionHolder
import org.intellij.markdown.parser.constraints.CommonMarkdownConstraints
import org.intellij.markdown.parser.sequentialparsers.EmphasisLikeParser
import org.intellij.markdown.parser.sequentialparsers.SequentialParser
import org.intellij.markdown.parser.sequentialparsers.SequentialParserManager
import org.intellij.markdown.parser.sequentialparsers.impl.AutolinkParser
import org.intellij.markdown.parser.sequentialparsers.impl.BacktickParser
import org.intellij.markdown.parser.sequentialparsers.impl.EmphStrongDelimiterParser
import org.intellij.markdown.parser.sequentialparsers.impl.ImageParser
import org.intellij.markdown.parser.sequentialparsers.impl.InlineLinkParser
import org.intellij.markdown.parser.sequentialparsers.impl.ReferenceLinkParser

/**
 * CommonMark with GFM's tables and nothing else of GFM: its dollar signs open
 * formulas and its bare tildes strike words out, and a legal text means both
 * as they are written. The inline parsers are the flavour's own list, with the
 * mail addresses CommonMark counts among its autolinks and the library leaves out.
 */
private object LegalFlavour : CommonMarkFlavourDescriptor() {
    override val markerProcessorFactory: MarkerProcessorFactory = object : MarkerProcessorFactory {
        override fun createMarkerProcessor(productionHolder: ProductionHolder): MarkerProcessor<*> =
            GFMMarkerProcessor(productionHolder, CommonMarkdownConstraints.BASE)
    }

    override val sequentialParserManager = object : SequentialParserManager() {
        override fun getParserSequence(): List<SequentialParser> = listOf(
            AutolinkParser(listOf(MarkdownTokenTypes.AUTOLINK, MarkdownTokenTypes.EMAIL_AUTOLINK)),
            BacktickParser(),
            ImageParser(),
            InlineLinkParser(),
            ReferenceLinkParser(),
            EmphasisLikeParser(EmphStrongDelimiterParser()),
        )
    }
}

/** A text the parser stumbles on comes back whole as one paragraph (`assertionsEnabled = false`). */
internal fun parseLegal(body: String): ASTNode =
    MarkdownParser(LegalFlavour, assertionsEnabled = false).buildMarkdownTreeFromString(body)

@Composable
internal fun LegalMarkdown(text: LegalText, modifier: Modifier = Modifier) {
    val tree = remember(text.body) { parseLegal(text.body) }
    val typography = legalTypography(text.language)
    val inline = remember(tree, typography) { LegalInline(linkDefinitions(text.body, tree), typography.textLink) }
    Markdown(
        state = State.Success(node = tree, content = text.body, linksLookedUp = false),
        colors = DefaultMarkdownColors(
            text = MaterialTheme.colorScheme.onSurfaceVariant,
            codeBackground = Color.Transparent,
            inlineCodeBackground = Color.Transparent,
            dividerColor = MaterialTheme.colorScheme.outlineVariant,
            tableBackground = Color.Transparent,
        ),
        typography = typography,
        modifier = modifier.fillMaxWidth(),
        // A nested list is indented by the item it stands in.
        padding = markdownPadding(
            block = 0.dp,
            list = 0.dp,
            listItemTop = Space.x1,
            listItemBottom = 0.dp,
            listIndent = 0.dp,
        ),
        dimens = markdownDimens(tableCellWidth = TableColumn),
        annotator = remember(inline) {
            markdownAnnotator { content, node ->
                inline.write(this, content, node)
                true
            }
        },
        components = LegalComponents,
        animations = markdownAnimations(animateTextSize = { this }),
        success = { state, components, column ->
            Column(column) { LegalBlocks(state.node.children, state.content, components) }
        },
    )
}

/** The page's three voices: a section's heading, a lower heading, and the text (`LegalPageBody`). */
@Composable
private fun legalTypography(language: String): MarkdownTypography {
    val scheme = MaterialTheme.colorScheme
    // The text's own language, which need not be the app's: a screen reader reads it in that voice.
    val locales = remember(language) { LocaleList(language) }
    val body = MaterialTheme.typography.bodyMedium.copy(color = scheme.onSurfaceVariant, localeList = locales)
    val section = MaterialTheme.typography.titleSmall.copy(color = scheme.onSurface, localeList = locales)
    val lower = section.copy(color = scheme.onSurfaceVariant)
    val link = TextLinkStyles(SpanStyle(color = scheme.primary, textDecoration = TextDecoration.Underline))
    return remember(body, section, lower, link) {
        DefaultMarkdownTypography(
            h1 = section,
            h2 = section,
            h3 = lower,
            h4 = lower,
            h5 = lower,
            h6 = lower,
            text = body,
            code = body,
            inlineCode = body,
            quote = body,
            paragraph = body,
            ordered = body,
            bullet = body,
            list = body,
            textLink = link,
            table = body,
        )
    }
}

private val SECTIONS = setOf(
    MarkdownElementTypes.ATX_1,
    MarkdownElementTypes.ATX_2,
    MarkdownElementTypes.SETEXT_1,
    MarkdownElementTypes.SETEXT_2,
)

/** The nodes that hold no words of the text: its layout, its rules, and where its links point. */
private val WORDLESS = setOf(
    MarkdownTokenTypes.EOL,
    MarkdownTokenTypes.WHITE_SPACE,
    MarkdownTokenTypes.BLOCK_QUOTE,
    MarkdownTokenTypes.LIST_BULLET,
    MarkdownTokenTypes.LIST_NUMBER,
    MarkdownTokenTypes.HORIZONTAL_RULE,
    MarkdownElementTypes.LINK_DEFINITION,
)

/** Blocks one under the other: 16dp above a section, 8dp above anything inside one. */
@Composable
private fun LegalBlocks(nodes: List<ASTNode>, content: String, components: MarkdownComponents) {
    nodes.filterNot { it.type in WORDLESS }.forEachIndexed { index, node ->
        val gap = when {
            index == 0 -> 0.dp
            node.type in SECTIONS -> Space.x4
            else -> Space.x2
        }
        Column(Modifier.padding(top = gap)) {
            MarkdownElement(node, components, content, includeSpacer = false)
        }
    }
}

/** A table's least column: two always stand side by side on the narrowest phone; a wider table scrolls. */
private val TableColumn = 120.dp

/** The number's or the bullet's own column. */
private val MarkerWidth = Space.x6

private val LegalComponents = markdownComponents(
    paragraph = { model ->
        MarkdownParagraph(
            content = model.content,
            node = model.node,
            modifier = Modifier.padding(top = if (model.node.followsInItem()) Space.x2 else 0.dp),
            style = model.typography.paragraph,
        )
    },
    orderedList = { model ->
        MarkdownOrderedList(
            content = model.content,
            node = model.node,
            style = model.typography.ordered,
            depth = model.listDepth,
            markerModifier = { Modifier.widthIn(min = MarkerWidth) },
        )
    },
    unorderedList = { model ->
        MarkdownBulletList(
            content = model.content,
            node = model.node,
            style = model.typography.bullet,
            depth = model.listDepth,
            markerModifier = { Modifier.widthIn(min = MarkerWidth) },
        )
    },
    table = { model -> LegalTable(model) },
    blockQuote = { model ->
        Column { LegalBlocks(model.node.children, model.content, LocalMarkdownComponents.current) }
    },
    codeFence = { model -> PlainWords(model, model.node.codeLines(model.content)) },
    codeBlock = { model -> PlainWords(model, model.node.codeLines(model.content)) },
    horizontalRule = {},
    // Raw HTML among them: its characters are shown as they were typed, never read as markup.
    custom = { type, model ->
        if (type !in WORDLESS) PlainWords(model, model.node.getTextInNode(model.content).toString().trim())
    },
)

/** A paragraph that is not its list item's first. */
private fun ASTNode.followsInItem(): Boolean {
    val item = parent?.takeIf { it.type == MarkdownElementTypes.LIST_ITEM } ?: return false
    return item.children.first { it.type == MarkdownElementTypes.PARAGRAPH } !== this
}

/** A code block's lines, without the fence around them. */
private fun ASTNode.codeLines(content: String): String = children
    .filter { it.type == MarkdownTokenTypes.CODE_FENCE_CONTENT || it.type == MarkdownTokenTypes.CODE_LINE }
    .joinToString("\n") { it.getTextInNode(content).toString().trim() }

@Composable
private fun PlainWords(model: MarkdownComponentModel, words: String) = Text(words, style = model.typography.text)
