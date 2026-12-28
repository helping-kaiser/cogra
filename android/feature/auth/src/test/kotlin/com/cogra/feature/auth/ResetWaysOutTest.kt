package com.cogra.feature.auth

import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The reset forms' ways out while a press waits for its answer. A tall screen, so nothing has to scroll. */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h1700dp")
class ResetWaysOutTest {

    @get:Rule
    val compose = createComposeRule()

    // Reset.md:27: the header's arrow and system Back are ways out.
    @Test
    fun theResetsWaysOutWaitForItsAnswer() {
        var left = 0
        var sending by mutableStateOf(true)
        lateinit var pressSystemBack: () -> Unit
        compose.setContent {
            val dispatcher = LocalOnBackPressedDispatcherOwner.current!!.onBackPressedDispatcher
            pressSystemBack = dispatcher::onBackPressed
            PasswordResetScreen(ResetUiState(email = "a@b.c", inFlight = sending), {}, {}, onBack = { left++ })
        }
        compose.mainClock.advanceTimeBy(300)
        compose.onNodeWithTag("reset.header.back").performClick()
        compose.runOnUiThread { pressSystemBack() }
        compose.waitForIdle()
        assertThat(left).isEqualTo(0)
        compose.onNodeWithTag("reset.title", useUnmergedTree = true).assertIsDisplayed()
        sending = false
        compose.waitForIdle()
        compose.onNodeWithTag("reset.header.back").performClick()
        assertThat(left).isEqualTo(1)
    }

    // ResetNew.md:71: system Back, from 200ms after the press of Set the new password
    // until its answer, and neither before nor after.
    @Test
    fun theNewPasswordsWayOutWaitsForItsAnswerFrom200ms() {
        var left = 0
        var sending by mutableStateOf(false)
        lateinit var pressSystemBack: () -> Unit
        compose.mainClock.autoAdvance = false
        compose.setContent {
            val dispatcher = LocalOnBackPressedDispatcherOwner.current!!.onBackPressedDispatcher
            pressSystemBack = dispatcher::onBackPressed
            // What the route lays under the form (ResetNew.md:63).
            BackHandler { left++ }
            ResetNewScreen(
                ResetNewUiState(password = "fielddayfield", confirm = "fielddayfield", inFlight = sending),
                {},
                {},
                {},
            )
        }
        /** The clock is the test's own, so what is written reaches the screen in these frames alone. */
        fun advance(millis: Long) {
            compose.waitForIdle()
            compose.mainClock.advanceTimeBy(millis)
            compose.waitForIdle()
        }
        fun systemBack(): Int {
            left = 0
            compose.runOnUiThread { pressSystemBack() }
            return left
        }
        advance(FRAMES)
        sending = true
        advance(FRAMES)
        assertWithMessage("inside 200ms").that(systemBack()).isEqualTo(1)

        advance(PAST_THE_HOLD)
        assertWithMessage("held").that(systemBack()).isEqualTo(0)

        sending = false
        advance(FRAMES)
        assertWithMessage("answered").that(systemBack()).isEqualTo(1)
    }

    private companion object {
        const val FRAMES = 48L
        const val PAST_THE_HOLD = 250L
    }
}
