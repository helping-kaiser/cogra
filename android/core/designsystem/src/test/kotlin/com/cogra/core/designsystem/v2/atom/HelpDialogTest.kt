package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.requestFocus
import androidx.compose.ui.test.swipeUp
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The `?` dialog against HelpDialog.md and its board (HelpDialog.jsx on `DialogSurface`). */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class HelpDialogTest {

    @get:Rule
    val compose = createComposeRule()

    private val short = listOf("Each piece of a post is signed on its own.", "Each signing is paid for.")

    private val tall = List(2) { "Each piece of a post is signed on its own, in your name. ".repeat(40) }

    private var inputMode: InputModeManager? = null

    private fun showWithAsker(paragraphs: List<String>) {
        compose.setContent {
            inputMode = LocalInputModeManager.current
            Cogra2PreviewTheme {
                var open by remember { mutableStateOf(false) }
                Box {
                    CograButton("?", { open = true }, kind = ButtonKind.Text, testTag = "ask")
                }
                if (open) {
                    HelpDialog(
                        title = "How signing works",
                        paragraphs = paragraphs,
                        onClose = { open = false },
                        testTag = "help",
                    )
                }
            }
        }
    }

    private fun bounds(tag: String) =
        compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot

    /** The board draws it on `DialogSurface`: `min(100vw − 2 × 32, 320)` at 411. */
    @Test
    fun itStandsOnTheHouseDialogAtThreeTwenty() {
        showWithAsker(short)
        compose.onNodeWithTag("ask").performClick()
        val width = with(compose.density) { bounds("help").width.toDp().value }
        assertThat(width).isWithin(0.5f).of(320f)
    }

    /** "WHEN the dialog opens -> focus moves to its title" (HelpDialog.md:15). */
    @Test
    fun openingLandsFocusOnTheTitleHeading() {
        showWithAsker(short)
        compose.onNodeWithTag("ask").performClick()
        compose.waitForIdle()
        compose.onNode(isHeading() and hasText("How signing works")).assertIsFocused()
    }

    /** "its body scrolls while its title and Close stay fixed GIVEN its text is taller than the screen" (:11). */
    @Test
    fun aTallBodyScrollsAloneWhileTitleAndCloseStay() {
        showWithAsker(tall)
        compose.onNodeWithTag("ask").performClick()
        compose.onNodeWithTag("help_close").assertIsDisplayed()
        val dialog = bounds("help")
        val close = bounds("help_close")
        assertThat(close.bottom).isAtMost(dialog.bottom)
        val body = compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollBy))
        body.assertExists()
        val titleBefore = compose.onNode(isHeading()).fetchSemanticsNode().boundsInRoot
        val closeBefore = close
        body.performTouchInput { swipeUp() }
        compose.waitForIdle()
        val scrolled = body.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].value()
        assertThat(scrolled).isGreaterThan(0f)
        assertThat(compose.onNode(isHeading()).fetchSemanticsNode().boundsInRoot).isEqualTo(titleBefore)
        assertThat(bounds("help_close")).isEqualTo(closeBefore)
    }

    /** A text that fits does not scroll: the body keeps its own height. */
    @Test
    fun aShortBodyKeepsItsOwnHeight() {
        showWithAsker(short)
        compose.onNodeWithTag("ask").performClick()
        val range = compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollBy))
            .fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange]
        assertThat(range.maxValue()).isEqualTo(0f)
        // Close stands `space-6` under the last paragraph (the board), never
        // pushed down by a body stretched to the screen.
        val last = compose.onNode(hasText(short.last())).fetchSemanticsNode().boundsInRoot
        val gap = with(compose.density) { (bounds("help_close").top - last.bottom).toDp().value }
        assertThat(gap).isWithin(0.5f).of(24f)
    }

    /**
     * "WHEN tap Close -> ... focus returns to the "?" that opened it" (:17). The
     * dialog is its own window; the window beneath keeps the `?` it had focused
     * (the keyboard path: focus the `?`, open, close).
     */
    @Test
    fun closingHandsFocusBackToTheAsker() {
        showWithAsker(short)
        // The keyboard reader: a clickable takes focus in keyboard mode only.
        compose.runOnIdle { inputMode?.requestInputMode(InputMode.Keyboard) }
        compose.onNodeWithTag("ask").requestFocus()
        compose.onNodeWithTag("ask").assertIsFocused()
        compose.onNodeWithTag("ask").performKeyInput { pressKey(Key.Enter) }
        compose.waitForIdle()
        compose.onNode(isHeading()).assertIsFocused()
        compose.onNodeWithTag("help_close").requestFocus()
        compose.onNodeWithTag("help_close").performKeyInput { pressKey(Key.Enter) }
        compose.waitForIdle()
        compose.onNodeWithTag("help").assertDoesNotExist()
        compose.onNodeWithTag("ask").assertIsFocused()
    }
}
