// THE SIGN-OUT DIALOG'S WAIT (SignOutConfirm.md, jakob 2026-12-04, question
// 12): the pressed answer reads `Signing out…` once 200ms pass, in its own
// place, never a spinner; the dialog wears the `signing` key and holds — no
// answer takes a press (the scrim and Back share `DialogSurface`'s one
// guarded dismiss).

package com.cogra.feature.settings

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SignOutConfirmWaitTest {

    @get:Rule
    val compose = createComposeRule()

    private var recovery = 0
    private var erase = 0
    private var dismissed = 0

    private fun render(signingOut: Boolean) {
        compose.mainClock.autoAdvance = false
        compose.setContent {
            SignOutConfirm(
                onMakeRecoveryCode = { recovery++ },
                onLock = {},
                onErase = { erase++ },
                onDismiss = { dismissed++ },
                signingOut = signingOut,
                // The erase is the pressed answer: it alone waits (SignOutConfirm.md:25).
                pressed = SignOutAnswer.ERASE.takeIf { signingOut },
            )
        }
        compose.mainClock.advanceTimeByFrame()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag)

    @Test
    fun `the_pressed_answer_reads_signing_out_past_200ms_never_a_spinner`() {
        render(signingOut = true)
        node("settings.dialog.erase").assertTextEquals("Erase them and sign out")
        node("settings.dialog").assertExists()
        compose.mainClock.advanceTimeBy(150)
        node("settings.dialog.erase").assertTextEquals("Erase them and sign out")
        compose.mainClock.advanceTimeBy(100)
        node("settings.dialog.erase").assertTextEquals("Signing out…")
        node("settings.dialog:signing").assertExists()
        node("settings.dialog.title").assertTextEquals("Sign out without a backup?")
        assertThat(
            compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.ProgressBarRangeInfo))
                .fetchSemanticsNodes(),
        ).isEmpty()
    }

    @Test
    fun `while_signing_out_no_answer_takes_a_press`() {
        render(signingOut = true)
        node("settings.dialog.erase").performClick()
        node("settings.dialog.recovery").performClick()
        assertThat(erase).isEqualTo(0)
        assertThat(recovery).isEqualTo(0)
    }

    @Test
    fun `at_rest_the_answers_reach_their_acts_and_the_dialog_wears_no_key`() {
        render(signingOut = false)
        compose.mainClock.advanceTimeBy(300)
        node("settings.dialog").assertExists()
        node("settings.dialog.erase").assertTextEquals("Erase them and sign out").performClick()
        node("settings.dialog.recovery").performClick()
        assertThat(erase).isEqualTo(1)
        assertThat(recovery).isEqualTo(1)
    }
}
