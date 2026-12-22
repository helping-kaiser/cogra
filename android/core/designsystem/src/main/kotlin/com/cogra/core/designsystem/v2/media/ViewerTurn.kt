package com.cogra.core.designsystem.v2.media

import android.app.Activity
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalConfiguration
import kotlinx.coroutines.delay

/**
 * THE VIEWER IS THE ONE SCREEN THAT TURNS WITH THE DEVICE, and every other
 * screen stays upright (`ViewerLandscape.md:39`; jakob 2026-12-22).
 *
 * The app's one activity is `portrait` in its manifest, and the viewer lifts
 * that for as long as it stands with `Activity.setRequestedOrientation`, the
 * runtime override of the manifest's value that Android's own recipe for an app
 * upright on phones uses
 * (developer.android.com/develop/adaptive-apps/cookbook/orientation-restriction).
 * It asks for `unspecified`, the value an activity without any restriction has,
 * so the reader's own auto-rotate setting decides here as it always did.
 *
 * On a display of 600dp and more Android 16 ignores the lock altogether
 * (developer.android.com/develop/ui/compose/layouts/adaptive/app-orientation-aspect-ratio-resizability),
 * and in a multi-window it is no more than a hint: there the platform turns
 * every screen, and nothing here works against it.
 *
 * @property gone the reader has left and the window stands upright again: the
 *   viewer draws nothing more.
 * @property leave the one way out every control of the viewer calls.
 */
internal class ViewerTurn(val gone: Boolean, val leave: () -> Unit)

/**
 * Lifts the upright lock while the viewer stands and puts it back when it goes.
 *
 * **Leaving a turned viewer turns the phone's window back FIRST and closes
 * second.** The lock is back the moment the reader leaves, but the window takes
 * the system a moment to turn, and a viewer closed at once would uncover a
 * sideways page for that moment. So the viewer's black stands until the window
 * is upright. Turning recreates the activity
 * (developer.android.com/guide/topics/resources/runtime-changes), so the leaving
 * is saved, and the recreated viewer closes without drawing a frame. A system
 * that never turns the window back holds the reader [TURN_BACK_MS] at most.
 */
@Composable
internal fun rememberViewerTurn(onClose: () -> Unit): ViewerTurn {
    val activity = LocalActivity.current
    val configuration = LocalConfiguration.current
    val turned = configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
    var leaving by rememberSaveable { mutableStateOf(false) }
    val close by rememberUpdatedState(onClose)

    DisposableEffect(activity, leaving) {
        activity?.requestedOrientation = if (leaving) UPRIGHT else WITH_THE_DEVICE
        onDispose {
            // The activity recreated by the very turn this allows is no leaving:
            // locking here would turn the phone straight back.
            if (activity?.isChangingConfigurations != true) activity?.requestedOrientation = UPRIGHT
        }
    }

    LaunchedEffect(leaving, turned) {
        if (!leaving) return@LaunchedEffect
        if (turned) delay(TURN_BACK_MS)
        close()
    }

    return ViewerTurn(
        gone = leaving && !turned,
        leave = { if (turned && activity.turnsBack(configuration)) leaving = true else close() },
    )
}

/** Whether the upright lock turns this activity's window: not where the platform ignores it. */
private fun Activity?.turnsBack(configuration: Configuration): Boolean =
    this != null && configuration.smallestScreenWidthDp < LARGE_SCREEN_DP && !isInMultiWindowMode

private const val UPRIGHT = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
private const val WITH_THE_DEVICE = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED

/** The smallest width from which Android 16 ignores an app's orientation lock. */
private const val LARGE_SCREEN_DP = 600

/** Longer than a phone's own turn, short enough not to read as a stuck screen. */
internal const val TURN_BACK_MS = 1_000L
