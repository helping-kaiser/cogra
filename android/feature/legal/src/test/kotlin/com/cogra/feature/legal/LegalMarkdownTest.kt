package com.cogra.feature.legal

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import com.cogra.domain.legal.LegalText
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** What a legal text's Markdown is drawn as, and that what it is not drawn as keeps its words. */
@RunWith(RobolectricTestRunner::class)
class LegalMarkdownTest {

    @get:Rule
    val compose = createComposeRule()

    private val opened = mutableListOf<String>()
    private val handler = object : UriHandler {
        override fun openUri(uri: String) {
            opened += uri
        }
    }

    private fun draw(body: String) = compose.setContent {
        CompositionLocalProvider(LocalUriHandler provides handler) { LegalMarkdown(LegalText("en", body)) }
    }

    private fun texts(): List<AnnotatedString> = compose
        .onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Text), useUnmergedTree = true)
        .fetchSemanticsNodes()
        .flatMap { it.config[SemanticsProperties.Text] }

    private fun words(): List<String> = texts().map { it.text.trim() }

    private fun node(words: String) = compose.onNode(hasText(words), useUnmergedTree = true)

    private fun AnnotatedString.links(): Map<String, String> = getLinkAnnotations(0, length)
        .associate { text.substring(it.start, it.end) to (it.item as LinkAnnotation.Url).url }

    /** The words one inline style covers. */
    private fun AnnotatedString.styled(style: (SpanStyle) -> Boolean): List<String> =
        spanStyles.filter { style(it.item) }.map { text.substring(it.start, it.end) }

    @Test
    fun headingsAreHeadingsAndParagraphsAreNot() {
        draw("## 1. Who we are\n\nWe run CoGra.\n\n### 1.1 Where\n\nHere.")
        val text = SemanticsMatcher.keyIsDefined(SemanticsProperties.Text)
        val headings = compose
            .onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading) and text, useUnmergedTree = true)
            .fetchSemanticsNodes()
            .map { it.config[SemanticsProperties.Text].single().text.trim() }
        assertThat(headings).containsExactly("1. Who we are", "1.1 Where").inOrder()
    }

    @Test
    fun aSourceLineEndIsASpaceAndAMeantBreakIsABreak() {
        draw("One line\nof the source.\n\nStreet 1  \nCity\\\nCountry")
        assertThat(words()).containsExactly("One line of the source.", "Street 1\nCity\nCountry").inOrder()
    }

    @Test
    fun boldAndItalicCarryTheirWordsWithoutTheirMarks() {
        draw("You **must** be *at least* ***sixteen***.")
        val text = texts().single()
        assertThat(text.text).isEqualTo("You must be at least sixteen.")
        assertThat(text.styled { it.fontWeight == FontWeight.SemiBold }).containsExactly("must", "sixteen")
        assertThat(text.styled { it.fontStyle == FontStyle.Italic }).containsExactly("at least", "sixteen")
    }

    @Test
    fun listsKeepTheirNumbersTheirBulletsAndTheirNesting() {
        draw("3. third\n4. fourth\n   - inner\n\n     more of inner\n\n- alone")
        assertThat(words())
            .containsExactly("3.", "third", "4.", "fourth", "◦", "inner", "more of inner", "•", "alone")
            .inOrder()
        val outer = node("fourth").fetchSemanticsNode().positionInRoot.x
        assertThat(node("inner").fetchSemanticsNode().positionInRoot.x).isGreaterThan(outer)
    }

    @Test
    fun linksLeaveTheAppByTheirOwnAddress() {
        draw(
            "See [the site](https://cogra.me/x_y \"title\"), <https://example.org/a>, <legal@cogra.me>, " +
                "[write](mailto:legal@cogra.me) or [the act][act].\n\n[Act]: https://example.org/act",
        )
        assertThat(texts().single().links()).isEqualTo(
            mapOf(
                "the site" to "https://cogra.me/x_y",
                "https://example.org/a" to "https://example.org/a",
                "legal@cogra.me" to "mailto:legal@cogra.me",
                "write" to "mailto:legal@cogra.me",
                "the act" to "https://example.org/act",
            ),
        )
    }

    @Test
    fun aPressedLinkIsHandedToTheSystem() {
        draw("Read [the site](https://cogra.me).")
        node("Read the site.").performFirstLinkClick()
        assertThat(opened).containsExactly("https://cogra.me")
    }

    @Test
    fun aTargetNoSectionAnswersToOrOfAnotherKindIsPlainWords() {
        draw("See [section 4](#section-4), [call](tel:123) and [**this**](intent:x).")
        val text = texts().single()
        assertThat(text.text).isEqualTo("See section 4, call and this.")
        assertThat(text.getLinkAnnotations(0, text.length)).isEmpty()
    }

    // Privacy.md:61, :63 (jakob 2026-12-23, M3): never columns side by side.
    @Test
    fun aTableStandsStackedEachCellUnderItsColumnsName() {
        val long = "a long cell that would never fit on the one line the library gives it"
        draw("| What | Why | **Days** |\n|:---|:---:|---:|\n| mail | $long | 30 |\n| [name](https://cogra.me) |  | 7 |")
        assertThat(words())
            .containsExactly("mail", "Why", long, "Days", "30", "name", "Why", "", "Days", "7")
            .inOrder()
        val bounds = listOf("mail", long, "30", "name", "7").map { node(it).getUnclippedBoundsInRoot() }
        assertThat(bounds.map { it.left }.toSet()).hasSize(1)
        assertThat(bounds.map { it.top }).isInStrictOrder()
        val sideways = SemanticsMatcher.keyIsDefined(SemanticsProperties.HorizontalScrollAxisRange)
        assertThat(compose.onAllNodes(sideways, useUnmergedTree = true).fetchSemanticsNodes()).isEmpty()
    }

    @Test
    @Config(qualifiers = "w1280dp-h800dp")
    fun aTableIsStackedOnAWideScreenToo() {
        draw("| A | B | C |\n|---|---|---|\n| 1 | 2 | 3 |")
        assertThat(listOf("1", "2", "3").map { node(it).getUnclippedBoundsInRoot().top }).isInStrictOrder()
    }

    // Terms.md:59: the one word longer than the line is broken, and nothing is cut.
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Test
    fun aWordLongerThanTheLineWrapsInsideTheColumn() {
        val address = "https://example.org/" + "averylongaddress".repeat(12)
        draw(address)
        val layout = mutableListOf<TextLayoutResult>()
        node(address).fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action?.invoke(layout)
        assertThat(layout.single().lineCount).isGreaterThan(1)
        assertThat(layout.single().hasVisualOverflow).isFalse()
    }

    // Terms.md:53. A sentence's own full stop is not the address's.
    @Test
    fun aMailAddressIsALinkHoweverItIsWritten() {
        draw("Write to reports@cogra.me. Or to **legal@cogra.me**, or [us](mailto:a@cogra.me).")
        assertThat(texts().single().links()).isEqualTo(
            mapOf(
                "reports@cogra.me" to "mailto:reports@cogra.me",
                "legal@cogra.me" to "mailto:legal@cogra.me",
                "us" to "mailto:a@cogra.me",
            ),
        )
    }

    // No word of a legal text is dropped because the page has no drawing for it.
    @Test
    fun whatIsNotDrawnKeepsItsWords() {
        val cases = mapOf(
            "A <b>bold</b> claim<br>" to listOf("A <b>bold</b> claim<br>"),
            "<div>\nraw *words*\n</div>" to listOf("<div>\nraw *words*\n</div>"),
            "![our logo](https://example.org/logo.png) stands" to listOf("our logo stands"),
            "~~struck~~ and \$5 and \$10" to listOf("~~struck~~ and \$5 and \$10"),
            "snake_case, 2 * 3, a lone _ and *" to listOf("snake_case, 2 * 3, a lone _ and *"),
            "escaped \\*marks\\* and \\#" to listOf("escaped *marks* and #"),
            "\u00a7 &#167; &amp; R&D; a&nbsp;b &lt;b&gt;" to listOf("\u00a7 \u00a7 & R&D; a\u00a0b <b>"),
            "the `code` word" to listOf("the code word"),
            "```\nline one\nline two\n```" to listOf("line one\nline two"),
            "> quoted\n> words\n>\n> twice" to listOf("quoted words", "twice"),
            "- [ ] a box" to listOf("•", "[ ] a box"),
            "[Company] and [a][b]" to listOf("[Company] and [a][b]"),
            "a note[^1]\n\n[^1]: the note" to listOf("a note[^1]", "[^1]: the note"),
            "one\n\n---\n\ntwo" to listOf("one", "two"),
            "Title\n=====\n\ntext" to listOf("Contents", "Title", "text"),
            "https://example.org stands bare" to listOf("https://example.org stands bare"),
            "\"Quoted\" (and bracketed): done!" to listOf("\"Quoted\" (and bracketed): done!"),
        )
        val body = mutableStateOf("")
        compose.setContent { LegalMarkdown(LegalText("en", body.value)) }
        for ((source, expected) in cases) {
            body.value = source
            compose.waitForIdle()
            assertWithMessage(source).that(words()).isEqualTo(expected)
        }
    }

    @Test
    fun nothingDrawnIsNothing() {
        draw("")
        assertThat(words()).isEmpty()
    }
}
