// The screens that show the key keep it out of screenshots and the recents
// thumbnail (YourKey.md, "the window keeps FLAG_SECURE").

package com.cogra.feature.settings

import android.view.Window
import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import java.util.WeakHashMap

/**
 * Holds the activity's window secure while it stands. Two holders can
 * overlap, one page leaving while the next arrives, so the flag goes with
 * the last of them and never with the first.
 */
@Composable
internal fun SecureWindow() {
    val window = LocalActivity.current?.window
    DisposableEffect(window) {
        window?.let(SecureHolds::hold)
        onDispose { window?.let(SecureHolds::release) }
    }
}

/** How many stand on each window; touched on the main thread only, where effects run. */
private object SecureHolds {
    private val holds = WeakHashMap<Window, Int>()

    fun hold(window: Window) {
        holds[window] = (holds[window] ?: 0) + 1
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    fun release(window: Window) {
        val left = (holds[window] ?: 0) - 1
        if (left > 0) {
            holds[window] = left
        } else {
            holds.remove(window)
            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }
}
