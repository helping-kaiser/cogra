package com.cogra.core.designsystem

import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontWeight
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The long-name law's mechanism (NamesLong.md; `nameInLine` / `nameInText`,
 * ActorChip.jsx). Widths are never asserted here (Robolectric measures text
 * near zero): the cut is tested through an injected measure, the drawing in
 * the conformance harness.
 */
@RunWith(RobolectricTestRunner::class)
class NamesTest {

    @get:Rule
    val compose = createComposeRule()

    private val longHandle = "@maximiliana_featherstone_haugh"

    /** Ten pixels a character, so a width is a count. */
    private val tenEach: (CharSequence) -> Int = { it.filterNot { c -> c == WORD_JOINER }.length * 10 }

    // NamesLong.md:7 — the handle standing in a one-line place is the part cut.
    @Test
    fun aLineWhoseWordsFollowTheHandleSplitsAroundIt() {
        assertThat(nameLine("$longHandle commented on your post"))
            .isEqualTo(NameLine("", longHandle, " commented on your post"))
        assertThat(nameLine("Through @ada · 3 hops")).isEqualTo(NameLine("Through ", "@ada", " · 3 hops"))
    }

    // NamesLong.md:9 — a line the handle ends clips at its end, untouched.
    @Test
    fun aLineTheHandleEndsOrThatNamesNobodyStaysOneText() {
        assertThat(nameLine("Hide $longHandle")).isNull()
        assertThat(nameLine("on $longHandle")).isNull()
        assertThat(nameLine(longHandle)).isNull()
        assertThat(nameLine("Gave an opinion")).isNull()
        assertThat(nameLine("Mail ada@example.com today")).isNull()
    }

    @Test
    fun theFirstHandleIsTheOneThatYields() {
        assertThat(nameLine("@ada and @mira agree")?.handle).isEqualTo("@ada")
    }

    // NamesLong.md:15 — trailing punctuation rides with the unit.
    @Test
    fun aUnitCarriesItsTrailingPunctuation() {
        val text = "Change your handle to $longHandle?"
        val unit = nameUnits(text).single()
        assertThat(text.substring(unit.start, unit.nameEnd)).isEqualTo(longHandle)
        assertThat(text.substring(unit.nameEnd, unit.end)).isEqualTo("?")
        val band = "Browsing from @noa's view"
        val owned = nameUnits(band).single()
        assertThat(band.substring(owned.nameEnd, owned.end)).isEqualTo("'s")
    }

    @Test
    fun aGivenNameIsAUnitAndEveryHandleIsOne() {
        val name = "Max Wilhelmina Featherstonehaugh Okonkwo-Lindqvist"
        val text = "$name invited you, and @ada approved."
        val units = nameUnits(text, listOf(name))
        assertThat(units.map { text.substring(it.start, it.nameEnd) }).containsExactly(name, "@ada").inOrder()
        assertThat(nameUnits("Mail ada@example.com")).isEmpty()
    }

    // Round 63 (jakob 2026-11-23, a tag is one line at most): a `#tag` in
    // wrapping text is one unit as a handle is; a dot after it is punctuation.
    @Test
    fun aTagInWrappingTextIsOneUnitAndADotAfterItRidesWithIt() {
        val tag = "#" + "coast-".repeat(21) + "road.v2"
        val text = "Withdrawn: $tag."
        val unit = nameUnits(text).single()
        assertThat(text.substring(unit.start, unit.nameEnd)).isEqualTo(tag)
        assertThat(text.substring(unit.nameEnd, unit.end)).isEqualTo(".")
        assertThat(nameUnits("Ask @ada about #saltmaps").map { text(it, "Ask @ada about #saltmaps") })
            .containsExactly("@ada", "#saltmaps").inOrder()
    }

    @Test
    fun aHashInsideAWordOrAnEntityIsNoTag() {
        assertThat(nameUnits("Written in C# and F#")).isEmpty()
        assertThat(nameUnits("It&#39;s fine")).isEmpty()
        assertThat(nameUnits("A lone # here")).isEmpty()
    }

    // NamesLong.md:15 at a tag's scale: a 129-character tag past a full line is cut, its dot kept.
    @Test
    fun aTagPastAFullLineIsEndCutAndKeepsItsPunctuation() {
        val tag = "#" + "w".repeat(128)
        val text = "Signed $tag."
        val shown = shapeNamesInText(text, nameUnits(text), lineWidth = 300, widthOf = tenEach).text
        val plain = shown.filterNot { it == WORD_JOINER }
        assertThat(plain).isEqualTo("Signed #" + "w".repeat(27) + "$ELLIPSIS.")
    }

