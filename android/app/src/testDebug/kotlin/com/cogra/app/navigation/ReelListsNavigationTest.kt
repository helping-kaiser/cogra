// THE LISTS THE STREAM WALKS WHOSE ROWS ARE NOT CARDS, on the real NavHost
// (behavior/Reel.md:5, :7, :19; lanes F and G): Explore's post results and a
// profile's Everything tab open THEIR stream on a tall or square clip, back
// naming the list; a card that opens a comment opens the tab's stream with the
// thread up on it; an edit begun on History's own-post menu lands on the one
// clip named back to History (Reel.md:287; seam 694 point 4).

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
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
import com.cogra.domain.ActFamily
import com.cogra.domain.ActorRef
import com.cogra.domain.AuthTokens
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostView
import com.cogra.domain.RecordLink
import com.cogra.domain.RecordRow
import com.cogra.domain.UserProfile
import com.cogra.domain.search.SearchHit
import com.cogra.domain.search.SearchNode
import com.cogra.domain.search.SearchPage
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.feature.content.StreamOrigin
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
import java.time.Instant
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

@UnstableApi
@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class ReelListsNavigationTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var search: ScriptedSearchRepository

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
    }

    @After
    fun tearDown() = VideoStage.release()

    /** Reel.md:5 (lane F) — a portrait result opens the results' stream, Back to the search, the wide one out. */
    @Test
    fun aSearchResultOpensTheResultsStream() {
        search.respond = { _, _ -> Outcome.Success(page("q1", "w1", "q2")) }
        member()
        tapSlot("search")
        waitUntil { onTop<Explore>() }
        compose.onNodeWithTag("explore.searchField.input", useUnmergedTree = true).performTextInput("salt")
        waitForTag("explore.result:1")

        compose.onNodeWithTag("explore.result:1", useUnmergedTree = true).performClick()
        waitUntil { onTop<Reel>() }

        assertThat(navController.currentBackStackEntry?.toRoute<Reel>()?.from).isEqualTo(StreamOrigin.Search.token)
        waitForTag("reel.backDisc")
        backDisc().assertContentDescriptionEquals("Back to the search")
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title q1") }
        compose.onNodeWithTag("reel").performTouchInput { swipeUp() }
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title q2") }

        compose.onNodeWithTag("reel.backDisc", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Explore>() }
        waitForTag("explore.result:1")
    }

    /** Reel.md:7 (lanes F, G) — an Everything card's clip opens the tab's stream, each post once, named back. */
    @Test
    fun anEverythingCardOpensTheTabsStream() {
        profiles.records = listOf(
            RecordRow("r1", ActFamily.PUBLISH, true, "One", RecordLink.ToPost("q1")),
            RecordRow("r2", ActFamily.PUBLISH, false, "One again", RecordLink.ToPost("q1")),
            RecordRow("r3", ActFamily.PUBLISH, true, "Two", RecordLink.ToPost("q2")),
        )
        member()
        openEverything()

        compose.onAllNodesWithTag(CHRONICLE_ROW, useUnmergedTree = true)[0].performScrollTo().performClick()
        waitUntil { onTop<Reel>() }

        assertThat(navController.currentBackStackEntry?.toRoute<Reel>()?.from)
            .isEqualTo(StreamOrigin.Everything(own = true).token)
        waitForTag("reel.backDisc")
        backDisc().assertContentDescriptionEquals("Back to your profile")
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title q1") }
        compose.onNodeWithTag("reel").performTouchInput { swipeUp() }
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title q2") }
    }

    /** Reel.md:19 (lane G) — an Everything card opening a comment opens the tab's stream, the thread up on it. */
    @Test
    fun anEverythingCommentCardOpensTheTabsStreamWithTheThreadUp() {
        profiles.records = listOf(RecordRow("r1", ActFamily.TAG, false, "Words", RecordLink.ToComment("q1", "c1")))
        member()
        openEverything()

        compose.onAllNodesWithTag(CHRONICLE_ROW, useUnmergedTree = true)[0].performScrollTo().performClick()
        waitUntil { onTop<Reel>() }

        val route = navController.currentBackStackEntry?.toRoute<Reel>()
        assertThat(route?.from).isEqualTo(StreamOrigin.Everything(own = true).token)
        assertThat(route?.commentId).isEqualTo("c1")
        waitForTag("postDetail.threadSheet.commentCard:c1")
    }

    /** Reel.md:23, :287; seam 694 point 4 — an edit begun on History lands on the one clip named back to History. */
    @Test
    fun anEditBegunOnHistoryLandsOnTheOneClipNamedBackToHistory() {
        member()
        compose.runOnIdle { navController.navigate(History) }
        waitUntil { onTop<History>() }
        compose.runOnIdle { navController.navigate(ComposePost("q1")) }
        waitUntil { onTop<ComposePost>() }

        compose.runOnIdle { navController.openPostAfterOwnEdit("q1") }

        waitUntil { onTop<Reel>() }
        val route = navController.currentBackStackEntry?.toRoute<Reel>()
        assertThat(route?.from).isEqualTo(StreamOrigin.Door("history").token)
        assertThat(route?.edited).isTrue()
        waitForTag("reel.backDisc")
        compose.onNodeWithTag("reel.backDisc", useUnmergedTree = true).assertContentDescriptionEquals("Back to History")
        compose.onNodeWithTag("reel.backDisc", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<History>() }
    }

    /** ReplySealKeyAbsent.md:7, Restore.md:39 â restored, a reply raised over the feed leaves over its post. */
    @Test
    fun aReplyRestoredOverTheFeedLeavesOverItsPost() {
        member()
        openReply(ReplyWizard("c1", isComment = true, "Hi", "Hi", "mira", postId = "w1"))
        compose.runOnIdle { navController.reportToCurrent(actorRestoredKey, true) }
        val wizard = navController.currentBackStackEntry!!
        waitUntil { wizard.savedStateHandle.get<Boolean>("reply_restored_here") == true }

        pressBack()

        waitUntil { onTop<PostDetail>() }
        val page = navController.currentBackStackEntry?.toRoute<PostDetail>()
        assertThat(page?.postId).isEqualTo("w1")
        assertThat(page?.commentId).isEqualTo("c1")
        waitForTag("postDetail.threadSheet.commentCard:c1")
        // The feed the thread was raised over stays beneath.
        assertThat(navController.previousBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    /** The same over a tall clip: the stream holding its one clip, the thread up. */
    @Test
    fun aReplyRestoredOverTheFeedLeavesOverItsClipsStream() {
        member()
        openReply(ReplyWizard("q1", isComment = false, "Title q1", "", "jakob", postId = "q1"))
        compose.runOnIdle { navController.reportToCurrent(actorRestoredKey, true) }
        val wizard = navController.currentBackStackEntry!!
        waitUntil { wizard.savedStateHandle.get<Boolean>("reply_restored_here") == true }

        pressBack()

        waitUntil { onTop<Reel>() }
        val reel = navController.currentBackStackEntry?.toRoute<Reel>()
        assertThat(reel?.postId).isEqualTo("q1")
        assertThat(StreamOrigin.of(reel!!.from)).isInstanceOf(StreamOrigin.Door::class.java)
        assertThat(reel.threadUp).isTrue()
        waitForTag("postDetail.threadSheet")
    }

    /**
     * ReplySettled.md:3, :9; ReplySeal.md:17: a reply SIGNED after the restore
     * over a clip lands in the stream's thread. The page it leaves onto hands
     * on to the stream, and what it signed goes along with it.
     */
    @Test
    fun aReplySignedAfterTheRestoreLandsInTheClipsStreamThread() {
        member()
        val route = ReplyWizard("q1", isComment = false, "Title q1", "", "jakob", postId = "q1")
        openReply(route)

        // What the seal's Sign does once a key was restored there (ReplyDestination's onSigned).
        compose.runOnIdle {
            navController.leaveReply(route, overPost = true)
            navController.reportToCurrent(commentSignedKey, true)
            navController.reportToCurrent(commentParentKey, null)
        }

        waitUntil { onTop<Reel>() }
        waitForTag("postDetail.threadSheet")
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithText(SIGNED_LANDING).fetchSemanticsNodes().isNotEmpty()
        }
    }

    /** ReplySealKeyAbsent.md:7 — a restored reply to a wide post leaves over its page, the thread up. */
    @Test
    fun aReplyToAWidePostRestoredLeavesOverItsPageWithTheThreadUp() {
        member()
        openReply(ReplyWizard("w1", isComment = false, "Title w1", "", "jakob", postId = "w1"))
        compose.runOnIdle { navController.reportToCurrent(actorRestoredKey, true) }
        val wizard = navController.currentBackStackEntry!!
        waitUntil { wizard.savedStateHandle.get<Boolean>("reply_restored_here") == true }

        pressBack()

        waitUntil { onTop<PostDetail>() }
        assertThat(navController.currentBackStackEntry?.toRoute<PostDetail>()?.threadUp).isTrue()
        waitForTag("postDetail.threadSheet")
    }

    /** Reel.md:295, :183, :185 — reopened on a clip whose read fails, the stream stands on it with Retry. */
    @Test
    fun aOneClipStreamWhoseReadFailsStandsWithRetry() {
        member()
        compose.runOnIdle { navController.navigate(Reel("g1", from = StreamOrigin.Door("history").token)) }
        waitForTag("reel.stage.retry:unloaded-bare")
        compose.waitForIdle()

        // Never closed onto its door, never the post's page.
        assertThat(onTop<Reel>()).isTrue()
        backDisc().assertContentDescriptionEquals("Back to History")

        val clip = clip("g1", PORTRAIT)
        content.details["g1"] = PostDetailView(post = clip, comments = Page(emptyList(), null, false))
        compose.onNodeWithTag("reel.stage.retry:unloaded-bare", useUnmergedTree = true).performClick()

        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title g1") }
        assertThat(onTop<Reel>()).isTrue()
    }

    /** EditCompose.md:165, PostDetail.md:75 — a removed post's edit closes onto a page naming its list. */
    @Test
    fun aRemovedPostsEditBegunOnSavedClosesOntoAPageReadingBackToSaved() {
        member()
        compose.runOnIdle { navController.navigate(Saved) }
        waitUntil { onTop<Saved>() }
        compose.runOnIdle { navController.navigate(ComposePost("w1")) }
        waitUntil { onTop<ComposePost>() }

        compose.runOnIdle { navController.closeOntoPostPage("w1") }

        waitUntil { onTop<PostDetail>() }
        waitForTag(PAGE_BACK)
        compose.onNodeWithTag(PAGE_BACK).assertContentDescriptionEquals("Back to Saved")
        pressBack()
        waitUntil { onTop<Saved>() }
    }

    /** ReplySealKeyAbsent.md:7, Reel.md:287 — a tall clip's page hands on to its stream, the origin with it. */
    @Test
    fun aReplyRestoredOverSavedsThreadLeavesOverAStreamReadingBackToTheComments() {
        member()
        compose.runOnIdle { navController.navigate(Saved) }
        waitUntil { onTop<Saved>() }
        // The thread hands its place up as a reply leaves it.
        compose.runOnIdle { navController.reportToCurrent(commentsPlaceKey, intArrayOf(0, 0)) }
        val route = ReplyWizard("q1", isComment = false, "Title q1", "", "jakob", postId = "q1")
        openReply(route)

        compose.runOnIdle { navController.leaveReply(route, overPost = true) }

        waitUntil { onTop<Reel>() }
        waitForTag("reel.backDisc")
        backDisc().assertContentDescriptionEquals("Back to the comments")
    }

    /** As built â no restore, the reply leaves to the page the thread was raised over. */
    @Test
    fun aReplyWithNoRestoreLeavesToItsHost() {
        member()
        openReply(ReplyWizard("c1", isComment = true, "Hi", "Hi", "mira", postId = "w1"))

        pressBack()

        waitUntil { onTop<Feed>() }
    }

    private fun openReply(route: ReplyWizard) {
        compose.runOnIdle { navController.navigate(route) }
        waitUntil { onTop<ReplyWizard>() }
        compose.waitForIdle()
    }

    private fun pressBack() {
        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
    }

    /** A member on the feed; q1, q2 portrait clips and w1 a wide one, all readable. */
    private fun member() {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        val clips = listOf(clip("q1", PORTRAIT), clip("w1", WIDE), clip("q2", PORTRAIT))
        content.listing = clips
        clips.forEach {
            content.details[it.id] = PostDetailView(post = it, comments = Page(listOf(testComment("c1")), null, false))
        }
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        waitForTag("feed.card:q1")
    }

    private fun backDisc() = compose.onNodeWithTag("reel.backDisc", useUnmergedTree = true)

    private fun openEverything() {
        compose.onNodeWithTag("feed.bottomBar.profileSlot").performClick()
        waitUntil { onTop<Profile>() }
        waitForTag("profile.identity.name")
        compose.onNodeWithTag("profile.tabRow.everythingTab").performScrollTo().performClick()
        waitForTag(CHRONICLE_ROW)
    }

    private fun page(vararg ids: String) = SearchPage(
        hits = ids.map { SearchHit(SearchNode.Post(it, "Title $it", Instant.EPOCH, null), score = null) },
        endCursor = null,
        hasNextPage = false,
        hasMorePeople = false,
    )

    private fun tapSlot(slot: String) {
        compose.onNode(
            SemanticsMatcher("is the bar's $slot slot") { node ->
                node.config.getOrNull(SemanticsProperties.TestTag)
                    ?.let { it == "bar_$slot" || it.endsWith(".bottomBar.${slot}Slot") } == true
            },
        ).performClick()
        compose.waitForIdle()
    }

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
        author = ActorRef("u1", "jakob", displayName = "Jakob"),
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
        const val CHRONICLE_ROW = "chronicle_row_open"
        const val PAGE_BACK = "postDetail.header.back"

        // The thread's own word for a just-signed comment (content_post_saved).
        const val SIGNED_LANDING = "Signed — landing on the graph"
    }
}
