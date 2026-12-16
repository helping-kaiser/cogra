// THE LANDING AFTER CREATING A POST, AND AFTER EDITING ONE, COUNTS FOR NOTHING
// (jakob 2026-12-16, seam 669 point 2): over the real graph, the post's page
// reached by the wizard's `ComposeLanded`, by a taken edit opened from a card,
// or by a taken edit returning to the post's own page reports nothing seen —
// the seen record the feed's split and History share stays without it — and
// meeting the page again, Back to it included, counts as before.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.AuthTokens
import com.cogra.domain.Page
import com.cogra.domain.UserProfile
import com.cogra.domain.content.SeenPosts
import com.cogra.domain.history.SeenRecord
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedSeenHistory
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
class OwnLandingSeenNavigationTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var seenHistory: ScriptedSeenHistory

    @Inject lateinit var seenRecord: SeenRecord

    @Inject lateinit var held: SeenPosts

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
    }

    @Test
    fun theLandingAfterCreatingAPostCountsForNothingAndBackToItCounts() {
        start()
        go(PostDetail("p1", published = true))
        // Leaving for another page: that one counts, the landing did not.
        go(PostDetail("p2"))
        waitUntil { "p2" in seen() }
        assertThat(seen()).doesNotContain("p1")

        // Back to the post: met again, it counts.
        compose.runOnIdle { navController.popBackStack() }
        waitUntil { "p1" in seen() }
    }

    @Test
    fun theLandingAfterAnEditTakenFromACardCountsForNothing() {
        start()
        go(PostDetail("p1", edited = true))
        go(PostDetail("p2"))
        waitUntil { "p2" in seen() }
        assertThat(seen()).doesNotContain("p1")

        compose.runOnIdle { navController.popBackStack() }
        waitUntil { "p1" in seen() }
    }

    @Test
    fun anEditTakenFromThePostsOwnPageReturnsAsALandingThatCountsForNothing() {
        start()
        go(PostDetail("p1", published = true))
        // The edit stands over the post's own page and is taken: the page it
        // returns to (`openPostAfterOwnEdit`) is a landing again.
        go(PostDetail("p2"))
        waitUntil { "p2" in seen() }
        compose.runOnIdle { navController.openPostAfterOwnEdit("p1") }
        waitForDetail()
        go(PostDetail("p3"))
        waitUntil { "p3" in seen() }
        assertThat(seen()).doesNotContain("p1")

        compose.runOnIdle { navController.popBackStack() }
        waitUntil { "p1" in seen() }
    }

    /**
     * A post already on this device (its feed card read it) paints in the
     * page's first frame, before the page has opened it: the landing counts
     * for nothing from that frame on.
     */
    @Test
    fun aHeldPostsLandingCountsForNothingFromItsFirstFrame() {
        start()
        held.saw(post("p1"))
        go(PostDetail("p1", edited = true))
        go(PostDetail("p2"))
        waitUntil { "p2" in seen() }
        assertThat(seen()).doesNotContain("p1")
    }

    @Test
    fun anOrdinaryVisitCountsAtOnce() {
        start()
        go(PostDetail("p1"))
        waitUntil { "p1" in seen() }
    }

    private fun start() {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        seenHistory.reader = "u1"
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        val posts = listOf("p1", "p2", "p3").map(::post)
        content.listing = emptyList()
        posts.forEach { content.details[it.id] = PostDetailView(post = it, comments = Page(emptyList(), null, false)) }
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        compose.waitForIdle()
    }

    private fun post(id: String) = testPost(id).copy(author = ME)

    private fun go(route: PostDetail) {
        compose.runOnIdle { navController.navigate(route) }
        waitForDetail()
    }

    /** The page on top has drawn its post block. */
    private fun waitForDetail() {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag("detail_block", useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
        compose.waitForIdle()
    }

    private fun seen(): Set<String> = runBlocking { seenRecord.seenIds() }

    private fun waitUntil(predicate: () -> Boolean) {
        compose.waitUntil(timeoutMillis = 30_000) { predicate() }
        compose.waitForIdle()
    }

    private companion object {
        val ME = ActorRef("u1", "jakob")
    }
}
