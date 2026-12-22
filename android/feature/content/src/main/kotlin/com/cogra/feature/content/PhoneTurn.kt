package com.cogra.feature.content

import android.content.Context
import android.content.res.Configuration
import android.provider.Settings
import android.view.OrientationEventListener
import android.view.Surface
import android.view.View
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlin.math.abs

/**
 * THE PHONE TURNING TO LANDSCAPE OPENS THE VIEWER: "WHEN the phone turns to
 * landscape GIVEN the detail holds a landscape clip -> the fullscreen viewer
 * opens on the clip, filling the turned screen" (PostDetailVideo.md:63).
 *
 * The detail itself stays upright (ViewerLandscape.md:39), so on a phone its
 * window says nothing of the turn: the turn is read from how the phone is HELD
 * ([HeldTurnOpensTheViewer]). Where the platform ignores the upright lock —
 * large screens from Android 16 — the window does turn, and that opens the
 * viewer as well ([WindowTurnOpensTheViewer]).
 *
 * @param waits there is a landscape clip to open and no viewer over it yet.
 */
@Composable
internal fun TurnToLandscapeOpensTheViewer(waits: Boolean, onTurn: () -> Unit) {
    WindowTurnOpensTheViewer(waits, onTurn)
    // Only over an upright window: a window still turned, the viewer just
    // closed over it, has its own turn back to make first.
    val upright = LocalConfiguration.current.orientation != Configuration.ORIENTATION_LANDSCAPE
    if (waits && upright) HeldTurnOpensTheViewer(onTurn)
}

/**
 * The window's own turn. A TURN is a change, so the orientation last seen is
 * kept across the activity's own recreation on rotation
 * (developer.android.com/guide/topics/resources/runtime-changes;
 * `rememberSaveable` survives it) — a detail opened already in landscape
 * opens nothing.
 */
@Composable
private fun WindowTurnOpensTheViewer(waits: Boolean, onTurn: () -> Unit) {
    val orientation = LocalConfiguration.current.orientation
    var orientationSeen by rememberSaveable { mutableIntStateOf(orientation) }
    val turnNow by rememberUpdatedState(onTurn)
    val waitsNow by rememberUpdatedState(waits)
    LaunchedEffect(orientation) {
        val turned = orientation == Configuration.ORIENTATION_LANDSCAPE &&
            orientationSeen != Configuration.ORIENTATION_LANDSCAPE
        orientationSeen = orientation
        if (turned && waitsNow) turnNow()
    }
}

/**
 * The turn of the phone in the hand, under a window that does not follow it.
 *
 * - **A turn starts upright.** A detail opened with the phone already sideways,
 *   or a viewer closed over a phone still held sideways, opens nothing until the
 *   phone has stood upright again.
 * - **It is held for [SETTLE_MS]**, so a phone swung past its side opens nothing.
 * - **The reader's auto-rotate setting rules it**, as it rules every turn of the
 *   screen: switched off, turning the phone does nothing.
 * - The sensor runs only while the detail is the resumed screen.
 */
@Composable
private fun HeldTurnOpensTheViewer(onTurn: () -> Unit) {
    val context = LocalContext.current
    val view = LocalView.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val held = LocalPhoneHeld.current
    val turnNow by rememberUpdatedState(onTurn)
    LaunchedEffect(context, view, lifecycle, held) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            var stoodUpright = false
            held.of(view).distinctUntilChanged().collectLatest { now ->
                when (now) {
                    Held.Upright -> stoodUpright = true
                    Held.Sideways -> if (stoodUpright) {
                        delay(SETTLE_MS)
                        if (context.autoRotates()) turnNow()
                    }
                    Held.Between -> Unit
                }
            }
        }
    }
}

/** How the phone is held, against the way its window stands. */
internal enum class Held { Upright, Sideways, Between }

/** Where the way the phone is held is read; a test states it in the sensor's place. */
internal fun interface PhoneHeld {
    fun of(view: View): Flow<Held>
}

/** Held by the device's orientation sensor ([SensorHeld]). */
internal val LocalPhoneHeld = staticCompositionLocalOf<PhoneHeld> { SensorHeld }

/**
 * Android's `OrientationEventListener`, the platform's reading of the device's
 * own orientation whatever its window does
 * (developer.android.com/reference/android/view/OrientationEventListener), at
 * its default rate, which its reference names for exactly this.
 */
private object SensorHeld : PhoneHeld {
    override fun of(view: View): Flow<Held> = callbackFlow {
        val listener = object : OrientationEventListener(view.context) {
            override fun onOrientationChanged(orientation: Int) {
                trySend(heldAt(orientation, view.display?.rotation ?: Surface.ROTATION_0))
            }
        }
        listener.enable()
        awaitClose { listener.disable() }
    }
}

/**
 * How the phone is held when the sensor reads [degrees] from its natural
 * position, clockwise, under a window standing at [rotation]
 * (`Surface.ROTATION_*`, which counts the other way round, so the two cancel
 * where the window is upright to the reader). [Held.Between] is every slant that
 * is neither, a phone lying flat (`ORIENTATION_UNKNOWN`) and one upside down.
 */
internal fun heldAt(degrees: Int, rotation: Int): Held {
    if (degrees == OrientationEventListener.ORIENTATION_UNKNOWN) return Held.Between
    val fromWindow = (degrees + rotation * QUARTER_TURN) % FULL_TURN
    // 0 upright, 90 on either side, 180 upside down.
    val slant = if (fromWindow > HALF_TURN) FULL_TURN - fromWindow else fromWindow
    return when {
        slant <= REACH -> Held.Upright
        abs(slant - QUARTER_TURN) <= REACH -> Held.Sideways
        else -> Held.Between
    }
}

/** The reader's own auto-rotate switch (`Settings.System.ACCELEROMETER_ROTATION`). */
private fun Context.autoRotates(): Boolean =
    Settings.System.getInt(contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0) == 1

private const val QUARTER_TURN = 90
private const val HALF_TURN = 180
private const val FULL_TURN = 360

/** Degrees either side of a position that still read as it. */
private const val REACH = 30

/** How long the phone is held on its side before that is a turn. */
internal const val SETTLE_MS = 200L
