package com.cogra.feature.content

import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.media3.common.util.UnstableApi
import com.cogra.core.designsystem.v2.media.AutoplaySuppression
import com.cogra.core.designsystem.v2.media.LocalAutoplaySuppression
import com.cogra.core.designsystem.v2.media.VideoSound
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.PostView
import com.cogra.domain.score.Standing
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * THE CLIP UNDER THE PLATFORM'S SHARE SHEET (Reel.md:249, :251 (design round 89
 * reel fill, d0a3c5c6c)). The sheet is another activity over this one, so the
 * test takes the real activity through what that does to it: paused while the
 * sheet stands (stopped where an app the reader picked covers it), resumed when
 * it is in front again.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h820dp")
class ReelShareTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var paused by mutableStateOf<String?>(null)

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    @Test
    fun aPlayingClipPausesUnderTheShareSheetAndPlaysOnWhenItCloses() {
        render()
        assertThat(plays()).isTrue()

        share()
        assertThat(plays()).isFalse()
        activity(Lifecycle.State.STARTED)
        assertThat(plays()).isFalse()

        activity(Lifecycle.State.RESUMED)
        assertThat(plays()).isTrue()
        assertThat(paused).isNull()
    }

    /** The post's link goes to the platform's own sheet. */
    @Test
    fun theTapOpensThePlatformsShareSheetWithTheLink() {
        render()

        share()

        val chooser = shadowOf(compose.activity).nextStartedActivity
        assertThat(chooser.action).isEqualTo(Intent.ACTION_CHOOSER)
        @Suppress("DEPRECATION") // the typed getter is API 33's
        val send = chooser.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
        assertThat(send?.getStringExtra(Intent.EXTRA_TEXT)).isEqualTo("https://example.invalid/posts/a")
    }

    @Test
    fun aClipTheReaderPausedStaysPausedWhenTheSheetCloses() {
        render()
        compose.runOnIdle { VideoStage.rendered(URL) }
        compose.onNodeWithTag("reel.stage", useUnmergedTree = true).performTouchInput { click(center) }
        compose.waitForIdle()
        assertThat(plays()).isFalse()

        share()
        activity(Lifecycle.State.STARTED)
        activity(Lifecycle.State.RESUMED)

        assertThat(plays()).isFalse()
        assertThat(paused).isEqualTo("a")
        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).assertExists()
    }

    /** Under suppressed autoplay too, a clip the reader had started plays on. */
    @Test
    fun aClipStartedUnderSuppressionPlaysOnToo() {
        render(suppressed = true)
        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
        assertThat(plays()).isTrue()

        share()
        assertThat(plays()).isFalse()
        activity(Lifecycle.State.STARTED)
        activity(Lifecycle.State.RESUMED)

        assertThat(plays()).isTrue()
    }

    /** Reel.md:201 (design round 89 clip return, e976035f5) — but not after the background. */
    @Test
    fun aClipStartedUnderSuppressionStandsPausedAfterTheBackground() {
        render(suppressed = true)
        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
        assertThat(plays()).isTrue()

        activity(Lifecycle.State.CREATED)
        activity(Lifecycle.State.RESUMED)

        assertThat(plays()).isFalse()
        compose.onNodeWithTag("reel.playDisc", useUnmergedTree = true).assertExists()
    }

    /** The reader picks an app: it covers this one whole, and the clip waits until the reader is back. */
    @Test
    fun theClipWaitsForTheReaderToComeBackFromTheAppTheyPicked() {
        render()

        share()
        activity(Lifecycle.State.CREATED)
        assertThat(plays()).isFalse()
        activity(Lifecycle.State.RESUMED)

        assertThat(plays()).isTrue()
    }

    /** A stream left while the sheet stands (its entry stopped) never starts, though the activity is back in front. */
    @Test
    fun aStreamLeftUnderTheSheetNeverStarts() {
        val entry = Entry()
        render(owner = entry)
        assertThat(plays()).isTrue()

        share()
        activity(Lifecycle.State.STARTED)
        compose.runOnUiThread { entry.registry.currentState = Lifecycle.State.CREATED }
        activity(Lifecycle.State.RESUMED)
        assertThat(plays()).isFalse()

        // And the reader coming back to that stream finds it playing on.
        compose.runOnUiThread { entry.registry.currentState = Lifecycle.State.RESUMED }
        compose.waitForIdle()
        assertThat(plays()).isTrue()
    }

    private class Entry : LifecycleOwner {
        val registry = LifecycleRegistry(this)
        override val lifecycle: Lifecycle get() = registry
    }

    private fun plays(): Boolean = VideoStage.holding?.player?.playWhenReady == true

    private fun share() {
        compose.onNodeWithTag("reel.rail.share", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
    }

    private fun activity(state: Lifecycle.State) {
        compose.activityRule.scenario.moveToState(state)
        compose.waitForIdle()
    }

    private fun render(suppressed: Boolean = false, owner: Entry? = null) {
        owner?.let { compose.runOnUiThread { it.registry.currentState = Lifecycle.State.RESUMED } }
        val session = StreamSession.open(listOf(clip()), "a", hasMore = false)
        val acts = StreamActs(
            viewerId = null,
            onOpenComments = {},
            onEdit = {},
            onCite = {},
            onRequireAccount = null,
            onOpenCitingPost = {},
            onOpenPerson = {},
            shareUrl = { id -> "https://example.invalid/posts/$id" },
            stance = { _, _, _ -> },
        )
        compose.setContent {
            CompositionLocalProvider(
                LocalAutoplaySuppression provides AutoplaySuppression { suppressed },
                LocalLifecycleOwner provides (owner ?: LocalLifecycleOwner.current),
            ) {
                ReelScreen(
                    session = session,
                    originBusy = false,
                    standing = { Standing.Dash },
                    revealed = { false },
                    onReveal = {},
                    onWantMore = {},
                    onSeen = {},
                    onSeenCheckpoint = {},
                    doors = ReelDoors(onBack = {}, onOpenProfile = {}, onOpenTrace = {}),
                    playback = StreamPlayback(
                        paused = paused,
                        onPause = { paused = it },
                        onPlay = { paused = pausedAfterPlay(paused, it) },
                        onStageClip = { paused = pausedAfterStage(paused, it) },
                    ),
                    acts = acts,
                )
            }
        }
        compose.waitForIdle()
    }

    private fun clip(): PostView = testPost("a").copy(
        content = testModeratedField(null),
        attachments = listOf(
            MediaAssetView(
                id = "m-a",
                url = URL,
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = 9f / 16f,
                mimeType = "video/mp4",
                durationMs = 8_000,
            ),
        ),
    )

    private companion object {
        const val URL = "https://example.invalid/a.mp4"
    }
}
