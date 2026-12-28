package com.cogra.feature.content

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.atom.PARTICIPLE_DELAY_MS
import com.cogra.domain.Outcome
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.testing.testContentTarget
import com.cogra.domain.testing.testReferenceClaim
import com.cogra.domain.testing.testTopicClaim
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException

/**
 * THE SHEET STANDS AT ITS FINAL HEIGHT FROM THE MOMENT IT RISES (jakob's
 * ruling 6, seam 513): the card's count is the rows' number, so while their
 * read is out the References caption stands over one block the count's rows
 * tall, the wait inside it — and the sheet never grows when the rows arrive.
 * The web's twin is `web/src/lib/ui2/refs-sheet.test.tsx`.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class RefsSheetFinalHeightTest {

    @get:Rule
    val compose = createComposeRule()

    private val reads = ScriptedReferenceReads()

    private fun claims(n: Int) = (1..n).map { testReferenceClaim(testContentTarget("p$it")) }

    private fun sheet(count: Int, registered: DataNode? = null) {
        compose.setContent {
            CompositionLocalProvider(LocalReferenceReads provides reads.reads) {
                RefsSheet(
                    topics = listOf(testTopicClaim("saltmaps")),
                    node = CitingNode(ReferenceContentKind.POST, "post-1"),
                    referenceCount = count,
                    held = null,
                    onDismiss = {},
                    onOpenTopic = {},
                    onOpenActor = {},
                    onOpenPost = {},
                    testTagPrefix = "p",
                    registered = registered,
                )
            }
        }
    }

    @Test
    fun whileTheRowsAreOutTheirPlaceStandsAtTheCountsHeight() {
        reads.gate = CompletableDeferred()
        sheet(count = 3)
        compose.onNodeWithTag("p_refs_references_caption").assertExists()
        compose.onNodeWithTag("p_refs_rows_place").assertHeightIsEqualTo(48.dp * 3)
    }

    @Test
    fun theWaitReadsLoadingInsideThePlace() {
        reads.gate = CompletableDeferred()
        sheet(count = 2)
        compose.mainClock.advanceTimeBy(PARTICIPLE_DELAY_MS * 2)
        compose.onNodeWithTag("p_refs_loading", useUnmergedTree = true).assertTextEquals("Loading…")
        compose.onNodeWithTag("p_refs_rows_place").assertHeightIsEqualTo(48.dp * 2)
    }

    // nodes.json RefsSheet: `postDetail.refsSheet.loading`, the load chip's value.
    @Test
    fun theRegisteredSheetsWaitWearsItsRegisteredPath() {
        reads.gate = CompletableDeferred()
        sheet(count = 2, registered = DataNode("postDetail.refsSheet"))
        compose.mainClock.advanceTimeBy(PARTICIPLE_DELAY_MS * 2)
        compose.onNodeWithTag("postDetail.refsSheet.loading", useUnmergedTree = true).assertTextEquals("Loading…")
        compose.onNodeWithTag("p_refs_loading", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun theSheetDoesNotGrowWhenTheRowsArrive() {
        val gate = CompletableDeferred<Unit>()
        reads.gate = gate
        reads.answer = Outcome.Success(claims(3))
        sheet(count = 3)
        compose.mainClock.advanceTimeBy(PARTICIPLE_DELAY_MS * 2)
        compose.onNodeWithTag("p_refs_loading", useUnmergedTree = true).assertExists()
        val waiting = compose.onNodeWithTag("p_refs_sheet").getUnclippedBoundsInRoot().height

        gate.complete(Unit)
        compose.onNodeWithTag("p_refs_reference_l1-p3").assertExists()
        compose.onNodeWithTag("p_refs_rows_place").assertDoesNotExist()
        compose.onNodeWithTag("p_refs_loading", useUnmergedTree = true).assertDoesNotExist()
        val read = compose.onNodeWithTag("p_refs_sheet").getUnclippedBoundsInRoot().height

        assertThat(read).isEqualTo(waiting)
    }

    @Test
    fun theFaultStandsInsideThePlace() {
        reads.answer = Outcome.Failed(IOException("offline"))
        sheet(count = 4)
        compose.onNodeWithTag("p_refs_error", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("p_refs_rows_place").assertHeightIsAtLeast(48.dp * 4)
        reads.answer = Outcome.Success(claims(4))
        compose.onNodeWithTag("p_refs_retry", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("p_refs_reference_l1-p4").assertExists()
        compose.onNodeWithTag("p_refs_rows_place").assertDoesNotExist()
    }

    // RefsSheet.md:41 — the fault takes the rows' place and the sheet keeps the height it rose at.
    @Test
    fun theSheetKeepsItsHeightWhenTheRowsDoNotArrive() {
        val gate = CompletableDeferred<Unit>()
        reads.gate = gate
        reads.answer = Outcome.Failed(IOException("offline"))
        sheet(count = 2)
        compose.onNodeWithTag("p_refs_rows_place").assertHeightIsEqualTo(48.dp * 2)
        val waiting = compose.onNodeWithTag("p_refs_sheet").getUnclippedBoundsInRoot().height
        gate.complete(Unit)
        compose.onNodeWithTag("p_refs_error", useUnmergedTree = true).assertExists()
        val faulted = compose.onNodeWithTag("p_refs_sheet").getUnclippedBoundsInRoot().height
        assertThat(faulted).isEqualTo(waiting)
    }

    // RefsSheet.md:41, `RefsSheetRows` — 12 into the rows' place, the house line's noun form over an outlined Retry.
    @Test
    fun thePostsFaultNamesTheReferencesOverItsRetry() {
        reads.answer = Outcome.Failed(IOException("offline"))
        sheet(count = 4, registered = DataNode("postDetail.refsSheet"))
        compose.onNodeWithTag("p_refs_error")
            .assertTextEquals("Can't reach the server — references can't load right now.")
        compose.onNodeWithTag("postDetail.refsSheet.fault").assertExists()
        compose.onNodeWithTag("postDetail.refsSheet.fault.retry").assertTextEquals("Retry")
        val place = compose.onNodeWithTag("p_refs_rows_place").getUnclippedBoundsInRoot()
        val line = compose.onNodeWithTag("p_refs_error").getUnclippedBoundsInRoot()
        val retry = compose.onNodeWithTag("postDetail.refsSheet.fault.retry").getUnclippedBoundsInRoot()
        assertThat((line.top - place.top).value).isWithin(0.5f).of(12f)
        assertThat((line.left - place.left).value).isWithin(0.5f).of(24f)
        assertThat((retry.top - line.bottom).value).isWithin(0.5f).of(12f)
        assertThat((retry.left - line.left).value).isWithin(0.5f).of(0f)
    }

    @Test
    fun aCountOfZeroHoldsNoPlace() {
        sheet(count = 0)
        compose.onNodeWithTag("p_refs_topic_saltmaps").assertExists()
        compose.onNodeWithTag("p_refs_rows_place").assertDoesNotExist()
        compose.onNodeWithTag("p_refs_references_caption").assertDoesNotExist()
        assertThat(reads.asked).isEmpty()
    }

    @Test
    fun aRowPaintsNoKindLineAndSpeaksTheKind() {
        reads.answer = Outcome.Success(claims(1))
        sheet(count = 1)
        compose.onNodeWithTag("p_refs_reference_l1-p1")
            .assert(heardAsKind("Post"))
        compose.onNodeWithText("Post", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithText("Tag", useUnmergedTree = true).assertDoesNotExist()
    }

    /** nodes.json `postDetail.refsSheet.*`: the detail's sheet wears the board's paths, its rows keyed as drawn. */
    @Test
    fun theDetailsSheetWearsTheRegisteredPaths() {
        reads.answer = Outcome.Success(claims(2))
        sheet(count = 2, registered = DataNode("postDetail.refsSheet"))
        listOf(
            "postDetail.refsSheet",
            "postDetail.refsSheet.title",
            "postDetail.refsSheet.dragHandle",
            "postDetail.refsSheet.tag:saltmaps",
            "postDetail.refsSheet.reference:1",
            "postDetail.refsSheet.reference:2",
        ).forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertExists() }
        listOf("tag", "reference").forEach { row ->
            listOf("mark", "name", "value").forEach { part ->
                assertThat(
                    compose.onAllNodesWithTag("postDetail.refsSheet.$row.$part", useUnmergedTree = true)
                        .fetchSemanticsNodes(),
                ).isNotEmpty()
            }
        }
        compose.onNodeWithTag("p_refs_sheet").assertDoesNotExist()
    }

    @Test
    fun anUnregisteredSheetKeepsItsPrefixsTags() {
        reads.answer = Outcome.Success(claims(1))
        sheet(count = 1)
        compose.onNodeWithTag("p_refs_sheet").assertExists()
        compose.onNodeWithTag("p_refs_reference_l1-p1").assertExists()
        compose.onNodeWithTag("postDetail.refsSheet.reference:1", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun theRowsTakeThePlacesHeightOneTouchRowEach() {
        reads.answer = Outcome.Success(claims(2))
        sheet(count = 2)
        compose.onNodeWithTag("p_refs_reference_l1-p1").assertHeightIsEqualTo(48.dp)
        compose.onNodeWithTag("p_refs_reference_l1-p2").assertHeightIsEqualTo(48.dp)
    }
}

/** The row is heard naming [kind] — its own twin, never painted. */
private fun heardAsKind(kind: String) = SemanticsMatcher("heard as a $kind") { node ->
    kind in node.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty()
}
