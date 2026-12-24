package com.cogra.feature.content

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.filterToOne
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onChildren
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.atom.PARTICIPLE_DELAY_MS
import com.cogra.core.designsystem.v2.atom.SEAL_SLOW_LINE
import com.cogra.core.designsystem.v2.atom.SheetCeilingSliver
import com.cogra.core.designsystem.v2.media.DETAIL_CLIP_TAG
import com.cogra.domain.AuthTokens
import com.cogra.domain.FieldStatus
import com.cogra.domain.Landing
import com.cogra.domain.LandingState
import com.cogra.domain.LicenseChoice
import com.cogra.domain.MediaAssetView
import com.cogra.domain.ModeratedField
import com.cogra.domain.Outcome
import com.cogra.domain.PostView
import com.cogra.domain.RemovalAgent
import com.cogra.domain.content.SensitiveMark
import com.cogra.domain.saved.SavedWrites
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingSavedRepository
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testContentTarget
import com.cogra.domain.testing.testMentionTarget
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testReferenceClaim
import com.cogra.domain.testing.testTopicClaim
import com.cogra.feature.content.edit.EDIT_COUNT_CHANGED_LINE
import com.cogra.feature.content.edit.EDIT_WRITE_RULE_FACT
import com.cogra.feature.content.edit.EditGallery
import com.cogra.feature.content.edit.PostEditActions
import com.cogra.feature.content.edit.PostEditScreen
import com.cogra.feature.content.edit.PostEditUiState
import com.cogra.feature.content.edit.WORDS_OVER_CAP_LINE
import com.cogra.feature.content.reply.ReplyTargetKind
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
class ContentScreensTest {

    @get:Rule
    val compose = createComposeRule()

    // -- Feed --

    private fun renderFeed(
        state: FeedUiState,
        onOpenPost: (String) -> Unit = {},
        onOpenActor: (String) -> Unit = {},
        onOpenTopic: (String) -> Unit = {},
        onLoadMore: () -> Unit = {},
        onRefresh: () -> Unit = {},
        keyBanner: @Composable () -> Unit = {},
        borrowedViewBand: @Composable () -> Unit = {},
        onChats: (() -> Unit)? = null,
        onShare: (String) -> Unit = {},
        onStance: (String, String) -> Unit = { _, _ -> },
        onStanceNode: (com.cogra.core.designsystem.DataNode?) -> Unit = {},
        viewerId: String? = null,
        onEditPost: (String) -> Unit = {},
        onCitePost: (String) -> Unit = {},
        thread: CommentsUiState = CommentsUiState(loading = false),
        onThreadRaised: (String) -> Unit = {},
        saved: SavedWrites? = null,
        references: ReferenceReads = ReferenceReads(),
    ) {
        compose.setContent {
            CompositionLocalProvider(LocalReferenceReads provides references) {
                FeedScreen(
                    saved = saved,
                    onShare = onShare,
                    stanceControl = { target, tag, node ->
                        onStance(target, tag)
                        onStanceNode(node)
                    },
                    state = state,
                    onRefresh = onRefresh,
                    onLoadMore = onLoadMore,
                    onOpenPost = onOpenPost,
                    onOpenActor = onOpenActor,
                    onOpenTopic = onOpenTopic,
                    onChats = onChats,
                    keyBanner = keyBanner,
                    borrowedViewBand = borrowedViewBand,
                    viewerId = viewerId,
                    onEditPost = onEditPost,
                    onCitePost = onCitePost,
                    // The same stateless sheet the detail mounts: the feed
                    // supplies the slot, and the thread state stands in for
                    // the holder the route would bind.
                    commentsSheet = { postId, onDismiss ->
                        onThreadRaised(postId)
                        CommentsSheet(
                            state = thread,
                            viewerId = viewerId,
                            signedIn = true,
                            onDismiss = onDismiss,
                            onLoadMoreComments = {},
                            onAddComment = {},
                            onReplyTo = {},
                            onEditComment = {},
                            onCommentSignedShown = {},
                            onLoadMoreReplies = {},
                            onReveal = { _, _ -> },
                            onOpenActor = onOpenActor,
                            onOpenTopic = onOpenTopic,
                            onOpenPost = {},
                            onReference = onCitePost,
                            onLicense = {},
                            onSignInOrJoin = {},
                        )
                    },
                )
            }
        }
    }

    @Test
    fun theFeedWearsTheBandRatherThanAPageTitle() {
        renderFeed(FeedUiState(loading = false))

        // A tab root's name is the bar slot the reader tapped to get here,
        // so the band carries the mark and the wordmark and no screen
        // title (FE-09).
        compose.onNodeWithTag("feed.band.wordmark").assertTextEquals("cogra")
        compose.onNodeWithText("Feed").assertDoesNotExist()
    }

    @Test
    fun theBandCarriesChatsWhereMessagingLeadsSomewhere() {
        var chats = 0
        renderFeed(FeedUiState(loading = false), onChats = { chats++ })

        compose.onNodeWithTag("feed.band.chats").performClick()

        assertThat(chats).isEqualTo(1)
    }

    @Test
    fun aFeedCardWearsTheRegisteredDataNodePaths() {
        // The conformance harness finds the `Feed` board's elements by exactly
        // these paths (design/designs/canonical/nodes.json), each card keyed by
        // its post's id, and the stance slot is handed its own path.
        val stanceNodes = mutableListOf<String?>()
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            onChats = {},
            onStanceNode = { stanceNodes += it?.tag },
        )

