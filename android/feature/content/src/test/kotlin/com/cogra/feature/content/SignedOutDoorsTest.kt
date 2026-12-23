package com.cogra.feature.content

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeUp
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.domain.score.TraceOrigin
import com.cogra.domain.score.TraceThingKind
import com.cogra.domain.testing.TraceCast
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The three legal doors on a guest's feed, posts, scores and wallet
 * (FeedBare.md:45, PostDetail.md:77, FeedEntry.md:33, WalletComingSoon.md:27).
 * A tall screen, so a page's end is on it.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h1700dp")
class SignedOutDoorsTest {

    @get:Rule
    val compose = createComposeRule()

    private val opened = mutableListOf<LegalDoorPage>()
    private var board by mutableStateOf("")
    private var signedOut by mutableStateOf(true)

    private fun registeredDoors(board: String): List<String> =
        JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject(board).getJSONObject("nodes")
            .keys().asSequence().filter { ".legal" in it }.toList()

    private fun show(screens: Map<String, @Composable () -> Unit>) {
        board = screens.keys.first()
        compose.setContent {
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut) { opened += it }) {
                key(board) { screens.getValue(board)() }
            }
        }
    }

    /** Each board's registered line stands on its screen, and each door opens its page. */
    private fun everyDoorStandsAndOpens(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            val paths = registeredDoors(name)
            assertWithMessage(name).that(paths).hasSize(LegalDoorPage.entries.size + 1)
            paths.forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertIsDisplayed() }
            opened.clear()
            val line = paths.minBy { it.length }
            listOf("imprint", "privacy", "terms").forEach { compose.onNodeWithTag("$line.$it").performClick() }
            assertWithMessage(name).that(opened).containsExactlyElementsIn(LegalDoorPage.entries).inOrder()
        }
    }

    private fun drawn(screen: @Composable () -> Unit) = screen

    private val feed: @Composable () -> Unit = {
        FeedScreen(
            state = FeedUiState(loading = false, posts = (1..30).map { testPost("p$it") }),
            onRefresh = {},
            onLoadMore = {},
            onOpenPost = {},
            onOpenActor = {},
            onOpenTopic = {},
        )
    }

    private fun detail(state: PostDetailUiState): @Composable () -> Unit = {
        PostDetailScreen(
            state = state,
            viewerId = null,
            onRefresh = {},
            onReveal = { _, _ -> },
            onEdit = {},
            onOpenActor = {},
            onOpenPost = {},
            onOpenTopic = {},
            onReference = {},
            onShare = {},
            onBack = {},
        )
    }

    private fun trace(): @Composable () -> Unit = {
        val cover = TraceCover(TraceThingKind.POST, "A post", "Words", "Ada", null, null, TraceCast.POST_CREATED)
        TraceScreen(
            state = TraceUiState(TraceView.Settling, unfolded = false),
            args = TraceArgs(
                TraceCast.POST_ID,
                TraceThingKind.POST,
                TraceOrigin.Feed,
                settling = true,
                viewer = TraceCast.SOL.id,
                cover = cover,
                level = TraceLevel.Entry,
            ),
            onBack = {},
            onOpen = {},
            onRetry = {},
            onUnfold = {},
        )
    }

    // The four levels of the score are one page's column, so one state stands for them.
    private val pages = mapOf(
        "FeedBare" to feed,
        "PostDetail" to detail(PostDetailUiState(loading = false, post = testPost("p1"))),
        "FeedEntry" to trace(),
        "FeedEntryMoved" to trace(),
        "RankPath" to trace(),
        "RankHop" to trace(),
        "RankRecords" to trace(),
        "WalletComingSoon" to drawn { WalletComingSoonScreen(reselects = 0, onChats = {}, bell = null) },
    )

    // PostNotFound.md:29, CommentNotFound.md:29, PostUnreachable.md:31.
    private val unread = mapOf(
        "PostNotFound" to detail(PostDetailUiState(loading = false, notFound = true)),
        "CommentNotFound" to
            detail(PostDetailUiState(loading = false, post = testPost("p1"), commentNotFound = true)),
        "PostUnreachable" to
            detail(PostDetailUiState(loading = false, transportFault = TransportFault.REFRESH)),
    )

    @Test
    fun everyBoardsDoorsStandAndOpen() = everyDoorStandsAndOpens(pages)

    @Test
    fun aPostThatDidNotComeEndsWithTheDoors() = theDoorsStandUnnamed(unread)

    @Test
    fun aSignedInReaderHasNoDoors() = noDoorStandsSignedIn(pages + unread)

    // FeedBare.md:45: the last line of the collapsing top, leaving and returning with it.
    @Test
    fun theFeedsLineLeavesAndReturnsWithItsTop() {
        show(mapOf("FeedBare" to feed))
        val line = compose.onNodeWithTag("feed.legal", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val band = compose.onNodeWithTag("feed.band", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val list = compose.onNodeWithTag("feed_list").getUnclippedBoundsInRoot()
        assertThat(line.top.value).isAtLeast(band.bottom.value)
        assertThat(line.bottom.value).isAtMost(list.top.value + 1f)

        compose.onNodeWithTag("feed_list").performTouchInput { swipeUp() }
        compose.waitForIdle()
        assertThat(compose.onAllNodesWithTag("feed.legal").fetchSemanticsNodes()).isEmpty()
        repeat(SWIPES_TO_THE_TOP) { compose.onNodeWithTag("feed_list").performTouchInput { swipeDown() } }
        compose.waitForIdle()
        compose.onNodeWithTag("feed.legal", useUnmergedTree = true).assertIsDisplayed()
    }

    private fun noDoorStandsSignedIn(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        signedOut = false
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            assertWithMessage(name).that(compose.onAllNodesWithText("Imprint").fetchSemanticsNodes()).isEmpty()
        }
    }

    /** A board that registers no name for the line: its words, once. */
    private fun theDoorsStandUnnamed(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            opened.clear()
            listOf("Imprint", "Privacy Policy", "Terms").forEach {
                compose.onNodeWithText(it).assertIsDisplayed().performClick()
            }
            assertWithMessage(name).that(opened).containsExactlyElementsIn(LegalDoorPage.entries).inOrder()
        }
    }

    private companion object {
        const val SWIPES_TO_THE_TOP = 4
    }
}
