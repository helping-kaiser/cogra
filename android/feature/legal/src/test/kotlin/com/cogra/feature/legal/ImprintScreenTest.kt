package com.cogra.feature.legal

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.text.TextLayoutResult
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The Imprint, one page in two languages (Imprint.md), and the line of doors under every legal page. */
@RunWith(RobolectricTestRunner::class)
class ImprintScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val german = LegalText("de", "Angaben zum Anbieter.\n\n## Kontakt\n\nSchreib uns. [Hoch](#kontakt) dahin.")
    private val english = LegalText("en", "About the provider.\n\n## Contact\n\nWrite to us. [Up](#contact) there.")
    private val both = LegalUiState.Together(listOf(german, english))

    private val opened = mutableListOf<LegalDoorPage>()
    private var kind by mutableStateOf(LegalDocumentKind.IMPRINT)
    private var signedOut by mutableStateOf(true)

    private fun show(state: LegalUiState = both, door: LegalDoor = LegalDoor.SETTINGS) = compose.setContent {
        CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut) { opened += it }) {
            key(kind) { LegalScreen(kind = kind, state = state, door = door, onBack = {}, onRetry = {}) }
        }
    }

    private fun tag(path: String) = compose.onNodeWithTag(path, useUnmergedTree = true)

    private fun absent(path: String) = tag(path).assertDoesNotExist()

    private fun languageOf(words: String): String? {
        val node: SemanticsNode = compose.onNode(hasText(words), useUnmergedTree = true).fetchSemanticsNode()
        val layouts = mutableListOf<TextLayoutResult>()
        node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(layouts)
        return layouts.single().layoutInput.style.localeList?.first()?.language
    }

    @Test
    fun theGermanStandsFirstAndTheEnglishAfterItEachInItsOwnLanguage() {
        show()
        tag("imprint.header.title").assertTextEquals("Impressum")
        val parts = listOf("Angaben zum Anbieter.", "Kontakt", "About the provider.", "Contact")
        val tops = parts.map {
            compose.onNode(hasText(it), useUnmergedTree = true).getUnclippedBoundsInRoot().top.value
        }
        assertThat(tops).isInStrictOrder()
        assertThat(parts.map(::languageOf)).containsExactly("de", "de", "en", "en").inOrder()
    }

    // One text: its headings and paragraphs are counted through both halves.
    @Test
    fun theTwoHalvesAreOneText() {
        show()
        fun words(path: String) = compose.onNode(
            SemanticsMatcher.keyIsDefined(SemanticsProperties.Text) and
                (hasTestTag(path) or hasAnyAncestor(hasTestTag(path))),
            useUnmergedTree = true,
        )
        words("imprint.text.heading:1").assertTextEquals("Kontakt")
        words("imprint.text.heading:2").assertTextEquals("Contact")
        words("imprint.text.paragraph:3").assertTextEquals("About the provider.")
    }

    @Test
    fun itCarriesNoLanguageLineNoContentsAndNoAccept() {
        show()
        listOf("language", "contents", "consent").forEach { absent("imprint.text.$it") }
    }

    // A link in the English half reaches the English half's own heading.
    @Test
    fun aPlaceInTheTextIsItsOwnHalfs() {
        val filler = (1..60).joinToString("\n\n") { "Filler $it" }
        val far = english.copy(body = "[Up](#contact) there.\n\n$filler\n\n## Contact\n\n$filler")
        show(LegalUiState.Together(listOf(german, far)))
        val link = compose.onNode(hasText("Up there."), useUnmergedTree = true)
        link.performScrollTo()
        link.performFirstLinkClick()
        compose.waitForIdle()
        val header = tag("imprint.header").getUnclippedBoundsInRoot().bottom.value
        assertThat(tag("imprint.text.heading:2").getUnclippedBoundsInRoot().top.value).isWithin(2f).of(header)
    }

    // Imprint.md:43, M7.
    @Test
    fun aReadThatDidNotComeSaysWhy() {
        show(LegalUiState.Failed(ReadFault.NO_SERVER))
        tag("legal_error").assertTextEquals("Can't reach the server — the Imprint can't load right now.")
        compose.onNodeWithTag("imprint.fault.retry").assertTextEquals("Retry")
    }

    @Test
    fun theArrowNamesWhatOpenedIt() {
        show(door = LegalDoor.FOOT_LINE)
        compose.onNodeWithTag("imprint.header.back").assertContentDescriptionEquals("Back")
    }

    // Terms.md:61, Privacy.md:65, Imprint.md:25: under the text, the wait and the fault.
    @Test
    fun theDoorsStandUnderEveryLegalPageWhicheverPartOfItStands() {
        val short = LegalText("en", "Words.")
        var state by mutableStateOf<LegalUiState>(LegalUiState.Loading)
        compose.setContent {
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut) { opened += it }) {
                LegalScreen(kind, state, LegalDoor.FOOT_LINE, onBack = {}, onRetry = {})
            }
        }
        val pages = mapOf(
            LegalDocumentKind.TERMS to "terms",
            LegalDocumentKind.PRIVACY_POLICY to "privacy",
            LegalDocumentKind.IMPRINT to "imprint",
        )
        for ((document, page) in pages) {
            kind = document
            val text = if (page == "imprint") LegalUiState.Together(listOf(short)) else LegalUiState.Ready(short)
            for (part in listOf(LegalUiState.Loading, LegalUiState.Failed(ReadFault.NO_SERVER), text)) {
                state = part
                compose.waitForIdle()
                opened.clear()
                tag("$page.legal").assertIsDisplayed()
                pages.values.forEach { compose.onNodeWithTag("$page.legal.$it").performClick() }
                val others = LegalDoorPage.entries.filterNot { it.name.lowercase() == page }
                assertWithMessage("$page $part").that(opened).containsExactlyElementsIn(others)
                compose.onNodeWithTag("$page.legal.$page").assertIsSelected()
            }
            signedOut = false
            compose.waitForIdle()
            absent("$page.legal")
            signedOut = true
        }
    }

    // Imprint.md:31: the page returns to its top, and no second copy opens.
    @Test
    fun thePagesOwnDoorReturnsItToItsTop() {
        val long = german.copy(body = "Anfang\n\n" + (1..80).joinToString("\n\n") { "Absatz $it" })
        show(LegalUiState.Together(listOf(long, english)))
        val start = compose.onNode(hasText("Anfang"), useUnmergedTree = true)
        val top = start.getUnclippedBoundsInRoot().top.value
        compose.onNodeWithTag("imprint.legal.imprint").performScrollTo().performClick()
        compose.waitForIdle()
        assertThat(start.getUnclippedBoundsInRoot().top.value).isWithin(1f).of(top)
        assertThat(opened).isEmpty()
    }
}
