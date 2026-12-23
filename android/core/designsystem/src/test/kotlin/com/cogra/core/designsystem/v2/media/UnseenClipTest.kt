package com.cogra.core.designsystem.v2.media

import android.content.Context
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.media3.common.util.UnstableApi
import androidx.test.core.app.ApplicationProvider
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * A CLIP NOBODY CAN SEE DOES NOT PLAY (jakob 2026-12-22; Feed.md:83,
 * Reel.md:189, PostDetailVideo.md:43 (design round 89 reel fill, 3872f44e6)):
 * every surface that plays a clip, on a screen that is left while it is still
 * composed.
 *
 * That is what a push, a tab switch and a back all are: Navigation stops the
 * entry being left at once (`ON_STOP`) and keeps it composed until its exit
 * transition has run. `UnseenClipNavigationTest` (app) walks the real
 * `NavHost`; this pins the surfaces one by one.
 */
// Media3's `UnstableApi` is a lint marker rather than a Kotlin opt-in,
// so it propagates by being applied here — `@OptIn` has no effect on it.
@UnstableApi
@RunWith(RobolectricTestRunner::class)
class UnseenClipTest {

    @get:Rule
    val compose = createComposeRule()

    private val context = ApplicationProvider.getApplicationContext<Context>()

    private val screen = FakeLifecycleOwner()
    private var sheet by mutableStateOf(false)

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    /** The clip of a card, on every scrolling list. */
    @Test
    fun aCardsClipStopsWithItsScreen() = stopsWithItsScreen {
        MediaGallery(items = listOf(item()), modifier = Modifier.width(FRAME))
    }

    @Test
    fun theDetailsClipStopsWithItsScreen() = stopsWithItsScreen { DetailClip(item = item()) }

    @Test
    fun theStreamsClipStopsWithItsScreen() = stopsWithItsScreen { Player(VideoControls.Stream) }

    /** The rung the fullscreen viewer and the composer's cover step wear. */
    @Test
    fun aClipUnderTheTransportStopsWithItsScreen() = stopsWithItsScreen { Player(VideoControls.Full) }

    /** The screen comes back while it is still composed — a back caught mid-transition. */
    @Test
    fun aScreenThatComesBackPlaysItsClipWhereItStood() {
        show { Player(VideoControls.SoundOnly) }
        compose.runOnIdle { VideoStage.holding?.player?.seekTo(AT) }
        leave()

        comeBack()

        assertThat(plays()).isTrue()
        assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(AT)
    }

    /**
     * A sheet's row closes the sheet and opens a page in one press: the cover
     * lifts on a screen already left, and that starts nothing there.
     */
    @Test
    fun aSheetClosingOnAScreenAlreadyLeftStartsNothing() {
        showDetailUnderASheet()

        closeTheSheetAndLeave()

        assertThat(plays()).isFalse()
        assertThat(VideoStage.holding?.owner).isNull()
    }

    /** PostDetailVideo.md:45 — and the clip that sheet stopped resumes once the reader is back. */
    @Test
    fun theClipThatSheetStoppedResumesOnTheReturn() {
        showDetailUnderASheet()
        closeTheSheetAndLeave()

        comeBack()

        assertThat(plays()).isTrue()
    }

    /** PostDetailVideo.md:47, :55 (design round 89 clip return, e976035f5). */
    @Test
    fun theDetailsClipTheReaderPausedStaysPausedOnTheReturn() = pausedStaysPaused { DetailClip(item = item()) }

    /** ViewerVideo.md:35 — under the transport the viewer wears, too. */
    @Test
    fun aPausedClipUnderTheTransportStaysPausedOnTheReturn() = pausedStaysPaused { Player(VideoControls.Full) }

    /** ViewerVideo.md:33 — and what was playing there plays on. */
    @Test
    fun aPlayingClipUnderTheTransportPlaysOnAfterTheBackground() {
        show { Player(VideoControls.Full) }
        compose.runOnIdle { VideoStage.holding?.player?.seekTo(AT) }

        leave()
        compose.runOnIdle { VideoStageLifecycle.onStop(screen) }
        comeBack()

        assertThat(plays()).isTrue()
        assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(AT)
    }

    /** PostDetailVideo.md:49, :57 — suppressed at the return, a playing clip starts nothing. */
    @Test
    fun suppressionArrivingWhileAwayStartsNothingOnTheReturn() {
        var suppressed = false
        show {
            CompositionLocalProvider(LocalAutoplaySuppression provides AutoplaySuppression { suppressed }) {
                DetailClip(item = item())
            }
        }
        assertThat(plays()).isTrue()

        leave()
        suppressed = true
        comeBack()

        assertThat(plays()).isFalse()
    }

    /** Feed.md:87 — suppressed at the return, the feed's clip stands frozen where it was, its play disc on. */
    @Test
    fun suppressedACardsClipStandsFrozenOnTheReturn() {
        var suppressed = false
        val device = AutoplaySuppression { suppressed }
        show {
            CompositionLocalProvider(LocalAutoplaySuppression provides device) {
                MediaGallery(items = listOf(item()), modifier = Modifier.width(FRAME), node = DataNode("card.media"))
            }
        }
        assertThat(plays()).isTrue()
        compose.runOnIdle { VideoStage.holding?.player?.seekTo(AT) }

        leave()
        suppressed = true
        comeBack()

        assertThat(plays()).isFalse()
        assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(AT)
        compose.onNodeWithTag("card.media.frame.playDisc", useUnmergedTree = true).assertExists()
    }

