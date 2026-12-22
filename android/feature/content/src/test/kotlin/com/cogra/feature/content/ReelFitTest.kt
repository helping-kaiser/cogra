package com.cogra.feature.content

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.DpRect
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import com.cogra.core.designsystem.v2.media.VideoSound
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.core.designsystem.v2.media.sized
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.PostView
import com.cogra.domain.score.Standing
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * HOW A CLIP MEETS THE STREAM'S STAGE (Reel.md:29-41 (design round 89 reel
 * fill, d0a3c5c6c)). The expected sizes were worked out from the law's words
 * with whole-number shapes, apart from the code under test.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h860dp")
class ReelFitTest {

    @get:Rule
    val compose = createComposeRule()

    private var stage by mutableStateOf(STAGES.first())
    private var clip by mutableStateOf(post(SHAPES.first()))

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    /** :31, :33, :35, :39 — which shapes fill, whatever the stage. */
    @Test
    fun aClipOf916OrTallerFillsAndAWiderOneStandsWhole() {
        SHAPES.forEach { shape ->
            assertWithMessage(shape.name).that(streamScale(shape.ratio))
                .isEqualTo(if (shape.fills) ContentScale.FillHeight else ContentScale.Fit)
        }
    }

    /** :37 — a shape nobody knows yet is no reason to cut. */
    @Test
    fun anUnknownShapeCutsNothing() {
        assertThat(streamScale(null)).isEqualTo(ContentScale.Fit)
    }

    /** :29-:41 — every shape on every stage: its size, and centred both ways. */
    @Test
    fun everyShapeStandsOnEveryStageAsTheLawSizesIt() {
        render()
        SHAPES.forEach { shape ->
            STAGES.forEachIndexed { at, on ->
                compose.runOnIdle {
                    stage = on
                    clip = post(shape)
                }
                assertStands("${shape.name} on ${on.name}", shape.sizes[at])
            }
        }
    }

    /** :37 — no shape on the post: the black until the player reports one, then the same fit. */
    @Test
    fun aClipWithNoStatedShapeStandsAtTheOneThePlayerReports() {
        stage = STAGES[1]
        clip = post(SHAPES.first(), stated = false)
        render()
        compose.onNodeWithTag(UNSHAPED, useUnmergedTree = true).assertExists()

        report(VideoSize(1080, 1920))
        compose.onNodeWithTag(UNSHAPED, useUnmergedTree = true).assertDoesNotExist()
        assertStands("reported 9:16", 438.8f to 780f)

        report(VideoSize(1080, 1350))
        assertStands("reported 4:5", 360f to 450f)

        // Anamorphic: 540 x 1920 pixels, each twice as wide as tall, is 9:16.
        report(VideoSize(540, 1920, 2f))
        assertStands("reported in wide pixels", 438.8f to 780f)

        report(VideoSize.UNKNOWN)
        compose.onNodeWithTag(UNSHAPED, useUnmergedTree = true).assertExists()
    }

    /** :37 — the post's own word stands where it has one, whatever the player says. */
    @Test
    fun aStatedShapeIsNeverWaitedFor() {
        stage = STAGES[1]
        render()
        compose.onNodeWithTag(UNSHAPED, useUnmergedTree = true).assertDoesNotExist()

        report(VideoSize(1080, 1080))

        assertStands("stated 9:16", 438.8f to 780f)
    }

    /** :37, :39 — a wide clip whose post states no shape stands whole too. */
    @Test
    fun aReportedWideClipStandsWhole() {
        assertThat(streamScale(16f / 9f)).isEqualTo(ContentScale.Fit)
        clip = post(SHAPES.first(), stated = false)
        render()

        report(VideoSize(1920, 1080))

        assertStands("reported 16:9", 360f to 202.5f)
    }

