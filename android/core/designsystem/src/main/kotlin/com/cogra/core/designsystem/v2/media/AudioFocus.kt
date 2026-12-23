package com.cogra.core.designsystem.v2.media

import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer

/**
 * THE CLIP SHARES THE PHONE'S SOUND: another app that starts to play stops it,
 * and so do headphones that come out.
 *
 * Media3 does both itself (developer.android.com/media/optimize/audio-focus and
 * `ExoPlayer.setHandleAudioBecomingNoisy`), so the app keeps no focus code of
 * its own. A passing interruption — a navigation prompt, a call — the player
 * waits out and plays on from; a lasting one pauses it as the reader would have,
 * and only the reader's own act starts it again ([pausedBySystem]).
 *
 * **Only a clip with its sound [on] takes part.** Clips start muted, and the
 * player asks for the focus whatever its volume is: a muted feed scrolling past
 * would otherwise stop the reader's music.
 */
@UnstableApi
internal fun ExoPlayer.takesPartInAudio(on: Boolean) {
    setAudioAttributes(
        AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
            .build(),
        // handleAudioFocus =
        on,
    )
    setHandleAudioBecomingNoisy(on)
}

/** Whether it was the system that stopped the clip, by its [reason]: another app's sound, or headphones coming out. */
internal fun pausedBySystem(playWhenReady: Boolean, reason: Int): Boolean = !playWhenReady &&
    (
        reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS ||
            reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY
        )
