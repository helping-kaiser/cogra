// EVERY DOOR THAT OPENS A POST IN THE PLACE OF AN EDIT OR A REPLY NAMES WHERE
// THE READER STOOD (PostDetail.md:75; design/readme.md, "The post detail's way
// back names its origin"): an edit whose post or comment was removed while it
// stood open (EditCompose.md:165, CommentEdit.md:175) and a reply that stands
// over its post once a key was restored at its seal (ReplySealKeyAbsent.md:7).
// AN ARROW NAMES WHERE BACK LANDS (seam 834): begun inside the comments sheet,
// Back finds that sheet risen again and the arrow reads `Back to the comments`;
// begun on the screen itself, it reads the screen's own label.
// The taken edit's own landing is OwnEditLandingTest's.
//
// HiltTestActivity rather than createComposeRule()'s bare ComponentActivity:
// testDebug's robolectric.properties runs the whole source set under
// HiltTestApplication, so the module's Compose host is the Hilt one.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.navigation.NavController
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.testing.TestNavHostController
import androidx.navigation.toRoute
import com.cogra.app.HiltTestActivity
import com.cogra.feature.content.POST_FROM_COMMENTS
import com.cogra.feature.content.POST_FROM_DRAFT
import com.cogra.feature.content.POST_FROM_OWN_PROFILE
import com.cogra.feature.content.POST_FROM_STREAM
import com.cogra.feature.content.StreamOrigin
import com.cogra.feature.content.postFromProfile
import com.cogra.feature.content.postFromTag
import com.cogra.feature.profile.HISTORY_ORIGIN
import com.cogra.feature.profile.SAVED_ORIGIN
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
@HiltAndroidTest
class PostDoorOriginsTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    private lateinit var navController: TestNavHostController

    /** Every screen an edit or a thread stands over, with the origin the table gives it. */
    private val openers = listOf(
        Feed to null,
        Saved to SAVED_ORIGIN,
        History to HISTORY_ORIGIN,
        Profile() to POST_FROM_OWN_PROFILE,
        Profile("mira") to postFromProfile("mira"),
        Topic("saltmaps") to postFromTag("saltmaps"),
        Reel("p1") to POST_FROM_STREAM,
        Reel("p9", from = StreamOrigin.Door(null).token) to POST_FROM_STREAM,
    )

    private fun host() {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            NavHost(navController = navController, startDestination = Feed) {
                composable<Feed> {}
                composable<PostDetail> {}
                composable<ComposePost> {}
                composable<EditComment> {}
                composable<ReplyWizard> {}
                composable<History> {}
                composable<Saved> {}
                composable<Profile> {}
                composable<Topic> {}
                composable<Reel> {}
            }
        }
        compose.waitForIdle()
    }

    private fun go(move: NavController.() -> Unit) {
        compose.runOnIdle { navController.move() }
        compose.waitForIdle()
    }

    private fun current() = checkNotNull(navController.currentBackStackEntry)

    /**
     * [task] opened over each opener and left by [leave]: the post's page takes
     * the task's place directly over that opener, its `from` the opener's. With
     * [fromTheThread] the task leaves from the comments sheet raised there, which
     * hands its place up as it goes, and the page names the comments.
     */
    private fun eachOpenerIsNamed(
        task: Any,
        leave: NavController.() -> Unit,
        opened: (String?) -> PostDetail,
        fromTheThread: Boolean = false,
    ) {
        host()
        openers.forEach { (opener, from) ->
            go { navigate(opener) }
            val under = current().id
            if (fromTheThread) go { reportToCurrent(commentsPlaceKey, intArrayOf(3, 40)) }
            go { navigate(task) }
            go(leave)

            val named = if (fromTheThread) POST_FROM_COMMENTS else from
            assertWithMessage("over $opener").that(current().toRoute<PostDetail>()).isEqualTo(opened(named))
            assertWithMessage("beneath, over $opener").that(navController.previousBackStackEntry?.id).isEqualTo(under)
            go { backTo(under) }
        }
    }

    private fun NavController.backTo(entryId: String) {
        while (currentBackStackEntry?.id != entryId) check(popBackStack())
    }

    // EditCompose.md:165 — the edit closes onto the post's page.
    @Test
    fun aRemovedPostsEditClosesOntoAPageNamingWhereTheEditBegan() = eachOpenerIsNamed(
        task = ComposePost(postId = "p1"),
        leave = { closeOntoPostPage("p1") },
        opened = { from -> PostDetail("p1", from = from) },
    )

    // CommentEdit.md:175 — the comment's twin, landed on the comment. Begun on a
    // list's comment card, no sheet was up: Back lands on the list itself.
    @Test
    fun aRemovedCommentsEditBegunOnACardNamesTheScreen() = eachOpenerIsNamed(
        task = EditComment(commentId = "c1", parentTitle = "Salt maps"),
        leave = { closeCommentOntoPostPage("c1", "p1") },
        opened = { from -> PostDetail("p1", from = from, commentId = "c1") },
    )

    // Begun inside the comments sheet: Back finds the sheet risen again.
    @Test
    fun aRemovedCommentsEditBegunInTheThreadNamesTheComments() = eachOpenerIsNamed(
        task = EditComment(commentId = "c1", parentTitle = "Salt maps"),
        leave = { closeCommentOntoPostPage("c1", "p1") },
        opened = { from -> PostDetail("p1", from = from, commentId = "c1") },
        fromTheThread = true,
    )

    // ReplySealKeyAbsent.md:7 — the reply stands over its post, whatever page
    // the thread was raised over; a reply is written from the thread, so Back
    // finds that thread risen again.
    @Test
    fun aRestoredReplysPageNamesTheComments() {
        val reply = ReplyWizard("c1", isComment = true, "Hi", "Hi", "mira", postId = "p1")
        eachOpenerIsNamed(
            task = reply,
            leave = { leaveReply(reply, overPost = true) },
            opened = { from -> PostDetail("p1", from = from, commentId = "c1") },
            fromTheThread = true,
        )
    }

    // PostDetail.md:81, ComposeDetailsReused.md:11, :19 — the composer stands beneath, and the arrow names the draft.
    @Test
    fun aPostTheComposersMarkerOpensNamesTheDraft() {
        host()
        go { navigate(ComposePost()) }
        val composer = current().id
        go { openPublishedPost("p1") }
        assertThat(current().toRoute<PostDetail>()).isEqualTo(PostDetail("p1", from = POST_FROM_DRAFT))
        assertThat(navController.previousBackStackEntry?.id).isEqualTo(composer)
    }

    // The page the edit was opened from comes back as it was, its own origin kept.
    @Test
    fun thePostsOwnPageKeepsTheOriginItWasOpenedWith() {
        host()
        go { navigate(PostDetail("p1", from = SAVED_ORIGIN)) }
        val page = current().id
        go { navigate(ComposePost(postId = "p1")) }
        go { closeOntoPostPage("p1") }
        assertThat(current().id).isEqualTo(page)

        go { navigate(EditComment(commentId = "c1", parentTitle = "Salt maps")) }
        go { closeCommentOntoPostPage("c1", "p1") }
        assertThat(current().id).isEqualTo(page)
        assertThat(current().toRoute<PostDetail>().from).isEqualTo(SAVED_ORIGIN)
        assertThat(navController.currentBackStack.value.count { it.destination.hasRoute<PostDetail>() }).isEqualTo(1)
    }
}
