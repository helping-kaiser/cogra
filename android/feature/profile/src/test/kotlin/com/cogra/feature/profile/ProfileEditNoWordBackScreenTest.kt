package com.cogra.feature.profile

import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** What the edit's seal shows once its approval got no word back (NetworkError.md:11-:23). */
@RunWith(RobolectricTestRunner::class)
class ProfileEditNoWordBackScreenTest : ProfileEditHarness() {

    @get:Rule
    val compose = createComposeRule()

    private var signs = 0
    private var backs = 0

    /** The seal as an unknown outcome leaves it, [retrying] once its Retry was pressed. */
    private fun render(retrying: Boolean = false) {
        writes.approval = ScriptedApproval.Unheard
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        val actions = ProfileSealActions(
            onSign = { signs += 1 },
            onBack = { backs += 1 },
            onLeave = {},
            onNotNow = {},
        )
        compose.setContent { ProfileEditSealStage(vm.state.value.copy(signing = retrying), actions) }
    }

    @Test
    fun theLineStandsWithRetryAndCloseAndTheBugNoticeNeverDoes() {
        render()
        compose.onNodeWithText("This shouldn't have happened").assertDoesNotExist()
        compose.onNodeWithText(NO_WORD_BACK).assertExists()
        compose.onNodeWithText("Sign the change").assertDoesNotExist()
        compose.onNodeWithTag("profile_edit_seal_retry").assert(hasText("Retry")).performScrollTo().performClick()
        assertThat(signs).isEqualTo(1)
        compose.onNodeWithText("Back").assertDoesNotExist()
        compose.onNodeWithTag("profile_edit_seal_back").assert(hasText("Close")).performScrollTo().performClick()
        assertThat(backs).isEqualTo(1)
        compose.onNodeWithTag("profileEditSeal.header.leave").assertContentDescriptionEquals("Close")
        compose.onNodeWithTag("profileEditSeal.header.back").assertContentDescriptionEquals("Close")
    }

    @Test
    fun aRetryKeepsTheLineUntilTheInFlightLabelTakesItsPlace() {
        compose.mainClock.autoAdvance = false
        render(retrying = true)
        compose.mainClock.advanceTimeByFrame()
        compose.onNodeWithText(NO_WORD_BACK).assertExists()
        compose.onNodeWithTag("profile_edit_seal_retry").performClick()
        assertThat(signs).isEqualTo(0)

        compose.mainClock.advanceTimeBy(PAST_THE_LABEL_MS)
        compose.onNodeWithText(NO_WORD_BACK).assertDoesNotExist()
        compose.onNodeWithTag("profileEditSeal.foot.sign").assert(hasText("Signing the change…"))
        compose.onNodeWithTag("profileEditSeal.foot.back").assert(hasText("Close"))
    }
}

/** Past the 200ms after which a wait names itself. */
internal const val PAST_THE_LABEL_MS = 300L
