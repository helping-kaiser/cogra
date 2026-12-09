// THE STREAM'S OTHER ORIGINS ON THE REAL NAVHOST (behavior/Reel.md:3, :21,
// :61-63, :107-113): a stream clip's tap on a card of Saved, History, another's
// profile posts, the reader's own or a tag's page opens the stream above that
// list in its tab's stack; the back disc names the list, the bar lights the
// root that stack began in, Back closes the stream onto the list, and the
// stream pages through the list's own next page. The origin stays the list it
// was opened from after the stream's detail and profile doors come back, and a
// clip standing on the stage is seen once from every origin (seam 511 G9).

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.Dp
import androidx.media3.common.util.UnstableApi
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import androidx.navigation.toRoute
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.app.di.ScriptedTopicRepository
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.AuthTokens
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostView
import com.cogra.domain.TaggedNode
import com.cogra.domain.UserProfile
import com.cogra.domain.history.HistoryCard
import com.cogra.domain.history.HistoryEntry
import com.cogra.domain.history.HistoryPage
import com.cogra.domain.saved.SavedCard
import com.cogra.domain.saved.SavedEntry
import com.cogra.domain.saved.SavedPage
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.HistoryRead
import com.cogra.domain.testing.RecordingSavedRepository
import com.cogra.domain.testing.RecordingViewHistoryRepository
import com.cogra.domain.testing.SavedRead
import com.cogra.domain.testing.ScriptedHistoryRepository
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.domain.testing.testTaggedContent
import com.cogra.domain.testing.testTopicClaim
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
import java.io.IOException
import java.time.Instant
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

