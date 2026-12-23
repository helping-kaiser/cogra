// A legal text drawn from its Markdown: CommonMark plus GFM's tables, the set
// the web draws. Parsing and drawing are the library's; its blocks are styled
// here, and what a legal text has no drawing for keeps its words as plain text.

package com.cogra.feature.legal

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.TypeTokens
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.mikepenz.markdown.compose.LocalBulletListHandler
import com.mikepenz.markdown.compose.LocalMarkdownComponents
import com.mikepenz.markdown.compose.LocalMarkdownTypography
import com.mikepenz.markdown.compose.Markdown
import com.mikepenz.markdown.compose.MarkdownElement
import com.mikepenz.markdown.compose.components.MarkdownComponent
import com.mikepenz.markdown.compose.components.MarkdownComponentModel
import com.mikepenz.markdown.compose.components.MarkdownComponents
import com.mikepenz.markdown.compose.components.markdownComponents
import com.mikepenz.markdown.compose.elements.MarkdownBulletList
import com.mikepenz.markdown.compose.elements.MarkdownOrderedList
import com.mikepenz.markdown.compose.elements.listDepth
import com.mikepenz.markdown.model.BulletHandler
import com.mikepenz.markdown.model.DefaultMarkdownColors
import com.mikepenz.markdown.model.DefaultMarkdownTypography
import com.mikepenz.markdown.model.MarkdownColors
import com.mikepenz.markdown.model.MarkdownTypography
import com.mikepenz.markdown.model.State
import com.mikepenz.markdown.model.markdownAnimations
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

/**
 * The text of a legal page as it is drawn (`LegalPageBody`): what stands before
 * its sections with the folded contents under it, then the sections, 24 apart.
 * [language] is the line that swaps the text, where there is another to swap to.
 * [above]: the text that stands over this one on the same page.
 */
@Composable
internal fun LegalMarkdown(
    text: LegalText,
    modifier: Modifier = Modifier,
    node: DataNode = DataNode("text"),
    links: LegalLinks = LegalLinks(LegalDocumentKind.TERMS, webOrigin = "", onOpen = {}),
    places: LegalPlaces = remember { LegalPlaces() },
    contents: Boolean = true,
    contentsOpen: Boolean = false,
    onContents: () -> Unit = {},
    language: (@Composable () -> Unit)? = null,
    above: LegalText? = null,
) {
    val tree = remember(text.body) { parseLegal(text.body) }
    val typography = legalTypography(text.language)
    val strong = SpanStyle(fontWeight = TypeTokens.LabelInTextWeight, color = MaterialTheme.colorScheme.onSurface)
    val outline = remember(text.body, tree, above) {
        val over = above?.let { LegalAbove() + outlineOf(it.body, parseLegal(it.body), strong) } ?: LegalAbove()
        outlineOf(text.body, tree, strong, over)
    }
    val inline = remember(tree, typography, strong, outline, links, places) {
        LegalInline(linkDefinitions(text.body, tree), strong) { target ->
            links.of(target, typography.textLink, outline.anchors, places::goTo)
        }
    }
    val components = remember(inline) { legalComponents(inline) }
    Markdown(
        state = State.Success(node = tree, content = text.body, linksLookedUp = false),
        colors = legalColors(),
        typography = typography,
        modifier = modifier.fillMaxWidth(),
        // A nested list is indented by the item it stands in.
        padding = markdownPadding(
            block = 0.dp,
            list = 0.dp,
            listItemTop = ItemGap,
            listItemBottom = 0.dp,
            listIndent = 0.dp,
        ),
        components = components,
        animations = markdownAnimations(animateTextSize = { this }),
        success = { _, _, column ->
            CompositionLocalProvider(LocalBulletListHandler provides LegalBullets) {
                LegalSections(
                    outline = outline,
                    block = { LegalBlockView(it, text.body, inline, components, node, places) },
                    modifier = column,
                ) {
                    language?.invoke()
                    outline.head.forEach { LegalBlockView(it, text.body, inline, components, node, places) }
                    if (contents && outline.sections.isNotEmpty()) {
                        LegalContents(
                            sections = outline.sections.map { inline.words(text.body, it.heading.node).text },
                            language = text.language,
                            open = contentsOpen,
                            onToggle = onContents,
                            onJump = { places.goTo(checkNotNull(outline.sections[it].heading.anchor)) },
                            node = node / "contents",
                        )
                    }
                }
            }
        },
    )
}

private fun outlineOf(body: String, tree: ASTNode, strong: SpanStyle, above: LegalAbove = LegalAbove()): LegalOutline {
    val plain = LegalInline(linkDefinitions(body, tree), strong, link = { null })
    return outlineOf(body, tree, above) { plain.words(body, it).text }
}

/** The [head] over the sections. No text at all has neither. */
@Composable
private fun LegalSections(
    outline: LegalOutline,
    block: @Composable (LegalBlock) -> Unit,
    modifier: Modifier,
    head: @Composable () -> Unit,
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(Space.x6)) {
        Column(verticalArrangement = Arrangement.spacedBy(Space.x4)) { head() }
        outline.sections.forEach { section ->
            Column(verticalArrangement = Arrangement.spacedBy(Space.x3)) {
                block(section.heading)
                section.blocks.forEach { block(it) }
            }
        }
    }
}

