package com.cogra.feature.content.wizard

import android.content.ContentResolver
import android.content.Intent
import android.net.Uri

/**
 * Keeps read access to what the photo picker handed over.
 *
 * The picker's grant ends when the device restarts or the app stops, and a
 * kept draft outlives both, so each pick's grant is persisted — the call
 * developer.android.com/training/data-storage/shared/photo-picker/standard
 * ("Persist media file access") documents. The platform holds 5,000 grants per
 * app and drops the oldest past that.
 *
 * A picker that offers no persistable grant still granted this visit, so its
 * refusal is no reason to refuse the pick.
 */
internal fun ContentResolver.keepReadAccess(uris: List<Uri>) = uris.forEach { uri ->
    try {
        takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
    } catch (_: SecurityException) {
        // Readable until the app stops; the draft tolerates a pick that no longer opens.
    }
}
