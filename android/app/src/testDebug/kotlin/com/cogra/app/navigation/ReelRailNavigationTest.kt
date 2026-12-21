// THE STREAM'S RAIL AND MENU ON THE REAL NAVHOST (behavior/Reel.md:229-233,
// ReelMenu.md:39-41; round 88, the rail slice): the comments door raises the
// thread over the clip and the thread stands again when back returns from a
// page it opened; an edit begun from the stream's menu returns to that same
// stream, never a second one and never the post's page.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.assertWidthIsEqualTo
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.dp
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
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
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
class ReelRailNavigationTest {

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

    /** Reel.md:229, :231 — the comments door raises postDetail.threadSheet over the clip. */
    @Test
    fun theCommentsDoorRaisesTheThreadOverTheClip() {
        inTheStream()

        tap("reel.rail.comments")

        waitForTag("postDetail.threadSheet.commentCard:c1")
        assertThat(onTop<Reel>()).isTrue()
    }

    /** Reel.md:233 — back from a page the thread opened, the thread stands over the clip again. */
    @Test
    fun theThreadStandsAgainAfterAPageItOpened() {
        inTheStream()
        tap("reel.rail.comments")
        waitForTag("postDetail.threadSheet.commentCard:c1")

        compose.onNodeWithTag("postDetail.threadSheet.commentCard.authorChip").performClick()
        waitUntil { onTop<Profile>() }
        compose.runOnIdle { navController.navigateUp() }
        waitUntil { onTop<Reel>() }

        waitForTag("postDetail.threadSheet.commentCard:c1")
    }

    /**
     * `ReelRail.jsx`'s `StanceControl overMedia` (StanceControl.jsx:747-748):
     * the stream's opinion wears the media dress, its unset face at 28.
     */
    @Test
    fun theRailsOpinionWearsTheMediaDress() {
        inTheStream()
        waitForTag("reel.rail.stance.anchor")
        compose.onNodeWithTag("reel.rail.stance.anchor.face", useUnmergedTree = true)
            .assertWidthIsEqualTo(28.dp)
            .assertHeightIsEqualTo(28.dp)
    }

    /** ReelMenu.md:39, :41; Reel.md:23 — an edit begun from the menu returns to the same stream, no second one. */
    @Test
    fun anEditBegunFromTheMenuReturnsToTheSameStream() {
        inTheStream(own = true)
        tap("reel.rail.menu")
        waitForTag("reel.menuSheet.edit")

        compose.onNodeWithTag("reel.menuSheet.edit").performClick()
        waitUntil { onTop<ComposePost>() }
        assertThat(navController.currentBackStackEntry?.toRoute<ComposePost>()?.postId).isEqualTo("p1")
        compose.runOnIdle { navController.openPostAfterOwnEdit("p1") }

        waitUntil { onTop<Reel>() }
        val stack = navController.currentBackStack.value
        assertThat(stack.count { it.destination.hasRoute<Reel>() }).isEqualTo(1)
        assertThat(stack.none { it.destination.hasRoute<PostDetail>() }).isTrue()
    }

    /** A member in the feed's stream on p1, a portrait clip with one comment; [own] makes it the reader's. */
    private fun inTheStream(own: Boolean = false) {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        profiles.others["mira"] = testProfile(id = "mira-1", handle = "mira")
        profiles.others["commenter"] = testProfile(id = "author-2", handle = "commenter")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        val author = if (own) {
            ActorRef("u1", "jakob", displayName = "Jakob")
        } else {
            ActorRef("mira-1", "mira", displayName = "Mira")
        }
        val clips = listOf(clip("p1", author), clip("p2", author))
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
        waitForTag("feed.card:p1")
        compose.onNodeWithTag("feed.card:p1").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil { onTop<Reel>() }
        waitForTag("reel.rail.menu")
    }

    private fun tap(tag: String) {
        waitForTag(tag)
        compose.onNodeWithTag(tag, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
    }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitUntil(condition: () -> Boolean) = compose.waitUntil(timeoutMillis = 30_000, condition)

    private inline fun <reified T : Any> onTop(): Boolean =
        navController.currentBackStackEntry?.destination?.hasRoute<T>() == true

    private fun clip(id: String, author: ActorRef): PostView = testPost(id).copy(
        content = testModeratedField(null),
        author = author,
        commentCount = 1,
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
}
