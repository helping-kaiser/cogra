// A picked picture that cannot be read answers null, and the log says why: the
// fault's class, never the URI or the path its message carries.

package com.cogra.core.media

import android.content.Context
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import com.cogra.domain.CograLog
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.CopyOnWriteArrayList

private const val PICKED = "content://picker/topsecret"

@RunWith(RobolectricTestRunner::class)
class PictureFaultLogTest {

    private val context: Context = ApplicationProvider.getApplicationContext()
    private val processor = AndroidMediaProcessor(context.contentResolver)
    private val lines = CopyOnWriteArrayList<String>()

    @Before
    fun listen() {
        val unreadable = object : InputStream() {
            override fun read(): Int = throw IOException("cannot read $PICKED")
        }
        shadowOf(context.contentResolver).registerInputStream(Uri.parse(PICKED), unreadable)
        CograLog.install { _, message, cause -> lines += message + (cause?.toString() ?: "") }
    }

    @After
    fun tearDown() = CograLog.uninstall()

    @Test
    fun aPictureThatCannotBeReadIsWrittenDownByItsClassAlone() = runBlocking<Unit> {
        assertThat(processor.aspectRatio(PICKED)).isNull()
        assertThat(lines).containsExactly("a picked picture could not be read: IOException")
    }

    @Test
    fun aPictureThatCannotBeLookedAtForFramesIsWrittenDownAlike() = runBlocking<Unit> {
        assertThat(processor.isAnimatedGif(PICKED)).isFalse()
        assertThat(lines).containsExactly("a picked picture could not be looked at for a GIF's frames: IOException")
    }
}
