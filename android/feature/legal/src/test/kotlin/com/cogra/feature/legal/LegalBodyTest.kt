package com.cogra.feature.legal

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.SemanticsPropertyKey
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertIsNotFocused
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import kotlin.math.abs

/** The drawn body of a legal page (`LegalPageBody`; Terms.md:21-81, Privacy.md:19-83, TermsAccept.md:39-51). */
@RunWith(RobolectricTestRunner::class)
class LegalBodyTest {

    @get:Rule
    val compose = createComposeRule()

    private val opened = mutableListOf<String>()
    private val handler = object : UriHandler {
        override fun openUri(uri: String) {
            opened += uri
        }
    }
    private val documents = mutableListOf<LegalDocumentKind>()
    private var languagePresses = 0
    private var state by mutableStateOf<LegalUiState>(LegalUiState.Loading)

    private fun show(state: LegalUiState, kind: LegalDocumentKind = LegalDocumentKind.TERMS) {
        this.state = state
        compose.setContent { Page(kind) }
    }

    @Composable
    private fun Page(kind: LegalDocumentKind) = CompositionLocalProvider(LocalUriHandler provides handler) {
        LegalScreen(
            kind = kind,
            state = state,
            door = LegalDoor.SETTINGS,
            onBack = {},
            onRetry = {},
            webOrigin = "https://cogra.test",
            onLanguage = { languagePresses++ },
            onOpenDocument = { documents += it },
        )
    }

    private fun tag(path: String) = compose.onNodeWithTag(path, useUnmergedTree = true)

    private fun count(path: String) =
        compose.onAllNodes(hasTestTag(path), useUnmergedTree = true).fetchSemanticsNodes().size

    private fun words(text: String) = compose.onNode(hasText(text), useUnmergedTree = true)

    private fun openContents() {
        compose.onNodeWithTag("terms.text.contents.row").performScrollTo().performClick()
        compose.waitForIdle()
    }

    /** How far a section's heading stands under the header. */
    private fun underTheHeader(heading: String): Float =
        (tag(heading).getUnclippedBoundsInRoot().top - tag("terms.header").getUnclippedBoundsInRoot().bottom).value

    private fun assertAtTheTop(heading: String) {
        compose.waitForIdle()
        assertWithMessage(heading).that(abs(underTheHeader(heading))).isLessThan(1.5f)
    }

    @Test
    fun theWaitIsOneWordAloneUnderTheHeader() {
        compose.mainClock.autoAdvance = false
        show(LegalUiState.Loading)
        compose.mainClock.advanceTimeBy(100)
        tag("terms.loading").assertDoesNotExist()
        compose.mainClock.advanceTimeBy(150)
        tag("terms.loading").assertTextEquals("Loading…")
        tag("terms.text").assertDoesNotExist()
        tag("terms.header.title").assertIsDisplayed()
    }

    // Terms.md:23, :79 (jakob 2026-12-23, M7); Privacy.md:21, :81.
    @Test
    fun theFaultNamesItsCauseOverRetry() {
        show(LegalUiState.Failed(ReadFault.NO_SERVER), LegalDocumentKind.PRIVACY_POLICY)
        val inTheFault = hasAnyAncestor(hasTestTag("privacy.fault"))
        fun line(words: String) = compose.onNode(hasText(words) and inTheFault, useUnmergedTree = true)
        line("Can't reach the server — the Privacy Policy can't load right now.").assertIsDisplayed()
        compose.onNodeWithTag("privacy.fault.retry").assertIsDisplayed()
        tag("privacy.text").assertDoesNotExist()
        state = LegalUiState.Failed(ReadFault.NOT_THROUGH)
        compose.waitForIdle()
        line("That didn't go through. Try again.").assertIsDisplayed()
        compose.onNodeWithTag("privacy.fault.retry").assertIsDisplayed()
        tag("privacy.header.back").assertIsDisplayed()
    }

