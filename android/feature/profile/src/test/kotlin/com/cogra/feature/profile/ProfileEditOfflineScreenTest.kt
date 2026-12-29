package com.cogra.feature.profile

import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.Outcome
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.IOException

/** What the edit's seal shows once a press never left the device (NetworkError.md:27, :93, :95). */
@RunWith(RobolectricTestRunner::class)
class ProfileEditOfflineScreenTest : ProfileEditHarness() {

    @get:Rule
    val compose = createComposeRule()

    private var signs = 0
    private var backs = 0

    private fun theFootReads(line: String) {
        writes.submitOutcome = Outcome.Failed(IOException("no answer"))
        writes.readsUnanswered = true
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
        compose.setContent { ProfileEditSealStage(vm.state.value, actions) }

        compose.onNodeWithText(NO_WORD_BACK).assertDoesNotExist()
        compose.onNodeWithText(line).assertExists()
        compose.onNodeWithText("Sign the change").assertDoesNotExist()
        compose.onNodeWithTag("profile_edit_seal_retry").assert(hasText("Retry")).performScrollTo().performClick()
        assertThat(signs).isEqualTo(1)
        compose.onNodeWithTag("profile_edit_seal_back").assert(hasText("Back")).performScrollTo().performClick()
        assertThat(backs).isEqualTo(1)
        compose.onNodeWithTag("profileEditSeal.header.back").assertContentDescriptionEquals("Back a step")
    }

    @Test
    fun aPressThatNeverLeftReadsDidntSendWithRetryAndBack() = theFootReads("That didn't send. Try again.")

    @Test
    fun withNoNetworkItReadsYoureOfflineWithRetryAndBack() {
        noNetwork = true
        theFootReads("You're offline. Check your connection and try again.")
    }
}
