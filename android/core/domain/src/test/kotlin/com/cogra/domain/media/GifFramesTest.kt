// The GIF89a block walk (https://www.w3.org/Graphics/GIF/spec-gif89a.txt),
// over streams built byte by byte to the specification's own sections.

package com.cogra.domain.media

import com.google.common.truth.Truth.assertThat
import org.junit.Test

class GifFramesTest {

    /** §17 header and §18 logical screen descriptor; [globalTable] sets bit 7 with N = 0 (6 bytes). */
    private fun screen(globalTable: Boolean = true): List<Int> {
        val packed = if (globalTable) 0x80 else 0x00
        val table = if (globalTable) List(6) { 0x00 } else emptyList()
        return "GIF89a".map { it.code } + listOf(1, 0, 1, 0, packed, 0, 0) + table
    }

    /** §23 Graphic Control Extension: 0x21 0xF9, one 4-byte sub-block, the terminator. */
    private val gce = listOf(0x21, 0xF9, 0x04, 0x00, 0x0A, 0x00, 0x00, 0x00)

    /** §20 image descriptor, [localTable] sizing a Local Color Table of N = 1 (12 bytes), then §22 data. */
    private fun image(localTable: Boolean = false): List<Int> {
        val packed = if (localTable) 0x81 else 0x00
        val table = if (localTable) List(12) { 0x00 } else emptyList()
        return listOf(0x2C, 0, 0, 0, 0, 1, 0, 1, 0, packed) + table + listOf(0x02, 0x02, 0x4C, 0x01, 0x00)
    }

    /** §26 Application Extension (the NETSCAPE loop block): an 11-byte sub-block, a 3-byte one, the terminator. */
    private val loop = listOf(0x21, 0xFF, 0x0B) + "NETSCAPE2.0".map { it.code } + listOf(0x03, 0x01, 0x00, 0x00, 0x00)

    private val trailer = listOf(0x3B)

    private fun gif(vararg parts: List<Int>): ByteArray = parts.toList().flatten().map { it.toByte() }.toByteArray()

    @Test
    fun aStillGifHoldsOneFrame() {
        assertThat(countGifFrames(gif(screen(), gce, image(), trailer))).isEqualTo(1)
    }

    @Test
    fun twoImagesAreAnAnimation() {
        assertThat(countGifFrames(gif(screen(), loop, gce, image(), gce, image(), trailer))).isEqualTo(2)
    }

    // §23: the Graphic Control Extension is optional, so frames are counted by
    // their image descriptors, never by the extensions before them.
    @Test
    fun framesWithoutAGraphicControlExtensionStillCount() {
        assertThat(countGifFrames(gif(screen(), image(), image(), trailer))).isEqualTo(2)
    }

    @Test
    fun localAndGlobalColourTablesAreStepped() {
        assertThat(countGifFrames(gif(screen(globalTable = false), image(localTable = true), image(), trailer)))
            .isEqualTo(2)
    }

    @Test
    fun theCountStopsAtWhatTheQuestionNeeds() {
        val three = gif(screen(), image(), image(), image(), trailer)
        assertThat(countGifFrames(three)).isEqualTo(2)
        assertThat(countGifFrames(three, stopAt = 5)).isEqualTo(3)
    }

    @Test
    fun aHeadCutBeforeTheSecondFrameIsNotProvenAnimated() {
        val full = gif(screen(), image(), image(), trailer)
        val oneFrame = gif(screen(), image()).size
        assertThat(countGifFrames(full.copyOf(oneFrame))).isEqualTo(1)
    }

    @Test
    fun aBlockTheWalkCannotFollowEndsTheCount() {
        assertThat(countGifFrames(gif(screen(), image(), listOf(0x99), image(), trailer))).isEqualTo(1)
    }

    @Test
    fun anythingThatIsNotAGifHoldsNoFrames() {
        val png = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), 13, 10, 26, 10)
        assertThat(isGifSignature(png)).isFalse()
        assertThat(countGifFrames(png)).isEqualTo(0)
        assertThat(countGifFrames(ByteArray(0))).isEqualTo(0)
        assertThat(isGifSignature(gif(screen()))).isTrue()
    }
}
