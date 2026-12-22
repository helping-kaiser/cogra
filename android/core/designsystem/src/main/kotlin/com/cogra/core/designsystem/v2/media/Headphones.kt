package com.cogra.core.designsystem.v2.media

import android.annotation.SuppressLint
import android.media.AudioDeviceInfo
import android.media.AudioManager
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.platform.LocalContext

/**
 * HEADPHONES THAT CAME OUT WHILE THE READER WAS AWAY from a clip: it stands
 * paused at the return, as one they stop on screen does.
 *
 * On screen the platform's own broadcast says it, and Media3 hears it
 * ([takesPartInAudio]). Away it says nothing: the system sends
 * `ACTION_AUDIO_BECOMING_NOISY` only while something plays or holds the audio
 * focus (AOSP, `AudioDeviceInventory.checkSendBecomingNoisyIntentInt`), and a
 * screen that is left plays nothing. So the outputs connected at the leaving
 * are compared with those at the return (`AudioManager.getDevices`).
 *
 * Saved, so it outlives the screen's composition behind another page or tab.
 */
@Stable
class Headphones internal constructor(
    private val audio: AudioManager?,
    private val worn: MutableState<IntArray?>,
) {

    /** The clip's screen is left: what the sound could be going to is noted. */
    fun leaving() {
        worn.value = connected()
    }

    /**
     * Whether all that was connected at the leaving has come out since, put back
     * or not: a new connection is a new device. A muted clip has nothing to
     * spill, so it answers no. Asked once per return.
     */
    fun cameOut(): Boolean {
        val before = worn.value ?: return false
        worn.value = null
        if (VideoSound.muted.value || before.isEmpty()) return false
        val now = connected()
        return before.none { it in now }
    }

    private fun connected(): IntArray = audio?.getDevices(AudioManager.GET_DEVICES_OUTPUTS).orEmpty()
        .filter { it.type in NOISY_WHEN_GONE }
        .map { it.id }
        .toIntArray()
}

/** One surface's [Headphones]; the surface says when it is left and asks at the return. */
@Composable
fun rememberHeadphones(): Headphones {
    val context = LocalContext.current
    val worn = rememberSaveable { mutableStateOf<IntArray?>(null) }
    return remember(context, worn) { Headphones(context.getSystemService(AudioManager::class.java), worn) }
}

/**
 * The outputs whose loss the system itself calls becoming noisy (AOSP,
 * `AudioDeviceInventory.BECOMING_NOISY_INTENT_DEVICES_SET`), by their public types.
 */
// The later types are plain numbers here: an older device never reports one.
@SuppressLint("InlinedApi")
private val NOISY_WHEN_GONE = setOf(
    AudioDeviceInfo.TYPE_WIRED_HEADSET,
    AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
    AudioDeviceInfo.TYPE_LINE_ANALOG,
    AudioDeviceInfo.TYPE_HDMI,
    AudioDeviceInfo.TYPE_DOCK_ANALOG,
    AudioDeviceInfo.TYPE_USB_DEVICE,
    AudioDeviceInfo.TYPE_USB_ACCESSORY,
    AudioDeviceInfo.TYPE_USB_HEADSET,
    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
    AudioDeviceInfo.TYPE_BLE_HEADSET,
    AudioDeviceInfo.TYPE_BLE_SPEAKER,
    AudioDeviceInfo.TYPE_BLE_BROADCAST,
    AudioDeviceInfo.TYPE_HEARING_AID,
)
