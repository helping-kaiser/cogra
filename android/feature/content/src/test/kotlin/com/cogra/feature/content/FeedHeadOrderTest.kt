// THE FEED'S OWN LINES STAND BELOW EVERY HEAD CARD (Feed.md:13, jakob
// 2026-11-30, 16e; `_shared.jsx` `FeedFirstPage` under `Feed.jsx`'s and
// `ApplicantFeed.jsx`'s head cards): the refresh fault directly above the first
// post (:21), the first page's fault (:17) and the empty line (:29) in the
// posts' place — under the status banners, the vouch card and the did-not-land
// card, which ride every branch of the feed.

package com.cogra.feature.content

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.filterToOne
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onChildren
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.cogra.domain.testing.testPost
import com.cogra.feature.content.didntsign.DidntSignCard
import com.cogra.feature.content.didntsign.ProfileChangeDidntLandCard
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class FeedHeadOrderTest {

    @get:Rule
    val compose = createComposeRule()

    private var retried = 0

    private fun render(state: FeedUiState, applicant: Boolean = false) {
        compose.setContent {
            FeedScreen(
                state = state,
                onRefresh = { retried++ },
                onLoadMore = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                banners = { Box(Modifier.fillMaxWidth().height(40.dp).testTag(BANNERS)) },
                vouchCard = { Box(Modifier.fillMaxWidth().height(40.dp).testTag(VOUCH)) },
                expiredLabel = "A short post",
                applicant = applicant,
            )
        }
        compose.waitForIdle()
    }

    private fun titleIn(card: String) = compose.onNode(
        hasTestTag("feed.didntLand.title") and hasAnyAncestor(hasTestTag(card)),
        useUnmergedTree = true,
    )

    private fun bounds(tag: String): Rect =
        compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().first().boundsInRoot

    /** [tag] stands under every head card: the banners, the vouch card, the did-not-land card. */
    private fun standsBelowTheHead(tag: String) {
        val top = bounds(tag).top
        assertThat(bounds(BANNERS).bottom).isAtMost(top)
        assertThat(bounds(VOUCH).bottom).isAtMost(top)
        assertThat(bounds(EXPIRED).bottom).isAtMost(top)
        assertThat(bounds(BANNERS).bottom).isAtMost(bounds(VOUCH).top)
        assertThat(bounds(VOUCH).bottom).isAtMost(bounds(EXPIRED).top)
    }

    @Test
    fun theRefreshFaultStandsBelowEveryHeadCardDirectlyAboveTheFirstPost() {
        render(FeedUiState(loading = false, posts = listOf(testPost("p1")), transportFault = TransportFault.REFRESH))
        standsBelowTheHead("feed.refreshFault")
        assertThat(bounds("feed.refreshFault").bottom).isAtMost(bounds("feed.card:p1").top)
    }

    @Test
    fun theFirstPagesFaultIsTheRegisteredFaultBelowEveryHeadCard() {
        render(FeedUiState(loading = false, transportFault = TransportFault.REFRESH))
        standsBelowTheHead("feed.fault")
        val line = compose.onNodeWithTag("feed.fault", useUnmergedTree = true)
            .onChildren()
            .filterToOne(hasText(FAULT_WORDS))
        line.assertExists()
        // The line over its Retry (`FeedFirstPage`'s `fault`: a column, never one row).
        val retry = compose.onNodeWithTag("feed.fault.retry")
        assertThat(line.fetchSemanticsNode().boundsInRoot.bottom).isAtMost(retry.fetchSemanticsNode().boundsInRoot.top)
        retry.assertTextEquals("Retry").performClick()
        assertThat(retried).isEqualTo(1)
    }

    @Test
    fun theEmptyLineIsTheRegisteredEmptyBelowEveryHeadCard() {
        render(FeedUiState(loading = false))
        standsBelowTheHead("feed.empty")
        compose.onNodeWithTag("feed.empty.title", useUnmergedTree = true)
            .assertTextEquals("Nothing here yet — write the first post.")
    }

    @Test
    fun anApplicantsEmptyLineNeverAsksForAPost() {
        render(FeedUiState(loading = false), applicant = true)
        standsBelowTheHead("feed.empty")
        compose.onNodeWithTag("feed.empty.title", useUnmergedTree = true).assertTextEquals("Nothing here yet.")
    }

    // ComposeExpired.md:17 (jakob 2026-12-04, question 13): the did-not-land
    // cards stand newest first, whichever kind, as the rows on DidntSign stand.

    private fun renderBoth(postAt: Long?, profileChangeAt: Long?) {
        compose.setContent {
            FeedScreen(
                state = FeedUiState(loading = false, posts = listOf(testPost("p1"))),
                onRefresh = {},
                onLoadMore = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                expiredLabel = "A short post",
                expiredAt = postAt,
                didntLandCard = { ProfileChangeDidntLandCard(onDismiss = {}, position = it) },
                didntLandAt = profileChangeAt,
                didntSignCard = { DidntSignCard(count = 1, onReview = {}) },
            )
        }
        compose.waitForIdle()
    }

    @Test
    fun theProfileChangesCardArrivingLaterStandsAboveThePosts() {
        renderBoth(postAt = 1_000, profileChangeAt = 2_000)
        // Keyed by place, newest first (round 88 lane H): the profile change is 1, the post 2.
        titleIn(FIRST).assertTextEquals("Your profile change didn't land")
        titleIn(SECOND).assertTextEquals("Your post didn't land")
        assertThat(bounds(FIRST).bottom).isAtMost(bounds(SECOND).top)
        assertThat(bounds(SECOND).bottom).isAtMost(bounds(DOOR).top)
    }

    @Test
    fun thePostsCardArrivingLaterStandsAboveTheProfileChanges() {
        renderBoth(postAt = 2_000, profileChangeAt = 1_000)
        titleIn(FIRST).assertTextEquals("Your post didn't land")
        titleIn(SECOND).assertTextEquals("Your profile change didn't land")
        assertThat(bounds(FIRST).bottom).isAtMost(bounds(SECOND).top)
        assertThat(bounds(SECOND).bottom).isAtMost(bounds(DOOR).top)
    }

    // ComposeExpired.md:17, :19 (round 88): every family's card joins the order, newest
    // first: a vouch's card newer than the post's stands above it, an older one below.
    @Test
    fun everyFamilysCardStandsNewestFirstAmongThePostsAndTheProfileChanges() {
        compose.setContent {
            FeedScreen(
                state = FeedUiState(loading = false, posts = listOf(testPost("p1"))),
                onRefresh = {},
                onLoadMore = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                expiredLabel = "A short post",
                expiredAt = 2_000,
                didntLandCards = listOf(
                    DidntLandSlot(1_000) { Box(Modifier.fillMaxWidth().height(20.dp).testTag(OLDER)) },
                    DidntLandSlot(3_000) { Box(Modifier.fillMaxWidth().height(20.dp).testTag(NEWER)) },
                ),
                didntSignCard = { DidntSignCard(count = 1, onReview = {}) },
            )
        }
        compose.waitForIdle()
        // The post's card stands second, keyed 2; no card wears 3 or 4 but the older one's slot.
        assertThat(bounds(NEWER).bottom).isAtMost(bounds(SECOND).top)
        assertThat(bounds(SECOND).bottom).isAtMost(bounds(OLDER).top)
        compose.onAllNodes(hasTestTag(FIRST), useUnmergedTree = true).assertCountEquals(0)
        assertThat(bounds(OLDER).bottom).isAtMost(bounds(DOOR).top)
    }

    @Test
    fun anArrivalNotKnownIsTheNewestAndTwoTogetherKeepThePostFirst() {
        assertThat(postDidNotLandLeads(postAt = null, profileChangeAt = 2_000)).isTrue()
        assertThat(postDidNotLandLeads(postAt = 1_000, profileChangeAt = null)).isTrue()
        assertThat(postDidNotLandLeads(postAt = 1_000, profileChangeAt = 1_000)).isTrue()
        assertThat(postDidNotLandLeads(postAt = 1_000, profileChangeAt = 2_000)).isFalse()
    }

    // nodes.json (ComposeExpired, round 88 lane H): all five nodes of the card
    // carry the key `1` — `feed.didntLand`, `.title`, `.body`, `.dismiss`,
    // `.openDraft`. The root wears it in its tag; each part wears its bare path
    // INSIDE that root and takes the key from it (`DataNode`'s (path, key)
    // model; the harness's differ: "everything within an instance inherits the
    // instance root's key"), as `didntSign.unsigned`'s parts do.
    @Test
    fun theFiveNodesOfTheCardAreKeyedByItsPlace() {
        render(FeedUiState(loading = false, posts = listOf(testPost("p1"))))
        compose.onAllNodes(hasTestTag(EXPIRED), useUnmergedTree = true).assertCountEquals(1)
        for (part in listOf("title", "body", "dismiss", "openDraft")) {
            compose.onAllNodes(
                hasTestTag("feed.didntLand.$part") and hasAnyAncestor(hasTestTag(EXPIRED)),
                useUnmergedTree = true,
            ).assertCountEquals(1)
            // Never a part keyed apart from its card, nor one standing outside it.
            compose.onAllNodes(hasTestTag("feed.didntLand.$part:1"), useUnmergedTree = true).assertCountEquals(0)
            compose.onAllNodes(hasTestTag("feed.didntLand.$part"), useUnmergedTree = true).assertCountEquals(1)
        }
    }

    private companion object {
        const val FIRST = "feed.didntLand:1"
        const val SECOND = "feed.didntLand:2"
        const val NEWER = "probe_newer_card"
        const val OLDER = "probe_older_card"
        const val DOOR = "feed.didntSign"
        const val BANNERS = "probe_banners"
        const val VOUCH = "probe_vouch"
        const val EXPIRED = "feed.didntLand:1"
        const val FAULT_WORDS = "Can't reach the server — the feed can't load right now."
    }
}
