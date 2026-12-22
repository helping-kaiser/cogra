package com.cogra.core.designsystem.v2.media

import androidx.activity.compose.LocalActivity
import androidx.annotation.OptIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer

/**
 * Carries out [playback]'s decisions for a clip the reader opened on purpose —
 * the detail's, the fullscreen viewer's, the composer's — on the one player
 * [VideoStage] holds, read afresh each time and never kept
 * (developer.android.com/develop/ui/compose/side-effects: `snapshotFlow` turns
 * the stage's and the layers' Compose state into the flows they run on).
 *
 * [layers] is the page's registry of covering layers; null where the clip's
 * surface is itself the top one.
 */
@OptIn(UnstableApi::class)
@Composable
internal fun DrivesOpenedClip(url: String, token: Any, playback: DetailPlayback, layers: CoveringLayers?) {
    val context = LocalContext.current
    val suppression = LocalAutoplaySuppression.current
    val activity = LocalActivity.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle

    // THE SCREEN IS LEFT AND COME BACK TO (PostDetailVideo.md:45-57,
    // ViewerVideo.md:33-39 (design round 89 clip return, e976035f5)): a page
    // over it, another tab, the background, a locked screen — each is this
    // screen's own stop. The surface's own stop may run before this one, and
    // it pauses the clip: [clipLeft] still says what it was doing.
    var returns by remember { mutableIntStateOf(0) }
    val headphones = rememberHeadphones()
    LifecycleStartEffect(playback, url) {
        playback.returned(
            suppressed = { suppression.suppressed(context) },
            headphonesOut = headphones.stopped(playback, url),
        )
        // The layer still stands over the clip: its lifting is a return too.
        if (layers?.cover != null) headphones.leaving()
        returns++
        onStopOrDispose {
            playback.left(clipLeft(url), hidden = activity?.isChangingConfigurations != true)
            headphones.leaving()
        }
    }

    // WHAT A BIND ASSERTS ([DetailPlayback.bind]). Every return is a bind of
    // its own, the same player or not: the stop paused it.
    LaunchedEffect(playback, url, token, lifecycle) {
        snapshotFlow { Standing(returns, VideoStage.playerFor(token, url), VideoStage.displaced(token, url)) }
            .collect { now ->
                when {
                    // Another surface shows the clip while this screen stands:
                    // the viewer over it. On a screen that is left it is only
                    // whatever the reader opened next.
                    now.displaced -> if (lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) playback.lend()

                    now.player != null && !playback.consumeOwnClaim() ->
                        now.player.playWhenReady = playback.bind(VideoStage.holding?.playedWhenLetGo == true)
                }
            }
    }

    // WHAT STANDS OVER THE POST (PostDetailVideo.md:39-51) — heard only while
    // the detail is on screen. A row of a sheet closes the sheet and opens a
    // page in one press: the lifting then reaches a detail already left, and
    // resuming there would play the clip under the page. It waits, and the
    // return hears it (developer.android.com/topic/libraries/architecture/coroutines,
    // `repeatOnLifecycle`).
    LaunchedEffect(playback, url, token, layers, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            snapshotFlow { layers?.cover }.collect { next ->
                val out = next == null && headphones.stopped(playback, url)
                if (next != null) headphones.leaving()
                val command = playback.coverChanged(
                    next = next,
                    clip = clipNow(url),
                    suppressed = { suppression.suppressed(context) },
                    headphonesOut = out,
                )
                val held = VideoStage.holding?.takeIf { it.url == url }?.player
                when (command) {
                    DetailPlayback.Command.None -> Unit
                    DetailPlayback.Command.Pause -> held?.pause()
                    DetailPlayback.Command.Play -> held?.play()
                    is DetailPlayback.Command.Reclaim -> {
                        VideoStage.claim(context, url, token)
                        VideoStage.playerFor(token, url)?.apply {
                            seekTo(command.atMs)
                            playWhenReady = command.play
                        }
                    }
                }
            }
        }
    }
}

/** Whether the headphones came out meanwhile: a clip that would have played on is then the device's stop. */
private fun Headphones.stopped(playback: DetailPlayback, url: String): Boolean {
    val out = cameOut()
    if (out && playback.playsOn) DeviceStops.stopped(url)
    return out
}

/** One reading of the stage for one surface: its returns, its player, and whether another surface shows its clip. */
private data class Standing(val returns: Int, val player: ExoPlayer?, val displaced: Boolean)

/**
 * The clip as the one player holds it now — or, when another clip has taken
 * the player, as it stood at that swap ([VideoStage.swappedOut]).
 */
@OptIn(UnstableApi::class)
internal fun clipNow(url: String): ClipNow {
    val player = VideoStage.holding?.takeIf { it.url == url }?.player
    if (player == null) {
        val out = VideoStage.swappedOut?.takeIf { it.url == url }
        return ClipNow(onStage = false, playing = out?.playing == true, positionMs = out?.positionMs)
    }
    return ClipNow(
        onStage = true,
        // Told to play and not run out: buffering is still playing, as far as
        // the reader's last word goes; an ended clip is at rest (:19).
        playing = player.playWhenReady && player.playbackState != Player.STATE_ENDED,
        positionMs = player.currentPosition,
    )
}

/** [clipNow] for a screen being left: a clip its surface has just let go was doing what it did before that pause. */
@OptIn(UnstableApi::class)
private fun clipLeft(url: String): ClipNow {
    val now = clipNow(url)
    val letGo = VideoStage.holding?.takeIf { it.url == url && it.owner == null } ?: return now
    return now.copy(playing = letGo.playedWhenLetGo)
}
