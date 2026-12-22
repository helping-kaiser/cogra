package com.cogra.app

import android.content.ComponentName
import android.content.Context
import android.content.pm.ActivityInfo
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * Every screen of the app stays upright when the phone is held sideways
 * (ViewerLandscape.md:39; jakob 2026-12-22): the one activity that holds them
 * all is locked in the merged manifest. The viewer's lifting of the lock is
 * `ViewerTurnTest`'s (`core:designsystem`).
 */
@RunWith(RobolectricTestRunner::class)
class UprightLockTest {

    @Test
    fun theAppsOneActivityIsLockedUpright() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val main = context.packageManager.getActivityInfo(ComponentName(context, MainActivity::class.java), 0)
        assertThat(main.screenOrientation).isEqualTo(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT)
    }
}