    // Terms.md:29, :31.
    @Test
    fun theLanguageLineNamesTheOtherLanguageAndSwapsTheText() {
        val english = LegalText("en", SPECIMEN)
        val german = LegalText("de", "**Fassung 1.0**\n\n> Kurz\n\n## Inhalt\n\n- [Eins](#eins)\n\n## Eins\n\nWorte.")
        show(LegalUiState.Ready(english, other = german))
        compose.onNodeWithTag("terms.text.language").assertTextEquals("Deutsch").performClick()
        assertThat(languagePresses).isEqualTo(1)
        tag("terms.text.contents.row.title").assertTextEquals("Contents")

        state = LegalUiState.Ready(german, other = english)
        compose.waitForIdle()
        tag("terms.text.language").assertTextEquals("English")
        // jakob 2026-12-23, M4; the page's title stays as it is.
        tag("terms.text.contents.row.title").assertTextEquals("Inhalt")
        tag("terms.header.title").assertTextEquals("CoGra Terms")
        assertThat(tag("terms.text.language").getUnclippedBoundsInRoot().top)
            .isLessThan(tag("terms.text.paragraph:1").getUnclippedBoundsInRoot().top)
    }

    @Test
    fun aTextInOneLanguageHasNoLanguageLine() {
        show(LegalUiState.Ready(LegalText("en", SPECIMEN)))
        tag("terms.text.language").assertDoesNotExist()
    }

    // Terms.md:33-43: version line, summary, the folded row in the place of the text's own list.
    @Test
    fun contentsStandsFoldedUnderTheSummaryInThePlaceOfTheTextsOwnList() {
        show(LegalUiState.Ready(LegalText("en", SPECIMEN)))
        val order = listOf(
            "terms.text.paragraph:1",
            "terms.text.quote:1",
            "terms.text.contents",
            "terms.text.heading:1",
        ).map { tag(it).getUnclippedBoundsInRoot().top }
        assertThat(order).isInOrder()
        // The text's own heading and list are not drawn: the first heading is the first section's.
        tag("terms.text.heading:1").assertTextEquals("1. Who we are")
        words("Contents").assertExists()
        tag("terms.text.contents.list").assertDoesNotExist()
        compose.onNodeWithTag("terms.text.contents.row").assertHeightIsAtLeast(48.dp)

        openContents()
        tag("terms.text.contents.list").assertExists()
        val jumps = listOf("1. Who we are", "2. What you do — and don't", "3. The end")
        jumps.forEachIndexed { index, heading ->
            compose.onNodeWithTag("terms.text.contents.list.jump:${index + 1}")
                .assertTextEquals(heading)
                .assertHeightIsAtLeast(48.dp)
        }
        assertThat(count("terms.text.contents.list.jump:4")).isEqualTo(0)

        openContents()
        tag("terms.text.contents.list").assertDoesNotExist()
    }

    @Test
    fun theContentsRowSaysWhetherItIsOpen() {
        fun has(action: SemanticsPropertyKey<*>) =
            compose.onNode(hasTestTag("terms.text.contents.row") and SemanticsMatcher.keyIsDefined(action))
        show(LegalUiState.Ready(LegalText("en", SPECIMEN)))
        has(SemanticsActions.Expand).assertExists()
        openContents()
        has(SemanticsActions.Collapse).assertExists()
    }

    @Test
    fun aTextWithoutSectionsHasNoContents() {
        show(LegalUiState.Ready(LegalText("en", "Only words.")))
        tag("terms.text.contents").assertDoesNotExist()
    }

    /** A section that only lists links is the text's own contents; a list with words beside its links is text. */
    @Test
    fun onlyAListOfLinksIntoThePageIsTheTextsOwnContents() {
        show(LegalUiState.Ready(LegalText("en", "## Links\n\n- see [one](#one)\n\n## One\n\nWords.")))
        tag("terms.text.heading:1").assertTextEquals("Links")
        tag("terms.text.heading:2").assertTextEquals("One")
        tag("terms.text.list:1").assertExists()
    }