@UnstableApi
@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class ReelOriginsNavigationTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var saved: RecordingSavedRepository

    @Inject lateinit var history: ScriptedHistoryRepository

    @Inject lateinit var topics: ScriptedTopicRepository

    @Inject lateinit var viewHistory: RecordingViewHistoryRepository

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
    }

    @After
    fun tearDown() = VideoStage.release()

    /** Reel.md:111, :21 — Saved's card opens the stream reading Back to Saved, Profile lit; Back lands on Saved. */
    @Test
    fun savedsClipOpensTheStreamBackToSavedWithProfileLit() {
        keptInSaved(listOf(clip("s1")))
        openSaved()

        tapMediaOf("saved.card", "s1")
        waitForStream(StreamOrigin.Saved)

        backDisc().assertContentDescriptionEquals("Back to Saved")
        assertLit("profile")
        backDisc().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Saved>() }
        waitForTag("saved.card:s1")
    }

    /** Reel.md:111, :21 — History's row opens the stream reading Back to History, Profile lit; Back lands on History. */
    @Test
    fun historysClipOpensTheStreamBackToHistoryWithProfileLit() {
        seenInHistory(listOf(clip("h1")))
        openHistory()

        tapMediaOf("history.card", "h1")
        waitForStream(StreamOrigin.History)

        backDisc().assertContentDescriptionEquals("Back to History")
        assertLit("profile")
        backDisc().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<History>() }
    }

    /** Reel.md:111, :21 — another's profile posts: Back to the profile, the Feed stack it was opened in lit. */
    @Test
    fun anothersProfilePostOpensTheStreamBackToTheProfile() {
        member(feed = listOf(testPost("f1").copy(author = MIRA)))
        profiles.posts["mira-1"] = listOf(clip("m1"))
        render()
        waitForTag("feed.card:f1")
        compose.onNodeWithTag("feed.card.authorChip").performClick()
        waitUntil { onTop<Profile>() }
        waitForTag("profile.posts.card:m1")

        tapMediaOf("profile.posts.card", "m1")
        waitForStream(StreamOrigin.Profile(own = false))

        backDisc().assertContentDescriptionEquals("Back to the profile")
        assertLit("feed")
        backDisc().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Profile>() && navController.currentBackStackEntry?.toRoute<Profile>()?.handle == "mira" }
    }

    /** Reel.md:111, :21 — the reader's own profile posts: Back to your profile, Profile lit. */
    @Test
    fun ownProfilePostOpensTheStreamBackToYourProfile() {
        member()
        profiles.posts["u1"] = listOf(clip("o1", author = JAKOB))
        render()
        waitForTag("feed.bottomBar")
        openOwnProfile()
        waitForTag("profile.posts.card:o1")

        tapMediaOf("profile.posts.card", "o1")
        waitForStream(StreamOrigin.Profile(own = true))

        backDisc().assertContentDescriptionEquals("Back to your profile")
        assertLit("profile")
    }

    /** Reel.md:3, :111, :21 (seam 511 G2) — a tag's page: Back to #rust, the tag page's own root lit. */
    @Test
    fun aTagPagesClipOpensTheStreamBackToTheTag() {
        val tagged = clip("t1").copy(topics = listOf(testTopicClaim("rust")))
        member(feed = listOf(tagged))
        topics.content["rust"] = listOf(testTaggedContent("t1").copy(node = TaggedNode.Post(tagged)))
        render()
        waitForTag("feed.card.tagsLine.tag:rust")
        compose.onNodeWithTag("feed.card.tagsLine.tag:rust").performSemanticsAction(SemanticsActions.OnClick)
        waitForTag("tagPage.card:t1")

        tapMediaOf("tagPage.card", "t1")
        waitForStream(StreamOrigin.Tag("rust"))

        backDisc().assertContentDescriptionEquals("Back to #rust")
        assertLit("feed")
        backDisc().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Topic>() }
    }

    /**
     * Reel.md:113 — the stream re-entered from its post's detail (the detail's
     * clip tap) still names Saved and closes onto Saved, never onto the detail.
     */
    @Test
    fun theOriginStaysSavedAfterTheDetailsClipTapReturns() {
        keptInSaved(listOf(clip("s1")))
        openSaved()
        tapMediaOf("saved.card", "s1")
        waitForStream(StreamOrigin.Saved)

        scoreDoor().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<PostDetail>() }
        waitForTag("detail_clip_video")
        compose.onNodeWithTag("detail_clip_video", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        waitForStream(StreamOrigin.Saved)

        backDisc().assertContentDescriptionEquals("Back to Saved")
        backDisc().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Saved>() }
    }

    /** Reel.md:105, :113 — back from the author's profile, the stream still names Saved and closes onto it. */
    @Test
    fun theOriginStaysSavedAfterTheAuthorsProfileComesBack() {
        keptInSaved(listOf(clip("s1")))
        openSaved()
        tapMediaOf("saved.card", "s1")
        waitForStream(StreamOrigin.Saved)

        tap("reel.rail.author")
        waitUntil { onTop<Profile>() }
        compose.runOnIdle { navController.navigateUp() }
        waitForStream(StreamOrigin.Saved)

        backDisc().assertContentDescriptionEquals("Back to Saved")
        backDisc().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Saved>() }
    }

    /** Reel.md:61, :63 (R13-R15) — past Saved's loaded rows the stream asks Saved's next page; a failure stands its line, Retry asks again. */
    @Test
    fun theStreamPagesThroughSavedsNextPageAndRetriesAFailedOne() {
        saved.pages[SavedRead(null, null)] = Outcome.Success(SavedPage(listOf(kept(clip("s1"))), "c1", true))
        saved.pages[SavedRead(null, "c1")] = Outcome.Failed(IOException("offline"))
        openSaved()
        tapMediaOf("saved.card", "s1")
        waitForStream(StreamOrigin.Saved)

        waitForTag("reel.caption.notice:fault")
        assertThat(saved.reads).contains(SavedRead(null, "c1"))
        saved.pages[SavedRead(null, "c1")] = Outcome.Success(SavedPage(listOf(kept(clip("s2"))), null, false))
        tap("reel.caption.notice.retry:fault")
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag("reel.caption.notice:fault", useUnmergedTree = true)
                .fetchSemanticsNodes().isEmpty()
        }

        compose.onNodeWithTag("reel").performTouchInput { swipeUp() }
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title s2") }
    }

    /** R13 (`Reel.md:61`) — a page of the origin that holds no stream clip asks for the one after it. */
    @Test
    fun aPageWithNoClipAsksForTheNext() {
        val wide = clip("w2").let { post ->
            post.copy(attachments = post.attachments.map { it.copy(aspectRatio = 16f / 9f) })
        }
        saved.pages[SavedRead(null, null)] = Outcome.Success(SavedPage(listOf(kept(clip("s1"))), "c1", true))
        saved.pages[SavedRead(null, "c1")] = Outcome.Success(SavedPage(listOf(kept(wide)), "c2", true))
        saved.pages[SavedRead(null, "c2")] = Outcome.Success(SavedPage(listOf(kept(clip("s3"))), null, false))
        openSaved()
        tapMediaOf("saved.card", "s1")
        waitForStream(StreamOrigin.Saved)

        compose.waitUntil(timeoutMillis = 30_000) { SavedRead(null, "c2") in saved.reads }
        compose.onNodeWithTag("reel").performTouchInput { swipeUp() }
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title s3") }
    }

    /** Seam 511 G9 (History.md:5) — a clip standing on the stage is seen once, whatever list the stream narrows: Saved. */
    @Test
    fun aClipOnTheStageFromSavedIsSeen() {
        keptInSaved(listOf(clip("s1")))
        openSaved()
        tapMediaOf("saved.card", "s1")
        waitForStream(StreamOrigin.Saved)

        backDisc().performSemanticsAction(SemanticsActions.OnClick)

        waitUntil { "s1" in viewHistory.calls.flatten() }
        assertThat(viewHistory.calls.flatten().count { it == "s1" }).isEqualTo(1)
    }

    /** Seam 511 G9 — the same from History. */
    @Test
    fun aClipOnTheStageFromHistoryIsSeen() {
        seenInHistory(listOf(clip("h1")))
        openHistory()
        tapMediaOf("history.card", "h1")
        waitForStream(StreamOrigin.History)

        backDisc().performSemanticsAction(SemanticsActions.OnClick)

        waitUntil { "h1" in viewHistory.calls.flatten() }
    }

    /** Seam 511 G9 — from a profile's posts: the clip swiped to, never whole on the list, is seen once. */
    @Test
    fun aClipSwipedToFromAProfileIsSeenOnce() {
        member(feed = listOf(testPost("f1").copy(author = MIRA)))
        profiles.posts["mira-1"] = listOf(clip("m1"), clip("m2"))
        render()
        waitForTag("feed.card:f1")
        compose.onNodeWithTag("feed.card.authorChip").performClick()
        waitUntil { onTop<Profile>() }
        tapMediaOf("profile.posts.card", "m1")
        waitForStream(StreamOrigin.Profile(own = false))
        compose.onNodeWithTag("reel").performTouchInput { swipeUp() }
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title m2") }

        backDisc().performSemanticsAction(SemanticsActions.OnClick)

        waitUntil { "m2" in viewHistory.calls.flatten() }
        assertThat(viewHistory.calls.flatten().count { it == "m2" }).isEqualTo(1)
    }

    /** Seam 511 G9 — from a tag's page: the clip swiped to is seen once. */
    @Test
    fun aClipSwipedToFromATagPageIsSeenOnce() {
        val first = clip("t1").copy(topics = listOf(testTopicClaim("rust")))
        val second = clip("t2").copy(topics = listOf(testTopicClaim("rust")))
        member(feed = listOf(first))
        detailOf(second)
        topics.content["rust"] = listOf(first, second).map { testTaggedContent(it.id).copy(node = TaggedNode.Post(it)) }
        render()
        waitForTag("feed.card.tagsLine.tag:rust")
        compose.onNodeWithTag("feed.card.tagsLine.tag:rust").performSemanticsAction(SemanticsActions.OnClick)
        tapMediaOf("tagPage.card", "t1")
        waitForStream(StreamOrigin.Tag("rust"))
        compose.onNodeWithTag("reel").performTouchInput { swipeUp() }
        compose.waitUntil(timeoutMillis = 30_000) { shownTitles() == listOf("Title t2") }

        backDisc().performSemanticsAction(SemanticsActions.OnClick)

        waitUntil { "t2" in viewHistory.calls.flatten() }
        assertThat(viewHistory.calls.flatten().count { it == "t2" }).isEqualTo(1)
    }

    // -- Back lands on the clip's card, the list as the reader left it (Reel.md:109) --
    //
    // The origin's entry stays on the back stack under the stream, so its
    // ViewModel keeps the pages and its saveable state (the list's
    // `rememberLazyListState`, the collapsing top) is restored when the stream
    // pops (developer.android.com/guide/navigation/backstack; Compose
    // "Save UI state"). The web's twin holds the same in `origin-memory.ts`.

    /** Reel.md:109 — Back from a clip deep in Saved lands on that card where it stood. */
    @Test
    fun backFromTheStreamLandsOnSavedsClipCardWhereItStood() {
        keptInSaved(deepList("s"))
        openSaved()
        backLandsWhereTheCardStood("saved_list", "saved.card", "s$DEEP", StreamOrigin.Saved) { onTop<Saved>() }
    }

    /** Reel.md:109 — the same from History. */
    @Test
    fun backFromTheStreamLandsOnHistorysClipCardWhereItStood() {
        seenInHistory(deepList("h"))
        openHistory()
        backLandsWhereTheCardStood("history_list", "history.card", "h$DEEP", StreamOrigin.History) {
            onTop<History>()
        }
    }

    /** Reel.md:109 — the same from another's profile posts. */
    @Test
    fun backFromTheStreamLandsOnTheProfilesClipCardWhereItStood() {
        member(feed = listOf(testPost("f1").copy(author = MIRA)))
        profiles.posts["mira-1"] = deepList("m")
        render()
        waitForTag("feed.card:f1")
        compose.onNodeWithTag("feed.card.authorChip").performClick()
        waitUntil { onTop<Profile>() }
        backLandsWhereTheCardStood(
            "profile.posts",
            "profile.posts.card",
            "m$DEEP",
            StreamOrigin.Profile(own = false),
        ) { onTop<Profile>() }
    }

    /** Reel.md:109 — the same from a tag's page. */
    @Test
    fun backFromTheStreamLandsOnTheTagPagesClipCardWhereItStood() {
        val tagged = deepList("t").map { it.copy(topics = listOf(testTopicClaim("rust"))) }
        member(feed = listOf(tagged.first()))
        tagged.forEach(::detailOf)
        topics.content["rust"] = tagged.map { testTaggedContent(it.id).copy(node = TaggedNode.Post(it)) }
        render()
        waitForTag("feed.card.tagsLine.tag:rust")
        compose.onNodeWithTag("feed.card.tagsLine.tag:rust").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Topic>() }
        backLandsWhereTheCardStood("topic_list", "tagPage.card", "t$DEEP", StreamOrigin.Tag("rust")) {
            onTop<Topic>()
        }
    }

    /** Only the return off the stream keeps the place: a fresh arrival at Saved starts at its top. */
    @Test
    fun aFreshArrivalAtSavedStartsAtTheTop() {
        keptInSaved(deepList("s"))
        openSaved()
        waitForTag("saved.card:s0")
        compose.onNodeWithTag("saved_list").performScrollToNode(hasTestTag("saved.card:s$DEEP"))
        compose.waitForIdle()
        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitUntil { onTop<Profile>() }
        compose.onNodeWithTag("profile.identity.actionRow.menu").performScrollTo().performClick()
        waitForTag("profile.menuSheet.saved")
        compose.onNodeWithTag("profile.menuSheet.saved").performClick()
        waitUntil { onTop<Saved>() }
        waitForTag("saved.card:s0")
    }

    /**
     * Scrolls [list] to [clipId]'s card, opens the stream from its clip, presses
     * the back disc, and finds the card back on [list] exactly where it stood.
     * A list read afresh would stand at its top, where the deep card is not
     * even composed.
     */
    private fun backLandsWhereTheCardStood(
        list: String,
        card: String,
        clipId: String,
        origin: StreamOrigin,
        backOnOrigin: () -> Boolean,
    ) {
        waitForTag(list)
        compose.onNodeWithTag(list).performScrollToNode(hasTestTag("$card:$clipId"))
        compose.waitForIdle()
        val before = topOf("$card:$clipId")

        tapMediaOf(card, clipId)
        waitForStream(origin)
        backDisc().performSemanticsAction(SemanticsActions.OnClick)
        waitUntil(backOnOrigin)

        waitForTag("$card:$clipId")
        assertThat(topOf("$card:$clipId")).isEqualTo(before)
    }

    private fun topOf(tag: String): Dp =
        compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot().top

    /** [DEEP] text posts, then a clip: the clip's card stands far below the list's top. */
    private fun deepList(prefix: String): List<PostView> =
        (0 until DEEP).map { testPost("$prefix$it").copy(author = MIRA) } + clip("$prefix$DEEP")

    private fun member(feed: List<PostView> = listOf(testPost("f1"))) {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        profiles.others["mira"] = testProfile(id = "mira-1", handle = "mira")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        content.listing = feed
        feed.forEach(::detailOf)
    }

    private fun keptInSaved(posts: List<PostView>) {
        saved.pages[SavedRead(null, null)] = Outcome.Success(SavedPage(posts.map(::kept), null, false))
    }

    private fun seenInHistory(posts: List<PostView>) {
        val entries = posts.map { HistoryEntry(HistoryCard.Post(it), Instant.EPOCH) }
        history.pages[HistoryRead(null, emptySet(), null)] = Outcome.Success(HistoryPage(entries, null, false))
    }

    private fun kept(post: PostView): SavedEntry {
        detailOf(post)
        return SavedEntry(SavedCard.Post(post), Instant.EPOCH)
    }

    private fun detailOf(post: PostView) {
        content.details[post.id] = PostDetailView(post = post, comments = Page(emptyList(), null, false))
    }

    private fun render() {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
    }

    private fun openOwnProfile() {
        compose.onNode(barSlot("profile")).performClick()
        waitUntil { onTop<Profile>() && navController.currentBackStackEntry?.toRoute<Profile>()?.handle == null }
        waitForTag("profile.identity.name")
    }

    /** The own ⋮'s row ([row] `saved` or `history`), as TabNavigationTest opens it. */
    private fun openFromOwnMenu(row: String) {
        member()
        render()
        waitForTag("feed.bottomBar")
        openOwnProfile()
        compose.onNodeWithTag("profile.identity.actionRow.menu").performScrollTo().performClick()
        waitForTag("profile.menuSheet.$row")
        compose.onNodeWithTag("profile.menuSheet.$row").performClick()
    }

    private fun openSaved() {
        openFromOwnMenu("saved")
        waitUntil { onTop<Saved>() }
    }

    private fun openHistory() {
        openFromOwnMenu("history")
        waitUntil { onTop<History>() }
    }

    private fun tapMediaOf(card: String, postId: String) {
        waitForTag("$card:$postId")
        compose.onNode(hasTestTag("$card.media") and hasAnyAncestor(hasTestTag("$card:$postId")))
            .performSemanticsAction(SemanticsActions.OnClick)
    }

    private fun waitForStream(origin: StreamOrigin) {
        waitUntil { onTop<Reel>() && navController.currentBackStackEntry?.toRoute<Reel>()?.from == origin.token }
        waitForTag("reel.backDisc")
    }

    private fun backDisc() = compose.onNodeWithTag("reel.backDisc", useUnmergedTree = true)

    private fun scoreDoor() = compose.onNode(
        SemanticsMatcher("the score door") {
            it.config.getOrNull(SemanticsProperties.TestTag)?.startsWith("reel.rail.score:") == true
        },
        useUnmergedTree = true,
    )

    private fun tap(tag: String) {
        waitForTag(tag)
        compose.onNodeWithTag(tag, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
    }

    /** One of the bar's slots, under whichever screen the bar stands (`reel.bottomBar.feedSlot`, `bar_feed`). */
    private fun barSlot(slot: String) = SemanticsMatcher("is the bar's $slot slot") { node ->
        node.config.getOrNull(SemanticsProperties.TestTag)
            ?.let { it == "bar_$slot" || it.endsWith(".bottomBar.${slot}Slot") } == true
    }

    private fun assertLit(slot: String) {
        compose.onNode(barSlot(slot)).assertIsSelected()
        listOf("feed", "profile").filter { it != slot }.forEach { compose.onNode(barSlot(it)).assertIsNotSelected() }
    }

    private fun shownTitles(): List<String> =
        compose.onAllNodesWithTag("reel.caption.title", useUnmergedTree = true).fetchSemanticsNodes()
            .map { node -> node.config[SemanticsProperties.Text].joinToString { it.text } }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitUntil(predicate: () -> Boolean) {
        compose.waitUntil(timeoutMillis = 30_000) { predicate() }
        compose.waitForIdle()
    }

    private inline fun <reified T : Any> onTop(): Boolean =
        navController.currentBackStackEntry?.destination?.hasRoute<T>() == true

    private fun clip(id: String, author: ActorRef = MIRA): PostView = testPost(id).copy(
        content = testModeratedField(null),
        author = author,
        attachments = listOf(
            MediaAssetView(
                id = "m-$id",
                url = "https://example.invalid/$id.mp4",
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = 9f / 16f,
                mimeType = "video/mp4",
                durationMs = 8_000,
            ),
        ),
    )

    private companion object {
        val MIRA = ActorRef("mira-1", "mira", displayName = "Mira")
        val JAKOB = ActorRef("u1", "jakob", displayName = "Jakob")

        /** How many cards stand above the clip in a deep list. */
        const val DEEP = 10
    }
}
