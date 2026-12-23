// `This phone has no screen lock` against NoScreenLock.md and its board: one
// dialog in front of every act the phone's unlock guards.

package com.cogra.feature.settings

import androidx.activity.ComponentDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.cogra.core.designsystem.KeyGateResult
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.shadows.ShadowDialog

@RunWith(RobolectricTestRunner::class)
class KeyGateWarningTest {

    @get:Rule
    val compose = createComposeRule()

    private var acts = 0

    private fun raise() {
        compose.setContent {
            val gate = rememberKeyGateRunner(FakeKeyGate(KeyGateResult.Unavailable))
            KeyGateWarning(gate)
            Button({ gate.run("subtitle") { acts++ } }, Modifier.testTag("act")) { Text("act") }
        }
        compose.onNodeWithTag("act").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("key_gate_no_lock").assertExists()
        assertThat(acts).isEqualTo(0)
    }

    private fun left(text: String) = compose.onNodeWithText(text).fetchSemanticsNode().boundsInRoot.left

    @Test
    fun theDialogReadsTheBoardsWordsWithCancelInTheRightHandSlot() {
        raise()
        compose.onNodeWithText("This phone has no screen lock").assertIsDisplayed()
        compose.onNodeWithText(
            "Anyone who picks it up could see your key or replace your recovery code. " +
                "You can go on, or set a screen lock first.",
        ).assertIsDisplayed()
        assertThat(left("Cancel")).isGreaterThan(left("Go on anyway"))
        compose.onNodeWithText("Set a lock").assertDoesNotExist()
    }

    /** "the reader may go on past the warning, and the act is never refused for the missing lock". */
    @Test
    fun goOnAnywayActsOnceAndClosesTheDialog() {
        raise()
        compose.onNodeWithText("Go on anyway").performClick()
        compose.waitForIdle()
        assertThat(acts).isEqualTo(1)
        compose.onNodeWithTag("key_gate_no_lock").assertDoesNotExist()
    }

    /** "press Cancel -> the dialog closes AND nothing is shown or made". */
    @Test
    fun cancelClosesTheDialogAndActsOnNothing() {
        raise()
        compose.onNodeWithText("Cancel").performClick()
        compose.waitForIdle()
        assertThat(acts).isEqualTo(0)
        compose.onNodeWithTag("key_gate_no_lock").assertDoesNotExist()
    }

    /** "tap the scrim or press system Back": the dialog's one dismiss answers both. */
    @Test
    fun backClosesTheDialogAndActsOnNothing() {
        raise()
        compose.runOnIdle {
            (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed()
        }
        compose.waitForIdle()
        assertThat(acts).isEqualTo(0)
        compose.onNodeWithTag("key_gate_no_lock").assertDoesNotExist()
    }
}
