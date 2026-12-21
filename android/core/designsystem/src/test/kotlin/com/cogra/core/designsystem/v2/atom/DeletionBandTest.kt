package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.laidOutStyle
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The deletion band's two sentences, its spelled-out count and its one act (FeedDeleting.md). */
@RunWith(RobolectricTestRunner::class)
class DeletionBandTest {

    @get:Rule
    val compose = createComposeRule()

    /** The theme's failure voice, read in composition — never transcribed. */
    private var errorInk = Color.Unspecified

    private fun band(
        count: Int,
        inHours: Boolean,
        content: Boolean,
        cancelFailed: Boolean = false,
        onCancel: () -> Unit = {},
    ) {
        compose.setContent {
            Cogra2PreviewTheme {
                errorInk = MaterialTheme.colorScheme.error
                Column(Modifier.width(390.dp)) {
                    DeletionBand(
                        count = forwardCount(count, inHours),
                        content = content,
                        onCancel = onCancel,
                        cancelFailed = cancelFailed,
                        node = DataNode("feed") / "deletionBand",
                    )
                }
            }
        }
    }

    @Test
    fun theLineCountsTheDaysLeftSpelledOut() {
        band(6, inHours = false, content = false)
        compose.onNodeWithTag("feed.deletionBand.line").assertTextEquals("Your account is deleted in 6 days.")
    }

    @Test
    fun theSweepSwitchesTheSentenceNotTheBand() {
        band(1, inHours = false, content = true)
        compose.onNodeWithTag("feed.deletionBand.line")
            .assertTextEquals("Your account and everything you posted are deleted in 1 day.")
    }

    @Test
    fun theLastDayCountsHours() {
        band(5, inHours = true, content = false)
        compose.onNodeWithTag("feed.deletionBand.line").assertTextEquals("Your account is deleted in 5 hours.")
    }

    @Test
    fun cancelIsTheBandsOneAct() {
        var canceled = false
        band(6, inHours = false, content = false) { canceled = true }
        compose.onNodeWithTag("feed.deletionBand.cancel").assertTextEquals("Cancel").performClick()
        assertThat(canceled).isTrue()
    }

    // FeedDeleting.md:21, :25 (layout B, jakob 2026-12-16 point 17): offline, the sentence
    // keeps its own line; under it feed.deletionBand.fault in the failure voice with
    // .fault.retry asking the Cancel again; Cancel is gone.
    @Test
    fun aCancelWithNoAnswerStandsTheLineLastWithRetryInCancelsPlace() {
        var canceled = 0
        band(6, inHours = false, content = false, cancelFailed = true) { canceled++ }
        compose.onNodeWithTag("feed.deletionBand.cancel").assertDoesNotExist()
        val line = compose.onNode(
            hasText("That didn't go through.") and hasAnyAncestor(hasTestTag("feed.deletionBand.fault")),
            useUnmergedTree = true,
        )
        assertThat(line.laidOutStyle().color).isEqualTo(errorInk)
        val top = { tag: String ->
            compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().positionInRoot.y
        }
        assertThat(top("feed.deletionBand.line")).isLessThan(top("feed.deletionBand.fault"))
        compose.onNodeWithTag("feed.deletionBand.fault.retry", useUnmergedTree = true)
            .assertTextEquals("Retry")
            .performClick()
        assertThat(canceled).isEqualTo(1)
    }
}
