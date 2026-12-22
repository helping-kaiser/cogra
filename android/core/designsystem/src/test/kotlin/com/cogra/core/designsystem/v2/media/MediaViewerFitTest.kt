package com.cogra.core.designsystem.v2.media

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.DpRect
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import androidx.media3.common.util.UnstableApi
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * THE WHOLE FRAME IS ALWAYS VISIBLE IN THE VIEWER (jakob 2026-12-22, hand test:
 * a nearly square clip filled a turned phone's width and lost its top and
 * bottom): `ViewerVideo.md:9` "the clip stands whole at its own ratio, never
 * cut", `ViewerLandscape.md:3`-`:5`. Every shape a post can hold, on an upright
 * and on a turned phone; and the tap on the ground a turned phone leaves at the
 * frame's sides closes the viewer (`ViewerVideo.md:45`, `ViewerPicture.md:29`).
 */
// Media3's `UnstableApi` is a lint marker rather than a Kotlin opt-in.
@UnstableApi
@RunWith(RobolectricTestRunner::class)
class MediaViewerFitTest {

    @get:Rule
    val compose = createComposeRule()

    private var closed = false

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    @Test
    @Config(qualifiers = TURNED)
    fun `a wide clip stands whole on a turned phone`() = assertWhole(16f / 9f)

    @Test
    @Config(qualifiers = TURNED)
    fun `a nearly square clip stands whole on a turned phone`() = assertWhole(NEARLY_SQUARE)

    @Test
    @Config(qualifiers = TURNED)
    fun `a tall clip stands whole on a turned phone`() = assertWhole(9f / 16f)

    @Test
    @Config(qualifiers = TURNED)
    fun `a clip wider than the turned phone stands whole on it`() = assertWhole(3f)

    @Test
    @Config(qualifiers = UPRIGHT)
    fun `a wide clip stands whole on an upright phone`() = assertWhole(16f / 9f)

    @Test
    @Config(qualifiers = UPRIGHT)
    fun `a nearly square clip stands whole on an upright phone`() = assertWhole(NEARLY_SQUARE)

    @Test
    @Config(qualifiers = UPRIGHT)
    fun `a clip taller than the upright phone stands whole on it`() = assertWhole(0.4f)

    /** `ViewerLandscape.md:3`, `:5` — the whole height, the ground at the sides. */
    @Test
    @Config(qualifiers = TURNED)
    fun `a turned clip takes the whole height and leaves its ground at the sides`() {
        show(clip(NEARLY_SQUARE))
        val stage = bounds("${VIEWER_TAG}_video")
        val surface = bounds(SURFACE_TAG)

        assertThat(surface.height.value).isWithin(TOLERANCE).of(stage.height.value)
        val left = surface.left.value - stage.left.value
        assertThat(left).isGreaterThan(0f)
        assertThat(stage.right.value - surface.right.value).isWithin(TOLERANCE).of(left)
    }

    @Test
    @Config(qualifiers = TURNED)
    fun `a tap on the ground beside a turned clip closes the viewer`() {
        show(clip(NEARLY_SQUARE))
        tap("${VIEWER_TAG}_video", GROUND_X)
        assertThat(closed).isTrue()
    }

    @Test
    @Config(qualifiers = TURNED)
    fun `a tap on the turned clip itself never closes the viewer`() {
        show(clip(NEARLY_SQUARE))
        tap("${VIEWER_TAG}_video", FRAME_X)
        assertThat(closed).isFalse()
        compose.onNodeWithTag(TRANSPORT_TAG, useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    @Config(qualifiers = TURNED)
    fun `a tap on the ground beside a turned picture closes the viewer`() {
        show(picture(NEARLY_SQUARE))
        tap("${VIEWER_TAG}_picture", GROUND_X)
        assertThat(closed).isTrue()
    }

    @Test
    @Config(qualifiers = TURNED)
    fun `a tap on the turned picture itself never closes the viewer`() {
        show(picture(NEARLY_SQUARE))
        tap("${VIEWER_TAG}_picture", FRAME_X)
        assertThat(closed).isFalse()
    }

    @Test
    fun `the ground is what the fitted frame leaves, and only on a turned stage`() {
        assertThat(sideGround(800f, 400f, 1f)).isEqualTo(200f)
        assertThat(sideGround(800f, 400f, 2f)).isEqualTo(0f)
        assertThat(sideGround(800f, 400f, 3f)).isEqualTo(0f)
        assertThat(sideGround(400f, 800f, 0.25f)).isEqualTo(0f)
    }

    /** The surface inside its stage on every edge, at the clip's own shape, touching one pair of edges. */
    private fun assertWhole(ratio: Float) {
        show(clip(ratio))
        val stage = bounds("${VIEWER_TAG}_video")
        val surface = bounds(SURFACE_TAG)

        assertThat(surface.left.value).isAtLeast(stage.left.value - TOLERANCE)
        assertThat(surface.top.value).isAtLeast(stage.top.value - TOLERANCE)
        assertThat(surface.right.value).isAtMost(stage.right.value + TOLERANCE)
        assertThat(surface.bottom.value).isAtMost(stage.bottom.value + TOLERANCE)
        assertThat(surface.width / surface.height).isWithin(RATIO_TOLERANCE).of(ratio)
        val slack = minOf(stage.width.value - surface.width.value, stage.height.value - surface.height.value)
        assertThat(slack).isWithin(TOLERANCE).of(0f)
    }

    private fun show(item: MediaItem) {
        compose.setContent {
            Cogra2PreviewTheme {
                MediaViewer(items = listOf(item), onClose = { closed = true }, insets = WindowInsets(0, 0, 0, 0))
            }
        }
        compose.waitForIdle()
    }

    private fun bounds(tag: String): DpRect =
        compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()

    /**
     * Below the X and above the bar, at [x] of the width. A picture's tap waits
     * out its double tap, and a turned viewer the turn back.
     */
    private fun tap(tag: String, x: Float) {
        compose.onNodeWithTag(tag, useUnmergedTree = true).performTouchInput {
            click(Offset(width * x, height * TAP_Y))
        }
        compose.mainClock.advanceTimeBy(LEFT_MS)
        compose.waitForIdle()
    }

    private fun clip(ratio: Float) = MediaItem(
        url = null,
        aspectRatio = ratio,
        altText = "A clip",
        videoUrl = "https://media/clip.mp4",
        durationMs = 41_000,
    )

    private fun picture(ratio: Float) = MediaItem(url = null, aspectRatio = ratio, altText = "A picture")

    private companion object {
        /** A Pixel 6's window, upright and turned. */
        const val UPRIGHT = "w411dp-h914dp-port"
        const val TURNED = "w914dp-h411dp-land"

        /** Wider than tall, so the detail holds it, and almost square. */
        const val NEARLY_SQUARE = 1.08f

        /** Shares of the turned width: on the left ground, and on the frame clear of the play button. */
        const val GROUND_X = 0.1f
        const val FRAME_X = 0.35f
        const val TAP_Y = 0.35f

        const val TOLERANCE = 1f
        const val RATIO_TOLERANCE = 0.02f
        const val LEFT_MS = 2 * TURN_BACK_MS
    }
}
