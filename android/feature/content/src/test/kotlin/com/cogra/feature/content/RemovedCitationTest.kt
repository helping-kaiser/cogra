// A standing citation whose target was removed, on the edits and the pair
// sheet: EditCompose.md:55-57, CommentEdit.md:69-71, RefPairEdit.md:17-23, and
// copy-voice "A standing citation whose target was removed".

package com.cogra.feature.content

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.text.TextLayoutResult
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.RemovalAgent
import com.cogra.feature.content.edit.label
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class RemovedCitationTest {

    @get:Rule
    val compose = createComposeRule()

    private fun removedTarget(kind: ReferenceContentKind = ReferenceContentKind.POST) = ReferenceTargetView.Content(
        kind = kind,
        id = "p2",
        title = null,
        snippet = null,
        authorHandle = "ada",
        authorDisplayName = "Ada",
        removed = true,
    )

    private val row = ReferenceRow(targetId = "l1-p2", target = removedTarget(), relevance = 0.4, support = 0.2)

    @Test
    fun theStagedRowKeepsItsPlaceAndNamesItselfByTheMark() {
        var edits = 0
        var removes = 0
        compose.setContent {
            StagedReferenceRow(row = row, onEdit = { edits += 1 }, onRemove = { removes += 1 }, testTag = "edit_ref")
        }

        compose.onNodeWithText("Removed by its author").assertExists()
        // Never the handle beside the mark: the name went, and the handle was half of it.
        compose.onNodeWithText("@ada", substring = true).assertDoesNotExist()
        compose.onNodeWithContentDescription("Post, Removed by its author — set how it relates").performClick()
        compose.onNodeWithContentDescription("Remove this citation: Post, Removed by its author").performClick()
        assertThat(edits).isEqualTo(1)
        assertThat(removes).isEqualTo(1)
    }

    /**
     * Seam 546: the staged row cuts the platform's line at its width, so it is
     * not written there; the row keeps what it reads for every agent until
     * jakob answers (design backlog 352).
     */
    @Test
    fun theStagedRowKeepsItsLineForATargetAPassedProposalRemoved() {
        val moderated = row.copy(target = removedTarget().copy(removedBy = RemovalAgent.MODERATION))
        compose.setContent { StagedReferenceRow(row = moderated, onEdit = {}, onRemove = {}, testTag = "edit_ref") }

        compose.onNodeWithText("Removed by its author").assertExists()
        compose.onNodeWithText("platform's rules", substring = true).assertDoesNotExist()
        compose.onNodeWithContentDescription("Remove this citation: Post, Removed by its author").assertExists()
        assertThat(moderated.label()).isEqualTo("Post, Removed by its author")
    }

    /** EditCompose.md:57, CommentEdit.md:71: a target that went with an account CoGra deleted. */
    @Test
    fun theStagedRowReadsThePlatformsLineForATargetCograRemoved() {
        val cogras = row.copy(target = removedTarget().copy(removedBy = RemovalAgent.PLATFORM))
        compose.setContent { StagedReferenceRow(row = cogras, onEdit = {}, onRemove = {}, testTag = "edit_ref") }

        val spoken = "Post, Removed under the platform's rules"
        compose.onNodeWithText("Removed under the platform's rules").assertExists()
        compose.onNodeWithText("by its author", substring = true).assertDoesNotExist()
        compose.onNodeWithContentDescription("$spoken — set how it relates").assertExists()
        compose.onNodeWithContentDescription("Remove this citation: $spoken").assertExists()
        assertThat(cogras.label()).isEqualTo(spoken)
    }

    /** EditCompose.md:57: the mark wraps and the row grows, never cut; a standing name keeps its one line. */
    @Test
    fun theStagedRowNeverCutsTheMark() {
        val target = mutableStateOf(removedTarget().copy(removedBy = RemovalAgent.PLATFORM))
        compose.setContent {
            StagedReferenceRow(row = row.copy(target = target.value), onEdit = {}, onRemove = {}, testTag = "edit_ref")
        }

        assertThat(maxLinesOf("Removed under the platform's rules")).isEqualTo(Int.MAX_VALUE)
        target.value = removedTarget().copy(removed = false, title = "Salt maps")
        assertThat(maxLinesOf("Salt maps — @ada")).isEqualTo(1)
    }

    private fun maxLinesOf(text: String): Int {
        val layouts = mutableListOf<TextLayoutResult>()
        compose.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode()
            .config[SemanticsActions.GetTextLayoutResult].action?.invoke(layouts)
        return layouts.single().layoutInput.maxLines
    }

    @Test
    fun aLiveStagedRowKeepsItsOwnNames() {
        val live = row.copy(target = removedTarget().copy(removed = false, title = "Salt maps"))
        compose.setContent { StagedReferenceRow(row = live, onEdit = {}, onRemove = {}, testTag = "edit_ref") }

        compose.onNodeWithText("Salt maps — @ada").assertExists()
        compose.onNodeWithContentDescription("Remove Salt maps — @ada").assertExists()
    }

    @Test
    fun thePairSheetIsTitledByTheKindAndTheMark() {
        compose.setContent {
            ReferencePairSheet(row = row, testTagPrefix = "edit", onDone = { _, _ -> }, onDismiss = {})
        }

        compose.onNodeWithText("Post, Removed by its author").assertExists()
        compose.onNodeWithText("@ada", substring = true).assertDoesNotExist()
        compose.onNodeWithTag("edit_reference_pair_done").assertExists()
    }

    @Test
    fun theActsAndWithdrawnLinesNameItByTheMark() {
        assertThat(row.label()).isEqualTo("Post, Removed by its author")
        val comment = row.copy(target = removedTarget(ReferenceContentKind.COMMENT))
        assertThat(comment.label()).isEqualTo("Comment, Removed by its author")
    }

    @Test
    fun aRemovedTargetOpensNothing() {
        assertThat(referenceRoute(removedTarget())).isNull()
        assertThat(referenceRoute(removedTarget().copy(removed = false))).isEqualTo(ReferenceDestination.Post("p2"))
    }
}
