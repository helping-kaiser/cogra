// EVERY POST AND COMMENT CARD KEEPS ONE ROW-LINE SLOT (round 83: F3, point 2,
// H1, H5): the kept pick's marker and the row line stand inside the card under
// its action row, and a comfort's line of another act stands under the marker
// (PadPending.md:5, RowSigning.md:25, :37, History.md:149, Saved.md:137).

package com.cogra.feature.content

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.KeptFace
import com.cogra.core.designsystem.StanceControl
import com.cogra.core.designsystem.StanceControlState
import com.cogra.core.designsystem.StancePoint
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class CardRowLineSlotTest {

    @get:Rule
    val compose = createComposeRule()

    /** The shell's stance, stood in: a control whose kept pick waits on the key. */
    private val waiting: @Composable (String, String, DataNode?) -> Unit = { _, prefix, node ->
        StanceControl(
            state = StanceControlState(kept = KeptFace(StancePoint(0.2, 0.1), review = false)),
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
            testTagPrefix = prefix,
            node = node,
        )
    }

    private fun below(upper: String, lower: String) {
        val row = compose.onNodeWithTag(upper, useUnmergedTree = true).getUnclippedBoundsInRoot()
        val line = compose.onNodeWithTag(lower, useUnmergedTree = true).getUnclippedBoundsInRoot()
        assertThat(line.top.value).isAtLeast(row.bottom.value)
    }

    // PadPending.md:5 — the post card's marker in the slot under feed.card.actionRow.
    @Test
    fun aPostCardsMarkerStandsUnderItsActionRow() {
        compose.setContent {
            PostCard(
                post = testPost("p1"),
                onClick = {},
                onOpenComments = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                onShare = {},
                viewerId = null,
                onEdit = {},
                onCite = {},
                onReport = {},
                revealed = false,
                onReveal = {},
                stanceControl = waiting,
            )
        }
        compose.onNodeWithTag("feed.card.actionRow.stance.pending", useUnmergedTree = true)
            .assertTextEquals("Waiting for your key")
        below("feed.card.actionRow", "feed.card.actionRow.stance.pending")
    }

    // History.md:149, Saved.md:137 (point 5 (a)) — a comment card's marker in its slot.
    @Test
    fun aCommentCardsMarkerStandsUnderItsActionRow() {
        val card = DataNode("history.commentCard")
        compose.setContent {
            CommentFeedCard(
                comment = testComment("c1"),
                target = null,
                node = card,
                testTagPrefix = "history_comment_c1",
                revealed = false,
                onReveal = {},
                onOpenTarget = {},
                onOpenPlace = {},
                onReply = {},
                onShare = {},
                onOpenActor = {},
                onOpenTopic = {},
                onOpenPost = {},
                onCite = {},
                onLicense = {},
                onCitedBy = {},
                onOpinions = {},
                stanceControl = waiting,
            )
        }
        compose.onNodeWithTag("history.commentCard.actionRow.stance.pending", useUnmergedTree = true)
            .assertTextEquals("Waiting for your key")
        below("history.commentCard.actionRow", "history.commentCard.actionRow.stance.pending")
    }
}
