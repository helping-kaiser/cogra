// A POST OR A COMMENT THAT WAS NEVER THERE IS THE ANSWER NO (PostNotFound.md,
// CommentNotFound.md): every door into the detail — a feed card, a citation, a
// notification, a Saved or History row, a search result — opens
// `PostDetail(postId, commentId)`, so the real NavHost is where the whole screen,
// the absent thread and the way back are proven together.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.Page
import com.cogra.domain.UserProfile
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class NotFoundNavigationTest {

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

    /** A member on the feed, which holds one post with one comment. */
    private fun onTheFeed() {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        val post = testPost("p1")
        content.listing = listOf(post)
        content.details["p1"] = PostDetailView(
            post = post,
            comments = Page(listOf(testComment("c1")), null, hasNextPage = false),
        )
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        waitForTag("feed.card:p1")
    }

    private fun open(route: PostDetail) {
        compose.runOnUiThread { navController.navigate(route) }
    }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun shown(tag: String) = compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()

    // PostNotFound.md:3 — the whole screen reads `This post doesn't exist.`
    // under a header with no menu; :11 — back brings exactly the state it opened over.
    @Test
    fun aPostThatWasNeverThereIsTheWholeScreenAndBackReturnsToTheFeed() {
        onTheFeed()
        open(PostDetail("never"))
        waitForTag("detail_not_found")

        compose.onNodeWithTag("detail_not_found").assertTextEquals("This post doesn't exist.")
        assertThat(shown("postDetail.header.back")).isTrue()
        assertThat(shown("postDetail.header.menu")).isFalse()
        assertThat(shown("detail_retry")).isFalse()

        compose.onNodeWithTag("postDetail.header.back").performClick()
        waitForTag("feed.card:p1")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    // CommentNotFound.md:3 — a door to a comment that resolves to nothing: the
    // whole screen reads `This comment doesn't exist.` AND NEVER a thread opens.
    @Test
    fun aCommentThatWasNeverThereIsTheWholeScreenAndNoThreadOpens() {
        content.missingComments += "never"
        onTheFeed()
        open(PostDetail("p1", from = "notifications", commentId = "never"))
        waitForTag("detail_comment_not_found")
        compose.waitForIdle()

        compose.onNodeWithTag("detail_comment_not_found").assertTextEquals("This comment doesn't exist.")
        assertThat(shown("comments_list")).isFalse()
        assertThat(shown("detail_body")).isFalse()
        assertThat(shown("postDetail.header.menu")).isFalse()
    }

    // CommentNotFound.md:11 — the system's Back brings back exactly the state the door opened over.
    @Test
    fun backFromACommentThatWasNeverThereReturnsToTheFeed() {
        content.missingComments += "never"
        onTheFeed()
        open(PostDetail("p1", commentId = "never"))
        waitForTag("detail_comment_not_found")

        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitForTag("feed.card:p1")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    // CommentNotFound.md:9 — a comment that is there (removed or not) still
    // opens its thread, landed on it: the answer no is only for a dead id.
    @Test
    fun aCommentThatIsThereStillOpensItsThread() {
        onTheFeed()
        open(PostDetail("p1", commentId = "c1"))
        waitForTag("comments_list")

        assertThat(shown("detail_comment_not_found")).isFalse()
        assertThat(shown("postDetail.threadSheet.commentCard:c1")).isTrue()
    }
}
