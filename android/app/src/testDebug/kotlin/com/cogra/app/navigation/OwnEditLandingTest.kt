// A TAKEN EDIT OPENS THE POST WITH THE EDIT SETTLING (EditCompose.md:133),
// whichever door opened the edit: from the post's own page it returns there;
// from a card's ⋮ — the feed, a profile, Saved, History, a tag page — the
// post's page opens in the edit's place, marked as the reader's own ask, and
// back from it reaches the list, its arrow naming where the edit began
// (PostDetail.md:75; jakob 2026-12-17). The opener is told either way.
//
// HiltTestActivity rather than createComposeRule()'s bare ComponentActivity:
// testDebug's robolectric.properties runs the whole source set under
// HiltTestApplication, so the module's Compose host is the Hilt one.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.testing.TestNavHostController
import androidx.navigation.toRoute
import com.cogra.app.HiltTestActivity
import com.cogra.feature.content.POST_FROM_OWN_PROFILE
import com.cogra.feature.content.postFromTag
import com.cogra.feature.profile.HISTORY_ORIGIN
import com.cogra.feature.profile.SAVED_ORIGIN
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
@HiltAndroidTest
class OwnEditLandingTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    private lateinit var navController: TestNavHostController

    private fun host() {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            NavHost(navController = navController, startDestination = Feed) {
                composable<Feed> {}
                composable<PostDetail> {}
                composable<ComposePost> {}
                composable<History> {}
                composable<Saved> {}
                composable<Profile> {}
                composable<Topic> {}
            }
        }
        compose.waitForIdle()
    }

    private fun go(route: Any) {
        compose.runOnIdle { navController.navigate(route) }
        compose.waitForIdle()
    }

    private fun current() = checkNotNull(navController.currentBackStackEntry)

    @Test
    fun anEditTakenFromAFeedCardOpensThePostAndBackReachesTheFeed() {
        host()
        go(ComposePost(postId = "p1"))
        compose.runOnIdle { navController.openPostAfterOwnEdit("p1") }
        compose.waitForIdle()

        assertThat(current().destination.hasRoute<PostDetail>()).isTrue()
        val detail = current().toRoute<PostDetail>()
        assertThat(detail.postId).isEqualTo("p1")
        assertThat(detail.edited).isTrue()
        // The edit left the stack: the feed stands directly under the post.
        val under = checkNotNull(navController.previousBackStackEntry)
        assertThat(under.destination.hasRoute<Feed>()).isTrue()
        assertThat(under.savedStateHandle.get<Boolean>(contentSignedKey.name)).isTrue()

        compose.runOnIdle { navController.popBackStack() }
        compose.waitForIdle()
        assertThat(current().destination.hasRoute<Feed>()).isTrue()
    }

    @Test
    fun anEditTakenFromThePostsOwnPageReturnsToItRefreshed() {
        host()
        go(PostDetail("p1"))
        val page = current()
        go(ComposePost(postId = "p1"))
        compose.runOnIdle { navController.openPostAfterOwnEdit("p1") }
        compose.waitForIdle()

        assertThat(current().id).isEqualTo(page.id)
        assertThat(current().toRoute<PostDetail>().edited).isFalse()
        assertThat(page.savedStateHandle.get<Boolean>(contentSignedKey.name)).isTrue()
        assertThat(navController.currentBackStack.value.count { it.destination.hasRoute<PostDetail>() }).isEqualTo(1)
    }

    @Test
    fun anEditTakenOverAnotherPostsPageOpensItsOwnPost() {
        host()
        go(PostDetail("p2"))
        go(ComposePost(postId = "p1"))
        compose.runOnIdle { navController.openPostAfterOwnEdit("p1") }
        compose.waitForIdle()

        val detail = current().toRoute<PostDetail>()
        assertThat(detail.postId).isEqualTo("p1")
        assertThat(detail.edited).isTrue()
        assertThat(checkNotNull(navController.previousBackStackEntry).toRoute<PostDetail>().postId).isEqualTo("p2")
    }

    /** The landing an edit begun on [opener] opens: its `from`, which the back arrow reads. */
    private fun landingFromAnEditBegunOn(opener: Any): PostDetail {
        host()
        go(opener)
        go(ComposePost(postId = "p1"))
        compose.runOnIdle { navController.openPostAfterOwnEdit("p1") }
        compose.waitForIdle()
        return current().toRoute<PostDetail>()
    }

    // PostDetail.md:75, PostDetailVideo.md:85 (jakob 2026-12-17): on the page
    // that opens as the landing after an edit begun elsewhere than the page's
    // own menu, the back arrow names where the edit began.
    @Test
    fun anEditBegunOnHistoryLandsWithItsArrowNamingHistory() {
        val detail = landingFromAnEditBegunOn(History)
        assertThat(detail.edited).isTrue()
        assertThat(detail.from).isEqualTo(HISTORY_ORIGIN)
    }

    @Test
    fun anEditBegunOnSavedLandsWithItsArrowNamingSaved() {
        assertThat(landingFromAnEditBegunOn(Saved).from).isEqualTo(SAVED_ORIGIN)
    }

    @Test
    fun anEditBegunOnTheReadersOwnProfileNamesIt() {
        assertThat(landingFromAnEditBegunOn(Profile()).from).isEqualTo(POST_FROM_OWN_PROFILE)
    }

    @Test
    fun anEditBegunOnATagPageNamesTheTag() {
        assertThat(landingFromAnEditBegunOn(Topic("saltmaps")).from).isEqualTo(postFromTag("saltmaps"))
    }

    // The feed hands no origin over: the page's arrow reads `Back to feed`.
    @Test
    fun anEditBegunOnTheFeedLandsWithThePlainArrow() {
        assertThat(landingFromAnEditBegunOn(Feed).from).isNull()
    }
}
