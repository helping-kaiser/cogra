package com.cogra.feature.legal

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalTextToolbar
import androidx.compose.ui.platform.TextToolbar
import androidx.compose.ui.platform.TextToolbarStatus
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode

/** Terms.md and Privacy.md against the drawn page; tags are the registered paths (`nodes.json`). */
@RunWith(RobolectricTestRunner::class)
class LegalScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val ready = LegalUiState.Ready(LegalText("en", "## One\n\nThe first words."))

    private fun show(
        kind: LegalDocumentKind = LegalDocumentKind.TERMS,
        state: LegalUiState = ready,
        plainBack: Boolean = false,
        onBack: () -> Unit = {},
        onRetry: () -> Unit = {},
    ) = compose.setContent {
        LegalScreen(kind = kind, state = state, onBack = onBack, onRetry = onRetry, plainBack = plainBack)
    }

    private fun tag(path: String) = compose.onNodeWithTag(path, useUnmergedTree = true)

    @Test
    fun theTermsStandUnderTheirTitle() {
        show()
        tag("terms.header.title").assertTextEquals("CoGra Terms")
        tag("terms.text").assertExists()
        compose.onNode(hasText("The first words."), useUnmergedTree = true).assertExists()
    }

    @Test
    fun thePrivacyPolicyStandsUnderItsTitle() {
        show(LegalDocumentKind.PRIVACY_POLICY)
        tag("privacy.header.title").assertTextEquals("Privacy Policy")
        tag("privacy.text").assertExists()
    }

    @Test
    fun theArrowNamesSettingsWhenSettingsOpenedThePage() {
        var back = 0
        show(onBack = { back++ })
        compose.onNodeWithTag("terms.header.back").assertContentDescriptionEquals("Back to settings").performClick()
        assertThat(back).isEqualTo(1)
    }

    @Test
    fun theArrowIsAPlainBackFromTheJoinForm() {
        show(plainBack = true)
        compose.onNodeWithTag("terms.header.back").assertContentDescriptionEquals("Back")
    }

    @Test
    fun theHeaderStaysWhileTheTextScrolls() {
        val long = (1..80).joinToString("\n\n") { "Paragraph $it" }
        show(state = LegalUiState.Ready(LegalText("en", long)))
        val last = compose.onNode(hasText("Paragraph 80"), useUnmergedTree = true)
        last.assertIsNotDisplayed()
        last.performScrollTo().assertIsDisplayed()
        tag("terms.header.title").assertIsDisplayed()
        compose.onNode(hasText("Paragraph 1"), useUnmergedTree = true).assertIsNotDisplayed()
    }

    // The house wait: a quick answer never flashes a word (WaitingCommit's 200ms).
    @Test
    fun aSlowAnswerSaysSoAndAQuickOneNever() {
        compose.mainClock.autoAdvance = false
        show(state = LegalUiState.Loading)
        compose.mainClock.advanceTimeBy(100)
        tag("legal_loading").assertDoesNotExist()
        compose.mainClock.advanceTimeBy(150)
        tag("legal_loading").assertExists()
    }

    @Test
    fun aFailedReadSaysWhichDocumentAndOffersRetry() {
        var kind by mutableStateOf(LegalDocumentKind.TERMS)
        var retries = 0
        compose.setContent {
            LegalScreen(kind = kind, state = LegalUiState.Failed, onBack = {}, onRetry = { retries++ })
        }
        tag("legal_error").assertTextEquals("Can't reach the server — the Terms can't load right now.")
        compose.onNodeWithTag("legal_retry").performClick()
        assertThat(retries).isEqualTo(1)
        kind = LegalDocumentKind.PRIVACY_POLICY
        compose.waitForIdle()
        tag("legal_error").assertTextEquals("Can't reach the server — the Privacy Policy can't load right now.")
    }

    // Selecting offers to copy: the menu a long press on the words raises. Native
    // graphics: the press needs words with a width.
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Test
    fun theWordsCanBeSelectedAndCopied() {
        val menu = RecordingToolbar()
        compose.setContent {
            CompositionLocalProvider(LocalTextToolbar provides menu) {
                LegalScreen(LegalDocumentKind.TERMS, ready, onBack = {}, onRetry = {})
            }
        }
        compose.onNode(hasText("The first words."), useUnmergedTree = true).performTouchInput { longClick() }
        compose.waitForIdle()
        assertThat(menu.offeredCopy).isTrue()
    }
}

private class RecordingToolbar : TextToolbar {
    var offeredCopy = false
        private set

    override val status = TextToolbarStatus.Hidden

    override fun hide() = Unit

    override fun showMenu(
        rect: Rect,
        onCopyRequested: (() -> Unit)?,
        onPasteRequested: (() -> Unit)?,
        onCutRequested: (() -> Unit)?,
        onSelectAllRequested: (() -> Unit)?,
    ) {
        offeredCopy = offeredCopy || onCopyRequested != null
    }
}
