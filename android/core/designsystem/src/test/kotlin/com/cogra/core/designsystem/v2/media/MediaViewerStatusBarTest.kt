package com.cogra.core.designsystem.v2.media

import android.view.View
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.test.assertTopPositionInRootIsEqualTo
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.media3.common.util.UnstableApi
import com.cogra.core.designsystem.BarGround
import com.cogra.core.designsystem.SystemBarOwner
import com.cogra.core.designsystem.declaredBarGround
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import kotlin.math.roundToInt

/**
 * The viewer and the status bar (jakob 2026-12-22: "when watching a video it
 * should be without status bar", "and when checking a fullscreen image aswell";
 * it replaces his ruling of 2026-12-17 that the strip stays): the bar is hidden
 * while the viewer stands, over a clip and a picture, upright and turned, and is
 * back when it closes — each way out is `ViewerTurnTest`'s. The black reaches
 * every edge and the chrome keeps to the safe area.
 */
// Media3's `UnstableApi` is a lint marker rather than a Kotlin opt-in.
@UnstableApi
@RunWith(RobolectricTestRunner::class)
class MediaViewerStatusBarTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    private val pictures = List(3) { MediaItem(url = null, aspectRatio = 1f, altText = "Picture $it") }
    private val clip = MediaItem(
        url = null,
        aspectRatio = 16f / 9f,
        altText = "A clip",
        videoUrl = "https://media/clip.mp4",
        durationMs = 41_000,
    )

    private fun open(
        items: List<MediaItem> = pictures,
        insets: WindowInsets = WindowInsets(top = CUTOUT, bottom = NAV_BAR),
    ) {
        compose.setContent {
            Cogra2PreviewTheme { MediaViewer(items = items, onClose = {}, insets = insets) }
        }
        compose.waitForIdle()
    }

    private fun SemanticsNode.root(): SemanticsNode = parent?.root() ?: this

    @Test
    fun `the black reaches every edge, the freed strip included`() {
        open()
        val viewer = compose.onNodeWithTag(VIEWER_TAG).fetchSemanticsNode()
        val window = viewer.root().size

        assertThat(viewer.boundsInRoot.left).isEqualTo(0f)
        assertThat(viewer.boundsInRoot.top).isEqualTo(0f)
        assertThat(viewer.boundsInRoot.right.roundToInt()).isEqualTo(window.width)
        // The bottom edge — the navigation bar and its gesture area — stays black.
        assertThat(viewer.boundsInRoot.bottom.roundToInt()).isEqualTo(window.height)
    }

    /** What the safe area holds at the top with the bar gone is the display cutout. */
    @Test
    fun `the X keeps its gap from the cutout, and from the edge where there is none`() {
        open(insets = WindowInsets(top = CUTOUT))
        compose.onNodeWithTag("${VIEWER_TAG}_close").assertTopPositionInRootIsEqualTo(CUTOUT + CHROME_GAP)
    }

    @Test
    fun `the X keeps its gap from the edge of a screen without a cutout`() {
        open(insets = WindowInsets(0, 0, 0, 0))
        compose.onNodeWithTag("${VIEWER_TAG}_close").assertTopPositionInRootIsEqualTo(CHROME_GAP)
    }

    /** Turned, the cutout and a three-button bar stand at the sides. */
    @Test
    @Config(qualifiers = TURNED)
    fun `the turned transport's bar keeps clear of the cutout and the navigation bar at its sides`() {
        open(items = listOf(clip), insets = WindowInsets(left = CUTOUT, right = NAV_BAR))
        val bar = compose.onNodeWithTag(BAR_TAG, useUnmergedTree = true).getUnclippedBoundsInRoot()
        val viewer = compose.onNodeWithTag(VIEWER_TAG).getUnclippedBoundsInRoot()
        assertThat(bar.left.value).isAtLeast((CUTOUT + BAR_GAP).value - 1f)
        assertThat(bar.right.value).isAtMost((viewer.right - NAV_BAR - BAR_GAP).value + 1f)
    }

    @Test
    @Config(sdk = [LEGACY], qualifiers = UPRIGHT)
    fun `an upright picture stands without the status bar`() = hidesTheBar(pictures)

    @Test
    @Config(sdk = [LEGACY], qualifiers = TURNED)
    fun `a turned picture stands without the status bar`() = hidesTheBar(pictures)

    @Test
    @Config(sdk = [LEGACY], qualifiers = UPRIGHT)
    fun `an upright clip stands without the status bar`() = hidesTheBar(listOf(clip))

    @Test
    @Config(sdk = [LEGACY], qualifiers = TURNED)
    fun `a turned clip stands without the status bar`() = hidesTheBar(listOf(clip))

    private fun hidesTheBar(items: List<MediaItem>) {
        open(items)
        val viewer = ShadowDialog.getLatestDialog().window!!
        assertThat(viewer.hidesTheStatusBar()).isTrue()
        // The app's own window asks for nothing, which is what brings the bar back,
        // and the navigation bar is not asked to go.
        assertThat(compose.activity.window.hidesTheStatusBar()).isFalse()
        @Suppress("DEPRECATION")
        assertThat(viewer.decorView.systemUiVisibility and View.SYSTEM_UI_FLAG_HIDE_NAVIGATION).isEqualTo(0)
    }

    /** The app left and come back to: the bar follows whether the viewer still stands. */
    @Test
    @Config(sdk = [LEGACY])
    fun `the app back from the background shows the bar once the viewer has closed`() {
        var shown by mutableStateOf(true)
        compose.setContent {
            Cogra2PreviewTheme { if (shown) MediaViewer(items = pictures, onClose = { shown = false }) }
        }
        compose.waitForIdle()
        awayAndBack()
        assertThat(ShadowDialog.getLatestDialog().window!!.hidesTheStatusBar()).isTrue()

        compose.onNodeWithTag("${VIEWER_TAG}_close").performClick()
        compose.waitForIdle()
        awayAndBack()

        assertThat(ShadowDialog.getLatestDialog().isShowing).isFalse()
        assertThat(compose.activity.window.hidesTheStatusBar()).isFalse()
    }

    private fun awayAndBack() {
        compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        compose.waitForIdle()
    }

    /** Before Android 15 a window without the bar has to ask for the room beside the cutout. */
    @Test
    @Config(sdk = [33])
    fun `the viewer's window reaches beside the display cutout`() {
        open()
        assertThat(ShadowDialog.getLatestDialog().window!!.attributes.layoutInDisplayCutoutMode)
            .isEqualTo(WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS)
    }

    @Test
    fun `the viewer's window does not dim the strip`() {
        open()
        val attributes = ShadowDialog.getLatestDialog().window!!.attributes
        assertThat(attributes.flags and WindowManager.LayoutParams.FLAG_DIM_BEHIND).isEqualTo(0)
        assertThat(attributes.dimAmount).isEqualTo(0f)
    }

    // A bar the reader swipes in wears light icons on the viewer's black,
    // whatever the app's reading was.
    @Test
    fun `the viewer's window wears light icons on its black`() {
        val app = compose.activity.window
        compose.runOnUiThread {
            WindowCompat.getInsetsController(app, app.decorView).isAppearanceLightStatusBars = true
        }
        open()
        val viewer = ShadowDialog.getLatestDialog().window!!
        assertThat(WindowCompat.getInsetsController(viewer, viewer.decorView).isAppearanceLightStatusBars).isFalse()
    }

    // The declaration outlives the hidden bar: a swipe from the top shows the bar
    // over the viewer for a moment, on its black with light icons, and the app
    // theme's reading returns when the viewer closes.
    @Test
    fun `the viewer declares its dark ground while it stands and the app's returns when it closes`() {
        var shown by mutableStateOf(true)
        var declared: BarGround? = null
        compose.setContent {
            SystemBarOwner(appGround = BarGround.AppLight) {
                declared = declaredBarGround()
                Cogra2PreviewTheme {
                    if (shown) MediaViewer(items = pictures, onClose = { shown = false })
                }
            }
        }
        compose.waitForIdle()
        assertThat(declared).isEqualTo(BarGround.ForcedDark)
        val app = compose.activity.window
        assertThat(WindowCompat.getInsetsController(app, app.decorView).isAppearanceLightStatusBars).isFalse()

        shown = false
        compose.waitForIdle()
        assertThat(declared).isNull()
        assertThat(WindowCompat.getInsetsController(app, app.decorView).isAppearanceLightStatusBars).isTrue()
    }

    private companion object {
        /** A phone's own cutout and bar, as a test can state them. */
        val CUTOUT = 24.dp
        val NAV_BAR = 48.dp

        /** `padding: "8px"` around the X (`MediaViewer.jsx:175`). */
        val CHROME_GAP = 8.dp

        /** The bar's own `padding: 0 12px`. */
        val BAR_GAP = 12.dp

        /** Where the compat controller still speaks in flags a test can read ([hidesTheStatusBar]). */
        const val LEGACY = 26

        const val UPRIGHT = "w411dp-h914dp-port"
        const val TURNED = "w914dp-h411dp-land"
    }
}
