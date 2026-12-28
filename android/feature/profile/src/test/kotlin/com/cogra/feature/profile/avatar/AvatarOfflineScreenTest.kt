package com.cogra.feature.profile.avatar

import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.Outcome
import com.cogra.feature.profile.NO_WORD_BACK
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.IOException

/** What the picture's seal shows once a press never left the device (NetworkError.md:27, :93, :95). */
@RunWith(RobolectricTestRunner::class)
class AvatarOfflineScreenTest : AvatarFlowHarness() {

    @get:Rule
    val compose = createComposeRule()

    private var signs = 0
    private var backs = 0

    private fun theFootReads(line: String) {
        submitOutcome = Outcome.Failed(IOException("no answer"))
        readsUnanswered = true
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        compose.setContent {
            AvatarFlowScreen(
                state = vm.state.value,
                onNext = {},
                onBack = { backs += 1 },
                onLeave = {},
                onCropCommitted = {},
                onSign = { signs += 1 },
                onRetryUpload = {},
            )
        }

        compose.onNodeWithText(NO_WORD_BACK).assertDoesNotExist()
        compose.onNodeWithText(line).assertExists()
        compose.onNodeWithText("Sign the change").assertDoesNotExist()
        compose.onNodeWithTag("avatar_seal_retry").assert(hasText("Retry")).performScrollTo().performClick()
        assertThat(signs).isEqualTo(1)
        compose.onNodeWithTag("avatar_seal_back").assert(hasText("Back")).performScrollTo().performClick()
        assertThat(backs).isEqualTo(1)
        compose.onNodeWithTag("avatarSeal.header.back").assertContentDescriptionEquals("Back a step")
    }

    @Test
    fun aPressThatNeverLeftReadsDidntSendWithRetryAndBack() = theFootReads("That didn't send. Try again.")

    @Test
    fun withNoNetworkItReadsYoureOfflineWithRetryAndBack() {
        noNetwork = true
        theFootReads("You're offline. Check your connection and try again.")
    }
}
