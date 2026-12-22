package com.cogra.core.designsystem.v2.media

import android.content.Context
import android.content.Intent
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Handler
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.test.core.app.ApplicationProvider
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.R
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.AudioDeviceInfoBuilder
import org.robolectric.util.ReflectionHelpers

/**
 * The clip and the phone's other sounds ([takesPartInAudio]): what the player is
 * told, and what a clip the system stopped does afterwards. The headphones
 * coming out is the platform's own broadcast here, heard by Media3's receiver.
 */
// Media3's `UnstableApi` is a lint marker rather than a Kotlin opt-in,
// so it propagates by being applied here — `@OptIn` has no effect on it.
@UnstableApi
@RunWith(RobolectricTestRunner::class)
class AudioFocusTest {

    @get:Rule
    val compose = createComposeRule()

    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val audio = context.getSystemService(AudioManager::class.java)
    private val screen = ScreenOwner()
    private var pad by mutableStateOf(false)
    private var sheet by mutableStateOf(false)
    private var worn = emptyList<AudioDeviceInfo>()

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    /** Clips start muted, and a muted clip leaves the reader's music alone. */
    @Test
    fun aMutedClipAsksForNoAudioFocusAndOutlivesTheHeadphones() {
        show { Card() }
        assertThat(plays()).isTrue()

        headphonesOut()

        assertThat(shadowOf(audio).lastAudioFocusRequest).isNull()
        assertThat(plays()).isTrue()
    }

    @Test
    fun aClipWithItsSoundOnAsksForTheAudioFocusAsAVideo() {
        show { Card() }

        soundOn()

        compose.waitUntil(TIMEOUT) { shadowOf(audio).lastAudioFocusRequest != null }
        val said = checkNotNull(VideoStage.holding?.player).audioAttributes
        assertThat(said.usage).isEqualTo(C.USAGE_MEDIA)
        assertThat(said.contentType).isEqualTo(C.AUDIO_CONTENT_TYPE_MOVIE)
    }

    /** A clip the system stopped is not one that was playing: the return leaves it. */
    @Test
    fun theDetailsClipTheHeadphonesStoppedStaysPausedOnTheReturn() {
        show { DetailClip(item = item()) }
        soundOn()

        stopByHeadphones()
        leaveAndComeBack()

        assertThat(VideoStage.holding?.owner).isNotNull()
        assertThat(plays()).isFalse()
    }

    /** On a card nothing starts it again either, while it holds the stage: not the pad closing, not the return. */
    @Test
    fun aCardsClipTheHeadphonesStoppedStaysStillWhileItHoldsTheStage() {
        show { Card() }
        soundOn()

        stopByHeadphones()
        pad = true
        compose.waitForIdle()
        pad = false
        compose.waitForIdle()
        assertThat(plays()).isFalse()

        leaveAndComeBack()
        assertThat(VideoStage.holding?.owner).isNotNull()
        assertThat(plays()).isFalse()
    }

    /** Away, the system sends no broadcast: nothing plays to hear it. */
    @Test
    fun aCardsClipStaysPausedWhenTheHeadphonesCameOutWhileTheReaderWasAway() {
        wear(HEADPHONES)
        show { Card() }
        soundOn()

        leaveAndComeBack { wear() }

        assertThat(VideoStage.holding?.owner).isNotNull()
        assertThat(plays()).isFalse()
    }

    @Test
    fun theDetailsClipStaysPausedWhenTheHeadphonesCameOutWhileTheReaderWasAway() {
        wear(HEADPHONES)
        show { DetailClip(item = item()) }
        soundOn()

        leaveAndComeBack { wear() }

        assertThat(VideoStage.holding?.owner).isNotNull()
        assertThat(plays()).isFalse()
    }

    @Test
    fun aClipPlaysOnWithTheHeadphonesStillIn() {
        wear(HEADPHONES)
        show { Card() }
        soundOn()

        leaveAndComeBack()

        assertThat(plays()).isTrue()
    }

    /** Only the last private output coming out turns the sound to the speaker. */
    @Test
    fun aClipPlaysOnWhileAnotherHeadsetIsStillConnected() {
        wear(HEADPHONES, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP)
        show { Card() }
        soundOn()

        leaveAndComeBack { shadowOf(audio).setOutputDevices(worn.drop(1)) }

        assertThat(plays()).isTrue()
    }

    @Test
    fun aMutedClipPlaysOnThoughTheHeadphonesCameOutMeanwhile() {
        wear(HEADPHONES)
        show { Card() }

        leaveAndComeBack { wear() }

        assertThat(plays()).isTrue()
    }

    /** A sheet over the surface empties the stage; the clip it covered is still the one the system stopped. */
    @Test
    fun aCardsClipTheHeadphonesStoppedStaysStillWhenASheetOverItCloses() {
        show { ScrollStageHost(list = rememberLazyListState(), suspended = sheet) { Card() } }
        soundOn()

        stopByHeadphones()
        sheet = true
        compose.waitForIdle()
        sheet = false
        compose.waitForIdle()

        assertThat(VideoStage.holding?.owner).isNotNull()
        assertThat(plays()).isFalse()
    }