/** One top-level block under its registered name; a lower heading stands 8 further from what is over it. */
@Composable
private fun LegalBlockView(
    block: LegalBlock,
    content: String,
    inline: LegalInline,
    components: MarkdownComponents,
    node: DataNode,
    places: LegalPlaces,
) {
    val name = block.name?.let { (node / it).keyed(block.key) }
    if (block.anchor == null) {
        Box(Modifier.fillMaxWidth().dataNode(name)) {
            MarkdownElement(block.node, components, content, includeSpacer = false)
        }
    } else {
        LegalHeading(
            node = block.node,
            content = content,
            inline = inline,
            modifier = Modifier
                .padding(top = if (block.node.type in SUBHEADINGS) Space.x2 else 0.dp)
                .then(places.heading(block.anchor))
                .dataNode(name),
        )
    }
}

@Composable
private fun LegalHeading(node: ASTNode, content: String, inline: LegalInline, modifier: Modifier = Modifier) {
    val typography = LocalMarkdownTypography.current
    Text(
        text = inline.words(content, node),
        modifier = modifier.semantics { heading() },
        style = if (node.type in SECTIONS) typography.h2 else typography.h3,
    )
}

@Composable
private fun legalColors(): MarkdownColors = DefaultMarkdownColors(
    text = MaterialTheme.colorScheme.onSurfaceVariant,
    codeBackground = Color.Transparent,
    inlineCodeBackground = Color.Transparent,
    dividerColor = MaterialTheme.colorScheme.outlineVariant,
    tableBackground = Color.Transparent,
)

/** The text's three voices: a section's heading, a lower heading, and the words under them. */
@Composable
private fun legalTypography(language: String): MarkdownTypography {
    val scheme = MaterialTheme.colorScheme
    // The text's own language, which need not be the app's: a screen reader reads it in that voice.
    val locales = remember(language) { LocaleList(language) }
    val body = MaterialTheme.typography.bodyMedium.copy(color = scheme.onSurfaceVariant, localeList = locales)
    val section = MaterialTheme.typography.titleMedium.copy(color = scheme.onSurface, localeList = locales)
    val lower = MaterialTheme.typography.titleSmall.copy(color = scheme.onSurface, localeList = locales)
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

private val ItemGap = Space.x2

/** The marker's own column, wide enough for a number past nine. */
private val BulletColumn = 20.dp
private val NumberColumn = 28.dp

/** A filled bullet, and a hollow one in a list within a list. */
private val LegalBullets = BulletHandler { _, _, _, _, depth -> if (depth == 0) "•" else "◦" }

/** The library sets its gap over every item, the first too; over a whole list that is the page's own. */
private fun Modifier.withoutTheFirstGap(depth: Int): Modifier = if (depth > 0) {
    this
} else {
    layout { measurable, constraints ->
        val gap = ItemGap.roundToPx()
        val placeable = measurable.measure(constraints)
        layout(placeable.width, (placeable.height - gap).coerceAtLeast(0)) { placeable.place(0, -gap) }
    }
}

/** Every block that holds words draws them through [inline]; the library frames the rest. */
private fun legalComponents(inline: LegalInline): MarkdownComponents {
    val inner: MarkdownComponent = { model -> LegalHeading(model.node, model.content, inline) }
    return markdownComponents(
        heading1 = inner,
        heading2 = inner,
        heading3 = inner,
        heading4 = inner,
        heading5 = inner,
        heading6 = inner,
        setextHeading1 = inner,
        setextHeading2 = inner,
        paragraph = { model ->
            Text(
                text = inline.words(model.content, model.node),
                modifier = Modifier.padding(top = if (model.node.followsInItem()) ItemGap else 0.dp),
                style = model.typography.paragraph,
            )
        },
        orderedList = { model ->
            Box(Modifier.withoutTheFirstGap(model.listDepth)) {
                MarkdownOrderedList(
                    content = model.content,
                    node = model.node,
                    style = model.typography.ordered,
                    depth = model.listDepth,
                    markerModifier = { Modifier.widthIn(min = NumberColumn) },
                )
            }
        },
        unorderedList = { model ->
            Box(Modifier.withoutTheFirstGap(model.listDepth)) {
                MarkdownBulletList(
                    content = model.content,
                    node = model.node,
                    style = model.typography.bullet,
                    depth = model.listDepth,
                    markerModifier = { Modifier.widthIn(min = BulletColumn) },
                )
            }
        },
        table = { model -> LegalTable(model, inline) },
        blockQuote = { model -> LegalQuote(model) },
        codeFence = { model -> PlainWords(model, model.node.codeLines(model.content)) },
        codeBlock = { model -> PlainWords(model, model.node.codeLines(model.content)) },
        horizontalRule = {},
        // Raw HTML among them: its characters are shown as they were typed, never read as markup.
        custom = { type, model ->
            if (type !in WORDLESS) PlainWords(model, model.node.getTextInNode(model.content).toString().trim())
        },
    )
}

/** A quote is set apart by the card's quiet ground, in the text's own type and with no icon (Terms.md:35). */
@Composable
private fun LegalQuote(model: MarkdownComponentModel) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surfaceContainerHighest, MaterialTheme.shapes.medium)
            .padding(Space.x4),
        verticalArrangement = Arrangement.spacedBy(Space.x3),
    ) {
        val components = LocalMarkdownComponents.current
        model.node.drawn().forEach { MarkdownElement(it, components, model.content, includeSpacer = false) }
    }
}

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
