// THE CARD'S ONE ROW-LINE SLOT (round 83: F3, point 2, H1, H5): a stance
// control inside a card's action row hands its marker and its row line to the
// slot under the row; the row keeps one height in every state and the face
// stays level with the other actions (RowSigning.md:25, :37; RowWriteRule.md:7;
// PadPending.md:5; PadPendingReview.md:5). Nodes and bounds, never text widths.

package com.cogra.core.designsystem

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

private const val TAG = "card"
private const val ROW = "row"
private const val NEIGHBOUR = "neighbour"
private const val HOST_LINE = "host_line"
private val STANCE = DataNode("feed.card.actionRow.stance")

@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class RowLineSlotTest {

    @get:Rule
    val compose = createComposeRule()

    private var state by mutableStateOf(StanceControlState())
    private var hostLine by mutableStateOf(false)

    /** A card's row as the hosts build it: the control and a neighbour in a row, the slot under it. */
    private fun card(slotted: Boolean = true) {
        compose.setContent {
            val slot = rememberRowLineSlot()
            Column {
                if (slotted) ProvideRowLineSlot(slot) { ActionRow() } else ActionRow()
                if (slotted) {
                    RowLineSlotLines(
                        slot,
                        hostLine = if (hostLine) ({ Text("Retry", Modifier.testTag(HOST_LINE)) }) else null,
                    )
                }
            }
        }
    }

    @Composable
    private fun ActionRow() {
        Row(Modifier.testTag(ROW), verticalAlignment = Alignment.CenterVertically) {
            StanceControl(
                state = state,
                onHoldDefault = {},
                onOpenPad = {},
                onPick = {},
                onCommit = {},
                onDismissPad = {},
                onOpenAlternates = {},
                onOpenSeverance = {},
                onConfirmSeverance = {},
                onDismissSeverance = {},
                onConfirmationShown = {},
                testTagPrefix = TAG,
                node = STANCE,
            )
            Text("8", Modifier.size(48.dp).testTag(NEIGHBOUR))
        }
    }

    private fun height(tag: String) = compose.onNodeWithTag(tag).getUnclippedBoundsInRoot().let { it.bottom - it.top }

    private fun top(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot().top

    private fun bottom(tag: String) =
        compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot().bottom

    // PadPending.md:5 — the marker stands in the slot under the row, the row keeping its height.
    @Test
    fun theKeptPicksMarkerStandsUnderTheRowWhichKeepsItsHeight() {
        card()
        val resting = height(ROW)
        state = StanceControlState(kept = KeptFace(StancePoint(0.1, 0.1), review = false))
        compose.waitForIdle()
        compose.onNodeWithTag("feed.card.actionRow.stance.pending", useUnmergedTree = true)
            .assertTextEquals("Waiting for your key")
        assertThat(height(ROW)).isEqualTo(resting)
        assertThat(top("feed.card.actionRow.stance.pending").value).isAtLeast(bottom(ROW).value + 4f - 0.5f)
    }

    // PadPendingReview.md:5 — the review's marker, the same slot.
    @Test
    fun theReviewsMarkerStandsInTheSameSlot() {
        state = StanceControlState(kept = KeptFace(StancePoint(0.1, 0.1), review = true))
        card()
        compose.onNodeWithTag("feed.card.actionRow.stance.pending", useUnmergedTree = true)
            .assertTextEquals("Waiting for your review")
        assertThat(top("feed.card.actionRow.stance.pending").value).isAtLeast(bottom(ROW).value)
    }

    // RowSigning.md:25 — a hold's failure line stands in the slot; the row keeps its one height.
    @Test
    fun aHoldsFailureLineStandsUnderTheRowWhichKeepsItsHeight() {
        card()
        val resting = height(ROW)
        state = StanceControlState(failed = true)
        compose.waitForIdle()
        assertThat(height(ROW)).isEqualTo(resting)
        assertThat(top("${TAG}_stance_row").value).isAtLeast(bottom(ROW).value)
    }

    // RowWriteRule.md:7 — the write rule's quiet line, in the slot.
    @Test
    fun theWriteRulesLineStandsInTheSlot() {
        state = StanceControlState(writeRule = true)
        card()
        compose.onNodeWithTag("${TAG}_stance_row", useUnmergedTree = true)
            .assertTextEquals("Signing limit reached for now.")
        assertThat(top("${TAG}_stance_row").value).isAtLeast(bottom(ROW).value)
    }

    // The face stays level with the other actions: its centre and the neighbour's agree.
    @Test
    fun theFaceStaysLevelWithTheOtherActions() {
        state = StanceControlState(failed = true, kept = KeptFace(StancePoint(0.1, 0.1), review = false))
        card()
        val face = compose.onNodeWithTag("feed.card.actionRow.stance.anchor").getUnclippedBoundsInRoot()
        val neighbour = compose.onNodeWithTag(NEIGHBOUR).getUnclippedBoundsInRoot()
        val faceMiddle = ((face.top + face.bottom) / 2).value
        assertThat(faceMiddle).isWithin(0.5f).of(((neighbour.top + neighbour.bottom) / 2).value)
    }

    // RowSigning.md:37 — a kept pick's marker and another act's line both stand, the marker first.
    @Test
    fun aMarkerAndAnotherActsLineBothStandTheMarkerFirst() {
        state = StanceControlState(kept = KeptFace(StancePoint(0.1, 0.1), review = false))
        hostLine = true
        card()
        assertThat(top(HOST_LINE).value).isAtLeast(bottom("feed.card.actionRow.stance.pending").value)
    }

    // RowSigning.md (`failure` = `two-acts`), NetworkError.md (jakob 2026-12-08): the hold's
    // line and the card's own act's line both stand, the hold's first; neither replaces the other.
    @Test
    fun aHoldsLineAndTheCardsOwnLineBothStandTheHoldsFirst() {
        state = StanceControlState(failed = true)
        hostLine = true
        card()
        compose.onNodeWithTag("${TAG}_stance_row", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag(HOST_LINE, useUnmergedTree = true).assertExists()
        assertThat(top(HOST_LINE).value).isAtLeast(bottom("${TAG}_stance_row").value)
        assertThat(top("${TAG}_stance_row").value).isAtLeast(bottom(ROW).value)
    }

    // RowSigning.md: one line going (its own Retry answered) leaves the other standing.
    @Test
    fun eitherLineGoesAloneTheOtherStays() {
        state = StanceControlState(failed = true)
        hostLine = true
        card()
        hostLine = false
        compose.waitForIdle()
        compose.onNodeWithTag("${TAG}_stance_row", useUnmergedTree = true).assertExists()
        assertThat(compose.onAllNodesWithTag(HOST_LINE).fetchSemanticsNodes()).isEmpty()
        hostLine = true
        state = StanceControlState()
        compose.waitForIdle()
        compose.onNodeWithTag(HOST_LINE, useUnmergedTree = true).assertExists()
        assertThat(compose.onAllNodesWithTag("${TAG}_stance_row").fetchSemanticsNodes()).isEmpty()
    }

    // Nothing to say takes no room: the slot draws nothing at rest.
    @Test
    fun anEmptySlotDrawsNothing() {
        card()
        compose.onAllNodesWithTag("feed.card.actionRow.stance.pending").fetchSemanticsNodes().let {
            assertThat(it).isEmpty()
        }
        compose.onAllNodesWithTag("${TAG}_stance_row").fetchSemanticsNodes().let { assertThat(it).isEmpty() }
    }

    // A host with no slot (a page's own row) keeps the lines under the face, as before.
    @Test
    fun aControlWithNoSlotKeepsItsLinesUnderTheFace() {
        state = StanceControlState(failed = true)
        card(slotted = false)
        val anchor = compose.onNodeWithTag("feed.card.actionRow.stance").getUnclippedBoundsInRoot()
        assertThat(top("${TAG}_stance_row").value).isAtMost(anchor.bottom.value)
    }
}
