package com.cogra.core.media

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import com.cogra.domain.CograLog
import com.cogra.domain.faultClasses
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.GIF_SCAN_BYTES
import com.cogra.domain.media.GIF_SIGNATURE_BYTES
import com.cogra.domain.media.MediaProcessor
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.media.countGifFrames
import com.cogra.domain.media.cropRect
import com.cogra.domain.media.cropSampleSize
import com.cogra.domain.media.isGifSignature
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.InputStream

/**
 * [MediaProcessor] over the platform: read the picker's content URI,
 * bake the author's crop, then hand the result to [ImageProcessing] for
 * the downscale, the re-encode and the strip.
 *
 * **The crop is baked here rather than carried as parameters.** D17
 * settles that the client crops before upload and the stored bytes *are*
 * the post's bytes — which is also what makes the metadata strip
 * meaningful, since a picture cropped to hide something and then
 * uploaded whole would publish exactly what the author cut out.
 *
 * Everything runs on [Dispatchers.IO]: a picker hands over ten of these
 * at once and each one decodes a multi-megapixel bitmap.
 */
class AndroidMediaProcessor(
    private val resolver: ContentResolver,
) : MediaProcessor {

    override suspend fun process(uri: String, crop: CropSpec): ProcessedPicture? =
        withContext(Dispatchers.IO) {
            val source = readBytes(uri) ?: return@withContext null
            val orientation = ImageProcessing.orientationOf(source)
            val decoded = decodeForCrop(source, orientation, crop) ?: return@withContext null
            // The window is a fraction of the UPRIGHT picture — what the crop
            // stage drew — so the orientation is applied before it is cut.
            val upright = decoded.applyOrientation(orientation)
            val cropped = upright.cropped(crop)
            val processed = ImageProcessing.processBitmap(cropped)

            if (cropped !== upright) cropped.recycle()
            if (upright !== decoded) upright.recycle()
            decoded.recycle()
            ProcessedPicture(processed.bytes, processed.width, processed.height)
        }

    override suspend fun aspectRatio(uri: String): Float? = withContext(Dispatchers.IO) {
        val source = readBytes(uri) ?: return@withContext null
        // `inJustDecodeBounds` reads the header only — the picker's grid
        // needs every picked asset's shape, and decoding ten full
        // bitmaps to learn ten ratios is how a phone runs out of heap.
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(source, 0, source.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@withContext null
        // The header's dimensions are pre-rotation, so a portrait photo
        // stored sideways would report landscape without this swap.
        val rotated = ImageProcessing.orientationOf(source) in QUARTER_TURNS
        val width = if (rotated) bounds.outHeight else bounds.outWidth
        val height = if (rotated) bounds.outWidth else bounds.outHeight
        width.toFloat() / height.toFloat()
    }

    /**
     * The picture decoded subsampled ([cropSampleSize]): large enough that
     * the framed region still fills the output, and no larger. The header is
     * read first (`inJustDecodeBounds`); its dimensions are pre-rotation, so
     * a quarter turn swaps them before the window is measured against them.
     */
    private fun decodeForCrop(source: ByteArray, orientation: Int, crop: CropSpec): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(source, 0, source.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val turned = orientation in QUARTER_TURNS
        val width = if (turned) bounds.outHeight else bounds.outWidth
        val height = if (turned) bounds.outWidth else bounds.outHeight
        val options = BitmapFactory.Options().apply {
            inSampleSize = cropSampleSize(width, height, crop, ImageProcessing.MAX_EDGE_PX)
        }
        return BitmapFactory.decodeByteArray(source, 0, source.size, options)
    }

    /**
     * The signature first, so a picture that is not a GIF costs six bytes;
     * then at most [GIF_SCAN_BYTES] of the head, never the whole file.
     */
    override suspend fun isAnimatedGif(uri: String): Boolean = withContext(Dispatchers.IO) {
        runCatching {
            resolver.openInputStream(Uri.parse(uri))?.use { stream ->
                val signature = ByteArray(GIF_SIGNATURE_BYTES)
                if (stream.readUpTo(signature, 0) < GIF_SIGNATURE_BYTES || !isGifSignature(signature)) {
                    return@use false
                }
                val head = signature.copyOf(GIF_SCAN_BYTES)
                val read = GIF_SIGNATURE_BYTES + stream.readUpTo(head, GIF_SIGNATURE_BYTES)
                countGifFrames(head.copyOf(read)) > 1
            } ?: false
        }.onFailure { logUnread("looked at for a GIF's frames", it) }.getOrDefault(false)
    }

    /** Fills [buffer] from [offset] until it is full or the stream ends; how many bytes came. */
    private fun InputStream.readUpTo(buffer: ByteArray, offset: Int): Int {
        var filled = offset
        while (filled < buffer.size) {
            val count = read(buffer, filled, buffer.size - filled)
            if (count < 0) break
            filled += count
        }
        return filled - offset
    }

    private fun readBytes(uri: String): ByteArray? = runCatching {
        resolver.openInputStream(Uri.parse(uri))?.use { it.readBytes() }
    }.onFailure { logUnread("read", it) }.getOrNull()

    /** Classes only: a content resolver's message carries the picked file's URI. */
    private fun logUnread(what: String, fault: Throwable) {
        CograLog.w("MediaProcessor") { "a picked picture could not be $what: ${fault.faultClasses()}" }
    }

    private companion object {
        /** The four EXIF orientations that swap width and height. */
        val QUARTER_TURNS = setOf(
            androidx.exifinterface.media.ExifInterface.ORIENTATION_ROTATE_90,
            androidx.exifinterface.media.ExifInterface.ORIENTATION_ROTATE_270,
            androidx.exifinterface.media.ExifInterface.ORIENTATION_TRANSPOSE,
            androidx.exifinterface.media.ExifInterface.ORIENTATION_TRANSVERSE,
        )
    }
}

/**
 * Takes the rectangle the author framed.
 *
 * The crop step hands its window over as fractions of the picture, so
 * this only has to scale them into source pixels — the geometry itself
 * was settled on screen, by the cropper, against the picture shown
 * whole. Where the author never framed a picture at all, the largest
 * [CropSpec.targetRatio] rectangle is centred on it, which is what the
 * crop step's own untouched window shows.
 *
 * The clamp is re-applied here rather than trusted from the caller: a
 * rounding difference between a view's pixels and a bitmap's is exactly
 * how an out-of-bounds rectangle gets made, and `createBitmap` throws on
 * one.
 */
internal fun Bitmap.cropped(crop: CropSpec): Bitmap {
    if (!crop.targetRatio.isFinite() || crop.targetRatio <= 0f) return this
    // The arithmetic is `core:domain`'s, where it is a plain JVM test;
    // what stays here is the one platform call it feeds.
    val rect = cropRect(width, height, crop)
    if (rect.isWhole(width, height)) return this
    return Bitmap.createBitmap(this, rect.left, rect.top, rect.width, rect.height)
}
