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
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.filterToOne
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
                didntLandCard = { ProfileChangeDidntLandCard(onDismiss = {}) },
                didntLandAt = profileChangeAt,
                didntSignCard = { DidntSignCard(count = 1, onReview = {}) },
            )
        }
        compose.waitForIdle()
    }

    @Test
    fun theProfileChangesCardArrivingLaterStandsAboveThePosts() {
        renderBoth(postAt = 1_000, profileChangeAt = 2_000)
        assertThat(bounds(PROFILE_CHANGE).bottom).isAtMost(bounds(EXPIRED).top)
        assertThat(bounds(EXPIRED).bottom).isAtMost(bounds(DOOR).top)
    }

    @Test
    fun thePostsCardArrivingLaterStandsAboveTheProfileChanges() {
        renderBoth(postAt = 2_000, profileChangeAt = 1_000)
        assertThat(bounds(EXPIRED).bottom).isAtMost(bounds(PROFILE_CHANGE).top)
        assertThat(bounds(PROFILE_CHANGE).bottom).isAtMost(bounds(DOOR).top)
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
        assertThat(bounds(NEWER).bottom).isAtMost(bounds(EXPIRED).top)
        assertThat(bounds(EXPIRED).bottom).isAtMost(bounds(OLDER).top)
        assertThat(bounds(OLDER).bottom).isAtMost(bounds(DOOR).top)
    }

    @Test
    fun anArrivalNotKnownIsTheNewestAndTwoTogetherKeepThePostFirst() {
        assertThat(postDidNotLandLeads(postAt = null, profileChangeAt = 2_000)).isTrue()
        assertThat(postDidNotLandLeads(postAt = 1_000, profileChangeAt = null)).isTrue()
        assertThat(postDidNotLandLeads(postAt = 1_000, profileChangeAt = 1_000)).isTrue()
        assertThat(postDidNotLandLeads(postAt = 1_000, profileChangeAt = 2_000)).isFalse()
    }

    private companion object {
        const val PROFILE_CHANGE = "feed.didntLand"
        const val NEWER = "probe_newer_card"
        const val OLDER = "probe_older_card"
        const val DOOR = "feed.didntSign"
        const val BANNERS = "probe_banners"
        const val VOUCH = "probe_vouch"
        const val EXPIRED = "feed_expired"
        const val FAULT_WORDS = "Can't reach the server — the feed can't load right now."
    }
}
