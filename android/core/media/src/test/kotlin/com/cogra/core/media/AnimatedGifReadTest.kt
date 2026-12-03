// `AndroidMediaProcessor.isAnimatedGif` over the platform's ContentResolver:
// the head of the file is read and walked (GifFrames.kt), never its name.

package com.cogra.core.media

import android.content.Context
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.runBlocking
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@RunWith(RobolectricTestRunner::class)
class AnimatedGifReadTest {

    private val context: Context = ApplicationProvider.getApplicationContext()
    private val processor = AndroidMediaProcessor(context.contentResolver)

    private val screen = "GIF89a".map { it.code } + listOf(1, 0, 1, 0, 0x00, 0, 0)
    private val image = listOf(0x2C, 0, 0, 0, 0, 1, 0, 1, 0, 0x00, 0x02, 0x02, 0x4C, 0x01, 0x00)

    private fun file(name: String, bytes: List<Int>): String {
        val target = File(context.cacheDir, name)
        target.writeBytes(bytes.map { it.toByte() }.toByteArray())
        return Uri.fromFile(target).toString()
    }

    @Test
    fun aGifOfTwoFramesIsAnimatedWhateverItIsCalled() = runBlocking {
        // A rename defeats a type check; the bytes do not lie.
        assertThat(processor.isAnimatedGif(file("renamed.png", screen + image + image + 0x3B))).isTrue()
    }

    @Test
    fun aStillGifIsNot() = runBlocking {
        assertThat(processor.isAnimatedGif(file("still.gif", screen + image + 0x3B))).isFalse()
    }

    @Test
    fun aFileThatIsNotAGifOrNotThereIsNot() = runBlocking {
        assertThat(processor.isAnimatedGif(file("short.bin", listOf(0x47, 0x49)))).isFalse()
        assertThat(processor.isAnimatedGif(Uri.fromFile(File(context.cacheDir, "absent.gif")).toString())).isFalse()
    }
}