    // Terms.md:47, :75 (jakob 2026-12-23, M5).
    @Test
    fun aJumpBringsItsHeadingUnderTheHeaderAndLeavesTheListOpen() {
        show(LegalUiState.Ready(LegalText("en", SPECIMEN)))
        openContents()
        compose.onNodeWithTag("terms.text.contents.list.jump:2").performScrollTo().performClick()
        assertAtTheTop("terms.text.heading:2")
        tag("terms.text.heading:2").assertIsFocused()
        tag("terms.text.contents.list").assertExists()
        // The same entry again, from where the reader went meanwhile.
        compose.onNodeWithTag("terms.text.contents.list.jump:2").performScrollTo().performClick()
        assertAtTheTop("terms.text.heading:2")
    }

    // Terms.md:49: a heading is addressed as GitHub addresses it, the drafts' own form.
    @Test
    fun aLinkInsideTheTextJumpsAsTheListDoes() {
        show(LegalUiState.Ready(LegalText("en", SPECIMEN)))
        words("Version 1.0 · Earlier versions").performFirstLinkClick()
        assertAtTheTop("terms.text.heading:2")
        words("Back to where it is.").performScrollTo().performFirstLinkClick()
        assertAtTheTop("terms.text.subheading:1")
        assertThat(opened).isEmpty()
    }

    // Terms.md:51-55.
    @Test
    fun linksLeadOutsideToTheMailAndToTheOtherLegalPages() {
        val targets = listOf(
            "[a](https://example.org/x)",
            "[b](mailto:legal@cogra.me)",
            "write to reports@cogra.me.",
            "[c](/imprint)",
            "[d](/privacy)",
            "[e](https://cogra.test/privacy#4-what)",
        )
        show(LegalUiState.Ready(LegalText("en", targets.joinToString("\n\n"))))
        for (paragraph in targets.indices) {
            compose.onNode(
                SemanticsMatcher.keyIsDefined(SemanticsProperties.Text) and
                    hasAnyAncestor(hasTestTag("terms.text.paragraph:${paragraph + 1}")),
                useUnmergedTree = true,
            ).performFirstLinkClick()
        }
        assertThat(opened).containsExactly(
            "https://example.org/x",
            "mailto:legal@cogra.me",
            "mailto:reports@cogra.me",
        ).inOrder()
        assertThat(documents).containsExactly(
            LegalDocumentKind.IMPRINT,
            LegalDocumentKind.PRIVACY_POLICY,
            LegalDocumentKind.PRIVACY_POLICY,
        ).inOrder()
    }

    // TermsAccept.md:39, :51 (jakob 2026-12-22; 2026-12-23, M18).
    @Test
    fun aNewerTextIsReadFromItsTopWithTheFocusOnTheTitle() {
        val long = (1..80).joinToString("\n\n") { "Old $it" }
        show(LegalUiState.Ready(LegalText("en", long), toAccept = 2))
        words("Old 80").performScrollTo()
        tag("terms.header.title").assertIsNotFocused()
        state = LegalUiState.Ready(LegalText("en", long.replace("Old", "New")), toAccept = 3, swaps = 1)
        compose.waitForIdle()
        words("New 1").assertIsDisplayed()
        tag("terms.header.title").assertIsFocused()
    }

    // The accept taken on another page: nothing to press, and nothing moves.
    @Test
    fun aVersionAcceptedElsewhereTakesOnlyItsAcceptAway() {
        val long = LegalText("en", (1..80).joinToString("\n\n") { "Word $it" })
        show(LegalUiState.Ready(long, toAccept = 2))
        tag("terms.text.consent").performScrollTo()
        state = LegalUiState.Ready(long, toAccept = null)
        compose.waitForIdle()
        tag("terms.text.consent").assertDoesNotExist()
        words("Word 1").assertIsNotDisplayed()
        tag("terms.header.title").assertIsNotFocused()
    }

