// Every pick opens the platform's own photo picker, which needs no permission
// (developer.android.com/training/data-storage/shared/photo-picker), so the
// merged manifest, libraries included, asks to read no media.

package com.cogra.app

import android.content.Context
import android.content.pm.PackageManager
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
class MediaPermissionTest {

    private fun requested(): List<String> {
        val context = ApplicationProvider.getApplicationContext<Context>()
        return context.packageManager
            .getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
            .requestedPermissions.orEmpty().toList()
    }

    /** Both ends of the supported range: the storage permission was split at API 33. */
    @Test
    @Config(sdk = [26, 36])
    fun theAppAsksForNoMediaReadPermission() {
        val requested = requested()

        // The read is real: a permission the app does ask for is in it.
        assertThat(requested).contains("android.permission.INTERNET")
        assertThat(requested.filter { "READ_MEDIA" in it || "EXTERNAL_STORAGE" in it }).isEmpty()
    }
}
