package com.cogra.feature.profile

import android.content.Context
import android.net.ConnectivityManager
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/** What the device knows of its own network, and the line it makes (NetworkError.md:93, :97, :99). */
@RunWith(RobolectricTestRunner::class)
class DeviceNetworkTest {

    private val context: Context = ApplicationProvider.getApplicationContext()
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    private val network = SystemDeviceNetwork(context)

    @Test
    fun aDefaultNetworkIsNotAbsent() {
        assertThat(network.isAbsent()).isFalse()
    }

    @Test
    fun noDefaultNetworkIsAbsent() {
        shadowOf(connectivity).setDefaultNetworkActive(false)
        assertThat(network.isAbsent()).isTrue()
    }

    @Test
    fun onlyAPressThatNeverLeftADeviceWithNoNetworkReadsOffline() {
        val absent = DeviceNetwork { true }
        val present = DeviceNetwork { false }
        assertThat(absent.unansweredFault(ProfileChangeOutcome.NotSent)).isEqualTo(ProfileSealFault.NoNetwork)
        assertThat(present.unansweredFault(ProfileChangeOutcome.NotSent)).isEqualTo(ProfileSealFault.Offline)
        assertThat(absent.unansweredFault(ProfileChangeOutcome.Offline)).isEqualTo(ProfileSealFault.Offline)
    }
}
