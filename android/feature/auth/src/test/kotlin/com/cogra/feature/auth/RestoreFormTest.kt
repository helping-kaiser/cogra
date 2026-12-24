package com.cogra.feature.auth

import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasProgressBarRangeInfo
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.ServerFaultException
import com.cogra.domain.identity.RestoreResult
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The Restore board's words, its field's lines and its commit (Restore.md). */
@RunWith(RobolectricTestRunner::class)
class RestoreFormTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var submits = 0
    private var backs = 0

    private fun show(state: RestoreUiState = RestoreUiState()) = compose.setContent {
        RestoreScreen(
            state = state,
            onCodeChange = {},
            onForgetOnSignOutChange = {},
            onSubmit = { submits++ },
            onBack = { backs++ },
        )
    }

    private fun top(text: String): Float =
        compose.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode().positionInRoot.y

    private fun absent(text: String) =
        compose.onNode(hasText(text), useUnmergedTree = true).assertDoesNotExist()

    private fun aFieldLine(result: RestoreResult, line: String) {
        show(RestoreUiState(code = "7K3M", result = result))
        compose.onNodeWithTag("restore_code_error", useUnmergedTree = true)
            .assertTextEquals(line)
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.LiveRegion, LiveRegionMode.Polite))
        compose.onNodeWithTag("restore_code")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Error, line))
            .assert(hasText("7K3M"))
        compose.onNodeWithTag("restore_fault").assertDoesNotExist()
    }

    private fun aLineAboveTheButton(result: RestoreResult, line: String) {
        show(RestoreUiState(code = "7K3M", result = result))
        compose.onNodeWithTag("restore_fault").assertTextEquals(line)
        compose.onNodeWithTag("restore_code")
            .assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.Error))
            .assert(hasText("7K3M"))
        compose.onNodeWithTag("restore_submit.action").assertIsEnabled().assertTextEquals("Restore the key")
        assertThat(top(line)).isLessThan(top("Restore the key"))
        compose.onNodeWithTag("restore_submit.action").performScrollTo().performClick()
        assertThat(submits).isEqualTo(1)
    }

    @Test
    fun theScreenReadsAsDrawnFromTopToBottom() {
        show()
        compose.onNode(isHeading()).assertTextEquals("Restore your key")
        val drawn = listOf(
            "Restore your key",
            "Recovery code",
            "XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX",
            "Don't remember this account on this device",
            "Restore the key",
            "This is the only way to restore your key. If the code is gone too, the key can't be brought back — " +
                "your sign-in still works.",
        )
        assertThat(drawn.map(::top)).isInStrictOrder()
    }

    @Test
    fun thePlaceholderGoesOnceTheFieldHoldsText() {
        show(RestoreUiState(code = "7"))
        absent("XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX")
    }

    // Restore.md:27.
    @Test
    fun aCodeOfTheWrongLengthIsTheFieldsLine() =
        aFieldLine(RestoreResult.MalformedCode("length"), "A recovery code is 26 characters.")

    // Restore.md:29.
    @Test
    fun aCodeThatOpensNothingIsTheFieldsLine() =
        aFieldLine(RestoreResult.WrongCode, "That code doesn't check out.")

    // Restore.md:33.
    @Test
    fun noAnswerStandsAboveTheButton() =
        aLineAboveTheButton(RestoreResult.Failed(Exception("offline")), "That didn't send. Try again.")

    // Restore.md:35.
    @Test
    fun anAnsweredRefusalStandsAboveTheButton() = aLineAboveTheButton(
        RestoreResult.Failed(IllegalStateException("refused")),
        "That didn't go through. Try again.",
    )

    // Restore.md:35: the fault the network layer hands over is an answer too.
    @Test
    fun anAnsweredFaultStandsAboveTheButtonAsTheRefusalDoes() = aLineAboveTheButton(
        RestoreResult.Failed(ServerFaultException(listOf("boom"))),
        "That didn't go through. Try again.",
    )

    // Restore.md:59.
    @Test
    fun anAccountWithoutABackupReadsSoAboveTheButton() =
        aLineAboveTheButton(RestoreResult.NoBackup, "There's no backup on the server to open.")

    // Restore.md:23, 25, 47.
    @Test
    fun theWaitingButtonRenamesAtTwoHundredMillisecondsAndNeverSpinsOrDims() {
        compose.mainClock.autoAdvance = false
        show(RestoreUiState(code = "7K3M", inProgress = true))
        val button = compose.onNodeWithTag("restore_submit.action")
        compose.mainClock.advanceTimeBy(150)
        button.assertTextEquals("Restore the key").assertIsEnabled()
        compose.mainClock.advanceTimeBy(150)
        button.assertTextEquals("Restoring the key…").assertIsEnabled()
        compose.mainClock.advanceTimeBy(6_000)
        button.assertTextEquals("Restoring the key…").assertIsEnabled()
        compose.onNode(hasProgressBarRangeInfo(ProgressBarRangeInfo.Indeterminate)).assertDoesNotExist()
        button.performScrollTo().performClick()
        assertThat(submits).isEqualTo(0)
    }

    // Restore.md:49, 53.
    @Test
    fun theArrowAndSystemBackAreHeldWhileTheRestoreWaits() {
        show(RestoreUiState(code = "7K3M", inProgress = true))
        compose.onNodeWithContentDescription("Back").assertIsEnabled().performClick()
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        assertThat(backs).isEqualTo(0)
        assertThat(compose.activity.isFinishing).isFalse()
    }

    // The host leaves a moment after the key lands; nothing is pressed twice meanwhile.
    @Test
    fun aRestoredScreenStaysHeldUntilItIsLeft() {
        show(RestoreUiState(code = "7K3M", result = RestoreResult.Restored))
        compose.onNodeWithTag("restore_submit.action").performScrollTo().performClick()
        compose.onNodeWithContentDescription("Back").performClick()
        assertThat(submits).isEqualTo(0)
        assertThat(backs).isEqualTo(0)
    }

    @Test
    fun theArrowLeavesWhenNothingWaits() {
        show(RestoreUiState(code = "7K3M"))
        compose.onNodeWithContentDescription("Back").performClick()
        assertThat(backs).isEqualTo(1)
    }

    // The board's `enterKeyHint="go"`.
    @Test
    fun theKeyboardsGoIsThePressOfTheButton() {
        show(RestoreUiState(code = "7K3M"))
        compose.onNodeWithTag("restore_code").performImeAction()
        assertThat(submits).isEqualTo(1)
    }
}
