package com.cogra.feature.legal

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** `Accept` at the Terms' end (TermsAccept.md); tags are the registered paths (`nodes.json`). */
@RunWith(RobolectricTestRunner::class)
class TermsAcceptScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private var state by mutableStateOf<LegalUiState>(version(2, "Two"))
    private var consent by mutableStateOf(ConsentUiState())
    private var presses = 0

    /** Version [number], longer than the screen: `<word> 1` to `<word> 80`. */
    private fun version(number: Int?, word: String, swaps: Int = 0) =
        LegalUiState.Ready(
            LegalText("en", (1..80).joinToString("\n\n") { "$word $it" }),
            toAccept = number,
            swaps = swaps,
        )

    private fun show() = compose.setContent {
        LegalScreen(
            kind = LegalDocumentKind.TERMS,
            state = state,
            door = LegalDoor.SETTINGS,
            onBack = {},
            onRetry = {},
            consent = consent,
            onAccept = { presses++ },
        )
    }

    private fun words(text: String) = compose.onNode(hasText(text), useUnmergedTree = true)

    private fun accept() = compose.onNodeWithTag("terms.text.consent")

    private fun fault() = compose.onNodeWithTag("terms.text.fault", useUnmergedTree = true)

    /** With the clock held, composition hears of [now] before the next frame, not after it. */
    private fun stands(now: ConsentUiState) = compose.runOnUiThread {
        consent = now
        Snapshot.sendApplyNotifications()
    }

    @Test
    fun acceptEndsTheTextAndScrollsWithIt() {
        show()
        compose.onNode(hasTestTag("terms.text.consent") and hasAnyAncestor(hasTestTag("terms.text"))).assertExists()
        // Below the fold until the reader has read down to it: never pinned.
        accept().assertIsNotDisplayed()
        accept().performScrollTo().assertIsDisplayed().assertTextEquals("Accept")
        assertThat(accept().getUnclippedBoundsInRoot().top)
            .isGreaterThan(words("Two 80").getUnclippedBoundsInRoot().bottom)
        words("Two 1").assertIsNotDisplayed()
        fault().assertDoesNotExist()
        accept().performClick()
        assertThat(presses).isEqualTo(1)
    }

    @Test
    fun nothingWaitingHasNoAccept() {
        state = version(null, "One")
        show()
        words("One 80").assertExists()
        accept().assertDoesNotExist()
    }

    // A text that has not come, or whose read failed, asks nothing.
    @Test
    fun noTextHasNoAccept() {
        state = LegalUiState.Loading
        show()
        accept().assertDoesNotExist()
        state = LegalUiState.Failed(ReadFault.NO_SERVER)
        compose.waitForIdle()
        accept().assertDoesNotExist()
    }

    @Test
    fun aFailedPressSaysWhyRightAboveAcceptWhichStays() {
        show()
        val lines = mapOf(
            ConsentFault.NO_ANSWER to "That didn't send. Try again.",
            ConsentFault.NOT_THROUGH to "That didn't go through. Try again.",
            ConsentFault.RATE_LIMITED to "Limit reached for now. Try again in a little while.",
        )
        for ((cause, line) in lines) {
            consent = ConsentUiState(fault = cause)
            compose.waitForIdle()
            fault().assertTextEquals(line)
            accept().performScrollTo()
            assertThat(fault().getUnclippedBoundsInRoot().bottom).isAtMost(accept().getUnclippedBoundsInRoot().top)
            assertThat(fault().getUnclippedBoundsInRoot().top)
                .isAtLeast(words("Two 80").getUnclippedBoundsInRoot().bottom)
            accept().performClick()
        }
        assertThat(presses).isEqualTo(3)
    }

    // copy-voice "In-flight labels": the word after 200ms, inert, never dimmed.
    @Test
    fun aLateAnswerReadsAcceptingAndTheButtonTakesNoSecondPress() {
        show()
        accept().performScrollTo()
        compose.mainClock.autoAdvance = false
        stands(ConsentUiState(sending = true))
        compose.mainClock.advanceTimeBy(100)
        accept().assertTextEquals("Accept")
        compose.mainClock.advanceTimeBy(150)
        accept().assertTextEquals("Accepting…").assertIsEnabled().performClick()
        assertThat(presses).isEqualTo(0)
        stands(ConsentUiState(fault = ConsentFault.NO_ANSWER))
        compose.mainClock.advanceTimeBy(50)
        accept().assertTextEquals("Accept")
    }

    // jakob 2026-12-22: the page jumps to the top when the Terms swap silently.
    @Test
    fun aNewerVersionStandsAtItsTop() {
        show()
        accept().performScrollTo()
        words("Two 1").assertIsNotDisplayed()
        state = version(3, "Three", swaps = 1)
        compose.waitForIdle()
        words("Three 1").assertIsDisplayed()
        accept().assertIsNotDisplayed()
    }

    // A failed press moves nothing: the reader stays at the line and its retry.
    @Test
    fun aFailedPressKeepsThePlace() {
        show()
        accept().performScrollTo()
        consent = ConsentUiState(fault = ConsentFault.NO_ANSWER)
        compose.waitForIdle()
        words("Two 1").assertIsNotDisplayed()
    }
}
