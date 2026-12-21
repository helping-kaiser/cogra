package com.cogra.core.designsystem.v2.media

import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.test.assertTopPositionInRootIsEqualTo
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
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
import org.robolectric.shadows.ShadowDialog
import kotlin.math.roundToInt

/**
 * The viewer under the system-bar law (`app/ui/SystemBars.kt`): its content's
 * black stops below the status bar and reaches every other edge — the
 * 2026-09-15 "black reaches the edges" ruling stands for the bottom, gesture
 * area included, and the sides — and the strip shows the viewer's black with
 * light icons while it stands, declared as the stream's dark ground is, the
 * app theme's reading returning when it closes (`ViewerPicture.md:5`; jakob
 * 2026-12-17, i). Its window does not dim the strip.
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

    private fun open() {
        compose.setContent {
            Cogra2PreviewTheme {
                MediaViewer(
                    items = pictures,
                    onClose = {},
                    insets = WindowInsets(top = STATUS_BAR, bottom = NAV_BAR),
                    statusBar = WindowInsets(top = STATUS_BAR),
                )
            }
        }
        compose.waitForIdle()
    }

    private fun SemanticsNode.root(): SemanticsNode = parent?.root() ?: this

    @Test
    fun `the black stops below the status bar and reaches every other edge`() {
        open()
        val viewer = compose.onNodeWithTag(VIEWER_TAG).fetchSemanticsNode()
        val window = viewer.root().size
        val bar = with(compose.density) { STATUS_BAR.toPx() }.roundToInt()

        compose.onNodeWithTag(VIEWER_TAG).assertTopPositionInRootIsEqualTo(STATUS_BAR)
        assertThat(viewer.boundsInRoot.left).isEqualTo(0f)
        assertThat(viewer.boundsInRoot.right.roundToInt()).isEqualTo(window.width)
        // The bottom edge — the navigation bar and its gesture area — stays black.
        assertThat(viewer.boundsInRoot.bottom.roundToInt()).isEqualTo(window.height)
        assertThat(viewer.size.height).isEqualTo(window.height - bar)
    }

    @Test
    fun `the X still sits its gap below the bar, not a second bar below it`() {
        open()
        compose.onNodeWithTag("${VIEWER_TAG}_close").assertTopPositionInRootIsEqualTo(STATUS_BAR + CHROME_GAP)
    }

    @Test
    fun `the viewer's window does not dim the strip`() {
        open()
        val attributes = ShadowDialog.getLatestDialog().window!!.attributes
        assertThat(attributes.flags and WindowManager.LayoutParams.FLAG_DIM_BEHIND).isEqualTo(0)
        assertThat(attributes.dimAmount).isEqualTo(0f)
    }

    // ViewerPicture.md:5 (jakob 2026-12-17, i): light icons on the viewer's
    // black, whatever the app's reading was.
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

    // ViewerPicture.md:5, ViewerVideo.md:5, ViewerLandscape.md:11: while the
    // viewer stands the strip shows its black — declared as the stream's dark
    // ground is, which the app's root paints and the owner gives light icons —
    // and the app theme's reading returns when it closes.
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
        /** A phone's own bars, as a test can state them. */
        val STATUS_BAR = 24.dp
        val NAV_BAR = 48.dp

        /** `padding: "8px"` around the X (`MediaViewer.jsx:175`). */
        val CHROME_GAP = 8.dp
    }
}
