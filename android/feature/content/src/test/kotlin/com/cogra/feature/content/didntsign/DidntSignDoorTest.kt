// THE DOOR TO `Didn't sign` (Feed.md:3-:11; ApplicantFeed.md:3, :7), line by
// line; the page it opens is `DidntSignScreenTest`'s. The words and the paths
// are read from the board and the registry, never retyped.

package com.cogra.feature.content.didntsign

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.cogra.domain.didntsign.DidntSignKind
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
        compose.onNodeWithTag("feed.didntSign.review").assertTextEquals("Review")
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
    fun reviewStandsAtItsDrawnBoxAndAPressAboveItLands() {
        // _shared.jsx `DidntSignCard`: `Review` is `ComposeExpired`'s small
        // filled action (`Button size="sm"`), 12 under the title, 16 + the
        // ring's 2 over the card's edge.
        var opened = 0
        compose.setContent { DidntSignCard(count = 1, onReview = { opened++ }) }
        fun bounds(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()
        val card = bounds("feed.didntSign")
        val title = bounds("feed.didntSign.title")
        val review = bounds("feed.didntSign.review")
        assertThat((review.bottom - review.top).value).isWithin(0.5f).of(32f)
        assertThat((review.top - title.bottom).value).isWithin(0.5f).of(12f)
        assertThat((card.bottom - review.bottom).value).isWithin(0.5f).of(18f)
        // The 48 target grows invisibly around the drawn 32 (cg-hit).
        compose.onNodeWithTag("feed.didntSign.review", useUnmergedTree = true)
            .performTouchInput { click(Offset(centerX, -3.dp.toPx())) }
        assertThat(opened).isEqualTo(1)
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
        assertThat(top("feed.didntLand:1")).isAtLeast(bottom("vouch"))
        assertThat(top("feed.didntSign")).isAtLeast(bottom("feed.didntLand:1"))
        assertThat(top("feed.empty")).isAtLeast(bottom("feed.didntSign"))
    }

    // -- The did-not-land cards' answers (ComposeExpired.jsx, `TaskCard` in _shared.jsx) --

    /** The `sm` answers stand at their drawn 32, 12 under the body, 16 + the ring's 2 over the card's edge. */
    private fun assertTheAnswersStandAtTheirDrawnBox() {
        fun bounds(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()
        val card = bounds("feed.didntLand:1")
        val body = bounds("feed.didntLand.body")
        val dismiss = bounds("feed.didntLand.dismiss")
        assertThat((dismiss.bottom - dismiss.top).value).isWithin(0.5f).of(32f)
        assertThat((dismiss.top - body.bottom).value).isWithin(0.5f).of(12f)
        assertThat((card.bottom - dismiss.bottom).value).isWithin(0.5f).of(18f)
    }

    @Test
    fun thePostsCardStandsItsAnswersAtTheirDrawnBox() {
        compose.setContent {
            FeedScreen(
                state = FeedUiState(loading = false),
                onRefresh = {},
                onLoadMore = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                expiredLabel = "Salt maps",
            )
        }
        assertTheAnswersStandAtTheirDrawnBox()
    }

    @Test
    fun theProfileChangesCardStandsDismissAtItsDrawnBoxAndAPressAboveItLands() {
        var dismissed = 0
        compose.setContent { ProfileChangeDidntLandCard(onDismiss = { dismissed++ }) }
        assertTheAnswersStandAtTheirDrawnBox()
        // The 48 target grows invisibly around the drawn 32 (cg-hit).
        compose.onNodeWithTag("feed.didntLand.dismiss", useUnmergedTree = true)
            .performTouchInput { click(Offset(centerX, -3.dp.toPx())) }
        assertThat(dismissed).isEqualTo(1)
    }

    @Test
    fun aFamilysCardStandsDismissAtItsDrawnBox() {
        compose.setContent {
            ActDidntLandCard(ActNotLanded("a", DidntSignKind.COMMENT, "The long way home", 1L), onDismiss = {})
        }
        assertTheAnswersStandAtTheirDrawnBox()
    }

    // -- `Your profile change didn't land` (ComposeExpired.md:13, :15) --

    private val expiredLaw = File("../../../design/designs/canonical/behavior/ComposeExpired.md").readText()

    @Test
    fun theProfileChangesCardReadsTheBoardsWordsOnItsRegisteredPathsWithDismissAlone() {
        // ComposeExpired.md:13: "titled for its family, … or Your profile change
        // didn't land (…) AND its body names what the act was about, then reads
        // couldn't finish settling. Nothing was signed."
        assertThat(expiredLaw).contains("or Your profile change didn't land (the vouch's")
        assertThat(expiredLaw).contains("then reads couldn't finish settling. Nothing was signed.")
        val paths = setOf("feed.didntLand", "feed.didntLand.title", "feed.didntLand.body", "feed.didntLand.dismiss")
        // The card wears its place (round 88 lane H); its parts the bare paths.
        val worn = setOf("feed.didntLand:1", "feed.didntLand.title", "feed.didntLand.body", "feed.didntLand.dismiss")
        assertThat(nodesOf("ComposeExpired")).containsAtLeastElementsIn(paths)

        var dismissed = 0
        compose.setContent { ProfileChangeDidntLandCard(onDismiss = { dismissed++ }) }
        worn.forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertExists() }
        compose.onNodeWithTag("feed.didntLand.title", useUnmergedTree = true)
            .assertTextEquals("Your profile change didn't land")
        compose.onNodeWithTag("feed.didntLand.body", useUnmergedTree = true)
            .assertTextEquals("Your profile change couldn't finish settling. Nothing was signed.")
        // ComposeExpired.md:15: Dismiss alone, never Open the draft.
        compose.onAllNodesWithTag("feed.didntLand.openDraft", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodes(hasClickAction() and hasAnyAncestor(hasTestTag("feed.didntLand:1")), useUnmergedTree = true)
            .assertCountEquals(1)
        compose.onNodeWithTag("feed.didntLand.dismiss", useUnmergedTree = true).performClick()
        assertThat(dismissed).isEqualTo(1)
    }

    // ComposeExpired.md:13, :15 (`ComposeExpired.jsx` `kind`, round 88): each family's
    // card on the registered paths, titled for its family, its body naming what the act
    // was about, Dismiss alone.
    @Test
    fun eachFamilysCardReadsItsTitleAndBodyWithDismissAlone() {
        val tail = "couldn't finish settling. Nothing was signed."
        val words = listOf(
            Words(DidntSignKind.COMMENT, "Long way", "Your comment didn't land", "Your comment on \"Long way\""),
            Words(DidntSignKind.EDIT, "Salt maps", "Your edit didn't land", "Your edit of \"Salt maps\""),
            Words(DidntSignKind.OPINION, "@ada", "Your opinion didn't land", "Your opinion of @ada"),
            Words(DidntSignKind.VOUCH, "@rafa", "Your vouch didn't land", "Your vouch for @rafa"),
            // The walk-back's and the picks' bodies are ruled (jakob 2026-12-16, point 19).
            Words(DidntSignKind.WALK_BACK, "Long way", "Your walk-back didn't land", "Your walk-back on \"Long way\""),
            Words(DidntSignKind.KEPT_BATCH, "4 kept picks", "Your picks didn't land", "Your 4 kept picks"),
            // One pick reads the ruled singular.
            Words(DidntSignKind.KEPT_BATCH, "1 kept pick", "Your picks didn't land", "Your kept pick"),
        )
        var shown by mutableStateOf(words.first())
        var dismissed = 0
        compose.setContent {
            ActDidntLandCard(ActNotLanded("card-1", shown.kind, shown.name, 1L), onDismiss = { dismissed++ })
        }
        for (family in words) {
            shown = family
            compose.waitForIdle()
            val title = family.title
            val body = "${family.lead} $tail"
            assertThat(expiredLaw).contains(title)
            compose.onNodeWithTag("feed.didntLand.title", useUnmergedTree = true).assertTextEquals(title)
            compose.onNodeWithTag("feed.didntLand.body", useUnmergedTree = true).assertTextEquals(body)
            compose.onAllNodesWithTag("feed.didntLand.openDraft", useUnmergedTree = true).assertCountEquals(0)
        }
        compose.onNodeWithTag("feed.didntLand.dismiss", useUnmergedTree = true).performClick()
        assertThat(dismissed).isEqualTo(1)
    }

    @Test
    fun theProfileChangesCardStandsAmongTheDidNotLandCardsAboveTheDoor() {
        compose.setContent {
            FeedScreen(
                state = FeedUiState(loading = false),
                onRefresh = {},
                onLoadMore = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                vouchCard = { Box(Modifier.fillMaxWidth().height(40.dp).testTag("vouch")) },
                didntLandCard = { ProfileChangeDidntLandCard(onDismiss = {}, position = it) },
                didntLandAt = 1_000,
                didntSignCard = { DidntSignCard(count = 1, onReview = {}) },
            )
        }
        fun top(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot().top
        fun bottom(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot().bottom
        assertThat(top("feed.didntLand:1")).isAtLeast(bottom("vouch"))
        assertThat(top("feed.didntSign")).isAtLeast(bottom("feed.didntLand:1"))
    }
}

/** One family's card as `ComposeExpired.jsx`'s `kind` chip draws it. */
private data class Words(val kind: DidntSignKind, val name: String, val title: String, val lead: String)