    // Terms.md:55, :69: the reading place outlives the page's absence, as the back stack keeps it.
    @Test
    fun thePlaceAndTheOpenListComeBackWithThePage() {
        state = LegalUiState.Ready(LegalText("en", SPECIMEN))
        val restoration = StateRestorationTester(compose)
        restoration.setContent { Page(LegalDocumentKind.TERMS) }
        openContents()
        compose.onNodeWithTag("terms.text.contents.list.jump:2").performScrollTo().performClick()
        assertAtTheTop("terms.text.heading:2")
        restoration.emulateSavedInstanceStateRestore()
        assertAtTheTop("terms.text.heading:2")
        tag("terms.text.contents.list").assertExists()
    }

    /**
     * Every path the registry gives the four boards stands on the built page,
     * the line of doors for a reader who is signed out.
     */
    @Test
    fun everyRegisteredPathStandsOnThePage() {
        val boards = mapOf(
            "Terms" to LegalDocumentKind.TERMS,
            "Privacy" to LegalDocumentKind.PRIVACY_POLICY,
            "Imprint" to LegalDocumentKind.IMPRINT,
            "TermsAccept" to LegalDocumentKind.TERMS,
        )
        val registry = JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens")
        val ready = LegalUiState.Ready(LegalText("en", SPECIMEN), toAccept = 2, other = LegalText("de", "Worte."))
        val imprint = LegalUiState.Together(listOf(LegalText("de", "## Eins\n\nWorte.")))
        var board by mutableStateOf("Terms")
        var consent by mutableStateOf(ConsentUiState())
        compose.setContent {
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut = true, onOpen = {})) {
                LegalScreen(boards.getValue(board), state, LegalDoor.SETTINGS, {}, {}, consent)
            }
        }
        for (name in boards.keys) {
            val missing = registry.getJSONObject(name).getJSONObject("nodes").keys().asSequence().toMutableSet()
            assertWithMessage(name).that(missing).isNotEmpty()
            fun cross() {
                compose.waitForIdle()
                val worn = compose.onAllNodes(SemanticsMatcher("any") { true }, useUnmergedTree = true)
                    .fetchSemanticsNodes()
                    .mapNotNull { it.config.getOrNull(SemanticsProperties.TestTag) }
                    .map { it.substringBefore(':') }
                missing.removeAll(worn.toSet())
            }
            board = name
            state = LegalUiState.Loading
            compose.waitForIdle()
            compose.mainClock.advanceTimeBy(300)
            cross()
            state = LegalUiState.Failed(ReadFault.NO_SERVER)
            cross()
            state = if (name == "Imprint") imprint else ready
            consent = ConsentUiState(fault = ConsentFault.NO_ANSWER)
            compose.waitForIdle()
            if (name != "Imprint") {
                compose.onNode(hasTestTag("${registry.getJSONObject(name).getString("prefix")}.text.contents.row"))
                    .performScrollTo().performClick()
            }
            cross()
            assertWithMessage(name).that(missing).isEmpty()
        }
    }

    private companion object {
        val FILLER = (1..60).joinToString("\n\n") { "Filler $it" }

        /** The drafts' shape: the version line, the summary, the text's own contents, the sections. */
        val SPECIMEN = """
            |**Version 1.0** · [Earlier versions](#2-what-you-do--and-dont)
            |
            |> **What matters most**
            |>
            |> - **You** are 18.
            |
            |## Contents
            |
            |1. [Who we are](#1-who-we-are)
            |2. [What you do — and don't](#2-what-you-do--and-dont)
            |3. [The end](#3-the-end)
            |
            |---
            |
            |## 1. Who we are
            |
            |$FILLER
            |
            |### Where it *is*
            |
            |- one
            |
            || What | Why |
            ||---|---|
            || mail | to write |
            |
            |## 2. What you do — and don't
            |
            |$FILLER
            |
            |[Back](#where-it-is) to where it is.
            |
            |## 3. The end
            |
            |$FILLER
        """.trimMargin()
    }
}
