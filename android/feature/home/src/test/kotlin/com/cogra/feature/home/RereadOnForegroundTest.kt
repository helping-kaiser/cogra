package com.cogra.feature.home

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The banners' screen re-reads each time it is started again — the app back
 * in the foreground (ApplicantFeed.md:51; jakob 2026-12-17, "without
 * refreshing") — and not while it merely stays in view.
 */
@RunWith(RobolectricTestRunner::class)
class RereadOnForegroundTest {

    @get:Rule
    val compose = createComposeRule()

    private class ScreenLifecycle : LifecycleOwner {
        val registry = LifecycleRegistry(this)
        override val lifecycle: Lifecycle get() = registry
    }

    @Test
    fun eachReturnToTheForegroundAsksOnceAndStayingAsksNothing() {
        val screen = ScreenLifecycle()
        compose.runOnUiThread { screen.registry.currentState = Lifecycle.State.CREATED }
        var asks = 0
        compose.setContent {
            CompositionLocalProvider(LocalLifecycleOwner provides screen) {
                RereadOnForeground { asks++ }
            }
        }
        compose.waitForIdle()
        assertThat(asks).isEqualTo(0)

        compose.runOnUiThread { screen.registry.currentState = Lifecycle.State.RESUMED }
        compose.waitForIdle()
        assertThat(asks).isEqualTo(1)

        // To the background and back: one more ask.
        compose.runOnUiThread { screen.registry.currentState = Lifecycle.State.CREATED }
        compose.runOnUiThread { screen.registry.currentState = Lifecycle.State.RESUMED }
        compose.waitForIdle()
        assertThat(asks).isEqualTo(2)

        // Staying in view asks nothing more.
        compose.mainClock.advanceTimeBy(60_000)
        compose.waitForIdle()
        assertThat(asks).isEqualTo(2)
    }
}
