package com.cogra.core.designsystem.v2.media

import android.view.View
import android.view.Window

/**
 * Whether this window asks the system to hide the status bar — read below API
 * 30, where `WindowInsetsControllerCompat.hide` is the decor view's own
 * `SYSTEM_UI_FLAG_FULLSCREEN` and a test can see it. From 30 on the request goes
 * to the platform's `WindowInsetsController`, which has no public reading of it.
 */
@Suppress("DEPRECATION")
internal fun Window.hidesTheStatusBar(): Boolean =
    decorView.systemUiVisibility and View.SYSTEM_UI_FLAG_FULLSCREEN != 0

/** The same reading of the navigation bar, which the viewer leaves alone. */
@Suppress("DEPRECATION")
internal fun Window.hidesTheNavigationBar(): Boolean =
    decorView.systemUiVisibility and View.SYSTEM_UI_FLAG_HIDE_NAVIGATION != 0