    // Letter spacing lands on every grapheme, a joiner's too: the cut is
    // measured as it is drawn, so the drawn unit never outgrows its line.
    @Test
    fun theCutIsMeasuredWithItsJoinersAsItIsDrawn() {
        val spaced: (CharSequence) -> Int = { it.length * 10 }
        val tag = "#" + "w".repeat(128)
        val text = "Signed $tag."
        val shown = shapeNamesInText(text, nameUnits(text), lineWidth = 300, widthOf = spaced).text
        val unit = shown.substring(shown.indexOf('#'))
        assertThat(spaced(unit)).isAtMost(300)
        assertThat(unit.filterNot { it == WORD_JOINER }).endsWith("$ELLIPSIS.")
    }

    private fun text(unit: NameUnit, of: String) = of.substring(unit.start, unit.nameEnd)

    // NamesLong.md:13 — a unit never stands on two lines: no break opportunity inside it.
    @Test
    fun aJoinedUnitHasAWordJoinerBetweenEveryGrapheme() {
        assertThat(joined("@ab?")).isEqualTo("@${WORD_JOINER}a${WORD_JOINER}b${WORD_JOINER}?")
        assertThat(joined("Max W").filterNot { it == WORD_JOINER }).isEqualTo("Max W")
        assertThat(joined("Max W")).contains(" ${WORD_JOINER}W")
    }

    // NamesLong.md:15 — longer than a full line: cut at its end with "…", the punctuation kept.
    @Test
    fun aUnitPastAFullLineIsEndCutAndKeepsItsPunctuation() {
        val handle = "@" + "m".repeat(30)
        val text = "Change your handle to $handle?"
        val shown = shapeNamesInText(text, nameUnits(text), lineWidth = 200, widthOf = tenEach).text
        val plain = shown.filterNot { it == WORD_JOINER }
        // 18 characters, the ellipsis and the `?` make the 200px line.
        assertThat(plain).isEqualTo("Change your handle to @" + "m".repeat(17) + "$ELLIPSIS?")
        assertThat(tenEach(plain.removePrefix("Change your handle to "))).isAtMost(200)
    }

    // NamesLong.md:17 — wrapping text is never ellipsized as a whole.
    @Test
    fun aUnitThatFitsALineIsOnlyJoinedAndTheWordsStayWhole() {
        val text = "$longHandle is hidden — their posts stay out of your feed."
        val shown = shapeNamesInText(text, nameUnits(text), lineWidth = 400, widthOf = tenEach).text
        assertThat(shown.filterNot { it == WORD_JOINER }).isEqualTo(text)
        assertThat(shown).startsWith(joined(longHandle))
        assertThat(shapeNamesInText(text, nameUnits(text), lineWidth = null, widthOf = tenEach).text)
            .isEqualTo(shown)
    }

    @Test
    fun aCutThatFitsNotOneGraphemeLeavesTheEllipsis() {
        assertThat(cutName("@abc", "?", lineWidth = 15, widthOf = tenEach)).isEqualTo(ELLIPSIS)
    }

    @Test
    fun aSplitLineSpeaksItsWholeTextAndMarksTheHandle() {
        compose.setContent {
            Cogra2PreviewTheme {
                NameInLine("$longHandle commented on your post", Modifier.testTag("line"))
            }
        }
        compose.onNodeWithTag("line")
            .assertTextEquals("$longHandle commented on your post")
            .assert(SemanticsMatcher.expectValue(NameLineHandle, longHandle))
    }

    @Test
    fun aLineTheHandleEndsIsOneTextWithNoMark() {
        compose.setContent {
            Cogra2PreviewTheme { NameInLine("Hide $longHandle", Modifier.testTag("line")) }
        }
        compose.onNodeWithTag("line")
            .assertTextEquals("Hide $longHandle")
            .assert(SemanticsMatcher.keyNotDefined(NameLineHandle))
    }

