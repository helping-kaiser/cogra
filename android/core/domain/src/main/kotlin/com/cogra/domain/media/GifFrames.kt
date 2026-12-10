// Is this GIF animated? Counted from the bytes, with no decoder.
//
// WHY THIS EXISTS. The picture pipeline decodes every pick to ONE bitmap and
// re-encodes it (`ImageProcessing`), so an animated GIF that went down that
// path arrived as a still with nothing said. Design's ruling (backlog item 33):
// an animated GIF is refused in words on both platforms, a still GIF converts
// as before. The web reads the same structure (`web/src/lib/ui2/media/gif.ts`).
//
// WHY THE FORMAT'S OWN STRUCTURE, NOT THE PLATFORM DECODER. The documented
// platform answer, `ImageDecoder.decodeDrawable` returning an
// `AnimatedImageDrawable`, is API 28 and decodes a frame to answer a yes/no
// question; this app's minSdk is 26. The GIF89a specification
// (https://www.w3.org/Graphics/GIF/spec-gif89a.txt) fixes everything the
// question needs, so the walk reads block headers only:
//
//  · §17 Header and §18 Logical Screen Descriptor — 6 + 7 bytes. The
//    descriptor's packed field (byte 10) bit 7 says a Global Color Table
//    follows; bits 0-2 give its size as 3 · 2^(N+1) bytes.
//  · §20 Image Descriptor — introduced by 0x2C, 9 bytes after it, its own
//    packed field sizing an optional Local Color Table the same way. THIS is
//    what is counted: an animated GIF is one with more than one image.
//  · §22 Table Based Image Data — an LZW minimum-code-size byte, then data
//    sub-blocks; §15 Data Sub-blocks — a length byte, that many bytes,
//    repeating until a zero-length terminator.
//  · §23-26 Extensions — 0x21 and a label, then sub-blocks: skipped whole. A
//    Graphic Control Extension precedes a frame but is optional (§23), so
//    counting those would miss a frame that carries none.
//  · §27 Trailer — 0x3B ends the stream.

package com.cogra.domain.media

private const val IMAGE_DESCRIPTOR = 0x2C
private const val EXTENSION = 0x21

/** A byte read as the unsigned 0-255 the specification means. */
private const val BYTE_MASK = 0xFF

/** A packed field's bit 7: a colour table follows (§18, §20). */
private const val HAS_COLOR_TABLE = 0x80

/** A packed field's bits 0-2: the colour table's size exponent N. */
private const val COLOR_TABLE_SIZE = 0x07

/** Red, green, blue: three bytes per colour-table entry. */
private const val BYTES_PER_COLOR = 3

/** The 6-byte header (§17) plus the 7-byte logical screen descriptor (§18). */
private const val SCREEN_END = 13

/** The logical screen descriptor's packed field: byte 4 of its 7, after the 6-byte header. */
private const val SCREEN_PACKED = 10

/** The image descriptor's packed field: after 0x2C and its 8 bytes of position and size. */
private const val IMAGE_PACKED = 9

/** `GIF` plus three version characters (§17). */
const val GIF_SIGNATURE_BYTES = 6

/**
 * How much of a file's head the scan reads: enough for the palette and the
 * first frames of any ordinary GIF, and what keeps a large file from being read
 * whole for a yes/no. A second frame past it reads as not proven animated, and
 * the file converts as a still — the behaviour the app had before (the web's
 * `ANIMATION_SCAN_BYTES`).
 */
const val GIF_SCAN_BYTES = 512 * 1024

/** GIF87a or GIF89a, read from the bytes rather than from a name or a declared type. */
fun isGifSignature(bytes: ByteArray): Boolean =
    bytes.size >= GIF_SIGNATURE_BYTES &&
        bytes[0] == 'G'.code.toByte() &&
        bytes[1] == 'I'.code.toByte() &&
        bytes[2] == 'F'.code.toByte()

/** A colour table of 3 · 2^(N+1) bytes where the packed field's bit 7 says one follows (§18, §20). */
private fun colorTableBytes(packed: Int): Int =
    if ((packed and HAS_COLOR_TABLE) == 0) 0 else BYTES_PER_COLOR shl ((packed and COLOR_TABLE_SIZE) + 1)

private fun ByteArray.unsignedAt(index: Int): Int? = getOrNull(index)?.toInt()?.and(BYTE_MASK)

/** The offset just past a sub-block chain's terminator (§15), or the end of [bytes]. */
private fun skipSubBlocks(bytes: ByteArray, from: Int): Int {
    var cursor = from
    while (cursor < bytes.size) {
        val size = bytes[cursor].toInt() and BYTE_MASK
        if (size == 0) return cursor + 1
        cursor += size + 1
    }
    return bytes.size
}

/**
 * How many images [bytes] hold, counted up to [stopAt] — so "is there more
 * than one?" costs two frames of walking. Zero for anything that is not a GIF.
 *
 * A byte that opens no block the walk knows ends it: claiming "one frame" past
 * a point the walk stopped understanding is exactly the silent flattening this
 * exists to end, so the count stands at what was seen.
 */
fun countGifFrames(bytes: ByteArray, stopAt: Int = 2): Int {
    if (!isGifSignature(bytes) || bytes.size < SCREEN_END) return 0
    var cursor = SCREEN_END + colorTableBytes(bytes[SCREEN_PACKED].toInt() and BYTE_MASK)
    var frames = 0
    while (cursor < bytes.size && frames < stopAt) {
        when (bytes[cursor].toInt() and BYTE_MASK) {
            // 0x21, its label, then the sub-block chain.
            EXTENSION -> cursor = skipSubBlocks(bytes, cursor + 2)
            IMAGE_DESCRIPTOR -> {
                frames += 1
                val packed = bytes.unsignedAt(cursor + IMAGE_PACKED) ?: return frames
                // The local colour table, the LZW minimum-code-size byte, then the image's sub-blocks.
                cursor = skipSubBlocks(bytes, cursor + IMAGE_PACKED + 1 + colorTableBytes(packed) + 1)
            }
            // The trailer (§27), or a block the walk cannot follow.
            else -> return frames
        }
    }
    return frames
}