    /** FeedCover.md:23, :29 — with autoplay allowed: the disc in the sound disc's place, until its press. */
    @Test
    fun aCardsClipTheHeadphonesStoppedWearsItsPlayDiscUntilItIsPressed() {
        show { Card() }
        soundOn()
        compose.runOnIdle { VideoStage.holding?.player?.seekTo(REACHED_MS) }

        stopByHeadphones()

        assertStandsWithItsDisc()
        disc().performClick()
        compose.waitForIdle()
        assertThat(plays()).isTrue()
        disc().assertDoesNotExist()
        sound().assertExists()
    }

    /** Another app's sound took over for good. */
    @Test
    fun aCardsClipAnotherAppStoppedWearsItsPlayDisc() {
        show { Card() }
        soundOn()
        compose.runOnIdle { VideoStage.holding?.player?.seekTo(REACHED_MS) }

        audioFocus(AudioManager.AUDIOFOCUS_LOSS)

        hears { !plays() }
        assertStandsWithItsDisc()
    }

    /** A navigation prompt or a call: the player waits it out by itself, and nothing says stopped. */
    @Test
    fun aPassingInterruptionWearsNoPlayDisc() {
        show { Card() }
        soundOn()

        audioFocus(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)

        hears { suppression() == Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS }
        disc().assertDoesNotExist()
        sound().assertExists()

        audioFocus(AudioManager.AUDIOFOCUS_GAIN)
        hears { suppression() == Player.PLAYBACK_SUPPRESSION_REASON_NONE }
        assertThat(plays()).isTrue()
    }

    /** FeedCover.md:41 — play as a custom action on the frame, for a reader who cannot see the disc. */
    @Test
    fun theStoppedClipsFrameOffersPlayAsAnAction() {
        show { Card() }
        soundOn()
        stopByHeadphones()

        val action = compose.onNodeWithTag("$FRAME_TAG:1", useUnmergedTree = true)
            .fetchSemanticsNode().config[SemanticsActions.CustomActions].single()
        assertThat(action.label).isEqualTo(context.getString(R.string.designsystem_video_play_this))
        compose.runOnIdle { action.action() }
        compose.waitForIdle()

        assertThat(plays()).isTrue()
    }

    @Test
    fun aCardsClipStaysStoppedWhenTheHeadphonesCameOutUnderThePad() {
        wear(HEADPHONES)
        show { Card() }
        soundOn()

        cover({ pad = it }) { wear() }

        assertThat(plays()).isFalse()
        disc().assertExists()
    }

    /** Left and come back to under the pad: the pad's own closing still hears it. */
    @Test
    fun aReturnUnderThePadDoesNotForgetTheHeadphones() {
        wear(HEADPHONES)
        show { Card() }
        soundOn()

        cover({ pad = it }) {
            leaveAndComeBack()
            wear()
        }

        assertThat(plays()).isFalse()
        disc().assertExists()
    }

    @Test
    fun aCardsClipStaysStoppedWhenTheHeadphonesCameOutUnderASheet() {
        wear(HEADPHONES)
        show { ScrollStageHost(list = rememberLazyListState(), suspended = sheet) { Card() } }
        soundOn()

        cover({ sheet = it }) { wear() }

        assertThat(plays()).isFalse()
        disc().assertExists()
    }

    @Test
    fun aCardsClipPlaysOnAfterThePadWithTheHeadphonesStillIn() {
        wear(HEADPHONES)
        show { Card() }
        soundOn()

        cover({ pad = it }) {}

        assertThat(plays()).isTrue()
        disc().assertDoesNotExist()
    }

    @Test
    fun theDetailsClipStaysStoppedWhenTheHeadphonesCameOutUnderThePad() {
        wear(HEADPHONES)
        show { DetailClip(item = item()) }
        soundOn()

        cover({ pad = it }) { wear() }

        assertThat(plays()).isFalse()
    }

    @Test
    fun theDetailsClipStaysStoppedWhenTheHeadphonesCameOutUnderASheet() {
        wear(HEADPHONES)
        show {
            CoversSurface(open = sheet, kind = CoverKind.Suspend)
            DetailClip(item = item())
        }
        soundOn()

        cover({ sheet = it }) { wear() }

        assertThat(plays()).isFalse()
    }

    @Test
    fun onlyTheSystemsTwoReasonsAreItsPauses() {
        assertThat(pausedBySystem(false, Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS)).isTrue()
        assertThat(pausedBySystem(false, Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY)).isTrue()
        assertThat(pausedBySystem(false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)).isFalse()
        assertThat(pausedBySystem(true, Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS)).isFalse()
    }

