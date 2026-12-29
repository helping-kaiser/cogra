package com.cogra.feature.profile.avatar

import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.feature.profile.NO_WORD_BACK
import com.cogra.feature.profile.PAST_THE_LABEL_MS
import com.cogra.feature.profile.ScriptedApproval
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** What the picture's seal shows once its approval got no word back (NetworkError.md:11-:23). */
@RunWith(RobolectricTestRunner::class)
class AvatarNoWordBackScreenTest : AvatarFlowHarness() {

    @get:Rule
    val compose = createComposeRule()

    private var signs = 0
    private var backs = 0

    /** The seal as an unknown outcome leaves it, [retrying] once its Retry was pressed. */
    private fun render(retrying: Boolean = false) {
        approval = ScriptedApproval.Unheard
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        compose.setContent {
            AvatarFlowScreen(
                state = vm.state.value.copy(signing = retrying),
                onNext = {},
                onBack = { backs += 1 },
                onLeave = {},
                onCropCommitted = {},
                onSign = { signs += 1 },
                onRetryUpload = {},
            )
        }
    }

    @Test
    fun theLineStandsWithRetryAndCloseAndTheBugNoticeNeverDoes() {
        render()
        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        compose.onNodeWithText(NO_WORD_BACK).assertExists()
        compose.onNodeWithText("Sign the change").assertDoesNotExist()
        compose.onNodeWithTag("avatar_seal_retry").assert(hasText("Retry")).performScrollTo().performClick()
        assertThat(signs).isEqualTo(1)
        compose.onNodeWithText("Back").assertDoesNotExist()
        compose.onNodeWithTag("avatar_seal_back").assert(hasText("Close")).performScrollTo().performClick()
        assertThat(backs).isEqualTo(1)
        compose.onNodeWithTag("avatarSeal.header.leave").assertContentDescriptionEquals("Close")
        compose.onNodeWithTag("avatarSeal.header.back").assertContentDescriptionEquals("Close")
    }

    @Test
    fun aRetryKeepsTheLineUntilTheInFlightLabelTakesItsPlace() {
        compose.mainClock.autoAdvance = false
        render(retrying = true)
        compose.mainClock.advanceTimeByFrame()
        compose.onNodeWithText(NO_WORD_BACK).assertExists()
        compose.onNodeWithTag("avatar_seal_retry").performClick()
        assertThat(signs).isEqualTo(0)

        compose.mainClock.advanceTimeBy(PAST_THE_LABEL_MS)
        compose.onNodeWithText(NO_WORD_BACK).assertDoesNotExist()
        compose.onNodeWithTag("avatarSeal.foot.sign").assert(hasText("Signing the change…"))
        compose.onNodeWithTag("avatarSeal.foot.back").assert(hasText("Close"))
    }
}
