package com.cogra.feature.content

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/**
 * THE STREAM THREAD LANDS ONCE (Reel.md:17, :237): a door's landing and aim
 * hold until the reader first leaves the thread for a page; on the way back
 * the thread stands as it was left, never landed or aimed again.
 */
class ThreadLandingTest {

    private val door = StreamDoorAsks(landOn = "c1", aimReply = true)

    /** Reel.md:17 — before any leaving, the thread lands on the door's comment, aimed as asked. */
    @Test
    fun theDoorsLandingHoldsUntilTheReaderLeaves() {
        assertThat(door.forThread(left = false)).isEqualTo(ThreadLanding(landOn = "c1", aimReply = true))
    }

    /** Reel.md:237 — after a page, the thread comes back where it was left: no second landing. */
    @Test
    fun afterLeavingTheThreadIsNeverLandedAgain() {
        assertThat(door.forThread(left = true).landOn).isNull()
    }

    /** Reel.md:237 — nor aimed again: a second aim would open the composer once more. */
    @Test
    fun afterLeavingTheComposerIsNeverAimedAgain() {
        assertThat(door.forThread(left = true).aimReply).isFalse()
    }

    /** A door that asked for no aim never aims, left or not. */
    @Test
    fun aLandingWithoutAimNeverAims() {
        val plain = StreamDoorAsks(landOn = "c1")

        assertThat(plain.forThread(left = false)).isEqualTo(ThreadLanding(landOn = "c1", aimReply = false))
    }
}
