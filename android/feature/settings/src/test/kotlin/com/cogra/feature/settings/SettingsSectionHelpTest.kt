// THE TWO SECTION "?" (Settings.md:25 to :35): the marks beside `Giving an
// opinion` and `Reading`, the words behind each, and the lines the page does
// without because the words stand there.

package com.cogra.feature.settings

import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.activity.ComponentDialog
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

@RunWith(RobolectricTestRunner::class)
class SettingsSectionHelpTest {

    @get:Rule
    val compose = createComposeRule()

    private var inputMode: InputModeManager? = null
    private var picks = 0

    private fun open() {
        compose.setContent {
            inputMode = LocalInputModeManager.current
            SettingsScreen(
                state = SettingsUiState(account = account(), actorKeyHere = true, now = NOW),
                versionName = "0.1.0",
                actions = SettingsActions(onStanceInputMode = { picks++ }, onOpenReading = { picks++ }),
                doors = SettingsDoors(),
            )
        }
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun bounds(tag: String) = node(tag).fetchSemanticsNode().boundsInRoot

    private fun assertNone(tag: String) = compose.onAllNodesWithTag(tag, useUnmergedTree = true).assertCountEquals(0)

    /** The mark ends its heading's line, on the card's own right edge, and is named by the dialog it opens. */
    private fun markTrails(group: String, row: String, heading: String) {
        open()
        // The row under the heading: what is off screen has no bounds.
        node(row).performScrollTo()
        node("$group.help").assertHasClickAction()
            .assertContentDescriptionEquals(heading)
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
        node("$group.label").assertTextEquals(heading).assert(isHeading())
        val label = bounds("$group.label")
        val dot = bounds("$group.help")
        assertThat(dot.left).isAtLeast(label.right)
        assertThat(dot.center.y).isWithin(1f).of(label.center.y)
        assertThat(dot.right).isWithin(1f).of(bounds(row).right)
        // The house's touch target, and the board's 8 under the heading's line.
        with(compose.density) {
            assertThat(dot.width.toDp().value).isWithin(0.5f).of(48f)
            assertThat(dot.height.toDp().value).isWithin(0.5f).of(48f)
            assertThat((bounds(row).top - dot.bottom).toDp().value).isWithin(0.5f).of(8f)
        }
    }

    /** Settings.md:25. */
    @Test
    fun theOpinionHeadingEndsInItsMark() = markTrails("settings.stance", "settings.stance.pad", "Giving an opinion")

    /** Settings.md:25. */
    @Test
    fun theReadingHeadingEndsInItsMark() = markTrails("settings.reading", "settings.reading.feed", "Reading")

    /** Settings.md:27; the board draws no line on Typed values either. */
    @Test
    fun theThreeInputsCarryNoSecondLine() {
        open()
        listOf("pad", "sliders", "typed").forEach {
            node("settings.stance.$it.label").assertExists()
            assertNone("settings.stance.$it.status")
        }
    }

    /** Settings.md:33. */
    @Test
    fun theReadingGroupCarriesNoFootnote() {
        open()
        node("settings.reading.label").assertExists()
        assertNone("settings.reading.footnote")
    }

    private fun opens(section: String, title: String, sentence: String) {
        open()
        val dialog = "settings_${section}_help_dialog"
        assertNone(dialog)
        node("settings.$section.help").performScrollTo().performClick()
        val inside = hasAnyAncestor(hasTestTag(dialog))
        compose.onNode(isHeading() and hasText(title) and inside).assertIsFocused()
        compose.onNode(hasText(sentence) and inside, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("${dialog}_close").assertTextEquals("Close").assertHasClickAction()
    }

    /** Settings.md:29. */
    @Test
    fun theOpinionMarkOpensItsWords() = opens(
        "stance",
        "Giving an opinion",
        "Three ways to give an opinion: the pad opens on a tap, and you drift to where it feels right; " +
            "sliders give each side of the opinion its own slider; typed values take both numbers exactly.",
    )

    /** Settings.md:31. */
    @Test
    fun theReadingMarkOpensItsWords() = opens(
        "reading",
        "Reading",
        "Every feed starts from what it shows, and a change made inside a feed lasts until you change it back. " +
            "Both choices stay on this device.",
    )

    private fun dialog() = ShadowDialog.getLatestDialog() as ComponentDialog

    /** Settings.md:35: the dialog goes, and the page is where it was with nothing chosen. */
    private fun leavesThePage(section: String, dismiss: (String) -> Unit) {
        open()
        val dialog = "settings_${section}_help_dialog"
        val mark = "settings.$section.help"
        node(mark).performScrollTo()
        compose.waitForIdle()
        val stood = bounds(mark)
        node(mark).performClick()
        node(dialog).assertExists()
        // A keyboard's reader: a touch leaves no control focused.
        compose.runOnIdle { inputMode?.requestInputMode(InputMode.Keyboard) }
        dismiss(dialog)
        compose.waitForIdle()
        assertNone(dialog)
        assertThat(bounds(mark)).isEqualTo(stood)
        node("settings.stance.pad").assertIsSelected()
        assertThat(picks).isEqualTo(0)
        // Left is not used up: the mark opens it again.
        node(mark).performClick()
        node(dialog).assertExists()
    }

    private fun close(dialog: String) {
        compose.onNodeWithTag("${dialog}_close").performClick()
    }

    private fun back() = compose.runOnIdle { dialog().onBackPressedDispatcher.onBackPressed() }

    private fun escape() = compose.runOnIdle {
        dialog().dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ESCAPE))
        dialog().dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ESCAPE))
    }

    /** Above the dialog's window, which wraps its content: the scrim, wherever the window stands. */
    private fun tapTheScrim() = compose.runOnIdle {
        val now = SystemClock.uptimeMillis()
        listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP).forEach { action ->
            val event = MotionEvent.obtain(now, now, action, 1f, OVER_THE_WINDOW, 0)
            dialog().dispatchTouchEvent(event)
            event.recycle()
        }
    }

    @Test
    fun closeLeavesTheOpinionSection() = leavesThePage("stance", ::close)

    @Test
    fun closeLeavesTheReadingSection() = leavesThePage("reading", ::close)

    @Test
    fun backLeavesTheOpinionSection() = leavesThePage("stance") { back() }

    @Test
    fun backLeavesTheReadingSection() = leavesThePage("reading") { back() }

    @Test
    fun theScrimLeavesTheOpinionSection() = leavesThePage("stance") { tapTheScrim() }

    @Test
    fun theScrimLeavesTheReadingSection() = leavesThePage("reading") { tapTheScrim() }

    /** Escape, on a platform whose own dialog tracks the key (Android 16's does). */
    @Test
    @Config(sdk = [36])
    fun escapeLeavesTheReadingSection() = leavesThePage("reading") { escape() }

    private companion object {
        const val OVER_THE_WINDOW = -50f
    }
}
