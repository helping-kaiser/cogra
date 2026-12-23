package com.cogra.core.designsystem.v2.media

import androidx.compose.runtime.mutableStateMapOf

/**
 * THE CLIPS THE DEVICE ITSELF STOPPED AND LEFT STOPPED — another app's sound
 * took over, or the headphones came out (FeedCover.md:23, FeedCommentShapes.md:11,
 * ReplyMedia.md:13, Feed.md:73 (design round 89 links, 0149ac61e)). On a card and
 * on a comment such a clip stands still and wears its play disc, where the device
 * allows autoplay too, until it plays again.
 *
 * Kept by the clip and not by the frame showing it: "the clip has not played
 * since" holds through a scroll, another tab and every other surface. An
 * interruption the player waits out ([pausedBySystem]) is none of these.
 */
object DeviceStops {
    private val clips = mutableStateMapOf<String, Unit>()

    /** Whether the device stopped [url]'s clip and it has not played since. */
    fun holds(url: String): Boolean = url in clips

    /** The device stopped [url]'s clip for good. */
    fun stopped(url: String) {
        clips[url] = Unit
    }

    /** [url]'s clip plays again, or the reader has just asked for it. */
    fun played(url: String) {
        clips.remove(url)
    }

    internal fun clear() = clips.clear()
}
