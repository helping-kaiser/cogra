// THE DOOR TO `Didn't sign` (Feed.md:3-:11; ApplicantFeed.md:3, :7) and the
// page's shell it opens (DidntSign.md:49, :51), line by line. The words and
// the paths are read from the board and the registry, never retyped.

package com.cogra.feature.content.didntsign

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.cogra.feature.content.FeedScreen
import com.cogra.feature.content.FeedUiState
import com.google.common.truth.Truth.assertThat
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@RunWith(RobolectricTestRunner::class)
class DidntSignDoorTest {

    @get:Rule
    val compose = createComposeRule()

    private val feedLaw = File("../../../design/designs/canonical/behavior/Feed.md").readText()
    private val pageLaw = File("../../../design/designs/canonical/behavior/DidntSign.md").readText()
    private val registry = Json.parseToJsonElement(File("../../../design/designs/canonical/nodes.json").readText())

    /** Feed.md:3: "titled 1 thing didn't sign. or {n} things didn't sign., GIVEN …". */
    private val titles: Pair<String, String> =
        Regex("""titled (1 thing didn't sign\.) or (\{n} things didn't sign\.),""")
            .find(feedLaw)!!.destructured.let { (one, many) -> one to many }

    private fun nodesOf(board: String): Set<String> =
        registry.jsonObject["screens"]!!.jsonObject[board]!!.jsonObject["nodes"]!!.jsonObject.keys

    @Test
    fun theDoorWearsTheRegisteredPathsOnFeedAndApplicantFeed() {
        val paths = setOf("feed.didntSign", "feed.didntSign.title", "feed.didntSign.review")
        assertThat(nodesOf("Feed")).containsAtLeastElementsIn(paths)
        assertThat(nodesOf("ApplicantFeed")).containsAtLeastElementsIn(paths)

        compose.setContent { DidntSignCard(count = 1, onReview = {}) }
        paths.forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertExists() }
    }

    @Test
    fun oneRowReadsTheBoardsSingularTitle() {
        compose.setContent { DidntSignCard(count = 1, onReview = {}) }
        compose.onNodeWithTag("feed.didntSign.title", useUnmergedTree = true).assertTextEquals(titles.first)
    }

    @Test
    fun severalRowsReadTheBoardsCountedTitle() {
        compose.setContent { DidntSignCard(count = 3, onReview = {}) }
        compose.onNodeWithTag("feed.didntSign.title", useUnmergedTree = true)
            .assertTextEquals(titles.second.replace("{n}", "3"))
    }

    @Test
    fun noRowDrawsNoCard() {
        compose.setContent { DidntSignCard(count = 0, onReview = {}) }
        compose.onAllNodesWithTag("feed.didntSign", useUnmergedTree = true).assertCountEquals(0)
    }

    @Test
    fun reviewOpensDidntSign() {
        // Feed.md:9: "WHEN tap feed.didntSign.review -> DidntSign opens".
        assertThat(feedLaw).contains("WHEN tap feed.didntSign.review -> DidntSign opens")
        var opened = 0
        compose.setContent { DidntSignCard(count = 2, onReview = { opened++ }) }
        compose.onNodeWithTag("feed.didntSign.review", useUnmergedTree = true).assertTextEquals("Review")
        compose.onNodeWithTag("feed.didntSign.review", useUnmergedTree = true).performClick()
        assertThat(opened).isEqualTo(1)
    }

    @Test
    fun noControlDismissesTheCard() {
        // Feed.md:3: "and no control dismisses it": Review is the card's one control.
        compose.setContent { DidntSignCard(count = 1, onReview = {}) }
        compose.onAllNodes(hasClickAction() and hasAnyAncestor(hasTestTag("feed.didntSign")), useUnmergedTree = true)
            .assertCountEquals(1)
    }

    @Test
    fun theCardIsTheLastHeadCardDirectlyAboveTheFeedsOwnLines() {
        // Feed.md:5, :13: after the security notice, the applicant's cards and
        // the vouch card (and the did-not-land card, ComposeExpired.md:17),
        // directly above the feed's own lines.
        compose.setContent {
            FeedScreen(
                state = FeedUiState(loading = false),
                onRefresh = {},
                onLoadMore = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                banners = { Box(Modifier.fillMaxWidth().height(40.dp).testTag("banners")) },
                vouchCard = { Box(Modifier.fillMaxWidth().height(40.dp).testTag("vouch")) },
                expiredLabel = "Salt maps",
                didntSignCard = { DidntSignCard(count = 1, onReview = {}) },
            )
        }
        fun top(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot().top
        fun bottom(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot().bottom
        assertThat(top("vouch")).isAtLeast(bottom("banners"))
        assertThat(top("feed_expired")).isAtLeast(bottom("vouch"))
        assertThat(top("feed.didntSign")).isAtLeast(bottom("feed_expired"))
        assertThat(top("feed.empty")).isAtLeast(bottom("feed.didntSign"))
    }

    @Test
    fun thePageShellReadsTheBoardsEmptyStateUnderItsHeader() {
        // DidntSign.md:49: "didntSign.empty reads Nothing here yet. AND the header's back arrow is the way out".
        val empty = Regex("""didntSign\.empty reads (Nothing here yet\.) AND""").find(pageLaw)!!.groupValues[1]
        assertThat(nodesOf("DidntSign")).containsAtLeast("didntSign.header", "didntSign.header.back", "didntSign.empty")
        compose.setContent { DidntSignScreen(onBack = {}) }
        compose.onNodeWithTag("didntSign.header.title", useUnmergedTree = true).assertTextEquals("Didn't sign")
        compose.onNodeWithTag("didntSign.empty.title", useUnmergedTree = true).assertTextEquals(empty)
        compose.onNodeWithTag("didntSign.empty:empty", useUnmergedTree = true).assertExists()
    }

    @Test
    fun theHeaderBackClosesThePage() {
        // DidntSign.md:51: "WHEN press the header back -> the page closes to where it was opened from".
        var closed = 0
        compose.setContent { DidntSignScreen(onBack = { closed++ }) }
        compose.onNodeWithTag("didntSign.header.back", useUnmergedTree = true).performClick()
        assertThat(closed).isEqualTo(1)
    }
}