    /** PostDetailVideo.md:45, :47 — another page.s clip took the player: it still stands where it stood. */
    @Test
    fun aClipAnotherPagesClipPutOutReturnsWhereItStood() {
        show { DetailClip(item = item()) }
        compose.runOnIdle {
            VideoStage.holding?.player?.seekTo(AT)
            VideoStage.holding?.player?.pause()
        }
        leave()
        compose.runOnIdle { VideoStage.claim(context, OTHER, this) }

        comeBack()

        assertThat(VideoStage.holding?.url).isEqualTo(CLIP)
        assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(AT)
        assertThat(plays()).isFalse()
    }

    /**
     * Feed.md:81, :85 — a backgrounded app gives its decoder back, and the clip
     * resumes from the frame it reached, not from its start.
     */
    @Test
    fun aClipResumesFromTheFrameItReachedAfterTheBackground() {
        show { Player(VideoControls.SoundOnly) }
        compose.runOnIdle { VideoStage.holding?.player?.seekTo(AT) }

        leave()
        compose.runOnIdle { VideoStageLifecycle.onStop(screen) }
        assertThat(VideoStage.holding).isNull()
        comeBack()

        assertThat(plays()).isTrue()
        assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(AT)
    }

    /** The frame reached is that clip's alone: another clip starts from its beginning. */
    @Test
    fun anotherClipAfterTheBackgroundStartsFromItsBeginning() {
        compose.runOnUiThread {
            VideoStage.claim(context, CLIP, Any())
            VideoStage.holding?.player?.seekTo(AT)
            VideoStageLifecycle.onStop(screen)

            VideoStage.claim(context, OTHER, Any())

            assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(0L)
        }
    }

    /** It is given back once: a clip met again later starts as any clip does. */
    @Test
    fun theFrameReachedIsGivenBackOnce() {
        compose.runOnUiThread {
            VideoStage.claim(context, CLIP, Any())
            VideoStage.holding?.player?.seekTo(AT)
            VideoStageLifecycle.onStop(screen)
            VideoStage.claim(context, CLIP, Any())
            VideoStage.claim(context, OTHER, Any())

            VideoStage.claim(context, CLIP, Any())

            assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(0L)
        }
    }

    private fun stopsWithItsScreen(clip: @Composable () -> Unit) {
        show(clip)
        assertThat(plays()).isTrue()

        leave()

        assertThat(plays()).isFalse()
        assertThat(VideoStage.holding?.owner).isNull()
    }

    /** Left and come back to twice: still composed, then from the background with the decoder given back. */
    private fun pausedStaysPaused(clip: @Composable () -> Unit) {
        show(clip)
        assertThat(plays()).isTrue()
        compose.runOnIdle {
            VideoStage.holding?.player?.seekTo(AT)
            VideoStage.holding?.player?.pause()
        }

        leave()
        comeBack()
        assertThat(VideoStage.holding?.owner).isNotNull()
        assertThat(plays()).isFalse()

        leave()
        compose.runOnIdle { VideoStageLifecycle.onStop(screen) }
        comeBack()
        assertThat(VideoStage.holding?.owner).isNotNull()
        assertThat(plays()).isFalse()
        assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(AT)
    }

    private fun showDetailUnderASheet() {
        show {
            CoveringLayersHost {
                CoversSurface(open = sheet, kind = CoverKind.Suspend)
                DetailClip(item = item())
            }
        }
        compose.runOnIdle { sheet = true }
        compose.waitForIdle()
        assertThat(plays()).isFalse()
    }

    private fun closeTheSheetAndLeave() {
        compose.runOnIdle {
            sheet = false
            screen.registry.currentState = Lifecycle.State.CREATED
        }
        compose.waitForIdle()
    }

    private fun show(clip: @Composable () -> Unit) {
        compose.setContent {
            Cogra2PreviewTheme { CompositionLocalProvider(LocalLifecycleOwner provides screen, content = clip) }
        }
        comeBack()
    }

    private fun leave() = moveTo(Lifecycle.State.CREATED)

    private fun comeBack() = moveTo(Lifecycle.State.RESUMED)

    private fun moveTo(state: Lifecycle.State) {
        compose.runOnIdle { screen.registry.currentState = state }
        compose.waitForIdle()
    }

    private fun plays(): Boolean = VideoStage.holding?.player?.playWhenReady == true

    @Composable
    private fun Player(controls: VideoControls) {
        VideoPlayer(
            url = CLIP,
            posterUrl = null,
            autoplay = true,
            controls = controls,
            modifier = Modifier.fillMaxWidth().height(FRAME),
        )
    }

    private fun item() = MediaItem(url = null, aspectRatio = 16f / 9f, videoUrl = CLIP, durationMs = 41_000)

    private class FakeLifecycleOwner : LifecycleOwner {
        // `createUnsafe` is the registry's own documented testing
        // constructor: it drops the main-thread assertions a real owner
        // relies on.
        val registry: LifecycleRegistry = LifecycleRegistry.createUnsafe(this)

        override val lifecycle: Lifecycle get() = registry
    }

    private companion object {
        const val CLIP = "https://example.invalid/clip.mp4"
        const val OTHER = "https://example.invalid/other.mp4"
        const val AT = 6_000L
        val FRAME = 200.dp
    }
}
