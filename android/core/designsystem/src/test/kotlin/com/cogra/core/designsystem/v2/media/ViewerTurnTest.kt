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
 * window stands upright again. What the system then does with the request — the
 * turn itself — is a device's to show.
 */
// Media3's `UnstableApi` is a lint marker rather than a Kotlin opt-in.
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w914dp-h411dp-land")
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
    fun `the swipe down puts the lock back at once and closes on the upright window`() = leavesTurned {
        compose.onNodeWithTag(VIEWER_TAG).performTouchInput {
            swipe(Offset(centerX, height * 0.2f), Offset(centerX, height * 0.9f), durationMillis = SWIPE_MS)
        }
    }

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
    fun `leaving an upright viewer closes it at once with the lock back`() {
        orientation = Configuration.ORIENTATION_PORTRAIT
        render()
        open()

        compose.onNodeWithTag("${VIEWER_TAG}_close").performClick()
        compose.waitForIdle()

        assertThat(shown).isFalse()
        assertThat(asked()).isEqualTo(LOCKED)
    }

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
        compose.mainClock.advanceTimeBy(TURN_BACK_MS / 2)
        assertThat(shown).isTrue()

        compose.mainClock.advanceTimeBy(TURN_BACK_MS)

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
        compose.mainClock.advanceTimeByFrame()
        compose.mainClock.advanceTimeByFrame()

        assertThat(asked()).isEqualTo(LOCKED)
        assertThat(shown).isTrue()
        compose.onNodeWithTag(VIEWER_TAG).assertExists()

        orientation = Configuration.ORIENTATION_PORTRAIT
        compose.mainClock.advanceTimeByFrame()
        compose.mainClock.advanceTimeByFrame()
        compose.mainClock.advanceTimeByFrame()

        assertThat(shown).isFalse()
        compose.onNodeWithTag(VIEWER_TAG).assertDoesNotExist()
        assertThat(asked()).isEqualTo(LOCKED)
        compose.mainClock.autoAdvance = true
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
        const val SWIPE_MS = 48L
        const val DOUBLE_TAP_WAIT_MS = 400L
    }
}
