// A POST WHOSE CLIP IS AT LEAST AS TALL AS IT IS WIDE HAS NO PAGE OF ITS OWN
// (behavior/Reel.md:5-15, :163, :247; round 88 lane C, point 5d), on the real
// NavHost: every door reaches the post's page, and the page hands on to the
// stream holding that one clip — back closing onto where the door stood, the
// thread raised where the door landed on a comment, the create landing's line
// said and no seeing counted. A clip wider than tall keeps its page, and the
// doors jakob turned (seam 684 point 9) keep it as they stood.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.media3.common.util.UnstableApi
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import androidx.navigation.toRoute
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.AuthTokens
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Page
import com.cogra.domain.PostView
import com.cogra.domain.UserProfile
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingViewHistoryRepository
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.feature.content.LANDED_SNACKBAR
import com.cogra.feature.content.POST_FROM_DRAFT
import com.cogra.feature.content.StreamOrigin
import com.cogra.feature.content.postFromTag
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

@UnstableApi
@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class ReelDoorsNavigationTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var viewHistory: RecordingViewHistoryRepository

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
    }

    @After
    fun tearDown() = VideoStage.release()

    /** Reel.md:5, :7, :9, :247 — a notification's door opens the stream holding that one clip, named back to it. */
    @Test
    fun aDoorOpensTheStreamHoldingThatOneClip() {
        onTheFeed()

        open(PostDetail("q1", from = "notifications"))
        waitForDoorStream()

        assertThat(doorFrom()).isEqualTo(StreamOrigin.Door("notifications").token)
        assertThat(navController.currentBackStack.value.none { it.destination.hasRoute<PostDetail>() }).isTrue()
        backDisc().assertContentDescriptionEquals("Back to Notifications")
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title q1") }

        // :9 — the one clip pages nowhere: a swipe keeps it.
        compose.onNodeWithTag("reel").performTouchInput { swipeUp() }
        compose.waitForIdle()
        assertThat(shownTitles()).containsExactly("Title q1")

        // :243 — back closes onto where the door stood.
        backDisc().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Feed>() }
    }

    /** Reel.md:247 — the back disc names where the door stood by the post detail's origin table. */
    @Test
    fun theBackDiscNamesWhereTheDoorStood() {
        onTheFeed()
        val table = listOf(
            "saved" to "Back to Saved",
            "post" to "Back to the post",
            "comments" to "Back to the comments",
            "stream" to "Back to the stream",
            "search" to "Back to the search",
            // A tag page's cards name the tag (PostDetail.md:75; round 88 rail slice).
            postFromTag("rust") to "Back to #rust",
            null to "Back to feed",
            // A clip from the composer's marker: no label is ruled for it.
            POST_FROM_DRAFT to "Back to feed",
        )
        table.forEach { (from, label) ->
            open(PostDetail("q1", from = from))
            waitUntil { onTop<Reel>() && doorFrom() == StreamOrigin.Door(from).token }
            waitForTag("reel.backDisc")
            backDisc().assertContentDescriptionEquals(label)
            compose.runOnIdle { navController.navigateUp() }
            waitUntil { onTop<Feed>() }
        }
    }

    /** Reel.md:5 — a clip wider than tall keeps its page (PostDetailVideo.md). */
    @Test
    fun aWideClipKeepsItsPage() {
        onTheFeed()

        open(PostDetail("w1", from = "notifications"))
        waitForTag("postDetail.header.back")
        compose.waitForIdle()

        assertThat(onTop<PostDetail>()).isTrue()
        assertThat(navController.currentBackStack.value.none { it.destination.hasRoute<Reel>() }).isTrue()
    }

    /** Jakob 2026-12-16, point 15 — a comment's head row naming a comment opens the one clip WITHOUT the thread. */
    @Test
    fun aHeadRowOpensTheOneClipWithoutTheThread() {
        onTheFeed()

        open(PostDetail("q1", from = "notifications", commentId = "c1", headRow = true))
        waitForDoorStream()
        compose.waitForIdle()

        assertThat(navController.currentBackStackEntry?.toRoute<Reel>()?.commentId).isNull()
        assertThat(compose.onAllNodesWithTag("postDetail.threadSheet", useUnmergedTree = true).fetchSemanticsNodes())
            .isEmpty()
    }

    /** Reel.md:11 — a door landing on a comment opens the one clip with the thread up, landed, the clip stopped. */
    @Test
    fun aCommentDoorRaisesTheThreadOverTheOneClip() {
        onTheFeed()

        open(PostDetail("q1", from = "notifications", commentId = "c1"))
        waitForDoorStream()

        waitForTag("postDetail.threadSheet.commentCard:c1")
        assertThat(navController.currentBackStackEntry?.toRoute<Reel>()?.commentId).isEqualTo("c1")
        compose.waitForIdle()
        assertThat(VideoStage.holding?.player?.playWhenReady ?: false).isFalse()
    }

    /** CommentNotFound.md:3 — a comment that is not there stays the whole screen: no stream, no thread. */
    @Test
    fun aMissingCommentStaysTheWholeScreen() {
        onTheFeed()
        content.missingComments += "c9"

        open(PostDetail("q1", from = "notifications", commentId = "c9"))
        waitForTag("postDetail.header.back")
        compose.waitForIdle()

        assertThat(onTop<PostDetail>()).isTrue()
        assertThat(navController.currentBackStack.value.none { it.destination.hasRoute<Reel>() }).isTrue()
    }

    /** Reel.md:13, :163, :247 — the create landing: the one clip, its line once, Back to feed, and no seeing. */
    @Test
    fun theCreateLandingIsTheOneClipAndNoSeeing() {
        onTheFeed()

        open(PostDetail("q1", published = true))
        waitForDoorStream()

        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodes(hasText(LANDED_SNACKBAR), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
        backDisc().assertContentDescriptionEquals("Back to feed")
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title q1") }
        backDisc().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Feed>() }
        compose.waitForIdle()

        assertThat(viewHistory.calls.flatten()).doesNotContain("q1")
    }

    /**
     * Reel.md:149 (design round 89 reel fill, d0a3c5c6c) — the landings after a
     * create and an edit, a link and a door: a post's own view, no last clip.
     */
    @Test
    fun aPostsOwnViewNeverSaysItsLastClip() {
        onTheFeed()
        val openings = listOf(
            PostDetail("q1", published = true),
            PostDetail("q1", from = "saved", edited = true),
            PostDetail("q1"),
            PostDetail("q1", from = "notifications"),
        )
        openings.forEach { opening ->
            open(opening)
            waitForDoorStream()
            compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title q1") }
            assertThat(lastClipLines()).isEqualTo(0)
            compose.runOnIdle { navController.navigateUp() }
            waitUntil { onTop<Feed>() }
        }
    }

    /** Reel.md:147 (design round 89 reel fill, d0a3c5c6c) — a list that happens to hold one clip says it. */
    @Test
    fun aListHoldingOneClipSaysItsLastClip() {
        onTheFeed()

        compose.onNodeWithTag("feed.card:p1").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Reel>() }

        waitUntil { lastClipLines() == 1 }
    }

    /** Reel.md:161 — an ordinary door's one clip standing whole on the stage is seen, once. */
    @Test
    fun anOrdinaryDoorsClipIsSeen() {
        onTheFeed()

        open(PostDetail("q1", from = "notifications"))
        waitForDoorStream()
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title q1") }
        backDisc().performSemanticsAction(SemanticsActions.OnClick)

        waitUntil { "q1" in viewHistory.calls.flatten() }
    }

    /** Round 88 lane C (Reel.md:7's GIVEN does not hold on a list): a clip card's words open its list's stream. */
    @Test
    fun aStreamClipCardsWordsOpenTheFeedsStream() {
        onTheFeed()

        compose.onNodeWithTag("feed.card:p1").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Reel>() }

        assertThat(doorFrom()).isEqualTo(StreamOrigin.Feed.token)
    }

    /** Reel.md:169 — a clip the reader paused stays paused when the stream comes back from a page it opened. */
    @Test
    fun aPausedClipStaysPausedAfterAPage() {
        onTheFeed()
        compose.onNodeWithTag("feed.card:p1").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Reel>() }
        waitForTag("reel.stage")
        compose.runOnIdle { VideoStage.rendered("https://example.invalid/p1.mp4") }
        compose.onNodeWithTag("reel.stage", useUnmergedTree = true).performTouchInput { click(center) }
        waitForTag("reel.playDisc")

        compose.onNodeWithTag("reel.rail.author", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Profile>() }
        compose.runOnIdle { navController.navigateUp() }
        waitUntil { onTop<Reel>() }

        waitForTag("reel.playDisc")
        compose.waitForIdle()
        assertThat(VideoStage.holding?.player?.playWhenReady ?: false).isFalse()
    }

    /** A member on the feed: a portrait clip and a wide clip; a portrait and a wide post the feed does not list. */
    private fun onTheFeed() {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        profiles.others["mira"] = testProfile(id = "mira-1", handle = "mira")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        val listed = listOf(clip("p1", PORTRAIT), clip("p2", WIDE))
        content.listing = listed
        (listed + clip("q1", PORTRAIT) + clip("w1", WIDE)).forEach {
            content.details[it.id] = PostDetailView(post = it, comments = Page(listOf(testComment("c1")), null, false))
        }
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        waitForTag("feed.card:p1")
    }

    private fun lastClipLines(): Int =
        compose.onAllNodesWithTag("reel.caption.notice:end", useUnmergedTree = true).fetchSemanticsNodes().size

    private fun doorFrom(): String? = navController.currentBackStackEntry?.toRoute<Reel>()?.from

    private fun open(route: PostDetail) = compose.runOnIdle { navController.navigate(route) }

    private fun waitForDoorStream() {
        waitUntil { onTop<Reel>() }
        waitForTag("reel.backDisc")
    }

    private fun backDisc() = compose.onNodeWithTag("reel.backDisc", useUnmergedTree = true)

    private fun shownTitles(): List<String> =
        compose.onAllNodesWithTag("reel.caption.title", useUnmergedTree = true).fetchSemanticsNodes()
            .map { node -> node.config[SemanticsProperties.Text].joinToString { it.text } }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitUntil(condition: () -> Boolean) = compose.waitUntil(timeoutMillis = 30_000, condition)

    private inline fun <reified T : Any> onTop(): Boolean =
        navController.currentBackStackEntry?.destination?.hasRoute<T>() == true

    private fun clip(id: String, ratio: Float): PostView = testPost(id).copy(
        content = testModeratedField(null),
        author = ActorRef("mira-1", "mira", displayName = "Mira"),
        attachments = listOf(
            MediaAssetView(
                id = "m-$id",
                url = "https://example.invalid/$id.mp4",
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = ratio,
                mimeType = "video/mp4",
                durationMs = 8_000,
            ),
        ),
    )

    private companion object {
        const val PORTRAIT = 9f / 16f
        const val WIDE = 16f / 9f
    }
}
