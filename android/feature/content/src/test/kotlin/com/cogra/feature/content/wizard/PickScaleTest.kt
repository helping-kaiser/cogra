// The shared pick screening (`PickScale.screenPicture`) on a moving GIF:
// ComposePickedErrors.md:21-23 — refused in words, a still one converts.

package com.cogra.feature.content.wizard

import com.cogra.domain.testing.ThrowingMediaProcessor
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Test

class PickScaleTest {

    private val processor = object : ThrowingMediaProcessor() {
        override val animatedGifs = setOf("content://media/moving.gif")

        override suspend fun aspectRatio(uri: String): Float? = if ("unreadable" in uri) null else 1f
    }

    @Test
    fun aMovingGifIsRefusedWithItsTileKept() = runTest {
        val refusal = screenPicture("content://media/moving.gif", processor)
        assertThat(refusal).isEqualTo(RefusedPick("content://media/moving.gif", UploadFailure.ANIMATED_GIF))
    }

    // The grid's own files skip the decode check, never the GIF check: a moving
    // GIF in MediaStore decodes perfectly well, and that is the trouble.
    @Test
    fun aMovingGifFromTheGridIsRefusedToo() = runTest {
        val refusal = screenPicture("content://media/moving.gif", processor, knownReadable = true)
        assertThat(refusal?.reason).isEqualTo(UploadFailure.ANIMATED_GIF)
    }

    @Test
    fun aStillPictureJoins() = runTest {
        assertThat(screenPicture("content://media/still.gif", processor)).isNull()
    }

    @Test
    fun aFileNothingReadsIsRefusedBeforeAnyGifQuestion() = runTest {
        assertThat(screenPicture("content://media/unreadable", processor))
            .isEqualTo(RefusedPick(uri = null, reason = UploadFailure.UNREADABLE_FILE))
    }
}
