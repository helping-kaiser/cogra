// THE APPLICATION CARD HOLDS THE APPROVER'S HANDLE WHOLE (design/readme.md §13,
// case 3: card titles and bodies; `TaskCard`, `_shared.jsx`).

package com.cogra.feature.home

import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.core.designsystem.NameUnits
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class ApplicationCardNamesTest {

    @get:Rule
    val compose = createComposeRule()

    private fun units(tag: String): List<String> =
        compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().config.getOrNull(NameUnits).orEmpty()

    private fun show(closed: Boolean) {
        compose.setContent {
            ApplicationCard(
                card = ApplicationCardState(closed = closed, approver = APPROVER, askLink = "5d9e7a41"),
                surface = ApplicationSurface.FEED,
                askUrl = "https://cogra.me/ask/5d9e7a41",
                onCopy = {},
                onPutAway = {},
            )
        }
        compose.waitForIdle()
    }

    @Test
    fun theWaitingCardsTitleHoldsTheHandle() {
        show(closed = false)
        assertThat(units("feed.application.title").single()).startsWith("@$APPROVER")
    }

    @Test
    fun theClosedCardsTitleAndBodyHoldTheHandle() {
        show(closed = true)
        assertThat(units("feed.application.title").single()).startsWith("@$APPROVER")
        assertThat(units("feed.application.body").first()).startsWith("@$APPROVER")
    }

    private companion object {
        val APPROVER = "w".repeat(30)
    }
}
