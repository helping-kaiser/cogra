// The comment body's over-cap refusal (copy-voice.md, "Every over-cap refusal
// is one construction": `A comment is at most 2,000 characters.`, in the
// composer and the edit alike), read from the file, never retyped.

package com.cogra.feature.content.reply

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.cogra.feature.content.R
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@RunWith(RobolectricTestRunner::class)
class CommentOverCapLineTest {

    private val context: Context = ApplicationProvider.getApplicationContext()

    @Test
    fun aCommentOverItsCapReadsCopyVoicesLine() {
        val line = Regex("""`(A comment is at most [\d,]+\s+characters\.)`""")
            .find(File("../../../design/guidelines/copy-voice.md").readText())!!
            .groupValues[1].replace(Regex("""\s+"""), " ")
        assertThat(context.getString(R.string.content_error_comment_body_too_long)).isEqualTo(line)
    }
}
