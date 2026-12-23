// EVERY DOOR OUT OF THE THREAD COMES BACK TO THE COMMENTS, on every surface
// that raises it (seam 633 point 2; jakob's hand test, ht-and.md item 4): a
// person or a tag opened from inside the comments sheet reads `Back to the
// comments` on what it opens (ProfileOther.md:113, TagPage.md:91), and the way
// back returns the surface the thread was raised over with the thread up
// (design/readme.md, the back rule). Driven through the real NavHost from each
// of the six hosts: the feed, a post's detail, Saved, History, another's
// profile and a tag's page. Android's twin of web PR #873.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import androidx.navigation.toRoute
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.app.di.ScriptedTopicRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.AuthTokens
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
import com.cogra.domain.testing.SavedRead
import com.cogra.domain.testing.ScriptedHistoryRepository
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testContentTarget
import com.cogra.domain.testing.testMentionTarget
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.domain.testing.testReferenceClaim
import com.cogra.domain.testing.testTaggedContent
import com.cogra.domain.testing.testTopicClaim
import com.cogra.feature.content.POST_FROM_COMMENTS
import com.cogra.feature.profile.COMMENTS_ORIGIN
import com.cogra.feature.topics.TOPIC_FROM_COMMENTS
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Instant
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class ThreadDoorsBackTest {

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

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
    }

    // -- the feed --

    /** TagPage.md:91 — a comment's chip in the feed's thread: the tag's page reads Back to the comments. */
    @Test
    fun theFeedsThreadChipReadsBackToTheComments() {
        member()
        render()
        raiseThreadFrom("feed.card")
        tagChipComesBackTo { onTop<Feed>() }
    }

    // -- a post's detail --

    /** TagPage.md:91 — the detail's thread chip reads Back to the comments, never Back to the post. */
    @Test
    fun theDetailsThreadChipReadsBackToTheComments() {
        member()
        render()
        waitForTag("feed.card:p1")
        compose.onNodeWithTag("feed.card:p1").performClick()
        waitUntil { onTop<PostDetail>() }
        raiseThreadFrom("postDetail.card")
        tagChipComesBackTo { onTop<PostDetail>() }
    }

    /**
     * Seam 633 point 2, ProfileOther.md:113 — the rows of a comment's
     * tags-and-references sheet over the thread are doors out of the thread too:
     * its tag and its person both read Back to the comments, and back finds the
     * thread still up.
     */
    @Test
    fun aCommentsRefsSheetRowsReadBackToTheComments() {
        member()
        render()
        waitForTag("feed.card:p1")
        compose.onNodeWithTag("feed.card:p1").performClick()
        waitUntil { onTop<PostDetail>() }
        raiseThreadFrom("postDetail.card")

        openRefs()
        tap("postDetail.refsSheet.tag:$TAG")
        waitUntil { onTop<Topic>() }
        assertThat(navController.currentBackStackEntry?.toRoute<Topic>()?.from).isEqualTo(TOPIC_FROM_COMMENTS)
        backArrow("tagPage.header.back").assertContentDescriptionEquals(BACK_TO_THE_COMMENTS)
        backArrow("tagPage.header.back").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<PostDetail>() }
        waitForTag(THREAD_CARD)

        openRefs()
        tap("postDetail.refsSheet.reference:1")
        waitUntil { onProfile("ada") }
        assertThat(navController.currentBackStackEntry?.toRoute<Profile>()?.from).isEqualTo(COMMENTS_ORIGIN)
        backArrow("profile.header.back").assertContentDescriptionEquals(BACK_TO_THE_COMMENTS)
    }

    /**
     * PostDetail.md:75 (round 87): a post opened from a comment's references
     * sheet over the thread reads Back to the comments, and back finds the
     * thread still up.
     */
    @Test
    fun aCommentsCitedPostReadsBackToTheComments() {
        member()
        render()
        waitForTag("feed.card:p1")
        compose.onNodeWithTag("feed.card:p1").performClick()
        waitUntil { onTop<PostDetail>() }
        raiseThreadFrom("postDetail.card")

        openRefs()
        tap("postDetail.refsSheet.reference:2")
        waitUntil { onDetail("p2") }
        assertThat(navController.currentBackStackEntry?.toRoute<PostDetail>()?.from).isEqualTo(POST_FROM_COMMENTS)
        backArrow("postDetail.header.back").assertContentDescriptionEquals(BACK_TO_THE_COMMENTS)
        backArrow("postDetail.header.back").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onDetail("p1") }
        waitForTag(THREAD_CARD)
    }

    // -- Saved --

    /** TagPage.md:91 — Saved's thread chip: Back to the comments, never Back to Saved; back lands on Saved, the thread up. */
    @Test
    fun savedsThreadChipReadsBackToTheComments() {
        member()
        saved.pages[SavedRead(null, null)] =
            Outcome.Success(SavedPage(listOf(SavedEntry(SavedCard.Post(post()), Instant.EPOCH)), null, false))
        render()
        openFromOwnMenu("saved")
        waitUntil { onTop<Saved>() }
        raiseThreadFrom("saved.card")
        tagChipComesBackTo { onTop<Saved>() }
    }

    /** ProfileOther.md:113 — Saved's thread author: the profile reads Back to the comments, never Back to Saved. */
    @Test
    fun savedsThreadAuthorReadsBackToTheComments() {
        member()
        saved.pages[SavedRead(null, null)] =
            Outcome.Success(SavedPage(listOf(SavedEntry(SavedCard.Post(post()), Instant.EPOCH)), null, false))
        render()
        openFromOwnMenu("saved")
        waitUntil { onTop<Saved>() }
        raiseThreadFrom("saved.card")
        authorChipComesBackTo { onTop<Saved>() }
    }

    /**
     * ReplySealKeyAbsent.md:7, seam 834 — a reply written in Saved's thread
     * leaves over its post once a key was restored; Back finds Saved with the
     * thread risen again, so the arrow reads Back to the comments.
     */
    @Test
    fun aRestoredReplysPageReadsBackToTheCommentsAndFindsThemUp() {
        openSavedsThread()
        tap(THREAD_REPLY)
        waitUntil { onTop<ReplyWizard>() }
        val route = checkNotNull(navController.currentBackStackEntry).toRoute<ReplyWizard>()

        compose.runOnIdle { navController.leaveReply(route, overPost = true) }

        thePageNamesTheCommentsAndBackFindsThemUp()
    }

    /** CommentEdit.md:175, seam 834 — a removed comment's edit begun in Saved's thread: the same landing. */
    @Test
    fun aRemovedCommentsEditBegunInTheThreadReadsBackToTheCommentsAndFindsThemUp() {
        openSavedsThread()
        // The own comment's Edit leaves the sheet as every door out of it does.
        compose.runOnIdle {
            navController.reportToCurrent(commentsPlaceKey, intArrayOf(0, 0))
            navController.navigate(EditComment(commentId = "c1", parentTitle = "Title"))
        }
        waitUntil { onTop<EditComment>() }

        compose.runOnIdle { navController.closeCommentOntoPostPage("c1", "p1") }

        thePageNamesTheCommentsAndBackFindsThemUp()
    }

    /**
     * CommentEdit.md:175, seam 834 — begun on a comment card in Saved, no sheet
     * was up: Back lands on Saved itself.
     */
    @Test
    fun aRemovedCommentsEditBegunOnACardReadsBackToSavedAndFindsNoSheet() {
        openSaved()
        waitForTag("saved.card.actionRow.comments")
        compose.runOnIdle { navController.navigate(EditComment(commentId = "c1", parentTitle = "Title")) }
        waitUntil { onTop<EditComment>() }

        compose.runOnIdle { navController.closeCommentOntoPostPage("c1", "p1") }

        waitUntil { onDetail("p1") }
        waitForTag(PAGE_BACK)
        backArrow(PAGE_BACK).assertContentDescriptionEquals("Back to Saved")
        backArrow(PAGE_BACK).performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Saved>() && !shows(PAGE_BACK) }
        assertThat(shows(THREAD_CARD)).isFalse()
    }

    /** The place a thread handed up is spent as it rises again, so it never speaks for a later door. */
    @Test
    fun theThreadsPlaceIsSpentAsItRisesAgain() {
        openSavedsThread()
        tagChipComesBackTo { onTop<Saved>() }
        val host = checkNotNull(navController.currentBackStackEntry)
        waitUntil { host.savedStateHandle.get<IntArray>(commentsPlaceKey.name) == null }
    }

    private fun openSaved() {
        member()
        saved.pages[SavedRead(null, null)] =
            Outcome.Success(SavedPage(listOf(SavedEntry(SavedCard.Post(post()), Instant.EPOCH)), null, false))
        render()
        openFromOwnMenu("saved")
        waitUntil { onTop<Saved>() }
    }

    private fun openSavedsThread() {
        openSaved()
        raiseThreadFrom("saved.card")
    }

    private fun thePageNamesTheCommentsAndBackFindsThemUp() {
        waitUntil { onDetail("p1") }
        waitForTag(PAGE_BACK)
        backArrow(PAGE_BACK).assertContentDescriptionEquals(BACK_TO_THE_COMMENTS)
        backArrow(PAGE_BACK).performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Saved>() && !shows(PAGE_BACK) }
        waitForTag(THREAD_CARD)
    }

    private fun shows(tag: String): Boolean =
        compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    // -- History --

    /** TagPage.md:91 — History's thread chip: Back to the comments; back lands on History, the thread up. */
    @Test
    fun historysThreadChipReadsBackToTheComments() {
        seenInHistory()
        render()
        openFromOwnMenu("history")
        waitUntil { onTop<History>() }
        raiseThreadFrom("history.card")
        tagChipComesBackTo { onTop<History>() }
    }

    /** ProfileOther.md:113 — History's thread author: Back to the comments, never Back to History. */
    @Test
    fun historysThreadAuthorReadsBackToTheComments() {
        seenInHistory()
        render()
        openFromOwnMenu("history")
        waitUntil { onTop<History>() }
        raiseThreadFrom("history.card")
        authorChipComesBackTo { onTop<History>() }
    }

    // -- another's profile --

    /** TagPage.md:91 — a profile's thread chip: Back to the comments, never Back to the profile. */
    @Test
    fun aProfilesThreadChipReadsBackToTheComments() {
        member(feed = listOf(testPost("f1").copy(author = MIRA)))
        profiles.posts["mira-1"] = listOf(post())
        render()
        openMira()
        raiseThreadFrom("profile.posts.card")
        tagChipComesBackTo { onProfile("mira") }
    }

    /** ProfileOther.md:113 — a profile's thread author: Back to the comments. */
    @Test
    fun aProfilesThreadAuthorReadsBackToTheComments() {
        member(feed = listOf(testPost("f1").copy(author = MIRA)))
        profiles.posts["mira-1"] = listOf(post())
        render()
        openMira()
        raiseThreadFrom("profile.posts.card")
        authorChipComesBackTo { onProfile("mira") }
    }

    // -- a tag's page --

    /** TagPage.md:91 — a tag page's thread chip naming another tag: Back to the comments, never Back to #rust. */
    @Test
    fun aTagPagesThreadChipReadsBackToTheComments() {
        openTagPage()
        raiseThreadFrom("tagPage.card")
        tagChipComesBackTo { onTop<Topic>() && navController.currentBackStackEntry?.toRoute<Topic>()?.name == "rust" }
    }

    /** ProfileOther.md:113 — a tag page's thread author: Back to the comments, never Back to #rust. */
    @Test
    fun aTagPagesThreadAuthorReadsBackToTheComments() {
        openTagPage()
        raiseThreadFrom("tagPage.card")
        authorChipComesBackTo { onTop<Topic>() }
    }

    // -- what stays as it was --

    /** TagPage.md:91 — the list's own chips keep the list's word: a Saved card's chip reads Back to Saved. */
    @Test
    fun aListCardsOwnChipKeepsItsListsWord() {
        member()
        saved.pages[SavedRead(null, null)] =
            Outcome.Success(SavedPage(listOf(SavedEntry(SavedCard.Post(post()), Instant.EPOCH)), null, false))
        render()
        openFromOwnMenu("saved")
        waitUntil { onTop<Saved>() }
        tap("saved.card.tagsLine.tag:rust")
        waitUntil { onTop<Topic>() }
        backArrow("tagPage.header.back").assertContentDescriptionEquals("Back to Saved")
    }

    // -- the walks --

    /** The host's post card raises its thread; [card] is the card's registered path. */
    private fun raiseThreadFrom(card: String) {
        tap("$card.actionRow.comments")
        waitForTag(THREAD_CARD)
    }

    /**
     * The comment's chip opens the tag's page from the comments origin, its
     * arrow reading Back to the comments; the arrow returns to the host
     * ([backOnHost]) with the thread still up.
     */
    private fun tagChipComesBackTo(backOnHost: () -> Boolean) {
        tap("comment_c1_topic_$TAG")
        waitUntil { onTop<Topic>() && navController.currentBackStackEntry?.toRoute<Topic>()?.name == TAG }
        assertThat(navController.currentBackStackEntry?.toRoute<Topic>()?.from).isEqualTo(TOPIC_FROM_COMMENTS)
        backArrow("tagPage.header.back").assertContentDescriptionEquals(BACK_TO_THE_COMMENTS)
        backArrow("tagPage.header.back").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil(backOnHost)
        waitForTag(THREAD_CARD)
    }

    /** The comment's author opens their profile from the comments origin; back returns the host, the thread up. */
    private fun authorChipComesBackTo(backOnHost: () -> Boolean) {
        tap("postDetail.threadSheet.commentCard.authorChip")
        waitUntil { onProfile("commenter") }
        assertThat(navController.currentBackStackEntry?.toRoute<Profile>()?.from).isEqualTo(COMMENTS_ORIGIN)
        backArrow("profile.header.back").assertContentDescriptionEquals(BACK_TO_THE_COMMENTS)
        backArrow("profile.header.back").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil(backOnHost)
        waitForTag(THREAD_CARD)
    }

    private fun openRefs() {
        tap("comment_c1_topics_counts")
        waitForTag("postDetail.refsSheet.tag:$TAG")
    }

    // -- the world --

    /** The post every host lists, tagged `rust`, its thread one comment by @commenter tagged [TAG], citing @ada. */
    private fun post(): PostView = testPost("p1").copy(author = MIRA, topics = listOf(testTopicClaim("rust")))

    private fun member(feed: List<PostView> = listOf(post())) {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        profiles.others["mira"] = testProfile(id = "mira-1", handle = "mira")
        profiles.others["commenter"] = testProfile(id = "author-2", handle = "commenter")
        profiles.others["ada"] = testProfile(id = "user-ada", handle = "ada")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        content.listing = feed
        (feed + post() + testPost("p2")).forEach(::detailOf)
    }

    private fun detailOf(post: PostView) {
        val comment = testComment(
            "c1",
            references = listOf(
                testReferenceClaim(testMentionTarget("ada"), targetId = ADA_TARGET),
                testReferenceClaim(testContentTarget("p2"), targetId = CITED_TARGET),
            ),
        ).copy(topics = listOf(testTopicClaim(TAG)))
        content.details[post.id] = PostDetailView(post = post, comments = Page(listOf(comment), null, false))
    }

    private fun seenInHistory() {
        member()
        val entries = listOf(HistoryEntry(HistoryCard.Post(post()), Instant.EPOCH))
        history.pages[HistoryRead(null, emptySet(), null)] = Outcome.Success(HistoryPage(entries, null, false))
    }

    private fun openTagPage() {
        member()
        topics.content["rust"] = listOf(testTaggedContent("p1").copy(node = TaggedNode.Post(post())))
        render()
        waitForTag("feed.card.tagsLine.tag:rust")
        compose.onNodeWithTag("feed.card.tagsLine.tag:rust").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Topic>() }
    }

    private fun openMira() {
        waitForTag("feed.card:f1")
        compose.onNodeWithTag("feed.card.authorChip").performClick()
        waitUntil { onProfile("mira") }
    }

    private fun render() {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
    }

    /** The own ⋮'s row ([row] `saved` or `history`), as TabNavigationTest opens it. */
    private fun openFromOwnMenu(row: String) {
        waitForTag("feed.bottomBar")
        compose.onNode(profileSlot).performClick()
        waitUntil { onProfile(null) }
        waitForTag("profile.identity.actionRow.menu")
        compose.onNodeWithTag("profile.identity.actionRow.menu").performScrollTo().performClick()
        waitForTag("profile.menuSheet.$row")
        compose.onNodeWithTag("profile.menuSheet.$row").performClick()
    }

    /** The bar's Profile slot, under whichever screen the bar stands (`feed.bottomBar.profileSlot`, `bar_profile`). */
    private val profileSlot = SemanticsMatcher("is the bar's profile slot") { node ->
        node.config.getOrNull(SemanticsProperties.TestTag)
            ?.let { it == "bar_profile" || it.endsWith(".bottomBar.profileSlot") } == true
    }

    /** The header's arrow as the reader's screen reader meets it: the button, its icon's words merged in. */
    private fun backArrow(tag: String) = compose.onNodeWithTag(tag)

    private fun tap(tag: String) {
        waitForTag(tag)
        compose.onNodeWithTag(tag, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
    }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitUntil(predicate: () -> Boolean) {
        compose.waitUntil(timeoutMillis = 30_000) { predicate() }
        compose.waitForIdle()
    }

    private fun onDetail(postId: String): Boolean =
        onTop<PostDetail>() && navController.currentBackStackEntry?.toRoute<PostDetail>()?.postId == postId

    private fun onProfile(handle: String?): Boolean =
        onTop<Profile>() && navController.currentBackStackEntry?.toRoute<Profile>()?.handle == handle

    private inline fun <reified T : Any> onTop(): Boolean =
        navController.currentBackStackEntry?.destination?.hasRoute<T>() == true

    private companion object {
        val MIRA = ActorRef("mira-1", "mira", displayName = "Mira")

        /** The comment's own tag, never the tag page's (`rust`), whose chips stand inert there. */
        const val TAG = "maps"
        const val ADA_TARGET = "l1-user-ada"
        const val CITED_TARGET = "l1-p2"
        const val BACK_TO_THE_COMMENTS = "Back to the comments"
        const val THREAD_CARD = "postDetail.threadSheet.commentCard:c1"
        const val THREAD_REPLY = "postDetail.threadSheet.commentCard.actionRow.reply"
        const val PAGE_BACK = "postDetail.header.back"
    }
}