    private fun assertStands(what: String, size: Pair<Float, Float>) {
        compose.waitForIdle()
        val surface = bounds("video_surface")
        val ground = bounds("reel.stage")
        assertWithMessage("$what, the stage").that(ground.width.value).isWithin(1f).of(stage.width)
        assertWithMessage("$what, the stage").that(ground.height.value).isWithin(1f).of(stage.height)
        assertWithMessage("$what, width").that(surface.width.value).isWithin(1f).of(size.first)
        assertWithMessage("$what, height").that(surface.height.value).isWithin(1f).of(size.second)
        val beside = surface.left.value - ground.left.value
        val above = surface.top.value - ground.top.value
        assertWithMessage("$what, the sides").that(beside)
            .isWithin(1f).of(ground.right.value - surface.right.value)
        assertWithMessage("$what, above and below").that(above)
            .isWithin(1f).of(ground.bottom.value - surface.bottom.value)
        assertWithMessage("$what, nothing cut above").that(above).isAtLeast(0f)
    }

    private fun bounds(tag: String): DpRect =
        compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()

    private fun report(size: VideoSize) {
        compose.runOnIdle { VideoStage.sized(URL, size) }
        compose.waitForIdle()
    }

    private fun render() {
        compose.setContent {
            Box(Modifier.size(stage.width.dp, stage.height.dp)) {
                ReelScreen(
                    session = StreamSession.open(listOf(clip), clip.id, hasMore = false),
                    originBusy = false,
                    standing = { Standing.Dash },
                    revealed = { false },
                    onReveal = {},
                    onWantMore = {},
                    onSeen = {},
                    onSeenCheckpoint = {},
                    doors = ReelDoors(onBack = {}, onOpenProfile = {}, onOpenTrace = {}),
                )
            }
        }
        compose.waitForIdle()
    }

    private fun post(shape: Shape, stated: Boolean = true): PostView = testPost("a").copy(
        content = testModeratedField(null),
        attachments = listOf(
            MediaAssetView(
                id = "m-a",
                url = URL,
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = if (stated) shape.ratio else MediaAssetView.FALLBACK_RATIO,
                shapeStated = stated,
                mimeType = "video/mp4",
                durationMs = 8_000,
            ),
        ),
    )

    private class Stage(val name: String, val width: Float, val height: Float)

    /** [sizes]: width to height on each of [STAGES], in their order. */
    private class Shape(
        val name: String,
        val ratio: Float,
        val fills: Boolean,
        vararg val sizes: Pair<Float, Float>,
    )

    private companion object {
        const val URL = "https://example.invalid/a.mp4"
        const val UNSHAPED = "video_unshaped"

        val STAGES = listOf(
            Stage("9:16", 360f, 640f),
            Stage("9:19.5", 360f, 780f),
            Stage("9:21", 360f, 840f),
            Stage("a little wider than 9:16", 360f, 630f),
        )

        val SHAPES = listOf(
            Shape("9:16", 9f / 16f, true, 360f to 640f, 438.8f to 780f, 472.5f to 840f, 354.4f to 630f),
            Shape("1080x1918", 1080f / 1918f, true, 360.4f to 640f, 439.2f to 780f, 473f to 840f, 354.7f to 630f),
            Shape(
                "1080x1900",
                1080f / 1900f,
                false,
                360f to 633.3f,
                360f to 633.3f,
                360f to 633.3f,
                358.1f to 630f,
            ),
            Shape("9:19.5", 9f / 19.5f, true, 295.4f to 640f, 360f to 780f, 387.7f to 840f, 290.8f to 630f),
            Shape("9:21", 9f / 21f, true, 274.3f to 640f, 334.3f to 780f, 360f to 840f, 270f to 630f),
            Shape("4:5", 4f / 5f, false, 360f to 450f, 360f to 450f, 360f to 450f, 360f to 450f),
            Shape("1:1", 1f, false, 360f to 360f, 360f to 360f, 360f to 360f, 360f to 360f),
            Shape("3:4", 3f / 4f, false, 360f to 480f, 360f to 480f, 360f to 480f, 360f to 480f),
            Shape("2:3", 2f / 3f, false, 360f to 540f, 360f to 540f, 360f to 540f, 360f to 540f),
        )
    }
}