        listOf("feed.band", "feed.band.mark", "feed.band.wordmark", "feed.band.chats", "feed.card:p1")
            .forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertExists() }
        // Not `share`: below 360dp (Robolectric's default window) the row
        // sheds it into the ⋮, which `share`'s own tests pin.
        listOf(
            "feed.card.authorChip",
            "feed.card.authorChip.avatar",
            "feed.card.authorChip.name",
            "feed.card.authorChip.handle",
            "feed.card.timestamp",
            "feed.card.menu",
            "feed.card.actionRow",
            "feed.card.actionRow.comments",
        ).forEach { compose.onNodeIn(feedCard("p1"), it, useUnmergedTree = true).assertExists() }
        assertThat(stanceNodes.distinct()).containsExactly("feed.card.actionRow.stance")
    }

    @Test
    fun theBandDrawsNoChatsControlWhereItWouldOpenNothing() {
        // The signed-in reader's chat surface is an undrawn gap on the
        // canvas, and a control that opens nothing teaches the reader the
        // band lies.
        renderFeed(FeedUiState(loading = false), onChats = null)

        compose.onNodeWithTag("feed.band.chats").assertDoesNotExist()
    }

    @Test
    fun theBorrowedViewBandRidesTheTopRegionForTheReaderWhoHasOne() {
        renderFeed(
            FeedUiState(loading = false),
            borrowedViewBand = {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(24.dp)
                        .testTag("borrowed_band"),
                )
            },
        )

        compose.onNodeWithTag("borrowed_band").assertExists()
    }

    @Test
    fun anEmptyFeedShowsTheEmptyCopy() {
        renderFeed(FeedUiState(loading = false))
        compose.onNodeWithTag("feed.empty").assertExists()
    }

    // Pending content shows in full — nothing greyed out or held back —
    // beside a quiet marker saying its place in the order is not yet
    // fixed (design.md §9).
    @Test
    fun aPendingPostCarriesTheSettlingMarker() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1", landing = Landing.Pending),
                    testPost("p2", landing = Landing.landed(4)),
                ),
            ),
        )
        // The card is one click target, so it merges its children's
        // semantics — the marker is read out as part of the card and is
        // only addressable on its own in the unmerged tree.
        compose.onNodeWithTag("feed_post_pending_p1", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("feed.card:p1").assertExists()
        compose.onNodeWithTag("feed_post_pending_p2", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun anUnnamedLandingStateIsNotPresentedAsPending() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(testPost("p1", landing = Landing(LandingState.UNKNOWN, null))),
            ),
        )
        compose.onNodeWithTag("feed_post_pending_p1", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun postsRenderAndOpen() {
        var opened: String? = null
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"), testPost("p2"))),
            onOpenPost = { opened = it },
        )
        compose.onNodeWithTag("feed.card:p1").performClick()
        assertThat(opened).isEqualTo("p1")
        compose.onNodeWithTag("feed.empty").assertDoesNotExist()
    }

    // The key banner rides the shared collapsing top: away scrolling
    // down, back only after about a third of a screen of accumulated
    // upward scroll (the gate itself is pinned in the designsystem's
    // CollapsingTopTest; this covers the feed wiring it).
    @Test
    fun theKeyBannerRidesTheCollapsingTop() {
        renderFeed(
            FeedUiState(loading = false, posts = (1..30).map { testPost("p$it") }),
            keyBanner = {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("key_banner"),
                )
            },
        )
        fun dragUpBy(px: Float) = compose.onNodeWithTag("feed_list").performTouchInput {
            down(center)
            moveBy(Offset(0f, px))
            advanceEventTime(250)
            up()
        }
        compose.onNodeWithTag("key_banner").assertExists()
        compose.onNodeWithTag("feed_list").performTouchInput { swipeUp() }
        compose.onNodeWithTag("key_banner").assertDoesNotExist()
        // A short correction toward a post's top summons nothing.
        dragUpBy(30f)
        compose.onNodeWithTag("key_banner").assertDoesNotExist()
        // The accumulated run crosses the gate: the banner returns.
        dragUpBy(80f)
        dragUpBy(80f)
        dragUpBy(80f)
        compose.onNodeWithTag("key_banner").assertExists()
    }

    // Reaching the top reveals without the tally — and on the feed the
    // gate must sit inside the pull-to-refresh box, whose gesture
    // would otherwise swallow the at-the-top leftover that carries
    // the signal.
    @Test
    fun reachingTheFeedTopRevealsTheBanner() {
        renderFeed(
            FeedUiState(loading = false, posts = (1..30).map { testPost("p$it") }),
            keyBanner = {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("key_banner"),
                )
            },
        )
        // A short hop down from the top hides the banner…
        compose.onNodeWithTag("feed_list").performTouchInput {
            down(center)
            moveBy(Offset(0f, -60f))
            advanceEventTime(250)
            up()
        }
        compose.onNodeWithTag("key_banner").assertDoesNotExist()
        // …and coming back to the top brings it straight back, far
        // below the third-of-a-screen gate.
        compose.onNodeWithTag("feed_list").performTouchInput {
            down(center)
            moveBy(Offset(0f, 100f))
            advanceEventTime(250)
            up()
        }
        compose.onNodeWithTag("key_banner").assertExists()
    }

    // The feed twin of the detail screen's rule: an upward correction
    // from the middle of the listing scrolls, it does not re-read.
    @Test
    fun anUpwardDragAwayFromTheFeedTopScrollsInsteadOfRefreshing() {
        var refreshes = 0
        renderFeed(
            FeedUiState(loading = false, posts = (1..30).map { testPost("p$it") }),
            onRefresh = { refreshes++ },
        )
        repeat(3) {
            compose.onNodeWithTag("feed_list").performTouchInput { swipeUp() }
        }
        compose.onNodeWithTag("feed_list").performTouchInput {
            down(center)
            moveBy(Offset(0f, 200f))
            advanceEventTime(250)
            up()
        }
        assertThat(refreshes).isEqualTo(0)
    }

    // THE NEXT PAGE ARRIVES BECAUSE THE READER KEPT GOING (design readme
    // §13, the same rule web's `infinite-list.ts` cites): no button, no
    // page numbers — the watch sits `FEED_TAIL_DISTANCE` posts short of
    // the end, so scrolling that post into view is the reader "approaching
    // the tail".
    @Test
    fun theNextPageLoadsAutomaticallyAsTheReaderApproachesTheTail() {
        var calls = 0
        val posts = (1..10).map { testPost("p$it") }
        renderFeed(
            FeedUiState(loading = false, posts = posts, hasNextPage = true),
            onLoadMore = { calls++ },
        )
        // Ten posts, five short of the end: the watched post is the sixth.
        // `performScrollToNode` — not `performScrollTo` — because the tail
        // post is not yet composed off-screen in a `LazyColumn`.
        compose.onNodeWithTag("feed_list").performScrollToNode(hasTestTag("feed.card:p6"))
        compose.waitForIdle()
        assertThat(calls).isEqualTo(1)

        // Staying put once the tail is on screen does not ask again — the
        // watch rises once per approach (`distinctUntilChanged`), the same
        // guard `IntersectionObserver` gives web. (A later re-approach, after
        // scrolling away and back, is allowed to ask again on both
        // platforms; what stops a duplicate FETCH there is `loadingMore` /
        // `hasNextPage` in the ViewModel, covered by
        // `FeedViewModelTest.loadMoreWithoutANextPageIsANoOp`.)
        compose.waitForIdle()
        assertThat(calls).isEqualTo(1)
    }

    @Test
    fun theFeedDrawsNoLoadMoreControlAtRest() {
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1")), hasNextPage = true),
        )
        compose.onNodeWithTag("feed_load_more").assertDoesNotExist()
    }

    // The band rides the same collapsing top as the key banner: away
    // scrolling down, back with the returning bar. Whose view it names
    // and which reading it wears belong to the band's own test — the
    // feed knows only that the slot rides this region.
    @Test
    fun theBorrowedViewBandRidesTheCollapsingTop() {
        renderFeed(
            FeedUiState(loading = false, posts = (1..30).map { testPost("p$it") }),
            borrowedViewBand = {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(24.dp)
                        .testTag("borrowed_band"),
                )
            },
        )
        compose.onNodeWithTag("borrowed_band").assertExists()
        compose.onNodeWithTag("feed_list").performTouchInput { swipeUp() }
        compose.onNodeWithTag("borrowed_band").assertDoesNotExist()
    }

    @Test
    fun aTransportFaultOffersRetry() {
        var retried = false
        renderFeed(
            FeedUiState(loading = false, transportFault = TransportFault.REFRESH),
            onRefresh = { retried = true },
        )
        compose.onNodeWithTag("feed.fault").assertExists()
        compose.onNodeWithTag("feed.fault.retry").performClick()
        assertThat(retried).isTrue()
    }

    @Test
    fun aTransportFaultKeepsTheLoadedPostsReadable() {
        var retried = false
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(testPost("p1")),
                transportFault = TransportFault.REFRESH,
            ),
            onRefresh = { retried = true },
        )
        compose.onNodeWithTag("feed.card:p1").assertExists()
        compose.onNodeWithTag("feed.fault").assertDoesNotExist()
        // Feed.md:21 — the line and its Retry above the first post, the posts staying.
        compose.onNodeWithTag("feed.refreshFault", useUnmergedTree = true)
            .assertExists()
            .onChildren()
            .filterToOne(hasText("Can't reach the server — the feed can't load right now."))
            .assertExists()
        compose.onNodeWithTag("feed.refreshFault.retry").assertTextEquals("Retry").performClick()
        assertThat(retried).isTrue()
    }

    /** Feed.md:25 — the next page that did not arrive ends the list, quiet, with Retry. */
    @Test
    fun aFailedNextPageEndsTheListWithCouldntLoadMore() {
        var more = false
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(testPost("p1")),
                hasNextPage = true,
                transportFault = TransportFault.APPEND,
            ),
            onLoadMore = { more = true },
        )
        compose.onNodeWithTag("feed.card:p1").assertExists()
        compose.onAllNodesWithTag("feed.refreshFault").assertCountEquals(0)
        compose.onNodeWithTag("feed.moreFault").performScrollTo()
        compose.onNodeWithTag("feed.moreFault", useUnmergedTree = true)
            .onChildren()
            .filterToOne(hasText("Couldn't load more"))
            .assertExists()
        compose.assertQuietMoreLine("feed.moreFault")
        // The old long line is never the next page's.
        compose.onAllNodesWithText("Can't reach the server", substring = true).assertCountEquals(0)
        compose.onNodeWithTag("feed.moreFault.retry", useUnmergedTree = true).assertTextEquals("Retry").performClick()
        assertThat(more).isTrue()
    }

    /** Feed.md:27 — a retried page keeps the row for 200ms, then `Loading…` stands in its place. */
    @Test
    fun aRetriedNextPageSaysLoadingOnlyOnceItIsLate() {
        compose.mainClock.autoAdvance = false
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(testPost("p1")),
                hasNextPage = true,
                loadingMore = true,
                transportFault = TransportFault.APPEND,
            ),
        )
        compose.mainClock.advanceTimeBy(PARTICIPLE_DELAY_MS / 2)
        compose.onAllNodesWithTag("feed.moreFault").assertCountEquals(1)
        compose.onAllNodesWithTag("feed_loading_more").assertCountEquals(0)
        compose.mainClock.advanceTimeBy(PARTICIPLE_DELAY_MS)
        compose.onAllNodesWithTag("feed.moreFault").assertCountEquals(0)
        compose.onNodeWithTag("feed_loading_more", useUnmergedTree = true).assertTextEquals("Loading…")
    }

    // -- The save row (saved-surface packet, "The save action") --

    private fun savedWrites(repository: RecordingSavedRepository) = SavedWrites(
        repository,
        FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "someone-else") },
        CoroutineScope(Dispatchers.Unconfined),
    )

    /** ReaderPostMenu.md:5-11 — Save keeps the post at the tap, and the row then reads Unsave. */
    @Test
    fun theFeedMenusSaveKeepsThePostAndTheRowThenReadsUnsave() {
        val repository = RecordingSavedRepository()
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            viewerId = "someone-else",
            saved = savedWrites(repository),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.save").assertTextEquals("Save")
        compose.onNodeWithTag("feed.menuSheet.save").performClick()
        compose.waitForIdle()
        assertThat(repository.sets).containsExactly("p1" to null)
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.save").assertTextEquals("Unsave")
    }

    /** RowSigning.md — a save that does not go through reverts, and the card's row says so with Retry. */
    @Test
    fun aFailedSaveRevertsAndTheCardsRowSaysRetry() {
        val repository = RecordingSavedRepository().apply {
            setAnswers.addLast(Outcome.Failed(java.io.IOException("down")))
        }
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            viewerId = "someone-else",
            saved = savedWrites(repository),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.save").performClick()
        compose.waitForIdle()
        // The card merges its descendants, so the line is found in the unmerged tree.
        compose.onNodeWithTag("feed_post_p1_row_line", useUnmergedTree = true).assertExists()
        compose.onNodeWithText("That didn't go through.", useUnmergedTree = true).assertExists()
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.save").assertTextEquals("Save")
    }

    // -- The feed card's ⋮ (`PostCard.jsx:262`) --

    /** The rows are `READER_POST_MENU` (`_shared.jsx:376`), on a card. */
    @Test
    fun aFeedCardCarriesTheReaderMenuForSomeoneElsesPost() {
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            viewerId = "someone-else",
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.save").assertExists()
        compose.onNodeWithTag("feed.menuSheet.cite").assertExists()
        compose.onNodeWithTag("feed.menuSheet.hide").assertExists()
        compose.onNodeWithTag("feed.menuSheet.license").assertExists()
        compose.onNodeWithTag("feed.menuSheet.edit").assertDoesNotExist()
        compose.onNodeWithTag("feed.menuSheet.remove").assertDoesNotExist()
    }

    /**
     * The rows are `OWN_POST_MENU` (`_shared.jsx:421-428`), on a card. Cite
     * takes the reader menu's own position, second, so the thumb finds one
     * row in one place on every menu that has it.
     */
    @Test
    fun aFeedCardCarriesTheOwnPostMenuWhereTheViewerIsTheAuthor() {
        var editing: String? = null
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            viewerId = "author-1",
            onEditPost = { editing = it },
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.save").assertExists()
        compose.onNodeWithTag("feed.menuSheet.cite").assertExists()
        compose.onNodeWithTag("feed.menuSheet.markSensitive").assertExists()
        compose.onNodeWithTag("feed.menuSheet.remove").assertExists()
        compose.onNodeWithTag("feed.menuSheet.license").assertExists()
        compose.onNodeWithTag("feed.menuSheet.hide").assertDoesNotExist()

        val save = compose.onNodeWithTag("feed.menuSheet.save").getUnclippedBoundsInRoot().top
        val cite = compose.onNodeWithTag("feed.menuSheet.cite").getUnclippedBoundsInRoot().top
        val edit = compose.onNodeWithTag("feed.menuSheet.edit").getUnclippedBoundsInRoot().top
        val sensitive = compose.onNodeWithTag("feed.menuSheet.markSensitive").getUnclippedBoundsInRoot().top
        val remove = compose.onNodeWithTag("feed.menuSheet.remove").getUnclippedBoundsInRoot().top
        val license = compose.onNodeWithTag("feed.menuSheet.license").getUnclippedBoundsInRoot().top
        assertThat(save.value).isLessThan(cite.value)
        assertThat(cite.value).isLessThan(edit.value)
        assertThat(edit.value).isLessThan(sensitive.value)
        assertThat(sensitive.value).isLessThan(remove.value)
        assertThat(remove.value).isLessThan(license.value)

        compose.onNodeWithTag("feed.menuSheet.edit").performClick()
        assertThat(editing).isEqualTo("p1")
    }

    /**
     * A SIGNED-OUT READER IS NOBODY'S AUTHOR. With no viewer there is no own
     * post, so the card falls to the reader's rows rather than guessing.
     */
    @Test
    fun aSignedOutReaderGetsTheReaderRowsOnEveryCard() {
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            viewerId = null,
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.cite").assertExists()
        compose.onNodeWithTag("feed.menuSheet.edit").assertDoesNotExist()
    }

    /** The menu's navigating rows work from the feed as from the detail. */
    @Test
    fun theCardsCiteRowStagesThePostInTheComposer() {
        var cited: String? = null
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            viewerId = "someone-else",
            onCitePost = { cited = it },
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.cite").performClick()
        assertThat(cited).isEqualTo("p1")
    }

    /**
     * A person card's ⋮ `Mention in a new post` stages that person in the
     * composer (ProfileMenu.md:17, the card's menu being the profile's less its
     * share row) — a citation whose target is a User is a mention.
     */
    @Test
    fun aPersonCardsMentionRowStagesThePersonInTheComposer() {
        var cited: String? = null
        renderFeed(
            FeedUiState(
                loading = false,
                filter = com.cogra.domain.feed.FeedFilter.DEFAULT.copy(
                    kinds = com.cogra.domain.feed.FeedKind.entries.toSet(),
                ),
                cards = listOf(
                    com.cogra.domain.feed.FeedCard.Person(
                        com.cogra.domain.testing.testProfile("u-mira", "mira", "Mira"),
                    ),
                ),
            ),
            viewerId = "someone-else",
            onCitePost = { cited = it },
        )
        compose.onNodeWithTag("feed.profileCard.menu").performClick()
        compose.onNodeWithTag("feed_person_u-mira_menu_mention").performClick()
        assertThat(cited).isEqualTo("u-mira")
    }

    /** The license row opens the terms on the card that asked for them. */
    @Test
    fun theCardsLicenseRowOpensTheTermsOverTheFeed() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1", license = LicenseChoice(attribution = 1.0, provenance = 0.0)),
                ),
            ),
            viewerId = "someone-else",
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.license").performClick()
        compose.onNodeWithTag("feed.licenseSheet").assertExists()
        compose.onNodeWithTag("feed.licenseSheet.dragHandle", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("feed.licenseSheet.terms").assertExists()
        assertAxisRows("feed", "Required for every use", "Not logged")
    }

    /**
     * ONE SHEET OVER THE FEED (FeedPostMenu.md:3). Every card's rows wear the
     * one registered `feed.menuSheet`, so only the card the reader asked from
     * ever has its sheet standing — two cards' rows are never on screen as one.
     */
    @Test
    fun onlyTheAskingCardsSheetStandsOverTheFeed() {
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"), testPost("p2"))),
            viewerId = "someone-else",
        )
        compose.onAllNodesWithTag("feed.menuSheet").assertCountEquals(0)
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onAllNodesWithTag("feed.menuSheet").assertCountEquals(1)
        compose.onAllNodesWithTag("feed.menuSheet.cite").assertCountEquals(1)
    }

    private fun renderRemovedFeedCard(viewerId: String) = renderFeed(
        FeedUiState(
            loading = false,
            posts = listOf(testPost("p1").copy(content = ModeratedField(null, FieldStatus.REDACTED))),
        ),
        viewerId = viewerId,
    )

    private fun menuTops(rows: List<String>) =
        rows.map { compose.onNodeWithTag("feed.menuSheet.$it").fetchSemanticsNode().boundsInRoot.top }

    /**
     * THE OWN REMOVED POST KEEPS ITS ⋮ (FeedRemoved.md:9, FeedRemovedMenuOwn.md:3,
     * :5): Save, Cite, Cited by, Opinions on this, License terms — the own
     * menu less Edit, Mark as sensitive and Remove.
     */
    @Test
    fun anOwnRemovedCardKeepsItsMenuLessEditSensitiveAndRemove() {
        renderRemovedFeedCard(viewerId = "author-1")
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        assertThat(menuTops(listOf("save", "cite", "citedBy", "opinions", "license"))).isInStrictOrder()
        listOf("edit", "markSensitive", "remove", "hide", "report").forEach {
            compose.onNodeWithTag("feed.menuSheet.$it").assertDoesNotExist()
        }
    }

    /**
     * ANOTHER'S REMOVED POST: THE READER'S MENU WHOLE (FeedRemovedMenu.md:3, :5),
     * Hide with the author's handle, Report at the sheet tail.
     */
    @Test
    @Config(qualifiers = "w411dp-h891dp")
    fun anothersRemovedCardKeepsTheReadersMenuWhole() {
        renderRemovedFeedCard(viewerId = "someone-else")
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        val rows = listOf("save", "cite", "hide", "citedBy", "opinions", "license", "report")
        assertThat(menuTops(rows)).isInStrictOrder()
        listOf("edit", "markSensitive", "remove").forEach {
            compose.onNodeWithTag("feed.menuSheet.$it").assertDoesNotExist()
        }
    }

    // -- The post edit (EditCompose family) --

    private fun renderComposer(
        state: PostEditUiState,
        onSubmit: () -> Unit = {},
        onOpenSensitive: () -> Unit = {},
        onCloseSensitive: () -> Unit = {},
        onSensitiveChange: (Boolean) -> Unit = {},
        onSensitiveReasonChange: (String) -> Unit = {},
        onTagInputChange: (String) -> Unit = {},
        onAddTag: () -> Unit = {},
        onRemoveTag: (String) -> Unit = {},
        onTuneTag: (String) -> Unit = {},
        onDoneTuningTag: () -> Unit = {},
        onTagRelevanceChange: (String, Double) -> Unit = { _, _ -> },
        onTagConfidenceChange: (String, Double) -> Unit = { _, _ -> },
        onUndoTagWithdrawal: (String) -> Unit = {},
        onOpenFinder: () -> Unit = {},
        onCloseFinder: () -> Unit = {},
        onFinderQueryChange: (String) -> Unit = {},
        onPickReference: (ReferenceCandidateRow) -> Unit = {},
        onRemoveReference: (String) -> Unit = {},
        onTuneReference: (String) -> Unit = {},
        onDoneTuningReference: () -> Unit = {},
        onReferenceRelevanceChange: (String, Double) -> Unit = { _, _ -> },
        onReferenceSupportChange: (String, Double) -> Unit = { _, _ -> },
        onOpenActs: () -> Unit = {},
        keyCard: @Composable () -> Unit = {},
    ) {
        compose.setContent {
            PostEditScreen(
                state = state,
                actions = PostEditActions(
                    onOpenSensitive = onOpenSensitive,
                    onCloseSheet = onCloseSensitive,
                    onSensitiveChange = onSensitiveChange,
                    onSensitiveReasonChange = onSensitiveReasonChange,
                    onTagInputChange = onTagInputChange,
                    onAddTag = onAddTag,
                    onRemoveTag = onRemoveTag,
                    onTuneTag = onTuneTag,
                    onDoneTuningTag = onDoneTuningTag,
                    onTagRelevanceChange = onTagRelevanceChange,
                    onTagConfidenceChange = onTagConfidenceChange,
                    onUndoTagWithdrawal = onUndoTagWithdrawal,
                    onOpenFinder = onOpenFinder,
                    onCloseFinder = onCloseFinder,
                    onFinderQueryChange = onFinderQueryChange,
                    onPickReference = onPickReference,
                    onRemoveReference = onRemoveReference,
                    onTuneReference = onTuneReference,
                    onDoneTuningReference = onDoneTuningReference,
                    onReferenceRelevanceChange = onReferenceRelevanceChange,
                    onReferenceSupportChange = onReferenceSupportChange,
                    onOpenActs = onOpenActs,
                    onSign = onSubmit,
                ),
                keyCard = keyCard,
            )
        }
    }

    /** EditCompose.md: without the key, the key-absent seal stands in the commit's place. */
    @Test
    fun theKeyAbsentSealTakesTheCommitsPlace() {
        renderComposer(
            PostEditUiState(postId = "p1", body = "Salt maps", keyAbsent = true),
            keyCard = {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("key_banner"),
                )
            },
        )
        compose.onNodeWithTag("key_banner").assertExists()
        compose.onNode(isNode("postEdit.sign")).assertDoesNotExist()
    }

    /**
     * HT-18. A media post's body IS its gallery, so its edit shows the
     * picked row — the whole row opens Show all — and draws no words field.
     */
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "+h1600dp")
    @Test
    fun aMediaPostsEditShowsItsPickedRowInsteadOfAWordsField() {
        renderComposer(
            PostEditUiState(
                postId = "p1",
                gallery = EditGallery.of(
                    listOf(
                        MediaAssetView(
                            id = "m1",
                            url = "https://media/m1",
                            altText = "A salt crust",
                            status = FieldStatus.NORMAL,
                            aspectRatio = 4f / 5f,
                            mimeType = "image/webp",
                        ),
                    ),
                ),
            ),
        )
        compose.onNode(isNode("postEdit.body.mediaRow")).performScrollTo().assertExists()
        compose.onNodeWithTag("postEdit.body.rule").performScrollTo().assertExists()
        compose.onNodeWithTag("postEdit.description.input").performScrollTo().assertExists()
        compose.onNodeWithTag("postEdit.body.words.input").assertDoesNotExist()
    }

    /** EditWords.md:7 — a words post keeps its field, and carries no description field. */
    @Test
    fun theWordsEditCarriesATitleAndNoDescriptionField() {
        renderComposer(PostEditUiState(postId = "p1", body = "Salt maps", description = "left over"))
        compose.onNodeWithTag("postEdit.body.words.input").assertExists()
        compose.onNodeWithTag("postEdit.title.input").assertExists()
        compose.onNodeWithTag("postEdit.description.input").assertDoesNotExist()
        compose.onNode(isNode("postEdit.body.mediaRow")).assertDoesNotExist()
    }

    /** EditWords.md: past 5,000 characters the board's own line stands under the body. */
    @Test
    fun theWordsCapLineStandsUnderTheBody() {
        renderComposer(PostEditUiState(postId = "p1", body = "x".repeat(5001), recordStaged = true))
        compose.onNodeWithText(WORDS_OVER_CAP_LINE).performScrollTo().assertExists()
        compose.onNode(isNode("postEdit.sign")).assertIsNotEnabled()
    }

    // THE EDIT SURFACE'S OWN SENSITIVE ROW (`_shared.jsx:1390`), where the
    // menu's `Mark as sensitive` lands.
    @Test
    fun theSensitiveRowReadsTheMarkItStands() {
        renderComposer(PostEditUiState(postId = "p1", body = "Salt maps"))
        compose.onNodeWithTag("postEdit.facts.sensitive").performScrollTo().assertExists()
        compose.onNodeWithText("Sensitive").assertExists()
        compose.onNodeWithText("Not marked").assertExists()
        compose.onNodeWithText("Mark").assertExists()
    }

    @Test
    fun aMarkedPostsRowSaysSoAndOffersTheChange() {
        renderComposer(PostEditUiState(postId = "p1", body = "Salt maps", sensitive = true))
        compose.onNodeWithTag("postEdit.facts.sensitive").performScrollTo().assertExists()
        compose.onNodeWithText("Marked").assertExists()
        compose.onNodeWithText("Change").assertExists()
    }

    /** The row's action asks for the sheet; it never marks by itself. */
    @Test
    fun theSensitiveRowsActionAsksForTheSheet() {
        var opened = 0
        renderComposer(PostEditUiState(postId = "p1", body = "Salt maps"), onOpenSensitive = { opened++ })
        compose.onNodeWithText("Mark").performScrollTo().performClick()
        assertThat(opened).isEqualTo(1)
    }

    /** It is the seal's own sheet — one sheet for every surface that marks (ruling 42). */
    @Test
    fun theOpenMarkIsTheSealsOwnSheet() {
        renderComposer(PostEditUiState(postId = "p1", body = "Salt maps", sensitiveOpen = true))
        compose.onNodeWithTag("post_edit_sensitive_sheet").assertExists()
        compose.onNodeWithTag("post_edit_sensitive_switch").assertExists()
    }

    /** EditCompose.md: the License row shows the license as signed, with the lock and no action. */
    @Test
    fun theLicenseRowShowsTheLicenseAsSignedLocked() {
        renderComposer(
            PostEditUiState(postId = "p1", body = "Salt maps", license = LicenseChoice(1.0, 0.0)),
        )
        compose.onNodeWithTag("postEdit.facts.license.value").performScrollTo()
            .assertTextContains("Credit always · Not logged")
        compose.onNodeWithContentDescription("The license never changes").assertExists()
        compose.onNodeWithTag("license_attribution_none").assertDoesNotExist()
    }

    /** F2: a refusal reaches the reader in the server's own words. */
    @Test
    fun aRefusalIsShownVerbatim() {
        renderComposer(PostEditUiState(postId = "p1", body = "b", refusal = "`x y` is not a legal topic name"))
        compose.onNodeWithTag("post_edit_problem").performScrollTo()
            .assertTextContains("`x y` is not a legal topic name")
    }

    /**
     * EditCompose.md: the notice You've reached the signing limit takes the commit's
     * place AND the notice's fact ends Nothing was signed — your edit
     * is still here. AND the way out reads Not now AND NEVER the notice says a
     * draft is kept AND NEVER Retry appears.
     */
    @Test
    fun theWriteRuleNoticeTakesTheCommitsPlace() {
        renderComposer(PostEditUiState(postId = "p1", body = "b", recordStaged = true, writeRuleRefused = true))
        compose.onNodeWithTag("post_edit_write_rule").assertExists()
        compose.onNodeWithText("You've reached the signing limit").assertExists()
        compose.onNodeWithText(EDIT_WRITE_RULE_FACT).assertExists()
        assertThat(EDIT_WRITE_RULE_FACT).endsWith("Nothing was signed — your edit is still here.")
        compose.onNodeWithTag("post_edit_not_now").assertTextContains("Not now")
        compose.onNodeWithText("draft", substring = true).assertDoesNotExist()
        compose.onNode(isNode("postEdit.sign")).assertDoesNotExist()
        compose.onNodeWithText("Retry").assertDoesNotExist()
    }

    /** EditCompose.md: a press while the signing is out is refused, and Sign the edit never dims. */
    @Test
    fun aPressWhileSigningIsRefusedAndNeverDims() {
        var signs = 0
        renderComposer(
            PostEditUiState(postId = "p1", body = "b", recordStaged = true, submitting = true),
            onSubmit = { signs++ },
        )
        compose.onNode(isNode("postEdit.sign")).assertIsEnabled().performClick()
        assertThat(signs).isEqualTo(0)
    }

    // -- Post detail --

    /**
     * THE THREAD IS A SHEET (`_shared.jsx:1247-1257`): a test that reads it
     * opens it the way a reader does — through the affordance row's count.
     */
    private fun openComments() {
        compose.onNodeWithTag("postDetail.card.actionRow.comments").performClick()
        // The sheet animates in, so the thread's composition is not finished
        // when the click returns — a test that reads state rather than nodes
        // has no other sync point.
        compose.waitForIdle()
    }

    private fun renderDetail(
        state: DetailFixture,
        viewerId: String? = null,
        signedIn: Boolean? = true,
        onEdit: (String) -> Unit = {},
        onOpenActor: (String) -> Unit = {},
        onOpenTopic: (String) -> Unit = {},
        onSignInOrJoin: () -> Unit = {},
        onRefresh: () -> Unit = {},
        onLoadMoreComments: () -> Unit = {},
        onLoadMoreReplies: (com.cogra.domain.CommentView) -> Unit = {},
        onAddComment: () -> Unit = {},
        onReplyTo: (com.cogra.domain.CommentView) -> Unit = {},
        onEditComment: (com.cogra.domain.CommentView) -> Unit = {},
        onStance: (String, String) -> Unit = { _, _ -> },
        onReference: (String) -> Unit = {},
        onShare: (String) -> Unit = {},
        onOpenPost: (String) -> Unit = {},
        onCommentsDepart: (CommentsScroll) -> Unit = {},
        references: ReferenceReads = ReferenceReads(),
    ) {
        compose.setContent {
            CompositionLocalProvider(LocalReferenceReads provides references) {
                // The license sheet the comment menus raise stands OUTSIDE the
                // thread's own window, exactly as `CommentsSheetRoute` holds it.
                var licenseShown by remember { mutableStateOf<LicenseChoice?>(null) }
                PostDetailScreen(
                    stanceControl = { target, tag, _ -> onStance(target, tag) },
                    state = state.detail,
                    viewerId = viewerId,
                    onRefresh = onRefresh,
                    onEdit = onEdit,
                    onOpenActor = onOpenActor,
                    onOpenPost = onOpenPost,
                    onOpenTopic = onOpenTopic,
                    onReference = onReference,
                    onShare = onShare,
                    onReveal = { _, _ -> },
                    onBack = {},
                    // The sheet is its own state holder now, so the detail
                    // test drives it as the app does: through the slot, with
                    // the thread's own state beside the post's.
                    commentsSheet = { onDismiss ->
                        CommentsSheet(
                            state = state.comments,
                            viewerId = viewerId,
                            signedIn = signedIn,
                            onDismiss = onDismiss,
                            onLoadMoreComments = onLoadMoreComments,
                            onAddComment = onAddComment,
                            onReplyTo = onReplyTo,
                            onEditComment = onEditComment,
                            onCommentSignedShown = {},
                            onLoadMoreReplies = onLoadMoreReplies,
                            onReveal = { _, _ -> },
                            onOpenActor = onOpenActor,
                            onOpenTopic = onOpenTopic,
                            onOpenPost = {},
                            onReference = onReference,
                            onLicense = { licenseShown = it },
                            onSignInOrJoin = onSignInOrJoin,
                            onDepart = onCommentsDepart,
                            stanceControl = { target, tag, _ -> onStance(target, tag) },
                        )
                    },
                )
                // Stacked, as `CommentsSheetRoute` mounts it: only a COMMENT's
                // terms reach this mount, and they stand over the thread's own
                // sheet (design/readme.md:2364).
                licenseShown?.let { license ->
                    LicenseSheet(
                        license = license,
                        onDismiss = { licenseShown = null },
                        stacked = true,
                        node = POST_DETAIL / "licenseSheet",
                    )
                }
            }
        }
    }

    /**
     * A detail surface and the thread its sheet stands on.
     *
     * The two are separate state holders since the sheet became the one
     * comments surface and took its thread with it — but a test that
     * renders a post WITH comments is describing both, so the fixture
     * builds both from the one call the tests already make.
     */
    private data class DetailFixture(val detail: PostDetailUiState, val comments: CommentsUiState)

    private fun detailFixture(
        loading: Boolean = true,
        refreshing: Boolean = false,
        post: PostView? = null,
        includePending: Boolean = true,
        notFound: Boolean = false,
        transportFault: TransportFault? = null,
        reveals: Map<String, SensitiveMark> = emptyMap(),
        comments: List<com.cogra.domain.CommentView> = emptyList(),
        commentsEndCursor: String? = null,
        commentsHaveMore: Boolean = false,
        loadingMore: Boolean = false,
        commentSigned: Boolean = false,
        replyThreads: Map<String, ReplyThread> = emptyMap(),
    ) = DetailFixture(
        detail = PostDetailUiState(
            loading = loading,
            refreshing = refreshing,
            post = post,
            includePending = includePending,
            notFound = notFound,
            transportFault = transportFault,
            reveals = reveals,
        ),
        comments = CommentsUiState(
            // A fixture describes a thread that has ARRIVED: the tests
            // that care about the read being out say so through the
            // sheet's own state instead.
            loading = false,
            comments = comments,
            total = comments.size,
            endCursor = commentsEndCursor,
            hasMore = commentsHaveMore,
            loadingMore = loadingMore,
            includePending = includePending,
            transportFault = transportFault,
            reveals = reveals,
            commentSigned = commentSigned,
            replyThreads = replyThreads,
        ),
    )

    // Post cards, the post itself, and every comment carry the stance
    // control (design.md §6), each on its own target.
    @Test
    fun everyPostCardCarriesAStanceControlForItsOwnPost() {
        val stanced = mutableListOf<Pair<String, String>>()
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"), testPost("p2"))),
            onStance = { target, tag -> stanced += target to tag },
        )
        assertThat(stanced).containsExactly(
            "p1" to "feed_post_p1",
            "p2" to "feed_post_p2",
        )
    }

    /**
     * A taller device than the default: the assertion needs every
     * comment composed, and a `LazyColumn` composes only its window.
     * The detail's header grew a reference row and a Reference action,
     * so the default viewport no longer reaches the second comment.
     */
    @Config(qualifiers = "+h1600dp")
    @Test
    fun theDetailCarriesAStanceControlForThePostAndForEveryComment() {
        val stanced = mutableListOf<String>()
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(testComment("c1"), testComment("c2")),
            ),
            onStance = { target, _ -> stanced += target },
        )
        openComments()
        assertThat(stanced).containsExactly("p1", "c1", "c2")
    }

    @Test
    fun thePostAndItsThreadRender() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(testComment("c1")),
            ),
        )
        openComments()
        compose.onNodeWithTag("detail_body").assertExists()
        compose.onNodeWithTag(threadCard("c1")).assertExists()
        compose.onNodeWithTag("detail_no_comments").assertDoesNotExist()
    }

    /**
     * CR-01: the thread stands in a sheet the affordance row's count raises
     * (`_shared.jsx:1247-1257`, and graph.json's `comment count` edges), not
     * as a second half of the page.
     */
    @Test
    fun theThreadStandsInASheetTheCountRaises() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(testComment("c1")),
            ),
        )
        compose.onNodeWithTag("postDetail.threadSheet").assertDoesNotExist()
        compose.onNodeWithTag(threadCard("c1")).assertDoesNotExist()
        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").assertDoesNotExist()
        openComments()
        compose.onNodeWithTag("postDetail.threadSheet").assertExists()
        compose.onNodeWithTag(threadCard("c1")).assertExists()
        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").assertExists()
    }

    /**
     * THE TALLEST CLASS, PINNED AT THE CEILING (jakob's ruling, the
     * sheets-and-video round, 2026-09-22 — design/readme.md §13, and
     * `BottomSheet.jsx`'s `tallest`): the thread stands a 72dp sliver below
     * the top of the safe area and never enters it.
     */
    @Test
    fun theThreadStandsAtTheSheetCeiling() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = List(30) { testComment("c$it") },
            ),
        )
        openComments()

        // A `ModalBottomSheet` is its OWN window and its own root: the sheet
        // is measured inside that root, against the tallest of the
        // composition's roots (the full window in the sandbox).
        val screen = compose.onAllNodes(isRoot()).fetchSemanticsNodes().maxOf { it.size.height }
        val sheet = compose.onNodeWithTag("postDetail.threadSheet").fetchSemanticsNode()
        val sliver = with(compose.density) { SheetCeilingSliver.roundToPx() }

        // Pinned AT the ceiling, not merely held under it: the thread is the
        // tallest class, so its height IS the room below the sliver.
        assertThat(sheet.size.height.toFloat()).isWithin(1f).of((screen - sliver).toFloat())
        // …and RISEN to that ceiling from the bottom edge, not hung from the
        // window's top. A height fixed on the sheet's own modifier collapsed
        // Material's expanded anchor to zero, and the sheet covered the
        // status bar with a sliver-sized gap at its foot — the foot stands on
        // the window's foot, gapless, and the top edge stays out of the
        // sliver.
        assertThat(sheet.positionInRoot.y + sheet.size.height).isWithin(1f).of(screen.toFloat())
        assertThat(sheet.positionInRoot.y).isWithin(1f).of(sliver.toFloat())
    }

    /**
     * A SHEET AT THE CEILING TAKES THE ROOM FROM ITS LIST. The thread cannot
     * grow — it is pinned — so the composer's foot keeps its own height and
     * the list ends where the foot begins: any room the foot takes comes out
     * of the thread above it, never out of the foot's own reach.
     */
    @Test
    fun theThreadsFootKeepsItsRoomAndTheListYieldsIt() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = List(30) { testComment("c$it") },
            ),
        )
        openComments()

        val sheet = compose.onNodeWithTag("postDetail.threadSheet").getUnclippedBoundsInRoot()
        val list = compose.onNodeWithTag("comments_list").getUnclippedBoundsInRoot()
        val foot = compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").getUnclippedBoundsInRoot()

        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").assertIsDisplayed()
        assertThat(list.bottom.value).isAtMost(foot.top.value)
        assertThat(foot.bottom.value).isAtMost(sheet.bottom.value)
    }

    /**
     * THE LIST RUNS INTO THE COMPOSER FOOT WITH NO GAP (`_shared.jsx`
     * CommentsSheet, the master's sheet column at `gap: 0`; the tallest class
     * stacks its children with no gap): from the list's end to the field
     * stand only the foot's hairline and its own 12.
     */
    @Test
    fun theThreadsListMeetsItsFootWithNoGap() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = List(30) { testComment("c$it") },
            ),
        )
        openComments()

        val list = compose.onNodeWithTag("comments_list").getUnclippedBoundsInRoot()
        val foot = compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").getUnclippedBoundsInRoot()

        // The hairline (1) and the field's own 12 above it, nothing else.
        assertThat((foot.top - list.bottom).value).isWithin(0.5f).of(13f)
    }

    /**
     * THE SHEET IS THE ONE COMMENTS SURFACE (jakob 2026-09-15): a feed
     * card's count raises the same thread the detail's does, and raises
     * it FULL-FUNCTION — the composer's door and every comment's own
     * affordances, not a read-only preview.
     *
     * The card's TAP still opens the post; only the count raises the
     * thread, which is the master's own split.
     */
    @Test
    fun aFeedCardsCommentCountRaisesTheSameThreadTheDetailDoes() {
        val opened = mutableListOf<String>()
        val raised = mutableListOf<String>()
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            onOpenPost = { opened += it },
            thread = CommentsUiState(loading = false, comments = listOf(testComment("c1"))),
            onThreadRaised = { raised += it },
            viewerId = "viewer",
        )
        compose.onNodeWithTag("postDetail.threadSheet").assertDoesNotExist()

        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.comments").performClick()
        compose.waitForIdle()

        assertThat(raised).containsExactly("p1")
        // The count raised the thread rather than navigating away.
        assertThat(opened).isEmpty()
        compose.onNodeWithTag("postDetail.threadSheet").assertExists()
        compose.onNodeWithTag(threadCard("c1")).assertExists()
        // Full-function: the composer's door and the comment's own ⋮.
        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").assertExists()
        compose.onNodeIn(threadCard("c1"), threadPart("menu")).assertExists()
        compose.onNodeIn(threadCard("c1"), threadPart("actionRow.reply")).assertExists()
    }

    /**
     * THE READER COMES BACK WHERE THEY LEFT (jakob 2026-09-15). Signing a
     * reply is a round trip through a destination, so the sheet is drawn
     * again from nothing — and the place it was left in is half of what
     * the return carries.
     */
    @Config(qualifiers = "+h1600dp")
    @Test
    fun theSheetComesBackWhereTheReaderLeftIt() {
        val comments = (1..12).map { testComment("c$it") }
        var restored = 0
        renderSheet(
            CommentsUiState(loading = false, comments = comments),
            restoreTo = CommentsScroll(index = 9, offset = 0),
            onRestored = { restored += 1 },
        )
        compose.waitForIdle()

        // The thread stands at the comment the reader was looking at, not
        // at the top it would otherwise be drawn from.
        compose.onNodeWithTag(threadCard("c10")).assertIsDisplayed()
        compose.onNodeWithTag(threadCard("c1")).assertIsNotDisplayed()
        // And the place is consumed, so it cannot jump a second time.
        assertThat(restored).isEqualTo(1)
    }

    /** A thread that came back empty consumes the place all the same. */
    @Test
    fun anEmptyThreadStillConsumesThePlaceItCameBackWith() {
        var restored = 0
        renderSheet(
            CommentsUiState(loading = false, comments = emptyList()),
            restoreTo = CommentsScroll(index = 4, offset = 0),
            onRestored = { restored += 1 },
        )
        compose.waitForIdle()

        compose.onNodeWithTag("detail_no_comments").assertExists()
        assertThat(restored).isEqualTo(1)
    }

    /** No noun and no Retry beside it: the house long line (copy-voice, *No answer at all*). */
    @Test
    fun aThreadThatCannotLoadSaysTheHouseLongLine() {
        renderSheet(CommentsUiState(loading = false, comments = emptyList(), transportFault = TransportFault.REFRESH))

        compose.onNodeWithTag("comments_transport_error")
            .assertTextEquals("Can't reach the server. Check your connection and try again.")
        compose.onNodeWithTag("detail_no_comments").assertDoesNotExist()
    }

    /**
     * …and the place is reported on the way OUT, by the only thing that
     * knows it. Every door out of the thread reports it: the composer is
     * reached from a comment's Reply and from the foot's entry row alike.
     */
    @Test
    fun everyDoorIntoTheComposerReportsTheReadersPlaceFirst() {
        val departures = mutableListOf<CommentsScroll>()
        var replied = 0
        renderSheet(
            CommentsUiState(loading = false, comments = listOf(testComment("c1"))),
            onDepart = { departures += it },
            onReplyTo = { replied += 1 },
        )
        compose.onNodeIn(threadCard("c1"), threadPart("actionRow.reply")).performClick()
        compose.waitForIdle()
        assertThat(departures).hasSize(1)
        assertThat(replied).isEqualTo(1)

        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").performClick()
        compose.waitForIdle()
        assertThat(departures).hasSize(2)
    }

    /** The sheet on its own, as both surfaces mount it. */
    private fun renderSheet(
        state: CommentsUiState,
        restoreTo: CommentsScroll? = null,
        onRestored: () -> Unit = {},
        onDepart: (CommentsScroll) -> Unit = {},
        onReplyTo: (com.cogra.domain.CommentView) -> Unit = {},
        onAddComment: () -> Unit = {},
        viewerId: String? = "viewer",
    ) {
        compose.setContent {
            CommentsSheet(
                state = state,
                viewerId = viewerId,
                signedIn = true,
                onDismiss = {},
                onLoadMoreComments = {},
                onAddComment = onAddComment,
                onReplyTo = onReplyTo,
                onEditComment = {},
                onCommentSignedShown = {},
                onLoadMoreReplies = {},
                onReveal = { _, _ -> },
                onOpenActor = {},
                onOpenTopic = {},
                onOpenPost = {},
                onReference = {},
                onLicense = {},
                onSignInOrJoin = {},
                onDepart = onDepart,
                restoreTo = restoreTo,
                onRestored = onRestored,
            )
        }
    }

    // Pull-to-refresh belongs to the top of the thread: a reader
    // correcting upward from the middle of a long post is scrolling,
    // not asking for a re-read.
    //
    // NATIVE GRAPHICS, or there is no long post: Robolectric's default
    // draw path measures text to nothing, so the body below would lay out
    // shorter than the screen and the swipes would move a list already at
    // both ends of itself (the same reason the gallery test asks for it).
    // The premise is asserted below rather than assumed, because a list
    // that cannot scroll makes the correction a pull FROM the top — which
    // is the gesture that SHOULD refresh.
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Test
    fun anUpwardDragAwayFromTheTopScrollsInsteadOfRefreshing() {
        var refreshes = 0
        renderDetail(
            detailFixture(
                loading = false,
                // A post long enough to scroll: the thread stands in its own
                // sheet now, so the page's own length is the post's.
                post = testPost("p1", body = "Body p1. ".repeat(400)),
            ),
            onRefresh = { refreshes++ },
        )
        // Down the post, well past the header…
        val titleAtRest = compose.onNodeWithTag("postDetail.card.title").getUnclippedBoundsInRoot().top
        repeat(3) {
            compose.onNodeWithTag("detail_list").performTouchInput { swipeUp() }
        }
        // …which is the premise the rest of this test rests on, so it is
        // asserted rather than assumed: a list that never moved would make
        // the correction below a pull from the top, which SHOULD refresh.
        val titleScrolled = compose.onNodeWithTag("postDetail.card.title").getUnclippedBoundsInRoot().top
        assertThat(titleScrolled.value).isLessThan(titleAtRest.value)
        // …then a correction back up that the thread itself absorbs.
        compose.onNodeWithTag("detail_list").performTouchInput {
            down(center)
            moveBy(Offset(0f, 200f))
            advanceEventTime(250)
            up()
        }
        assertThat(refreshes).isEqualTo(0)
    }

    // THE DETAIL'S BAR IS PINNED (jakob 2026-09-15). Collapsing the top is
    // the reading roots' motion, not every page's: this bar carries the
    // post's one menu and its way back (`_shared.jsx:341-346` — the card's
    // own ⋮ yields here), so a bar that left with the scroll would take
    // every act on the post off screen mid-read.
    @Test
    fun theDetailsTopBarStaysPutUnderScroll() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1", body = "Body p1. ".repeat(400)),
            ),
        )
        val before = compose.onNodeWithTag("postDetail.header.menu").getUnclippedBoundsInRoot()
        repeat(3) {
            compose.onNodeWithTag("detail_list").performTouchInput { swipeUp() }
        }
        compose.onNodeWithTag("postDetail.header.menu").assertIsDisplayed()
        compose.onNodeWithTag("postDetail.header.back").assertIsDisplayed()
        val after = compose.onNodeWithTag("postDetail.header.menu").getUnclippedBoundsInRoot()
        assertThat(after.top.value).isEqualTo(before.top.value)
    }

    // Landing is per node: a landed post can carry a comment that is
    // still settling, and the marker follows the node it belongs to.
    @Test
    fun theSettlingMarkerFollowsTheNodeThatIsPending() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1", landing = Landing.landed(2)),
                comments = listOf(
                    testComment("c1", landing = Landing.Pending),
                    testComment("c2", landing = Landing.landed(2)),
                ),
            ),
        )
        openComments()
        compose.onNodeWithTag("detail_pending").assertDoesNotExist()
        compose.onNodeIn(threadCard("c1"), "postDetail.threadSheet.commentCard.pending", useUnmergedTree = true)
            .assertExists()
        compose.onNodeWithTag(threadCard("c1")).assertExists()
        compose.onNodeIn(threadCard("c2"), "postDetail.threadSheet.commentCard.pending", useUnmergedTree = true)
            .assertDoesNotExist()
    }

    @Test
    fun aPendingPostIsMarkedOnItsDetail() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1", landing = Landing.Pending),
                comments = emptyList(),
            ),
        )
        compose.onNodeWithTag("detail_pending").assertExists()
        compose.onNodeWithTag("detail_body").assertExists()
    }

    // Enforcement inside CoGra reduces to honest display
    // (platform-guidelines.md §5), so the qualifiers ride the post and
    // every comment on the read surface.
    // THE TERMS ARE NEVER A STATE OF THE CARD (`ReaderPostMenu.jsx:27-29`):
    // the license is a rare read, so it arrives from the menu in a sheet over
    // the surface the reader asked from.
    @Test
    fun theLicenseLeavesThePostAndEveryCommentForTheMenusSheet() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1", license = LicenseChoice(attribution = 1.0, provenance = 0.0)),
                comments = listOf(testComment("c1")),
            ),
        )
        openComments()
        compose.onNodeWithTag("detail_license_terms").assertDoesNotExist()
        compose.onNodeWithTag("comment_license_terms_c1").assertDoesNotExist()

        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.license").performClick()
        compose.onNodeWithTag("postDetail.licenseSheet").assertExists()
        compose.onNodeWithTag("postDetail.licenseSheet.dragHandle", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("postDetail.licenseSheet.terms").assertExists()
        // The legacy tags are retired: the registered paths are the only names.
        compose.onNodeWithTag("license_sheet").assertDoesNotExist()
        compose.onNodeWithTag("license_sheet_terms").assertDoesNotExist()
    }

    /** The terms' two rows are the registered keyed `axis` (`credit`, `public-record-of-use`). */
    @Test
    fun theDetailsLicenseRowsAreTheRegisteredAxes() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1", license = LicenseChoice(attribution = 1.0, provenance = 0.0)),
            ),
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.license").performClick()
        assertAxisRows("postDetail", "Required for every use", "Not logged")
    }

    private fun assertAxisRows(prefix: String, creditValue: String, recordValue: String) {
        val axis = "$prefix.licenseSheet.terms.axis"
        listOf(
            Triple("credit", "Credit", creditValue),
            Triple("public-record-of-use", "Public record of use", recordValue),
        ).forEach { (key, label, value) ->
            compose.onNodeWithTag("$axis:$key").assertExists()
            compose.onNode(hasTestTag("$axis.label") and hasAnyAncestor(hasTestTag("$axis:$key")))
                .assertTextEquals(label)
            compose.onNode(hasTestTag("$axis.value") and hasAnyAncestor(hasTestTag("$axis:$key")))
                .assertTextEquals(value)
        }
    }

    // THE READER'S READINGS, not the author's (`LicenseChooser.jsx:36-49`).
    // The chooser's hints told a reuser they were owed the credit they in fact
    // owe; the block addresses the reuser, and both axes always stand.
    @Test
    fun theLicenseBlockSpeaksToTheReuserOnBothAxes() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1", license = LicenseChoice(attribution = 1.0, provenance = 0.0)),
            ),
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.license").performClick()

        compose.onNodeWithText("Credit").assertExists()
        compose.onNodeWithText("Required for every use").assertExists()
        // The zero axis still stands: a dropped row would read as a shorter
        // license rather than a term that obliges nothing.
        compose.onNodeWithText("Public record of use").assertExists()
        compose.onNodeWithText("Not logged").assertExists()
        // Never the author's voice.
        compose.onNodeWithText("Every use credits the maker.").assertDoesNotExist()
    }

    /** Both axes at zero is the one reading readers have a word for. */
    @Test
    fun theBothAxesZeroPairIsNamedOnTheCaptionLine() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1", license = LicenseChoice(attribution = 0.0, provenance = 0.0)),
            ),
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.license").performClick()
        compose.onNodeWithTag("postDetail.licenseSheet.terms.publicDomain").assertExists()
        compose.onNodeWithTag("license_sheet_terms_public_domain").assertDoesNotExist()
        // The rows below still spell what it means.
        compose.onNodeWithText("Not required").assertExists()
        compose.onNodeWithText("Not logged").assertExists()
    }

    /** The rows are `READER_POST_MENU` (`_shared.jsx:376`). */
    @Test
    fun aNonCreatorGetsTheReaderMenuAndNoEditRow() {
        renderDetail(
            detailFixture(loading = false, post = testPost("p1")),
            viewerId = "someone-else",
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.save").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.cite").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.hide").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.license").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.edit").assertDoesNotExist()
        compose.onNodeWithTag("postDetail.menuSheet.remove").assertDoesNotExist()
    }

    /**
     * The rows are `OWN_POST_MENU` (`_shared.jsx:421-428`). Cite takes the
     * reader menu's own position, second, so the thumb finds one row in one
     * place on every menu that has it.
     */
    @Test
    fun theCreatorGetsTheOwnPostMenuAndEditOpensFromIt() {
        var editing: String? = null
        renderDetail(
            detailFixture(loading = false, post = testPost("p1")),
            viewerId = "author-1",
            onEdit = { editing = it },
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.save").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.cite").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.markSensitive").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.remove").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.license").assertExists()
        // A reader's rows are not on an author's menu.
        compose.onNodeWithTag("postDetail.menuSheet.hide").assertDoesNotExist()

        val save = compose.onNodeWithTag("postDetail.menuSheet.save").getUnclippedBoundsInRoot().top
        val cite = compose.onNodeWithTag("postDetail.menuSheet.cite").getUnclippedBoundsInRoot().top
        val edit = compose.onNodeWithTag("postDetail.menuSheet.edit").getUnclippedBoundsInRoot().top
        val sensitive = compose.onNodeWithTag("postDetail.menuSheet.markSensitive").getUnclippedBoundsInRoot().top
        val remove = compose.onNodeWithTag("postDetail.menuSheet.remove").getUnclippedBoundsInRoot().top
        val license = compose.onNodeWithTag("postDetail.menuSheet.license").getUnclippedBoundsInRoot().top
        assertThat(save.value).isLessThan(cite.value)
        assertThat(cite.value).isLessThan(edit.value)
        assertThat(edit.value).isLessThan(sensitive.value)
        assertThat(sensitive.value).isLessThan(remove.value)
        assertThat(remove.value).isLessThan(license.value)

        compose.onNodeWithTag("postDetail.menuSheet.edit").performClick()
        assertThat(editing).isEqualTo("p1")
    }

    // SENSITIVE STAYS IN EDIT (jakob 2026-09-14): marking a published post is
    // always a signed action changing it, so the row is a door into the edit
    // flow — the intentioned one beside Edit's general one.
    @Test
    fun markAsSensitiveIsADoorIntoTheEditFlow() {
        var editing: String? = null
        renderDetail(
            detailFixture(loading = false, post = testPost("p1")),
            viewerId = "author-1",
            onEdit = { editing = it },
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.markSensitive").performClick()
        assertThat(editing).isEqualTo("p1")
    }

    // THE COMMENT'S ROWS (CommentMenu.md:7, :9): someone else's comment carries
    // Hide with its author's handle, in the post menu's slot after Cite.
    @Test
    fun anothersCommentCarriesSaveCiteHideCitedByOpinionsAndLicense() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(testComment("c1")),
            ),
        )
        openComments()
        compose.onNodeIn(threadCard("c1"), threadPart("menu")).performClick()
        compose.onNodeWithTag("postDetail.menuSheet.save").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.cite").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.citedBy").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.opinions").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.license").assertExists()
        val cite = compose.onNodeWithTag("postDetail.menuSheet.cite").fetchSemanticsNode().boundsInRoot.top
        val hide = compose.onNodeWithTag("postDetail.menuSheet.hide").fetchSemanticsNode().boundsInRoot.top
        val citedBy = compose.onNodeWithTag("postDetail.menuSheet.citedBy").fetchSemanticsNode().boundsInRoot.top
        assertThat(listOf(cite, hide, citedBy)).isInStrictOrder()
    }

    // IT IS DRAWN STACKED ON PURPOSE (`CommentMenu.jsx:18-23`): the thread
    // already lives in a sheet, so the comment's own menu is a sheet on a
    // sheet — both stand at once (design/readme.md:2364). The tonal rung
    // itself is pinned in SheetContainerColorTest; this pins the mount.
    @Test
    fun theCommentsMenuStandsOverTheThreadsOwnSheet() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(testComment("c1")),
            ),
        )
        openComments()
        compose.onNodeIn(threadCard("c1"), threadPart("menu")).performClick()
        compose.onNodeWithTag("postDetail.threadSheet").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet").assertExists()
    }

    // The post's own menu opens over the plain page — no sheet stands
    // beneath it, so it never stacks (design/readme.md:2364).
    @Test
    fun thePostsOwnMenuOpensOverThePageAlone() {
        renderDetail(detailFixture(loading = false, post = testPost("p1")))
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.threadSheet").assertDoesNotExist()
        // The registered sheet (ReaderPostMenu), never stacked.
        compose.onNodeWithTag("postDetail.menuSheet").assertExists()
    }

    // ONE SHEET, TWO MENUS (`CommentLicense.jsx:9-10`): raised from a
    // comment's row it comes up over the thread, still a sheet on a sheet.
    @Test
    fun aCommentsLicenseComesUpOverTheThreadsOwnSheet() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(testComment("c1")),
            ),
        )
        openComments()
        compose.onNodeIn(threadCard("c1"), threadPart("menu")).performClick()
        compose.onNodeWithTag("postDetail.menuSheet.license").performClick()
        compose.onNodeWithTag("postDetail.threadSheet").assertExists()
        compose.onNodeWithTag("postDetail.licenseSheet").assertExists()
        compose.onNodeWithTag("postDetail.licenseSheet.dragHandle", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("postDetail.licenseSheet.terms").assertExists()
        // The legacy tags are retired: the registered paths are the only names.
        compose.onNodeWithTag("license_sheet").assertDoesNotExist()
        compose.onNodeWithTag("license_sheet_terms").assertDoesNotExist()
        // A comment defaults to public domain: the zero pair's caption wears its registered part.
        compose.onNodeWithTag("postDetail.licenseSheet.terms.publicDomain").assertExists()
        compose.onNodeWithTag("license_sheet_terms_public_domain").assertDoesNotExist()
    }

    /** The comment's stacked terms ride `postDetail.licenseSheet`, their rows the keyed `axis`. */
    @Test
    fun aCommentsLicenseRowsAreTheRegisteredAxes() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(testComment("c1")),
            ),
        )
        openComments()
        compose.onNodeIn(threadCard("c1"), threadPart("menu")).performClick()
        compose.onNodeWithTag("postDetail.menuSheet.license").performClick()
        assertAxisRows("postDetail", "Not required", "Not logged")
    }

    // THE INTRODUCED-BUT-INERT LAW (jakob 2026-09-14): a row whose destination
    // is not built yet stands and does nothing.
    @Test
    fun theRowsWithoutDestinationsStandAndDoNothing() {
        renderDetail(
            detailFixture(loading = false, post = testPost("p1")),
            viewerId = "someone-else",
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.save").performClick()
        // The screen is where it was: the row acted on nothing.
        compose.onNode(isDetailCard()).assertExists()

        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.hide").performClick()
        compose.onNode(isDetailCard()).assertExists()
    }

    // A VIDEO POST'S DETAIL IS ITS OWN BOARD (`screens/PostDetailVideo.jsx`):
    // the clip stands ABOVE the card, flush on it (ruling 100), wearing the
    // full transport, and the card beneath it is the post as it always reads.
    // DV-02/DV-03/DV-05.
    @Test
    fun aVideoPostsDetailStandsTheClipAboveTheCardAndNotInsideIt() {
        renderDetail(
            detailFixture(loading = false, post = testPost("p1").copy(attachments = listOf(clip()))),
        )

        val above = compose.onNodeWithTag(DETAIL_CLIP_TAG).getUnclippedBoundsInRoot()
        val card = compose.onNode(isDetailCard()).getUnclippedBoundsInRoot()
        assertThat(above.bottom.value).isAtMost(card.top.value)
        // The clip LEFT the card: the body has no gallery left to draw.
        compose.onNodeWithTag("postDetail.card.media").assertDoesNotExist()
        // The card is still the post as it always reads.
        compose.onNodeWithTag("postDetail.card.title").assertExists()
    }

    @Test
    fun aPostOfPicturesKeepsItsGalleryInTheCard() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(
                    attachments = listOf(
                        MediaAssetView("m1", "https://media/m1", null, FieldStatus.NORMAL, 1f),
                    ),
                ),
            ),
        )

        compose.onNodeWithTag(DETAIL_CLIP_TAG).assertDoesNotExist()
        compose.onNodeWithTag("postDetail.card.media").assertExists()
    }

    /** A removed record is the skeleton: there is no clip left to raise. */
    @Test
    fun aRemovedVideoPostRaisesNoClip() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(
                    attachments = listOf(clip(status = FieldStatus.REDACTED)),
                    attachmentsStatus = FieldStatus.REDACTED,
                ),
            ),
        )

        compose.onNodeWithTag(DETAIL_CLIP_TAG).assertDoesNotExist()
        compose.onNodeWithTag("postDetail.card.media").assertDoesNotExist()
        // The skeleton says so where the body was.
        compose.onNodeWithText("Removed by its author").assertExists()
    }

    private fun clip(status: FieldStatus = FieldStatus.NORMAL) = MediaAssetView(
        id = "m1",
        url = "https://media/clip.mp4",
        altText = null,
        status = status,
        aspectRatio = 0.5625f,
        mimeType = "video/mp4",
        durationMs = 41_000,
    )

    /**
     * `ReplyEntry` 7: the thread's foot opens the composer rather than
     * being one. Words are written on the wizard, so nothing here takes
     * a keystroke.
     */
    @Test
    fun theThreadsFootOpensTheComposerPinnedToThePost() {
        var opened = false
        renderDetail(
            detailFixture(loading = false, post = testPost("p1")),
            onAddComment = { opened = true },
        )
        openComments()
        // Pinned at the sheet's foot, so it never has to be scrolled to.
        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").performClick()
        assertThat(opened).isTrue()
    }

    /** ReplyEntry.md:31, :23 — a guest's foot is the same door, and it asks to join. */
    @Test
    fun aGuestsFootIsTheSameDoorAndAsksToJoin() {
        var joining = false
        var opened = false
        renderDetail(
            detailFixture(loading = false, post = testPost("p1")),
            signedIn = false,
            onAddComment = { opened = true },
            onSignInOrJoin = { joining = true },
        )
        openComments()
        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").performClick()
        assertThat(joining).isTrue()
        assertThat(opened).isFalse()
    }

    @Test
    fun aResolvingPhaseShowsNoFoot() {
        renderDetail(
            detailFixture(loading = false, post = testPost("p1")),
            signedIn = null,
        )
        openComments()
        compose.onNodeWithTag("postDetail.threadSheet.foot").assertDoesNotExist()
        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").assertDoesNotExist()
    }

    @Test
    fun anUnknownPostRendersNotFound() {
        renderDetail(detailFixture(loading = false, notFound = true))
        compose.onNodeWithTag("detail_not_found").assertExists()
    }

    @Test
    fun aRefreshFaultKeepsTheThreadReadable() {
        var retried = false
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(testComment("c1")),
                transportFault = TransportFault.REFRESH,
            ),
            onRefresh = { retried = true },
        )
        // PostDetail.md:15 — the post's line and Retry directly above the card, the card staying.
        compose.onNodeWithTag("detail_transport_error").assertDoesNotExist()
        compose.onNodeWithTag("postDetail.refreshFault", useUnmergedTree = true)
            .onChildren()
            .filterToOne(hasText("Can't reach the server — this post can't load right now."))
            .assertExists()
        val line = compose.onNodeWithTag("postDetail.refreshFault").getUnclippedBoundsInRoot()
        val card = compose.onNodeWithTag("detail_body").getUnclippedBoundsInRoot()
        assertThat(line.bottom.value).isAtMost(card.top.value)
        // :17 — Retry reads the post again.
        compose.onNodeWithTag("postDetail.refreshFault.retry").assertTextEquals("Retry").performClick()
        assertThat(retried).isTrue()
        openComments()
        compose.onNodeWithTag(threadCard("c1")).assertExists()
    }

    @Test
    @Config(qualifiers = "+h1600dp")
    fun aFailedCommentsPageSurfacesAtItsLoadMoreSlot() {
        var more = false
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(testComment("c1")),
                commentsHaveMore = true,
                transportFault = TransportFault.APPEND,
            ),
            onLoadMoreComments = { more = true },
        )
        openComments()
        compose.onNodeWithTag(threadCard("c1")).assertExists()
        compose.onAllNodesWithTag("postDetail.refreshFault").assertCountEquals(0)
        compose.onNodeWithTag("detail_more_comments").assertDoesNotExist()
        compose.onNodeWithTag("detail_more_comments_error").performScrollTo().assertExists()
        compose.onNodeWithTag("detail_more_comments_retry").performClick()
        assertThat(more).isTrue()
    }

    // -- The comment thread (slice 2.1: edit affordance, nesting) --

    private fun comment(
        id: String,
        authorId: String = "author-1",
        edited: Boolean = false,
        replyCount: Int = 0,
    ) = testComment(id).let { base ->
        base.copy(
            author = base.author?.copy(id = authorId),
            updatedAt = if (edited) base.updatedAt.plusSeconds(60) else base.createdAt,
            createdAt = base.createdAt,
            replyCount = replyCount,
        )
    }

    /**
     * CommentMenuOwn.md:3, :11 (seam 304) — Edit is a row of the own comment's
     * menu, between Cite and Remove, and NO comment card carries an Edit button;
     * another's menu has no Edit and ends with Report (CommentMenu.md:7).
     */
    @Test
    fun theViewersOwnCommentOffersEditInItsMenuAndNoCardCarriesEdit() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("mine", authorId = "viewer"), comment("theirs")),
            ),
            viewerId = "viewer",
        )
        openComments()
        compose.onNodeIn(threadCard("mine"), threadPart("actionRow.edit")).assertDoesNotExist()
        compose.onNodeIn(threadCard("theirs"), threadPart("actionRow.edit")).assertDoesNotExist()
        compose.onNodeIn(threadCard("mine"), threadPart("menu")).performScrollTo().performClick()
        compose.onNodeWithTag("postDetail.menuSheet.edit").assertExists()
        compose.onNodeWithTag("postDetail.menuSheet.report").assertDoesNotExist()
    }

    @Test
    fun anEditedCommentCarriesTheSoftMarker() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("c1", edited = true), comment("c2")),
            ),
        )
        openComments()
        compose.onNodeWithTag("comment_edited_c1").assertExists()
        compose.onNodeWithTag("comment_edited_c2").assertDoesNotExist()
    }

    /** CommentMenuOwn.md:13 — the own menu's Edit closes the menu and opens the comment's edit. */
    @Test
    fun theEditAffordanceOpensTheEditScreen() {
        var editing: com.cogra.domain.CommentView? = null
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("mine", authorId = "viewer")),
            ),
            viewerId = "viewer",
            onEditComment = { editing = it },
        )
        openComments()
        compose.onNodeIn(threadCard("mine"), threadPart("menu")).performScrollTo().performClick()
        compose.onNodeWithTag("postDetail.menuSheet.edit").performClick()
        assertThat(editing?.id).isEqualTo("mine")
    }

    /** Nothing is edited in place any more: the screen owns the edit. */
    @Test
    fun theThreadHoldsNoInlineEditor() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("mine", authorId = "viewer")),
            ),
            viewerId = "viewer",
        )
        openComments()
        compose.onNodeWithTag("comment_edit_input").assertDoesNotExist()
        compose.onNodeWithTag("comment_edit_save").assertDoesNotExist()
        compose.onNodeWithTag("comment_edit_cancel").assertDoesNotExist()
    }

    /**
     * Replies arrive **counted, not carried** (Q49): a branch shows its
     * count and nothing else until a reader opens it, so no reply is on
     * screen and the collapsed line stands in its place.
     */
    @Test
    fun aBranchIsCollapsedBehindItsCount() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("c1", replyCount = 2)),
            ),
        )
        openComments()
        compose.onNodeWithTag(threadCard("r1")).assertDoesNotExist()
        compose.onNodeWithTag("replies_more_c1").assertExists()
    }

    /** A comment nobody answered offers nothing to open. */
    @Test
    fun aBranchlessCommentOffersNoReplyLine() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("c1", replyCount = 0)),
            ),
        )
        openComments()
        compose.onNodeWithTag("replies_more_c1").assertDoesNotExist()
    }

    /** Once opened, the fetched replies are what nests under it. */
    @Test
    fun anOpenedBranchNestsItsReplies() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("c1", replyCount = 1)),
                replyThreads = mapOf(
                    "c1" to ReplyThread(items = listOf(comment("r1")), hasMore = false),
                ),
            ),
        )
        openComments()
        compose.onNodeWithTag(threadCard("r1")).assertExists()
    }

    /** ReplyEntry.md:33, :23 — a guest's Reply stands, and pressed it asks to join, never the composer. */
    @Test
    fun aGuestsReplyStandsAndAsksToJoin() {
        val state = detailFixture(
            loading = false,
            post = testPost("p1"),
            comments = listOf(comment("c1")),
        )
        var joining = false
        val repliedTo = mutableListOf<String>()
        renderDetail(state, signedIn = false, onSignInOrJoin = { joining = true }, onReplyTo = { repliedTo += it.id })
        openComments()
        compose.onNodeIn(threadCard("c1"), threadPart("actionRow.reply")).performClick()
        assertThat(joining).isTrue()
        assertThat(repliedTo).isEmpty()
    }

    /**
     * `ReplyEntry` 5: Reply opens the composer pre-targeted at **that**
     * comment, rather than growing a box under it.
     */
    @Test
    // The post now wears its own card, header and title, so the default
    // viewport no longer composes as far as the second comment.
    @Config(qualifiers = "+h1600dp")
    fun replyOpensTheComposerPreTargetedAtThatComment() {
        var replied: com.cogra.domain.CommentView? = null
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("c1"), comment("c2")),
            ),
            onReplyTo = { replied = it },
        )
        openComments()
        compose.onNodeIn(threadCard("c2"), threadPart("actionRow.reply")).performScrollTo().performClick()
        assertThat(replied?.id).isEqualTo("c2")
    }

    @Test
    fun theThreadHoldsNoInlineReplyComposer() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("c1")),
            ),
        )
        openComments()
        compose.onNodeWithTag("comment_reply_input").assertDoesNotExist()
        compose.onNodeWithTag("comment_reply_submit").assertDoesNotExist()
    }

    @Test
    fun authorChipsRenderOnPostAndComments() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("c1")),
            ),
        )
        openComments()
        compose.onNodeWithTag("postDetail.card.authorChip").assertExists()
        compose.onNodeIn(threadCard("c1"), threadPart("authorChip")).assertExists()
    }

    // -- Topics --

    @Test
    fun aPostCardRendersItsTopicChips() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(testPost("p1").copy(topics = listOf(testTopicClaim("rust")))),
            ),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.tag:rust").assertExists()
    }

    // -- The detail is a card, author first, title above the media --

    @Test
    fun theDetailDrawsThePostAsACard() {
        renderDetail(detailFixture(loading = false, post = testPost("p1")))
        compose.onNode(isDetailCard()).assertExists()
    }

    /** PEOPLE FIRST: the author leads, above the title and the body. */
    @Test
    fun theAuthorLeadsTheDetailRatherThanTrailingIt() {
        renderDetail(detailFixture(loading = false, post = testPost("p1")))

        val author = compose.onNodeWithTag("postDetail.card.authorChip", useUnmergedTree = true)
            .fetchSemanticsNode().positionInRoot.y
        val title = compose.onNodeWithTag("postDetail.card.title", useUnmergedTree = true)
            .fetchSemanticsNode().positionInRoot.y
        val body = compose.onNodeWithTag("detail_body", useUnmergedTree = true)
            .fetchSemanticsNode().positionInRoot.y
        assertThat(author).isLessThan(title)
        assertThat(title).isLessThan(body)
    }

    /** The title titles the thing, so it is the card's heading, not the band's. */
    @Test
    fun theDetailTitleIsTheCardsHeadingAndNotTheBands() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(
                    title = ModeratedField("Salt maps", FieldStatus.NORMAL),
                ),
            ),
        )
        compose.onNodeWithTag("postDetail.card.title", useUnmergedTree = true)
            .assertTextEquals("Salt maps")
        compose.onAllNodesWithText("Salt maps").assertCountEquals(1)
    }

    // -- What a removal leaves standing (Removed.jsx) --

    /** The license rode the payload, so a redacted record has none to show. */
    @Test
    fun aRemovedPostPrintsNoLicenseAndNoTopics() {
        renderDetail(detailFixture(loading = false, post = removedPost()))

        // The body region carries the caller's own tag, so the mark is
        // read by the line it draws.
        compose.onNodeWithText("Removed by its author").assertExists()
        compose.onNodeWithTag("detail_license_terms", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithTag("postDetail.card.tagsLine", useUnmergedTree = true).assertDoesNotExist()
    }

    private fun detailMenuTops(rows: List<String>) =
        rows.map { compose.onNodeWithTag("postDetail.menuSheet.$it").fetchSemanticsNode().boundsInRoot.top }

    /**
     * THE OWN REMOVED POST KEEPS THE HEADER'S ⋮ (Removed.md:11, :13): Save,
     * Cite in a new post, Cited by, Opinions on this, License terms — the own
     * menu less Edit, Mark as sensitive and Remove.
     */
    @Test
    @Config(qualifiers = "w411dp-h891dp")
    fun aRemovedOwnPostKeepsItsMenuLessEditSensitiveAndRemove() {
        renderDetail(
            detailFixture(loading = false, post = removedPost()),
            viewerId = "author-1",
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        assertThat(detailMenuTops(listOf("save", "cite", "citedBy", "opinions", "license"))).isInStrictOrder()
        listOf("edit", "markSensitive", "remove", "hide", "report").forEach {
            compose.onNodeWithTag("postDetail.menuSheet.$it").assertDoesNotExist()
        }
    }

    /**
     * ANOTHER'S REMOVED POST: THE READER'S POST MENU WHOLE (RemovedOther.md:5,
     * :7) — Hide with the author's handle, Report at the sheet tail.
     */
    @Test
    @Config(qualifiers = "w411dp-h891dp")
    fun anothersRemovedPostKeepsTheReadersMenuWhole() {
        renderDetail(
            detailFixture(loading = false, post = removedPost()),
            viewerId = "someone-else",
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        val rows = listOf("save", "cite", "hide", "citedBy", "opinions", "license", "report")
        assertThat(detailMenuTops(rows)).isInStrictOrder()
        listOf("edit", "markSensitive", "remove").forEach {
            compose.onNodeWithTag("postDetail.menuSheet.$it").assertDoesNotExist()
        }
    }

    /**
     * The skeleton survives: author, age, stance, comments, share.
     *
     * Above the narrow-share breakpoint, per the same note as
     * `theCardWearsTheAffordanceRowAndNoGatedControl`.
     */
    @Test
    @Config(qualifiers = "w411dp-h891dp")
    fun aRemovedPostKeepsItsSkeleton() {
        renderDetail(detailFixture(loading = false, post = removedPost().copy(commentCount = 2)))

        compose.onNodeWithTag("postDetail.card.authorChip", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("postDetail.card.timestamp", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("postDetail.card.actionRow.comments", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("postDetail.card.actionRow.share", useUnmergedTree = true).assertExists()
    }

    private fun removedPost() = testPost("p1").copy(
        content = ModeratedField(null, FieldStatus.REDACTED),
        attachments = emptyList(),
    )

    // -- Words XOR media, the clamps, and the opener --
    //
    // The rules themselves are pinned in `PostBodyTest`; these two say
    // the two surfaces ask for the right reading.

    /** Past the clamp the opener stands, and it unfolds in place. */
    @Test
    // Real glyph metrics: legacy graphics measure every string at zero
    // width, so nothing would ever overflow the clamp. The tall
    // viewport puts the opener — eighteen lines down — on screen.
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "+h1600dp")
    fun aFoldedFeedBodyOpensWhereItStands() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1").copy(content = ModeratedField(LONG_BODY, FieldStatus.NORMAL)),
                ),
            ),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.opener", useUnmergedTree = true)
            .assertTextEquals("More")
        compose.onNodeIn(feedCard("p1"), "feed.card.opener", useUnmergedTree = true).performClick()
        compose.onNodeIn(feedCard("p1"), "feed.card.opener", useUnmergedTree = true)
            .assertTextEquals("Less")
    }

    /** The detail is the read surface: it clamps nothing, so it never opens. */
    @Test
    fun theDetailCarriesNoOpener() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(
                    content = ModeratedField(LONG_BODY, FieldStatus.NORMAL),
                ),
            ),
        )
        compose.onNodeWithTag("postDetail.card.opener", useUnmergedTree = true).assertDoesNotExist()
    }

    // -- The card header: author left, age right --

    /** The header's age node as the card draws it, [secondsAgo] before a fixed clock. */
    private fun headerAge(secondsAgo: Long): androidx.compose.ui.test.SemanticsNodeInteraction {
        val now = java.time.Instant.parse("2026-09-09T12:00:00Z")
        compose.setContent {
            ContentCardHeader(
                author = null,
                at = now.minusSeconds(secondsAgo),
                onOpenActor = {},
                testTagPrefix = "hdr",
                now = now,
            )
        }
        return compose.onNodeWithTag("hdr_age", useUnmergedTree = true)
    }

    /** copy-voice *Ages* (`design/guidelines/copy-voice.md:76`): under a minute is `now`, never `0m`. */
    @Test
    fun aCardUnderAMinuteOldReadsNow() {
        headerAge(20).assertTextEquals("now")
    }

    /** A clock behind the node's own time never reads as the future. */
    @Test
    fun aCardFromAheadOfTheClockReadsNow() {
        headerAge(-600).assertTextEquals("now")
    }

    /** The ladder climbs on the card as everywhere: minutes, hours, days. */
    @Test
    fun aCardClimbsTheLadder() {
        headerAge(35L * 60).assertTextEquals("35m")
    }

    /** copy-voice *Ages*: past 30 days the card prints the date, not `31d`. */
    @Test
    fun aCardPastThirtyDaysReadsTheDate() {
        headerAge(31L * 86_400).assertTextEquals("09.08.2026")
    }

    @Test
    fun aCardWearsItsAge() {
        renderFeed(FeedUiState(loading = false, posts = listOf(testPost("p1"))))
        compose.onNodeIn(feedCard("p1"), "feed.card.timestamp", useUnmergedTree = true).assertExists()
    }

    @Test
    fun aCommentWearsItsAgeToo() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("c1")),
            ),
        )
        openComments()
        compose.onNodeIn(threadCard("c1"), threadPart("timestamp"), useUnmergedTree = true).assertExists()
    }

    // -- The affordance row (PostCard.jsx 300-358) --

    /**
     * Stance, comment, share — and the two the staging rule gates.
     *
     * ABOVE THE NARROW-SHARE BREAKPOINT (design/readme.md, jakob
     * 2026-09-17, sharpened 2026-09-22 — PR #794): Robolectric's own
     * default sandbox is 320dp wide, which is BELOW the breakpoint, so
     * this pins the wide case explicitly rather than by the default's
     * accident.
     */
    @Test
    @Config(qualifiers = "w411dp-h891dp")
    fun theCardWearsTheAffordanceRowAndNoGatedControl() {
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1").copy(commentCount = 3))),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.comments", useUnmergedTree = true).assertExists()
        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.share", useUnmergedTree = true).assertExists()
        // The Post Score's drill-down is an acknowledged gap and the
        // contract carries no score; the ⋮ opens a menu W3 builds.
        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.score", useUnmergedTree = true).assertDoesNotExist()
        // The ⋮ sits beside the age, never in the row.
        compose.onNode(
            hasTestTag("feed.card.menu") and hasAnyAncestor(hasTestTag("feed.card.actionRow")),
            useUnmergedTree = true,
        ).assertDoesNotExist()
    }

    /** The count is spoken, never drawn as a word — the row is glyphs. */
    @Test
    fun theCommentAffordanceSpeaksItsCount() {
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1").copy(commentCount = 1))),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.comments", useUnmergedTree = true)
            .assertContentDescriptionEquals("1 comment")
    }

    /** No number beside the glyph where there is none to state. */
    @Test
    fun anUncommentedPostDrawsTheGlyphAlone() {
        renderFeed(FeedUiState(loading = false, posts = listOf(testPost("p1"))))
        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.comments", useUnmergedTree = true)
            .assertContentDescriptionEquals("0 comments")
        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.comments", useUnmergedTree = true)
            .assertTextEquals()
    }

    /**
     * On the feed the count raises the thread, and the card's own tap is
     * what opens the post.
     *
     * It used to do both: the count fell back to the card's tap because
     * the thread had nowhere to stand over a feed. It has one now (jakob
     * 2026-09-15), so the count reaches its drawn destination and the two
     * intents are two controls again.
     */
    @Test
    fun theCommentCountRaisesTheThreadFromTheFeedAndTheCardsTapOpensThePost() {
        var opened: String? = null
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1").copy(commentCount = 2))),
            onOpenPost = { opened = it },
            thread = CommentsUiState(loading = false, comments = listOf(testComment("c1"))),
        )
        // The card's own tap: "read the post".
        compose.onNodeWithTag("feed.card:p1").performClick()
        assertThat(opened).isEqualTo("p1")

        // The count, a different intent: "read the replies" — answered
        // over the feed rather than by leaving it.
        opened = null
        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.comments", useUnmergedTree = true).performClick()
        compose.waitForIdle()
        assertThat(opened).isNull()
        compose.onNodeWithTag("postDetail.threadSheet").assertExists()
    }

    /** On the detail the count raises the thread's own sheet (`ReplyEntry`). */
    @Test
    fun theCommentCountRaisesTheThreadOnTheDetail() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(commentCount = 2),
                comments = listOf(testComment("c1")),
            ),
        )
        compose.onNodeWithTag("postDetail.card.actionRow.comments").assert(hasClickAction())
        openComments()
        compose.onNodeWithTag(threadCard("c1")).assertExists()
    }

    // Above the narrow-share breakpoint — the row still carries Share there.
    @Test
    @Config(qualifiers = "w411dp-h891dp")
    fun shareHandsThePostOnFromBothSurfaces() {
        val shared = mutableListOf<String>()
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            onShare = { shared += it },
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.share", useUnmergedTree = true).performClick()
        assertThat(shared).containsExactly("p1")
    }

    @Test
    @Config(qualifiers = "w411dp-h891dp")
    fun theShareControlNamesWhatItShares() {
        renderDetail(detailFixture(loading = false, post = testPost("p1")))
        compose.onNodeWithTag("postDetail.card.actionRow.share", useUnmergedTree = true)
            .assertContentDescriptionEquals("Share this post")
    }

    // -- The narrow-share fold (design/readme.md, jakob 2026-09-17,
    // sharpened 2026-09-22 — PR #794 / 820c7195: the inequality is strict,
    // since 360dp is mainstream android and the narrow treatment is for
    // the genuinely small phone, not the common one) --

    /**
     * STRICTLY BELOW 360dp THE ROW SHEDS SHARE, ON THE FEED CARD.
     * Robolectric's own default sandbox is 320dp wide — under the
     * breakpoint — so this pins the narrow case explicitly (at 359dp)
     * rather than leaning on that default by accident.
     */
    @Test
    @Config(qualifiers = "w359dp-h640dp")
    fun theFeedCardsRowShedsShareBelowTheNarrowBreakpoint() {
        renderFeed(FeedUiState(loading = false, posts = listOf(testPost("p1"))))
        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.share", useUnmergedTree = true).assertDoesNotExist()
    }

    /** The detail's own row sheds it the same way. */
    @Test
    @Config(qualifiers = "w359dp-h640dp")
    fun theDetailsRowShedsShareBelowTheNarrowBreakpoint() {
        renderDetail(detailFixture(loading = false, post = testPost("p1")))
        compose.onNodeWithTag("postDetail.card.actionRow.share", useUnmergedTree = true).assertDoesNotExist()
    }

    /**
     * AT 360dp THE WIDE ROW STANDS — the inequality is strict (jakob
     * 2026-09-22), so the breakpoint itself is unaffected, not just widths
     * above it.
     */
    @Test
    @Config(qualifiers = "w360dp-h640dp")
    fun theRowKeepsShareAtTheBreakpointItself() {
        renderFeed(FeedUiState(loading = false, posts = listOf(testPost("p1"))))
        compose.onNodeIn(feedCard("p1"), "feed.card.actionRow.share", useUnmergedTree = true).assertExists()
    }

    /**
     * THE READER'S ⋮ LEADS WITH SHARE below the breakpoint, on the feed
     * card's own menu.
     */
    @Test
    @Config(qualifiers = "w359dp-h640dp")
    fun theFeedCardsReaderMenuLeadsWithShareBelowTheNarrowBreakpoint() {
        val shared = mutableListOf<String>()
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            viewerId = "someone-else",
            onShare = { shared += it },
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed_p1_menu_share").assertExists().performClick()
        assertThat(shared).containsExactly("p1")
    }

    /**
     * …and on the detail's page-header menu, which is the reader's menu
     * too (`_shared.jsx:341-346` — the card's own dot yields to it).
     */
    @Test
    @Config(qualifiers = "w359dp-h640dp")
    fun theDetailsReaderMenuLeadsWithShareBelowTheNarrowBreakpoint() {
        val shared = mutableListOf<String>()
        renderDetail(
            detailFixture(loading = false, post = testPost("p1")),
            viewerId = "someone-else",
            onShare = { shared += it },
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.share").assertExists().performClick()
        assertThat(shared).containsExactly("p1")
    }

    /** At the breakpoint itself the menu is unchanged — no Share row at all. */
    @Test
    @Config(qualifiers = "w360dp-h640dp")
    fun theReadersMenuHasNoShareRowAtTheBreakpointItself() {
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            viewerId = "someone-else",
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed_p1_menu_share").assertDoesNotExist()
    }

    /**
     * No board draws Share leaving the author's own menu — the ruling
     * names only the reader's (design/readme.md). Pinned so a future
     * change to this scope is deliberate, not drift.
     */
    @Test
    @Config(qualifiers = "w359dp-h640dp")
    fun theOwnPostMenuNeverGainsShareEvenBelowTheNarrowBreakpoint() {
        renderFeed(
            FeedUiState(loading = false, posts = listOf(testPost("p1"))),
            viewerId = "author-1",
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed_p1_menu_share").assertDoesNotExist()
    }

    /** The web page, not an in-app route: the receiver may have no app. */
    @Test
    fun theSharedLinkIsThePostsPageOnTheWeb() {
        assertThat(postShareUrl("https://cogra.example", "p1"))
            .isEqualTo("https://cogra.example/posts/p1")
    }

    // -- The topics line: two chips, then the counts in words --

    /** Never a wrap, never a second row: the third topic is a count. */
    @Test
    fun theTopicsLineDrawsTwoChipsAndCountsTheRest() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1").copy(
                        topics = listOf(
                            testTopicClaim("rust"),
                            testTopicClaim("kotlin"),
                            testTopicClaim("compose"),
                        ),
                    ),
                ),
            ),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.tag:rust").assertExists()
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.tag:kotlin").assertExists()
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.tag:compose").assertDoesNotExist()
        // The card is one clickable, so its plain text merges into it —
        // the counts are read off the unmerged tree.
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true)
            .assertTextEquals("· 1 tag")
    }

    /** A card never lists its references inline — it states how many. */
    @Test
    fun theTopicsLineCountsReferencesRatherThanListingThem() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1").copy(
                        topics = listOf(testTopicClaim("rust")),
                        references = listOf(
                            testReferenceClaim(testMentionTarget("ada")),
                            testReferenceClaim(testMentionTarget("sol")),
                        ),
                    ),
                ),
            ),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true)
            .assertTextEquals("· 2 references")
        compose.onNodeWithTag("feed_post_p1_reference_l1-user-ada", useUnmergedTree = true)
            .assertDoesNotExist()
    }

    /** Both halves fold into one trailing string, in the master's order. */
    @Test
    fun theCountsJoinTopicsAndReferencesInOneLine() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1").copy(
                        topics = List(5) { testTopicClaim("t$it") },
                        references = listOf(testReferenceClaim(testMentionTarget("ada"))),
                    ),
                ),
            ),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true)
            .assertTextEquals("· 3 tags · 1 reference")
    }

    /** Two topics and nothing else leaves no counts to state. */
    @Test
    fun twoTopicsAloneStateNoCounts() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1").copy(
                        topics = listOf(testTopicClaim("rust"), testTopicClaim("kotlin")),
                    ),
                ),
            ),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true)
            .assertDoesNotExist()
    }

    /**
     * A chip is never cut — jakob's ruling, 2026-09-09 (HT-14) — and the shown
     * chips are always a PREFIX (`TopicsLine.jsx`): a later, shorter tag never
     * stands where an earlier one folded.
     */
    // The fold is measured, so it needs real glyph widths (the legacy mode's are a stub).
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun aNameTooLongForTheLineFoldsItAndEveryTagAfterIt() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1").copy(
                        topics = listOf(testTopicClaim(OVERLONG_TOPIC), testTopicClaim("rust")),
                    ),
                ),
            ),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.tag:$OVERLONG_TOPIC").assertDoesNotExist()
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.tag:rust").assertDoesNotExist()
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true)
            .assertTextEquals("· 2 tags")
    }

    /** The line keeps two chips whole when they fit beside the counts — the board's own pair, at the board's width. */
    // The fold is measured, so it needs real glyph widths (the legacy mode's are a stub).
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "w411dp-h891dp")
    fun twoChipsThatFitTheLineBothStand() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1").copy(
                        topics = listOf(testTopicClaim("photography"), testTopicClaim("coastroad")),
                        references = listOf(testReferenceClaim(testMentionTarget("ada"))),
                    ),
                ),
            ),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.tag:photography").assertExists()
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.tag:coastroad").assertExists()
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true)
            .assertTextEquals("· 1 reference")
    }

    /** Neither fits: the line falls all the way back to the counts. */
    // The fold is measured, so it needs real glyph widths (the legacy mode's are a stub).
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun twoUnfittableNamesLeaveTheCountsAlone() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1").copy(
                        topics = listOf(
                            testTopicClaim(OVERLONG_TOPIC),
                            testTopicClaim(OVERLONG_TOPIC + "two"),
                        ),
                    ),
                ),
            ),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine", useUnmergedTree = true).assertExists()
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true)
            .assertTextEquals("· 2 tags")
    }

    /** Nothing to say, nothing drawn. */
    @Test
    fun aPostWithNoTopicsOrReferencesDrawsNoLine() {
        renderFeed(FeedUiState(loading = false, posts = listOf(testPost("p1"))))
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine", useUnmergedTree = true)
            .assertDoesNotExist()
    }

    /** On a summary card the chips still navigate, beside the counts. */
    @Test
    fun aTopicChipOpensItsTopic() {
        var opened: String? = null
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(testPost("p1").copy(topics = listOf(testTopicClaim("rust")))),
            ),
            onOpenTopic = { opened = it },
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.tag:rust").performClick()
        assertThat(opened).isEqualTo("rust")
    }

    /**
     * On the DETAIL the whole line is one control (`TopicsLine.jsx`: the
     * chips go inert inside it), so a chip there opens what the line opens
     * rather than swallowing the tap.
     */
    @Test
    fun aChipInsideTheDetailsLineOpensTheSheetInstead() {
        var opened: String? = null
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(topics = listOf(testTopicClaim("rust"))),
            ),
            onOpenTopic = { opened = it },
        )
        compose.onNodeWithTag("postDetail.card.tagsLine.tag:rust", useUnmergedTree = true).performClick()
        assertThat(opened).isNull()
        compose.onNodeWithTag("postDetail.refsSheet").assertExists()
    }

    /** The comment card wears the same line the post does. */
    @Test
    fun aCommentWearsTheSameTopicsLine() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(
                    comment("c1").copy(
                        topics = listOf(testTopicClaim("kotlin")),
                        references = listOf(testReferenceClaim(testMentionTarget("ada"))),
                    ),
                ),
            ),
        )
        openComments()
        compose.onNodeWithTag("comment_c1_topic_kotlin").assertTextEquals("#kotlin")
        compose.onNodeWithTag("comment_c1_topics_counts", useUnmergedTree = true)
            .assertTextEquals("· 1 reference")
    }

    // -- The tags-and-references sheet: the reveal the counts open --

    /**
     * A summary card's counts raise the sheet (graph.json: every `reference
     * count` edge advances to `RefsSheet`), and the tag's pair is written
     * with only one sign — confidence is census-bounded to [0, 1].
     */
    @Test
    fun theCountsOpenTheSheetOnASummaryCard() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1").copy(
                        topics = listOf(testTopicClaim("photography", relevance = 0.4, confidence = 0.9)),
                        references = listOf(testReferenceClaim(testMentionTarget("mira"))),
                    ),
                ),
            ),
        )
        compose.onNodeWithTag("postDetail.refsSheet").assertDoesNotExist()
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("postDetail.refsSheet").assertExists()
        // The thirteen objects' glyph stands; the pair is heard with the anchor's word.
        compose.onNodeWithTag("postDetail.refsSheet.tag:photography")
            .heardAs("definitely linked, +0.40 / 0.90")
        compose.onNode(inRow("postDetail.refsSheet.tag:photography", "🔗"), useUnmergedTree = true).assertExists()
    }

    /**
     * THE SHEET IS THE DOOR, NOT THE DESTINATION (`CograOverflowMenu`'s own
     * rule). The opener remembers that it was raised (`rememberSaveable`), so
     * a row that navigated with the sheet still standing left Back restoring
     * the surface AND the sheet over it — a trap with no way out but a second
     * Back. The row drops the sheet as it acts.
     */
    @Test
    fun aTagRowDropsTheSheetOnItsWayOut() {
        renderFeed(
            FeedUiState(
                loading = false,
                posts = listOf(
                    testPost("p1").copy(
                        topics = listOf(testTopicClaim("photography", relevance = 0.4, confidence = 0.9)),
                        references = listOf(testReferenceClaim(testMentionTarget("mira"))),
                    ),
                ),
            ),
        )
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("postDetail.refsSheet").assertExists()
        compose.onNodeWithTag("postDetail.refsSheet.tag:photography").performClick()
        compose.onNodeWithTag("postDetail.refsSheet").assertDoesNotExist()
    }

    /**
     * On the detail the WHOLE line is the opener, and a citation's pair keeps
     * a sign on both axes — the difference between the two families is what
     * the two shapes carry.
     */
    @Test
    fun theWholeLineOpensTheSheetOnTheDetail() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(
                    references = listOf(
                        testReferenceClaim(
                            testContentTarget("p2"),
                            relevance = 0.55,
                            support = 0.2,
                        ),
                    ),
                ),
            ),
        )
        compose.onNodeWithTag("postDetail.card.tagsLine").performClick()
        compose.onNodeWithTag("postDetail.refsSheet").assertExists()
        // The twenty faces' glyph stands; a citation is heard as its pair alone.
        compose.onNodeWithTag("postDetail.refsSheet.reference:1")
            .heardAs("+0.55 / +0.20")
        compose.onNode(inRow("postDetail.refsSheet.reference:1", "😊"), useUnmergedTree = true).assertExists()
    }

    /**
     * The settling mark shows HERE and only here, in both families: a
     * settling tag and a settling citation are the same fact about two
     * families, and it rides the pair rather than the name.
     */
    @Test
    fun theSheetIsWhereASettlingActSaysSo() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(
                    topics = listOf(testTopicClaim("coastroad", pending = true)),
                    references = listOf(testReferenceClaim(testMentionTarget("mira"), pending = false)),
                ),
            ),
        )
        compose.onNodeWithTag("postDetail.card.tagsLine").performClick()
        compose.onNode(inRow("postDetail.refsSheet.tag:coastroad", "Still settling"), useUnmergedTree = true)
            .assertExists()
        compose.onNode(inRow("postDetail.refsSheet.reference:1", "Still settling"), useUnmergedTree = true)
            .assertDoesNotExist()
    }

    /**
     * THE COUNT IS THE LIST'S LENGTH: a citation whose far end this instance
     * cannot type still stands as a substrate fact, so it still gets a row.
     */
    @Test
    fun theSheetCountsACitationItCannotType() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(references = listOf(testReferenceClaim(null))),
            ),
        )
        compose.onNodeWithTag("postDetail.card.tagsLine").performClick()
        compose.onNodeWithTag("postDetail.refsSheet.reference:1").assertExists()
    }

    /**
     * RefsSheet.md:11: a row whose post was removed reads `Removed by its
     * author` in the name's place and opens nothing — the name was the page's
     * address.
     */
    @Test
    fun aRemovedTargetsRowWearsTheMarkAndOpensNothing() {
        val removed = testContentTarget("p2", title = null, snippet = null).copy(removed = true)
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(references = listOf(testReferenceClaim(removed))),
            ),
        )
        compose.onNodeWithTag("postDetail.card.tagsLine").performClick()
        compose.onNode(inRow("postDetail.refsSheet.reference:1", "Removed by its author"), useUnmergedTree = true)
            .assertExists()
        compose.onNodeWithTag("postDetail.refsSheet.reference:1").assertHasNoClickAction()
    }

    /**
     * Seam 546: a reference row whose target a passed proposal removed reads
     * `Removed under the platform's rules` in the name's place (copy-voice, *Two
     * removal marks, never interchangeable*); AUTHOR and ACCOUNT the author's.
     */
    @Test
    fun aRemovedTargetsRowReadsItsAgentsOwnLine() {
        val lines = mapOf(
            RemovalAgent.AUTHOR to "Removed by its author",
            RemovalAgent.ACCOUNT to "Removed by its author",
            RemovalAgent.MODERATION to "Removed under the platform's rules",
            RemovalAgent.PLATFORM to "Removed under the platform's rules",
        )
        val claims = lines.keys.mapIndexed { i, by ->
            testReferenceClaim(
                testContentTarget("p${i + 2}", title = null, snippet = null).copy(removed = true, removedBy = by),
            )
        }
        renderDetail(
            detailFixture(loading = false, post = testPost("p1").copy(references = claims)),
        )
        compose.onNodeWithTag("postDetail.card.tagsLine").performClick()
        lines.values.forEachIndexed { i, line ->
            compose.onNode(inRow("postDetail.refsSheet.reference:${i + 1}", line), useUnmergedTree = true)
                .assertExists()
        }
    }

    /**
     * THE COUNT IS A DOOR IN THE THREAD TOO (TopicsLine.jsx:202-212; seam
     * 352): a comment's tags and references come up stacked over the thread.
     */
    @Test
    fun aCommentsCountsOpenItsSheetOverTheThread() {
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(
                    comment("c1").copy(
                        references = listOf(testReferenceClaim(testMentionTarget("ada"))),
                    ),
                ),
            ),
        )
        openComments()
        compose.onNodeWithTag("comment_c1_topics_counts", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("postDetail.refsSheet").assertExists()
    }

    // -- A card carries the count; its sheet reads the rows by id (api-spec.md "Query budgets") --

    /** A feed card as its read draws it: `referenceCount`, and no list. */
    private fun countedCard(count: Int) = testPost("p1", references = null).copy(
        topics = listOf(testTopicClaim("photography")),
        referenceCount = count,
    )

    @Test
    fun aFeedCardPrintsTheCountItsReadCarried() {
        val reads = ScriptedReferenceReads()
        renderFeed(FeedUiState(loading = false, posts = listOf(countedCard(3))), references = reads.reads)
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true)
            .assertTextEquals("· 3 references")
        assertThat(reads.asked).isEmpty()
    }

    @Test
    fun aFeedCardsSheetReadsThePostsRowsByIdAsItRises() {
        val reads = ScriptedReferenceReads(
            answer = Outcome.Success(
                listOf(
                    testReferenceClaim(testMentionTarget("mira")),
                    testReferenceClaim(testContentTarget("p2")),
                    testReferenceClaim(null),
                ),
            ),
        )
        renderFeed(FeedUiState(loading = false, posts = listOf(countedCard(3))), references = reads.reads)
        compose.onNodeIn(feedCard("p1"), "feed.card.tagsLine.counts", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("postDetail.refsSheet.reference:1").assertExists()
        compose.onNodeWithTag("postDetail.refsSheet.reference:2").assertExists()
        compose.onNodeWithTag("postDetail.refsSheet.reference:3").assertExists()
        assertThat(reads.asked).containsExactly(com.cogra.domain.ReferenceContentKind.POST to "p1")
    }

    /**
     * The detail's own read carries the list: its sheet reads nothing — and a
     * post painted off a card (the count only) reads the rows by id instead.
     */
    @Test
    fun theDetailsOwnListIsHeldAndReadsNothing() {
        val reads = ScriptedReferenceReads()
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1").copy(references = listOf(testReferenceClaim(testContentTarget("p2")))),
            ),
            references = reads.reads,
        )
        compose.onNodeWithTag("postDetail.card.tagsLine").performClick()
        compose.onNodeWithTag("postDetail.refsSheet.reference:1").assertExists()
        assertThat(reads.asked).isEmpty()
    }

    @Test
    fun aDetailPaintedOffACardReadsItsRowsById() {
        val reads = ScriptedReferenceReads(
            answer = Outcome.Success(listOf(testReferenceClaim(testContentTarget("p2")))),
        )
        renderDetail(
            detailFixture(loading = false, post = countedCard(1)),
            references = reads.reads,
        )
        compose.onNodeWithTag("postDetail.card.tagsLine").performClick()
        compose.onNodeWithTag("postDetail.refsSheet.reference:1").assertExists()
        assertThat(reads.asked).containsExactly(com.cogra.domain.ReferenceContentKind.POST to "p1")
    }

    // -- What the composer is pinned to (graph.json `ReplyEntry` 5, 7) --

    /**
     * "Add a comment" pins the post: the card leads with its title, and
     * the line under it is the body the answer is about.
     */
    @Test
    fun thePostBecomesAPinnedTarget() {
        val target = testPost("p1").asReplyTarget()

        assertThat(target.id).isEqualTo("p1")
        // The post a restore returns over (ReplySealKeyAbsent.md:7).
        assertThat(target.postId).isEqualTo("p1")
        assertThat(target.kind).isEqualTo(ReplyTargetKind.Post)
        assertThat(target.actLabel).endsWith("post")
    }

    /**
     * "Reply" pre-targets the comment. A comment has no title, so its
     * own opening words become one — and the seal then says it answers a
     * comment rather than the post.
     */
    @Test
    fun aCommentBecomesAPreTargetedTarget() {
        val target = comment("c1").asReplyTarget(postId = "p1")

        assertThat(target.id).isEqualTo("c1")
        assertThat(target.postId).isEqualTo("p1")
        assertThat(target.kind).isEqualTo(ReplyTargetKind.Comment)
        assertThat(target.actLabel).endsWith("comment")
        assertThat(target.title).isNotEmpty()
    }

    /** The card draws one line, so the words are clipped before they ride a route. */
    @Test
    fun aLongBodyIsClippedForTheCard() {
        val long = "x".repeat(400)
        val target = comment("c1")
            .let { it.copy(content = it.content.copy(value = long)) }
            .asReplyTarget()

        assertThat(target.snippet.length).isLessThan(long.length)
        assertThat(target.snippet).endsWith("…")
        assertThat(target.title.length).isLessThan(target.snippet.length)
    }

    @Test
    fun stagedTagsRenderAsRemovableChips() {
        renderComposer(PostEditUiState(tagSection = TagSectionState(tags = tagRows("rust", "kotlin"))))
        compose.onNodeWithTag("postEdit.tags.tag:rust").assertExists()
        compose.onNodeWithTag("postEdit.tags.tag:kotlin").assertExists()
    }

    @Test
    fun aStagedChipOffersARemoveAffordance() {
        renderComposer(PostEditUiState(tagSection = TagSectionState(tags = tagRows("rust"))))
        compose.onNodeIn("postEdit.tags.tag:rust", "postEdit.tags.tag.remove")
            .assertExists()
            .assert(hasClickAction())
    }

    @Test
    fun atTheCapTheDoorStaysForThePickerToSayTheLimit() {
        renderComposer(
            PostEditUiState(
                tagSection = TagSectionState(tags = tagRows(*(1..10).map { "tag$it" }.toTypedArray())),
            ),
        )
        // The cap is the picker's own line (TagPicker.md); the edit keeps its door.
        compose.onNodeWithTag("post_edit_tag_input").assertDoesNotExist()
        compose.onNodeWithTag("postEdit.tags.add").assertExists()
    }

    /** F3: tag editing moved ONTO the edit screen — it is no longer hidden there. */
    @Test
    fun theEditScreenCarriesTheTagsSection() {
        renderComposer(PostEditUiState(postId = "p1", tagSection = TagSectionState(tags = tagRows("rust"))))
        compose.onNodeWithTag("post_edit_tags").assertExists()
        compose.onNodeWithTag("postEdit.tags.tag:rust").assertExists()
        compose.onNodeWithTag("postEdit.tags.add").assertExists()
    }

    /** F2: the server's own words, on the chip it named. */
    @Test
    fun aFieldRefusalLandsOnItsChip() {
        renderComposer(
            PostEditUiState(
                tagSection = TagSectionState(
                    tags = listOf(
                        TagRow("rust"),
                        TagRow("kotlin", error = "`kotlin` is not a legal topic name: nope"),
                    ),
                ),
            ),
        )
        compose.onNodeWithTag("post_edit_tag_error_kotlin")
            .assertTextContains("`kotlin` is not a legal topic name: nope")
        compose.onNodeWithTag("post_edit_tag_error_rust").assertDoesNotExist()
        // Nothing was signed, so nothing claims signing failed.
        compose.onNodeWithTag("post_edit_problem").assertDoesNotExist()
    }

    /** F6: tapping a chip opens its two parameters. */
    @Test
    fun tappingAChipReportsItForTuning() {
        var tuned: String? = null
        renderComposer(
            PostEditUiState(tagSection = TagSectionState(tags = tagRows("rust"))),
            onTuneTag = { tuned = it },
        )
        compose.onNodeWithContentDescription("#rust — set how it relates").performScrollTo()
            .performSemanticsAction(SemanticsActions.OnClick)
        assertThat(tuned).isEqualTo("rust")
    }

    @Test
    fun theTunedChipShowsItsPairSheet() {
        renderComposer(
            PostEditUiState(tagSection = TagSectionState(tags = tagRows("rust"), tuning = "rust")),
        )
        compose.onNodeWithTag("postEdit.pairSheet").assertExists()
        compose.onNodeWithTag("postEdit.pairSheet.pad.field.square").assertExists()
    }

    // -- The acts foot (ActsFooter; EditComposeUnchanged, EditActs) --

    /** The foot counts every act in the batch: here a tag added and one picked beside it. */
    @Test
    fun theFootReadsTheLiveCountOfTheBatch() {
        renderComposer(
            PostEditUiState(postId = "p1", body = "b", tagSection = TagSectionState(tags = tagRows("rust", "kotlin"))),
        )
        compose.onNodeWithTag("postEdit.acts.line").assertTextContains("You're signing 2 things")
    }

    /** EditComposeUnchanged.md: an empty batch leaves Sign inert and the foot no control. */
    @Test
    fun anEmptyBatchLeavesSignInertAndTheFooterNotAControl() {
        renderComposer(PostEditUiState(postId = "p1", body = "same"))
        compose.onNodeWithText("Nothing to sign yet").assertExists()
        compose.onNodeWithTag("postEdit.acts.line").assertHasNoClickAction()
        compose.onNode(isNode("postEdit.sign")).assertIsDisplayed().assertIsNotEnabled()
    }

    /** A typed-then-reverted field keeps its act staged, so Sign the edit answers. */
    @Test
    fun aStagedRecordSignsEvenWithTheFieldsAsTheyStood() {
        var signs = 0
        renderComposer(PostEditUiState(postId = "p1", body = "same", recordStaged = true), onSubmit = { signs++ })
        compose.onNodeWithTag("postEdit.acts.line").assertTextContains("You're signing 1 thing")
        compose.onNode(isNode("postEdit.sign")).assertIsEnabled().performClick()
        assertThat(signs).isEqualTo(1)
    }

    /** EditActs.md: the foot opens the acts sheet, its title carrying the count. */
    @Test
    fun theActsSheetTitleCarriesTheBatchsCount() {
        var opened = 0
        renderComposer(
            PostEditUiState(
                postId = "p1",
                body = "b",
                recordStaged = true,
                tagSection = TagSectionState(tags = tagRows("rust")),
            ),
            onOpenActs = { opened++ },
        )
        compose.onNodeWithTag("postEdit.acts.line").performClick()
        assertThat(opened).isEqualTo(1)
    }

    @Test
    fun theOpenActsSheetListsEveryKindAndSaysTheyLandTogether() {
        renderComposer(
            PostEditUiState(
                postId = "p1",
                body = "b",
                recordStaged = true,
                actsOpen = true,
                tagSection = TagSectionState(tags = tagRows("rust")),
            ),
        )
        compose.onNodeWithText("2 things, signed together").assertExists()
        compose.onNodeWithTag("post_edit_acts_row_Edit").assertExists()
        compose.onNodeWithTag("post_edit_acts_row_TagsAdded").assertExists()
        compose.onNodeWithTag("post_edit_acts_together").assertExists()
    }

    /** EditCompose.md: past 5s the slow line stands under the count. */
    @Test
    fun theSlowLineStandsUnderTheCount() {
        renderComposer(PostEditUiState(postId = "p1", body = "b", recordStaged = true, submitting = true, slow = true))
        compose.onNodeWithTag("postEdit.acts.slow").assertTextContains(SEAL_SLOW_LINE)
    }

    /** EditCompose.md: a prepared count that changed drops the held press and says so. */
    @Test
    fun theCountLineStandsWhenThePreparedCountDiffered() {
        renderComposer(PostEditUiState(postId = "p1", body = "b", recordStaged = true, countChanged = true))
        compose.onNodeWithTag("post_edit_acts_footer_subline").assertTextContains(EDIT_COUNT_CHANGED_LINE)
    }

    private fun tagRows(vararg names: String) = names.map { TagRow(it) }

    // -- The Reference affordance and the finder (D20) --

    // CITING RIDES THE MENU on every content (`_shared.jsx:165-175`), post and
    // comment alike — its drawn home is the ⋮'s `Cite in a new post` row.
    @Test
    fun thePostsMenuCitesThePostItWasOpenedOn() {
        val referenced = mutableListOf<String>()
        renderDetail(
            detailFixture(loading = false, post = testPost("p1"), comments = emptyList()),
            viewerId = "someone-else",
            onReference = { referenced += it },
        )
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.cite").performClick()
        assertThat(referenced).containsExactly("p1")
    }

    @Test
    fun aCommentsMenuCitesTheCommentItWasOpenedOn() {
        val referenced = mutableListOf<String>()
        renderDetail(
            detailFixture(
                loading = false,
                post = testPost("p1"),
                comments = listOf(comment("c1")),
            ),
            signedIn = true,
            onReference = { referenced += it },
        )
        openComments()
        compose.onNodeIn(threadCard("c1"), threadPart("menu")).performClick()
        compose.onNodeWithTag("postDetail.menuSheet.cite").performClick()
        assertThat(referenced).containsExactly("c1")
    }

    @Test
    fun theFinderListsWhatResolvedAndPicksOnTap() {
        val picked = mutableListOf<String>()
        renderComposer(
            PostEditUiState(
                referenceSection = ReferenceSectionState(
                    finder = ReferenceFinderState(
                        query = "@ada",
                        candidates = listOf(
                            ReferenceCandidateRow("u1", testMentionTarget("ada")),
                        ),
                    ),
                ),
            ),
            onPickReference = { picked += it.targetId },
        )
        compose.onNodeWithTag("post_edit_finder_candidate_u1").performClick()
        assertThat(picked).containsExactly("u1")
    }

    /** Resolving nothing is the normal case mid-typing, not an error. */
    @Test
    fun aFinderThatResolvedNothingSaysSoWithoutAnErrorLine() {
        renderComposer(
            PostEditUiState(
                referenceSection = ReferenceSectionState(
                    finder = ReferenceFinderState(query = "ad", candidates = emptyList()),
                ),
            ),
        )
        compose.onNodeWithTag("post_edit_finder_empty").assertExists()
        compose.onNodeWithTag("post_edit_finder_failed").assertDoesNotExist()
    }

    @Test
    fun aFinderLookupThatFellOverShowsItsOwnLine() {
        renderComposer(
            PostEditUiState(
                referenceSection = ReferenceSectionState(
                    finder = ReferenceFinderState(query = "ada", failed = true),
                ),
            ),
        )
        compose.onNodeWithTag("post_edit_finder_failed").assertExists()
        compose.onNodeWithTag("post_edit_finder_empty").assertDoesNotExist()
    }

    @Test
    fun atTenCitationsTheDoorStaysForThePickerToSayTheLimit() {
        renderComposer(
            PostEditUiState(
                referenceSection = ReferenceSectionState(
                    references = (1..10).map { ReferenceRow("u$it", testMentionTarget("a$it")) },
                ),
            ),
        )
        // The cap is the picker's own line (ReferencePicker.md); the edit keeps its door.
        compose.onNodeWithTag("postEdit.references.add").assertExists()
    }

    /** Verbatim, on the chip the server named. */
    @Test
    fun aRefusedReferenceChipCarriesTheServersWords() {
        renderComposer(
            PostEditUiState(
                referenceSection = ReferenceSectionState(
                    references = listOf(
                        ReferenceRow(
                            "u1",
                            testMentionTarget("ada"),
                            error = "An artifact cannot cite itself.",
                        ),
                    ),
                ),
            ),
        )
        compose.onNodeWithTag("post_edit_reference_error_u1")
            .assertTextEquals("An artifact cannot cite itself.")
    }

    /**
     * A citation taken off reads back under its block with Undo, and the
     * foot counts the withdrawal at the counter-records its claim served
     * (B4) — Sign is the confirmation, and no dialog asks again (EditActs).
     */
    @Test
    fun aWithdrawnCitationReadsBackAndTheFootCountsItsServedCost() {
        val standing = ReferenceRow("u1", testMentionTarget("ada"), withdrawalCost = 3)
        var undone: String? = null
        renderComposer(
            PostEditUiState(
                postId = "p1",
                body = "b",
                referenceSection = ReferenceSectionState(
                    references = emptyList(),
                    loaded = listOf(standing),
                ),
            ),
        )
        compose.onNodeWithText("You're signing 3 things").assertExists()
        compose.onNodeWithTag("postEdit.references.withdrawn").performScrollTo()
        compose.onNode(hasText("Withdrawn: @ada") and hasAnyAncestor(hasTestTag("postEdit.references.withdrawn")))
            .assertExists()
        compose.onNodeWithTag("postEdit.references.withdrawn.undo").assertExists()
        assertThat(undone).isNull()
    }

    // -- The hide row (hidden-actors packet §5.2, §12.2) --

    private fun hiddenSet(repository: com.cogra.domain.testing.RecordingHiddenRepository) =
        com.cogra.domain.hidden.HiddenSet(
            repository,
            FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "someone-else") },
            CoroutineScope(Dispatchers.Unconfined),
        )

    private val ada = com.cogra.domain.ActorRef("ada-id", "ada")

    private fun twoByAdaOneByBo() = FeedUiState(
        loading = false,
        posts = listOf(
            testPost("p1", author = ada),
            testPost("p2", author = com.cogra.domain.ActorRef("bo-id", "bo")),
            testPost("p3", author = ada),
        ),
    )

    /** The feed under a hidden set, on a snackbar host the test can read. */
    private fun renderHiding(
        repository: com.cogra.domain.testing.RecordingHiddenRepository,
        host: androidx.compose.material3.SnackbarHostState = androidx.compose.material3.SnackbarHostState(),
    ) {
        val store = hiddenSet(repository)
        compose.setContent {
            androidx.compose.runtime.CompositionLocalProvider(
                com.cogra.core.designsystem.LocalSnackbarHostState provides host,
            ) {
                FeedScreen(
                    state = twoByAdaOneByBo(),
                    onRefresh = {},
                    onLoadMore = {},
                    onOpenPost = {},
                    onOpenActor = {},
                    onOpenTopic = {},
                    viewerId = "someone-else",
                    saved = savedWrites(RecordingSavedRepository()),
                    hidden = store,
                    stanceControl = { _, _, _ -> },
                )
            }
        }
    }

    /** FeedHidden.md:3 — hiding from a card takes the person's rows out; nothing marks the space. */
    @Test
    fun hideFromAFeedCardClosesThePersonsRows() {
        val repository = com.cogra.domain.testing.RecordingHiddenRepository()
        renderHiding(repository)
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.hide").assertTextEquals("Hide @ada").performClick()
        compose.waitForIdle()

        // Never asks first: the hide went out at the tap.
        assertThat(repository.hides).containsExactly("ada-id" to null)
        compose.onNodeWithTag(feedCard("p1")).assertDoesNotExist()
        compose.onNodeWithTag(feedCard("p3")).assertDoesNotExist()
        compose.onNodeWithTag(feedCard("p2")).assertExists()
    }

    /** FeedHidden.md:11 — the snackbar names the handle, and Undo stands the feed as it was. */
    @Test
    fun hideSnackbarNamesTheHandleAndUndoStandsTheFeedAsItWas() {
        val repository = com.cogra.domain.testing.RecordingHiddenRepository()
        val host = androidx.compose.material3.SnackbarHostState()
        renderHiding(repository, host)
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.hide").performClick()
        compose.waitForIdle()
        assertThat(host.currentSnackbarData?.visuals?.message)
            .isEqualTo("@ada is hidden.")
        assertThat(host.currentSnackbarData?.visuals?.actionLabel).isEqualTo("Undo")

        host.currentSnackbarData?.performAction()
        compose.waitForIdle()
        assertThat(repository.unhides).containsExactly("ada-id")
        compose.onNodeWithTag(feedCard("p1")).assertExists()
        compose.onNodeWithTag(feedCard("p3")).assertExists()
    }

    /** ReaderPostMenu.md:17, RowSigning.md:21 — a failed hide reverts, and its row says so with Retry. */
    @Test
    fun aFailedHideRevertsAndTheRowSaysRetry() {
        val repository = com.cogra.domain.testing.RecordingHiddenRepository().apply {
            hideAnswers.addLast(Outcome.Failed(java.io.IOException("down")))
        }
        renderHiding(repository)
        compose.onNodeIn(feedCard("p1"), "feed.card.menu").performClick()
        compose.onNodeWithTag("feed.menuSheet.hide").performClick()
        compose.waitForIdle()

        compose.onNodeWithTag(feedCard("p1")).assertExists()
        compose.onNodeWithTag("feed_post_p1_row_line", useUnmergedTree = true).assertExists()
        // Retry hides again and signs nothing.
        compose.onNodeWithText("Retry", useUnmergedTree = true).performClick()
        compose.waitForIdle()
        assertThat(repository.hides).hasSize(2)
    }
}

/** Well past the 18-line ceiling at any plausible card width. */
private val LONG_BODY = "Salt maps of the coast road, walked at low tide. ".repeat(80)

/**
 * A topic name that cannot draw whole inside the chip's cap.
 *
 * Longer than a real one needs to be: the JVM sandbox has no real fonts,
 * so Robolectric measures every glyph at roughly a pixel, and a name
 * that overflows on a phone still fits here. The mechanism under test is
 * the measurement against the cap, and this length crosses it in both
 * places.
 */
private val OVERLONG_TOPIC = "saltmarsh".repeat(12)

/** [text] drawn inside the references sheet's [row], found by the row's tag. */
private fun inRow(row: String, text: String) = hasText(text) and hasAnyAncestor(hasTestTag(row))

/** The row is heard saying [text], whichever painting geek mode chose. */
private fun androidx.compose.ui.test.SemanticsNodeInteraction.heardAs(text: String) =
    assert(androidx.compose.ui.test.hasContentDescription(text))