    private fun cover(raise: (Boolean) -> Unit, meanwhile: () -> Unit) {
        raise(true)
        compose.waitForIdle()
        assertThat(plays()).isFalse()
        meanwhile()
        raise(false)
        compose.waitForIdle()
    }

    /** What the platform tells the player's own request, on the thread the request names for it. */
    private fun audioFocus(change: Int) {
        compose.waitUntil(TIMEOUT) { shadowOf(audio).lastAudioFocusRequest != null }
        val request = checkNotNull(shadowOf(audio).lastAudioFocusRequest).audioFocusRequest
        val listener = ReflectionHelpers.callInstanceMethod<AudioManager.OnAudioFocusChangeListener>(
            request,
            "getOnAudioFocusChangeListener",
        )
        ReflectionHelpers.callInstanceMethod<Handler>(request, "getOnAudioFocusChangeListenerHandler")
            .post { listener.onAudioFocusChange(change) }
    }

    /** The player's own thread answers through the main one, which only an idle wait lets run. */
    private fun hears(answer: () -> Boolean) {
        compose.waitUntil(TIMEOUT) {
            compose.waitForIdle()
            answer()
        }
        compose.waitForIdle()
    }

    private fun suppression(): Int? = VideoStage.holding?.player?.playbackSuppressionReason

    private fun disc() = compose.onNodeWithTag("$FRAME_TAG.playDisc", useUnmergedTree = true)

    private fun sound() = compose.onNodeWithTag("video_mute", useUnmergedTree = true)

    /** On the frame it reached: its player, still, where it stood, and no sound disc. */
    private fun assertStandsWithItsDisc() {
        assertThat(VideoStage.holding?.owner).isNotNull()
        assertThat(plays()).isFalse()
        assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(REACHED_MS)
        disc().assertExists()
        sound().assertDoesNotExist()
    }

    private fun headphonesOut() {
        context.sendBroadcast(Intent(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
        compose.waitForIdle()
    }

    /** Media3 registers its receiver on the player's own thread, so the first broadcast may be too early for it. */
    private fun stopByHeadphones() {
        compose.waitUntil(TIMEOUT) {
            headphonesOut()
            !plays()
        }
        compose.waitForIdle()
    }

    private fun soundOn() {
        compose.runOnIdle { VideoSound.toggle() }
        compose.waitForIdle()
        assertThat(plays()).isTrue()
    }

    /** What is connected besides the phone's own speaker. */
    private fun wear(vararg types: Int) {
        worn = types.mapIndexed { at, type ->
            AudioDeviceInfoBuilder.newBuilder().setType(type).build().also { it.isGivenId(at + 1) }
        }
        shadowOf(audio).setOutputDevices(worn)
    }

    /** The builder numbers every device 0; the platform gives each connection its own. */
    private fun AudioDeviceInfo.isGivenId(id: Int) {
        val port = ReflectionHelpers.getField<Any>(this, "mPort")
        ReflectionHelpers.setField(ReflectionHelpers.getField<Any>(port, "mHandle"), "mId", id)
    }

    private fun leaveAndComeBack(meanwhile: () -> Unit = {}) {
        moveTo(Lifecycle.State.CREATED)
        meanwhile()
        moveTo(Lifecycle.State.RESUMED)
    }

    private fun moveTo(state: Lifecycle.State) {
        compose.runOnIdle { screen.registry.currentState = state }
        compose.waitForIdle()
    }

    private fun plays(): Boolean = VideoStage.holding?.player?.playWhenReady == true

    private fun show(clip: @Composable () -> Unit) {
        compose.setContent {
            Cogra2PreviewTheme {
                CompositionLocalProvider(LocalLifecycleOwner provides screen) {
                    CoveringLayersHost {
                        CoversSurface(open = pad, kind = CoverKind.Pause)
                        clip()
                    }
                }
            }
        }
        moveTo(Lifecycle.State.RESUMED)
    }

    @Composable
    private fun Card() = MediaGallery(
        items = listOf(item()),
        modifier = Modifier.width(FRAME),
        node = DataNode("card.media"),
    )

    private fun item() = MediaItem(url = null, aspectRatio = 16f / 9f, videoUrl = CLIP, durationMs = 41_000)

    private class ScreenOwner : LifecycleOwner {
        // `createUnsafe` is the registry's own documented testing constructor:
        // it drops the main-thread assertions a real owner relies on.
        val registry: LifecycleRegistry = LifecycleRegistry.createUnsafe(this)

        override val lifecycle: Lifecycle get() = registry
    }

    private companion object {
        const val CLIP = "https://example.invalid/clip.mp4"
        const val TIMEOUT = 10_000L
        const val REACHED_MS = 4_000L
        const val FRAME_TAG = "card.media.frame"
        const val HEADPHONES = AudioDeviceInfo.TYPE_WIRED_HEADPHONES
        val FRAME = 200.dp
    }
}
