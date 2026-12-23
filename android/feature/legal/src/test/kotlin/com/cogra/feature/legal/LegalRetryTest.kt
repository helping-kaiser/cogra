// The moment after `Retry` on a legal page whose text did not come (Terms.md:85,
// Privacy.md:87, Imprint.md:55): the fault until the read is 200ms late, then
// `Loading…` in its place until the answer, and never a spinner.

package com.cogra.feature.legal

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasProgressBarRangeInfo
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class LegalRetryTest {

    @get:Rule
    val compose = createComposeRule()

    private val fault = LegalUiState.Failed(ReadFault.NO_SERVER)
    private var state by mutableStateOf<LegalUiState>(fault)

    /** What was written before the time passes is on its way to the screen when it starts. */
    private fun advance(millis: Long) {
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(millis)
        compose.waitForIdle()
    }

    private fun stands(tag: String, there: Boolean) = assertWithMessage(tag)
        .that(compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty())
        .isEqualTo(there)

    private fun retryOn(kind: LegalDocumentKind, page: String) {
        compose.mainClock.autoAdvance = false
        compose.setContent {
            LegalScreen(kind, state, LegalDoor.SETTINGS, onBack = {}, onRetry = { state = fault.copy(reading = true) })
        }
        advance(FRAMES)
        compose.onNodeWithTag("$page.fault.retry").performClick()
        advance(FRAMES)
        advance(100)
        stands("$page.fault", there = true)
        stands("$page.loading", there = false)

        advance(200)
        stands("$page.fault", there = false)
        compose.onNodeWithTag("$page.loading").assertTextEquals("Loading…")
        compose.onNode(hasProgressBarRangeInfo(ProgressBarRangeInfo.Indeterminate)).assertDoesNotExist()

        // No answer again: the fault is back, and the next press starts its own 200ms.
        state = fault
        advance(FRAMES)
        stands("$page.fault", there = true)
        stands("$page.loading", there = false)
        compose.onNodeWithTag("$page.fault.retry").performClick()
        advance(FRAMES)
        advance(100)
        stands("$page.fault", there = true)

        state = LegalUiState.Ready(LegalText("en", "The words."))
        advance(FRAMES)
        stands("$page.text", there = true)
        stands("$page.fault", there = false)
        stands("$page.loading", there = false)
    }

    @Test
    fun theTermsKeepTheirFaultUntilTheReadIsLate() = retryOn(LegalDocumentKind.TERMS, "terms")

    @Test
    fun thePrivacyPolicyKeepsItsFaultUntilTheReadIsLate() = retryOn(LegalDocumentKind.PRIVACY_POLICY, "privacy")

    @Test
    fun theImprintKeepsItsFaultUntilTheReadIsLate() = retryOn(LegalDocumentKind.IMPRINT, "imprint")

    private companion object {
        /** A few frames: enough for a state to reach the screen, well inside 200ms. */
        const val FRAMES = 48L
    }
}
