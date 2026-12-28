// WHETHER THE DEVICE ITSELF KNOWS IT HAS NO NETWORK (NetworkError.md:93): the one
// thing that turns `That didn't send.` into `You're offline.` on the profile's two
// seals, and only over a press nothing of which left the device (:97).

package com.cogra.feature.profile

import android.content.Context
import android.net.ConnectivityManager
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Inject

/** What the device knows of its own network. */
fun interface DeviceNetwork {
    /** The device has no network at all right now; false too where it cannot tell (NetworkError.md:99). */
    fun isAbsent(): Boolean
}

/**
 * The platform's answer: `ConnectivityManager.getActiveNetwork` is null when there is
 * no default network, or it is blocked for this app. A network that is up but leads
 * nowhere is not an absent one: the device cannot tell, so the no-answer line stands.
 * The permission it asks for (ACCESS_NETWORK_STATE) is `core:designsystem`'s manifest's.
 */
class SystemDeviceNetwork @Inject constructor(@ApplicationContext private val context: Context) : DeviceNetwork {
    override fun isAbsent(): Boolean {
        val connectivity = context.getSystemService(ConnectivityManager::class.java) ?: return false
        return connectivity.activeNetwork == null
    }
}

@Module
@InstallIn(SingletonComponent::class)
interface DeviceNetworkModule {
    @Binds
    fun deviceNetwork(network: SystemDeviceNetwork): DeviceNetwork
}

/** The line a press that got no answer reads: offline where nothing of it left and the device has no network. */
internal fun DeviceNetwork.unansweredFault(outcome: ProfileChangeOutcome): ProfileSealFault =
    if (outcome == ProfileChangeOutcome.NotSent && isAbsent()) ProfileSealFault.NoNetwork else ProfileSealFault.Offline
