// A standing citation whose target was removed, on the edits and the pair
// sheet: EditCompose.md:55-57, CommentEdit.md:69-71, RefPairEdit.md:17-23, and
// copy-voice "A standing citation whose target was removed".

package com.cogra.feature.content

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.RemovalAgent
import com.cogra.feature.content.edit.label
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode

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

    /** The mark each remover leaves. */
    private val marks = mapOf(
        RemovalAgent.AUTHOR to "Removed by its author",
        RemovalAgent.ACCOUNT to "Removed by its author",
        RemovalAgent.MODERATION to "Removed under the platform's rules",
        RemovalAgent.PLATFORM to "Removed under the platform's rules",
    )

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
     * EditCompose.md:55-57, CommentEdit.md:69-71: the row reads the mark by who
     * removed the target, and its controls name it by that mark (copy-voice "A
     * standing citation whose target was removed"). An account's holder deleting
     * it took the content as its author (copy-voice, *Two removal marks*).
     */
    @Test
    fun theStagedRowReadsTheMarkByWhoRemovedTheTarget() {
        val shown = mutableStateOf(row)
        compose.setContent { StagedReferenceRow(row = shown.value, onEdit = {}, onRemove = {}, testTag = "edit_ref") }

        marks.forEach { (by, mark) ->
            shown.value = row.copy(target = removedTarget().copy(removedBy = by))
            compose.onNodeWithText(mark).assertExists()
            marks.values.filter { it != mark }.forEach { compose.onNodeWithText(it).assertDoesNotExist() }
            compose.onNodeWithContentDescription("Post, $mark — set how it relates").assertExists()
            compose.onNodeWithContentDescription("Remove this citation: Post, $mark").assertExists()
            // The acts sheet and the `Withdrawn:` line call it the same.
            assertThat(shown.value.label()).isEqualTo("Post, $mark")
        }
    }

    /** The mark alone: no row says which proposal, or why. */
    @Test
    fun theStagedRowNeverStatesACause() {
        val moderated = row.copy(target = removedTarget().copy(removedBy = RemovalAgent.MODERATION))
        compose.setContent { StagedReferenceRow(row = moderated, onEdit = {}, onRemove = {}, testTag = "edit_ref") }

        compose.onNodeWithText("proposal", substring = true, ignoreCase = true).assertDoesNotExist()
        compose.onNodeWithText("CoGra", substring = true).assertDoesNotExist()
    }

    /**
     * RefPairEdit.md:17, :19 write one title for a removed target. Which title a
     * passed proposal's removal takes has no line of its own yet, so the sheet
     * keeps the written one.
     */
    @Test
    fun thePairSheetKeepsItsWrittenTitleForATargetAPassedProposalRemoved() {
        val moderated = row.copy(target = removedTarget().copy(removedBy = RemovalAgent.MODERATION))
        compose.setContent {
            ReferencePairSheet(row = moderated, testTagPrefix = "edit", onDone = { _, _ -> }, onDismiss = {})
        }

        compose.onNodeWithText("Post, Removed by its author").assertExists()
    }

    /** EditCompose.md:57: the mark wraps and the row grows, never cut; a standing name keeps its one line. */
    @Test
    fun theStagedRowNeverCutsTheMark() {
        val target = mutableStateOf(removedTarget())
        compose.setContent {
            StagedReferenceRow(row = row.copy(target = target.value), onEdit = {}, onRemove = {}, testTag = "edit_ref")
        }

        marks.forEach { (by, mark) ->
            target.value = removedTarget().copy(removedBy = by)
            assertThat(maxLinesOf(mark)).isEqualTo(Int.MAX_VALUE)
        }
        target.value = removedTarget().copy(removed = false, title = "Salt maps")
        assertThat(maxLinesOf("Salt maps — @ada")).isEqualTo(1)
    }

    /** Drawn narrow, the platform's line stands on a second line, whole, and the row is taller for it. */
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Test
    fun aNarrowStagedRowGrowsForTheMark() {
        val target = mutableStateOf(removedTarget().copy(removed = false, title = "Salt"))
        compose.setContent {
            Box(Modifier.width(280.dp)) {
                StagedReferenceRow(
                    row = row.copy(target = target.value),
                    onEdit = {},
                    onRemove = {},
                    modifier = Modifier.testTag("row"),
                )
            }
        }
        val standing = compose.onNodeWithTag("row").getUnclippedBoundsInRoot().height.value

        target.value = removedTarget().copy(removedBy = RemovalAgent.MODERATION)
        val mark = layoutOf("Removed under the platform's rules")
        assertThat(mark.lineCount).isGreaterThan(1)
        assertThat((0 until mark.lineCount).none(mark::isLineEllipsized)).isTrue()
        assertThat(mark.didOverflowHeight).isFalse()
        assertThat(compose.onNodeWithTag("row").getUnclippedBoundsInRoot().height.value).isGreaterThan(standing)
    }

    private fun maxLinesOf(text: String): Int = layoutOf(text).layoutInput.maxLines

    private fun layoutOf(text: String): TextLayoutResult {
        val layouts = mutableListOf<TextLayoutResult>()
        compose.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode()
            .config[SemanticsActions.GetTextLayoutResult].action?.invoke(layouts)
        return layouts.single()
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
