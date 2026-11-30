// THE STREAM'S DOORS ON THE REAL NAVHOST (behavior/Reel.md, PostDetailVideo.md:33,
// ProfileOther.md): a stream clip's tap on a feed card opens the stream in the
// Feed tab's stack, its way back closes it onto the feed as left, the author and
// the score open their pages reading `Back to the stream`, and the detail's clip
// tap returns into the stream at the held clip.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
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
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.feature.content.POST_FROM_STREAM
import com.cogra.feature.profile.STREAM_ORIGIN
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
class ReelNavigationTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
    }

    @After
    fun tearDown() = VideoStage.release()

    /** A member on the feed: a portrait clip, a wide clip, another portrait clip. */
    private fun onTheFeed(
        posts: List<PostView> = listOf(clip("p1", PORTRAIT), clip("p2", WIDE), clip("p3", PORTRAIT)),
    ) {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        profiles.others["mira"] = testProfile(id = "mira-1", handle = "mira")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        content.listing = posts
        posts.forEach { content.details[it.id] = PostDetailView(post = it, comments = Page(emptyList(), null, false)) }
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        waitForTag("feed.card:${posts.first().id}")
    }

    private fun tapMediaOf(postId: String) {
        compose.onNode(hasTestTag("feed.card.media") and hasAnyAncestor(hasTestTag("feed.card:$postId")))
            .performSemanticsAction(SemanticsActions.OnClick)
    }

    private fun tap(tag: String) {
        compose.onNodeWithTag(tag, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
    }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private inline fun <reified T : Any> waitForRoute() {
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<T>() == true
        }
    }

    private fun shownTitle(): List<String> =
        compose.onAllNodesWithTag("reel.caption.title", useUnmergedTree = true).fetchSemanticsNodes()
            .map { node -> node.config[SemanticsProperties.Text].joinToString { it.text } }

    /** Reel.md:3, :19, :21 — a portrait clip's tap opens the stream on it, the bar staying with Feed lit. */
    @Test
    fun aPortraitClipsTapOpensTheStreamWithTheBarOnIt() {
        onTheFeed()

        tapMediaOf("p1")
        waitForRoute<Reel>()
        waitForTag("reel.caption.title")

        assertThat(navController.currentBackStackEntry?.toRoute<Reel>()?.postId).isEqualTo("p1")
        assertThat(shownTitle()).containsExactly("Title p1")
        waitForTag("reel.bottomBar")
        assertThat(navController.currentBackStackEntry?.destination?.parent?.hasRoute<FeedTab>()).isTrue()
    }

    /** Reel.md:3 — a wide clip stays out of the stream and opens its post. */
    @Test
    fun aWideClipsTapOpensItsPost() {
        // The wide clip leads, so its card is the one on screen.
        onTheFeed(listOf(clip("p2", WIDE), clip("p1", PORTRAIT)))

        tapMediaOf("p2")
        waitForRoute<PostDetail>()

        assertThat(navController.currentBackStackEntry?.toRoute<PostDetail>()?.postId).isEqualTo("p2")
    }

    /** Reel.md:107 — Back closes the stream onto the feed it narrowed, where it was. */
    @Test
    fun backClosesTheStreamOntoTheFeed() {
        onTheFeed()
        tapMediaOf("p1")
        waitForTag("reel.backDisc")

        compose.onNodeWithTag("reel.backDisc", useUnmergedTree = true)
            .assertContentDescriptionEquals("Back to feed")
            .performSemanticsAction(SemanticsActions.OnClick)
        waitForRoute<Feed>()

        waitForTag("feed.card:p1")
    }

    /** Reel.md:105 — the author's avatar opens their profile, its arrow reading Back to the stream. */
    @Test
    fun theAuthorOpensTheProfileBackToTheStream() {
        onTheFeed()
        tapMediaOf("p1")
        waitForTag("reel.rail.author")

        tap("reel.rail.author")
        waitForRoute<Profile>()

        val route = navController.currentBackStackEntry?.toRoute<Profile>()
        assertThat(route?.handle).isEqualTo("mira")
        assertThat(route?.from).isEqualTo(STREAM_ORIGIN)
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodes(hasContentDescription("Back to the stream")).fetchSemanticsNodes().isNotEmpty()
        }
    }

    /**
     * Reel.md:33, PostDetailVideo.md:33 — the score opens the post reading Back
     * to the stream, and the detail's clip tap returns into the stream at the
     * held clip.
     */
    @Test
    fun theScoreOpensThePostAndItsClipTapReturnsToTheHeldClip() {
        onTheFeed()
        tapMediaOf("p1")
        waitForTag("reel.rail.author")
        // The stream moves to the next stream clip — the wide one is not among them.
        compose.onNodeWithTag("reel").performTouchInput { swipeUp() }
        compose.waitUntil(timeoutMillis = 30_000) { shownTitle() == listOf("Title p3") }

        // The door is keyed by the face it wears (`reel.rail.score:<state>`).
        compose.onNode(
            SemanticsMatcher("the score door") {
                it.config.getOrNull(SemanticsProperties.TestTag)?.startsWith("reel.rail.score:") == true
            },
            useUnmergedTree = true,
        ).performSemanticsAction(SemanticsActions.OnClick)
        waitForRoute<PostDetail>()
        val detail = navController.currentBackStackEntry?.toRoute<PostDetail>()
        assertThat(detail?.postId).isEqualTo("p3")
        assertThat(detail?.from).isEqualTo(POST_FROM_STREAM)
        waitForTag("postDetail.header.back")
        compose.onNodeWithTag("postDetail.header.back").assertContentDescriptionEquals("Back to the stream")

        waitForTag("detail_clip_video")
        compose.onNodeWithTag("detail_clip_video", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        waitForRoute<Reel>()

        compose.waitUntil(timeoutMillis = 30_000) { shownTitle() == listOf("Title p3") }
    }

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
