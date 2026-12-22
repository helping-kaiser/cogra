package com.cogra.core.designsystem.v2.media

import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import com.cogra.core.designsystem.v2.token.StreamOverlay

// THE SHAPE THE PLAYER REPORTS, for a clip whose post states none: such a clip
// streams like any other, "shown by the same fit at the shape the player
// reports" (Reel.md:37 (design round 89 reel fill, d0a3c5c6c)).

/**
 * The shape the player reports for [url]'s clip, width over height, or null
 * until it has ([VideoStage.shape]) — read as Compose state, so a caller
 * recomposes when the report lands.
 */
@OptIn(UnstableApi::class)
fun clipShape(url: String): Float? = VideoStage.shape.takeIf { VideoStage.holding?.url == url }

/**
 * The player's size for [url]'s clip. Counted only when it can be this clip's,
 * as a first frame is ([VideoStage.rendered]): the clip is on stage, and no
 * report of the one it replaced can still be in flight. Media3 turns a rotated
 * clip itself, so width and height are the displayed ones, and reports 0 where
 * it does not know (developer.android.com/reference/androidx/media3/common/VideoSize).
 */
@UnstableApi
fun VideoStage.sized(url: String, size: VideoSize) {
    if (!settled || holding?.url != url) return
    shape = if (size.width > 0 && size.height > 0) {
        size.width * size.pixelWidthHeightRatio / size.height
    } else {
        null
    }
}

/**
 * Hands the [player]'s word on the size of [url]'s clip to the stage: what it
 * already says as this surface binds it, since a listener only hears the next
 * change; each change; and at the first frame, which no shape may be missing for.
 */
@OptIn(UnstableApi::class)
@Composable
internal fun ReportsShape(url: String, player: Player?) {
    DisposableEffect(url, player) {
        val listener = object : Player.Listener {
            override fun onVideoSizeChanged(videoSize: VideoSize) = VideoStage.sized(url, videoSize)

            override fun onRenderedFirstFrame() {
                player?.let { VideoStage.sized(url, it.videoSize) }
            }
        }
        player?.addListener(listener)
        player?.let { VideoStage.sized(url, it.videoSize) }
        onDispose { player?.removeListener(listener) }
    }
}

/**
 * NEVER STRETCHED (Reel.md:29 (design round 89 reel fill, d0a3c5c6c)): the
 * surface paints a frame across whatever area it has, so on the stream the
 * stage's black stands over it while nobody knows the clip's shape.
 */
@Composable
internal fun UnshapedCover(controls: VideoControls, ratio: Float?) {
    if (controls != VideoControls.Stream || ratio != null) return
    Box(Modifier.fillMaxSize().background(StreamOverlay.Ground).testTag(UNSHAPED_TAG))
}

/** The stream's black over a clip whose shape nobody knows yet. */
internal const val UNSHAPED_TAG = "video_unshaped"
