package com.cogra.core.designsystem.v2.media

import android.app.Activity
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import androidx.activity.ComponentActivity
import androidx.activity.ComponentDialog
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.media3.common.util.UnstableApi
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/**
 * THE VIEWER IS THE ONE SCREEN THAT TURNS (`ViewerLandscape.md:39`; jakob
 * 2026-12-22): it lifts the app's upright lock while it stands and puts it back
 * on every way out, and a turned viewer keeps its black over the page until the
 * window stands upright again. The status bar, hidden while it stands, is back
 * with every way out too (jakob 2026-12-22). What the system then does with
 * either request is a device's to show.
 */
// Media3's `UnstableApi` is a lint marker rather than a Kotlin opt-in.
@UnstableApi
@RunWith(RobolectricTestRunner::class)
// API 26, where a window's request to hide the status bar can be read back
// (`StatusBarAsked.kt`).
@Config(sdk = [26], qualifiers = "w914dp-h411dp-land")
class ViewerTurnTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var shown by mutableStateOf(false)
    private var orientation by mutableIntStateOf(Configuration.ORIENTATION_LANDSCAPE)
    private var smallestWidth by mutableIntStateOf(PHONE_WIDTH)

    private val picture = MediaItem(url = null, aspectRatio = 1f, altText = "A picture")

    /** What `MainActivity`'s manifest asks for. */
    @Before
    fun theAppIsLockedUpright() {
        compose.activity.requestedOrientation = LOCKED
    }

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    @Test
    fun `the lock stands until the viewer opens and is lifted while it stands`() {
        render()
        assertThat(asked()).isEqualTo(LOCKED)

        open()

        assertThat(asked()).isEqualTo(FREE)
    }

    @Test
    fun `the X puts the lock back at once and closes on the upright window`() = leavesTurned {
        compose.onNodeWithTag("${VIEWER_TAG}_close").performClick()
    }

    @Test
    fun `the swipe down puts the lock back at once and closes on the upright window`() = leavesTurned { swipeAway() }

    @Test
    fun `the system Back puts the lock back at once and closes on the upright window`() = leavesTurned { back() }

    @Test
    fun `a tap on the ground puts the lock back at once and closes on the upright window`() = leavesTurned {
        compose.onNodeWithTag("${VIEWER_TAG}_picture", useUnmergedTree = true).performTouchInput {
            click(Offset(width * 0.1f, height * 0.4f))
        }
        // The picture's tap waits out its double tap.
        compose.mainClock.advanceTimeBy(DOUBLE_TAP_WAIT_MS)
    }

    @Test
    fun `the X closes an upright viewer at once with the lock and the bar back`() = leavesUpright {
        compose.onNodeWithTag("${VIEWER_TAG}_close").performClick()
    }

    @Test
    fun `the swipe down closes an upright viewer at once with the lock and the bar back`() =
        leavesUpright { swipeAway() }

    @Test
    fun `the system Back closes an upright viewer at once with the lock and the bar back`() =
        leavesUpright { back() }

    /** Taken away by its host rather than left, the viewer still hands the lock back. */
    @Test
    fun `a viewer its host takes away hands the lock back`() {
        render()
        open()

        compose.runOnIdle { shown = false }
        compose.waitForIdle()

        assertThat(asked()).isEqualTo(LOCKED)
    }

    /** Android 16 ignores the lock from 600dp up: there is no turn back to wait for. */
    @Test
    fun `a large screen's viewer closes without waiting for a turn`() {
        smallestWidth = LARGE_WIDTH
        render()
        open()

        compose.onNodeWithTag("${VIEWER_TAG}_close").performClick()
        compose.waitForIdle()

        assertThat(shown).isFalse()
        assertThat(asked()).isEqualTo(LOCKED)
    }

    @Test
    fun `a window that never turns back does not hold the reader in the viewer`() {
        render()
        open()
        compose.mainClock.autoAdvance = false
        compose.onNodeWithTag("${VIEWER_TAG}_close").performClick()
        aFewFrames()
        compose.mainClock.advanceTimeBy(TURN_BACK_MS / 2)
        assertThat(shown).isTrue()

        compose.mainClock.advanceTimeBy(TURN_BACK_MS)
        aFewFrames()

        assertThat(shown).isFalse()
        compose.mainClock.autoAdvance = true
    }

    /**
     * The turn the viewer allows recreates the activity; the old one going must
     * not lock the phone upright again, or the turn would undo itself.
     */
    @Test
    fun `the activity recreated by the turn leaves the lock lifted`() {
        render()
        open()
        val turning: Activity = compose.activity

        compose.activityRule.scenario.recreate()

        assertThat(turning.isDestroyed).isTrue()
        assertThat(turning.requestedOrientation).isEqualTo(FREE)
    }

    /** One way out of a turned viewer: locked at once, black until upright, then gone. */
    private fun leavesTurned(wayOut: () -> Unit) {
        render()
        open()
        // By hand, or idling would run through the wait for the turn back.
        compose.mainClock.autoAdvance = false

        wayOut()
        aFewFrames()

        assertThat(asked()).isEqualTo(LOCKED)
        assertThat(shown).isTrue()
        compose.onNodeWithTag(VIEWER_TAG).assertExists()
        assertThat(barHidden()).isTrue()

        orientation = Configuration.ORIENTATION_PORTRAIT
        aFewFrames()

        assertThat(shown).isFalse()
        compose.onNodeWithTag(VIEWER_TAG).assertDoesNotExist()
        assertThat(asked()).isEqualTo(LOCKED)
        assertThat(barHidden()).isFalse()
        compose.mainClock.autoAdvance = true
    }

    /** One way out of an upright viewer: nothing to wait for. */
    private fun leavesUpright(wayOut: () -> Unit) {
        orientation = Configuration.ORIENTATION_PORTRAIT
        render()
        open()
        assertThat(barHidden()).isTrue()

        wayOut()
        compose.waitForIdle()

        assertThat(shown).isFalse()
        assertThat(asked()).isEqualTo(LOCKED)
        assertThat(barHidden()).isFalse()
    }

    /** Whether the window in front — the viewer's, else the app's — asks the status bar away. */
    private fun barHidden(): Boolean {
        val front = ShadowDialog.getLatestDialog()?.takeIf { it.isShowing }?.window ?: compose.activity.window
        return front.hidesTheStatusBar()
    }

    /** Lets a state change reach the screen under the hand-held clock, far short of [TURN_BACK_MS]. */
    private fun aFewFrames() = repeat(FRAMES) {
        compose.waitForIdle()
        compose.mainClock.advanceTimeByFrame()
    }

    private fun swipeAway() {
        compose.onNodeWithTag(VIEWER_TAG).performTouchInput {
            swipe(Offset(centerX, height * 0.2f), Offset(centerX, height * 0.9f), durationMillis = SWIPE_MS)
        }
    }

    private fun render() {
        compose.setContent {
            val device = LocalConfiguration.current
            val window = Configuration(device).apply {
                orientation = this@ViewerTurnTest.orientation
                smallestScreenWidthDp = smallestWidth
            }
            CompositionLocalProvider(LocalConfiguration provides window) {
                Cogra2PreviewTheme {
                    if (shown) MediaViewer(items = listOf(picture), onClose = { shown = false })
                }
            }
        }
        compose.waitForIdle()
    }

    private fun open() {
        compose.runOnIdle { shown = true }
        compose.waitForIdle()
    }

    private fun back() {
        compose.runOnUiThread {
            (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed()
        }
    }

    private fun asked(): Int = compose.activity.requestedOrientation

    private companion object {
        const val LOCKED = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        const val FREE = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        const val PHONE_WIDTH = 411
        const val LARGE_WIDTH = 600
        const val FRAMES = 10
        const val SWIPE_MS = 48L
        const val DOUBLE_TAP_WAIT_MS = 400L
    }
}