    @Test
    fun wrappingTextSpeaksAsWrittenAndMarksItsUnits() {
        val text = "Change your handle to $longHandle? Links to $longHandle stop working."
        compose.setContent {
            Cogra2PreviewTheme { NameInText(text, Modifier.testTag("text")) }
        }
        val node = compose.onNodeWithTag("text").assertTextEquals(text).fetchSemanticsNode()
        assertThat(node.config[NameUnits]).containsExactly("$longHandle?", longHandle).inOrder()
        assertThat(node.config[SemanticsProperties.Text].single().text).isEqualTo(text)
    }

    // -- A mention's look (`CommentCard.jsx` `withMentions`) --

    private val look = SpanStyle(color = Color.Red, fontWeight = FontWeight.Medium)

    /** What each styled run of [text] reads, its joiners aside. */
    private fun styled(text: AnnotatedString): List<Pair<String, SpanStyle>> = text.spanStyles.map { run ->
        text.text.substring(run.start, run.end).filterNot { it == WORD_JOINER } to run.item
    }

    @Test
    fun aMentionWearsItsLookAndItsPunctuationAndATagDoNot() {
        val text = "@ada, ask @mira about #saltmaps."
        val shown = shapeNamesInText(text, nameUnits(text), lineWidth = null, mention = look, widthOf = tenEach)
        assertThat(styled(shown)).containsExactly("@ada" to look, "@mira" to look).inOrder()
        assertThat(shown.text)
            .isEqualTo(shapeNamesInText(text, nameUnits(text), lineWidth = null, widthOf = tenEach).text)
    }

    // The cut is measured at the look the handle is drawn in, and the cut handle wears it whole.
    @Test
    fun aCutMentionIsMeasuredInItsLookAndWearsItToTheEllipsis() {
        val heavier: (AnnotatedString) -> Int = { piece ->
            tenEach(piece) + piece.spanStyles.sumOf { tenEach(piece.subSequence(it.start, it.end)) }
        }
        val text = "Ask @${"m".repeat(30)}?"
        val shown = shapeNamesInText(text, nameUnits(text), lineWidth = 210, mention = look, widthOf = heavier)
        // Ten characters at twenty and the `?` at ten make the 210px line.
        assertThat(styled(shown)).containsExactly("@${"m".repeat(8)}$ELLIPSIS" to look)
        assertThat(shown.text.filterNot { it == WORD_JOINER }).isEqualTo("Ask @${"m".repeat(8)}$ELLIPSIS?")
    }

    @Test
    fun aMentionIsDrawnInItsLookAndSpokenAsWritten() {
        val text = "@ada, ask @mira about #saltmaps."
        var drawn: TextLayoutResult? = null
        compose.setContent {
            Cogra2PreviewTheme {
                NameInText(text, Modifier.testTag("text"), onTextLayout = { drawn = it }, mention = look)
            }
        }
        val node = compose.onNodeWithTag("text").assertTextEquals(text).fetchSemanticsNode()
        val mentions = listOf("@ada" to look, "@mira" to look)
        assertThat(styled(node.config[SemanticsProperties.Text].single())).containsExactlyElementsIn(mentions).inOrder()
        assertThat(styled(checkNotNull(drawn).layoutInput.text)).containsExactlyElementsIn(mentions).inOrder()
    }

    @Test
    fun aHandleWearsNoLookUnlessTheTextAsksForOne() {
        var drawn: TextLayoutResult? = null
        compose.setContent {
            Cogra2PreviewTheme { NameInText("Ask @mira", Modifier.testTag("text"), onTextLayout = { drawn = it }) }
        }
        compose.onNodeWithTag("text").assertTextEquals("Ask @mira")
        assertThat(checkNotNull(drawn).layoutInput.text.spanStyles).isEmpty()
    }

    @Test
    fun theCallersOwnSemanticsStayOnTheNode() {
        compose.setContent {
            Cogra2PreviewTheme {
                NameInText(
                    "$longHandle is hidden.",
                    Modifier.testTag("text").semantics { heading() },
                )
            }
        }
        compose.onNodeWithTag("text")
            .assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading))
            .assertTextEquals("$longHandle is hidden.")
    }

    @Test
    fun textNamingNobodyIsAPlainText() {
        compose.setContent {
            Cogra2PreviewTheme { NameInText("Nothing here names anyone.", Modifier.testTag("text")) }
        }
        compose.onNodeWithTag("text")
            .assertTextEquals("Nothing here names anyone.")
            .assert(SemanticsMatcher.keyNotDefined(NameUnits))
    }
}
