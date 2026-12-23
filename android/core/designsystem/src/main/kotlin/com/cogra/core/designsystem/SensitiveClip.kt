// A secret on the clipboard, treated as one: every clip that carries a
// recovery code or a key is flagged, whichever way the reader copied it.

package com.cogra.core.designsystem

import android.content.ClipData
import android.content.ClipDescription
import android.os.PersistableBundle
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard

/**
 * The clip carrying a secret. `EXTRA_IS_SENSITIVE` is what makes
 * Android 13+ mask the content in its paste preview instead of
 * rendering the secret in a floating bubble; the platform asks every
 * app to set it regardless of the API level it targets. The label stays
 * empty — it is the one part of a clip the preview still shows.
 */
fun sensitiveClip(secret: String): ClipEntry = ClipEntry(ClipData.newPlainText("", secret)).flagSensitive()

/**
 * A clipboard that flags every clip written through it. Provided over a
 * `SelectionContainer` that shows a secret, whose own copy would otherwise
 * write an unflagged clip.
 */
class SensitiveClipboard(private val inner: Clipboard) : Clipboard by inner {
    override suspend fun setClipEntry(clipEntry: ClipEntry?) = inner.setClipEntry(clipEntry?.flagSensitive())
}

private fun ClipEntry.flagSensitive(): ClipEntry = apply {
    val extras = clipData.description.extras ?: PersistableBundle()
    clipData.description.extras = extras.apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
}
