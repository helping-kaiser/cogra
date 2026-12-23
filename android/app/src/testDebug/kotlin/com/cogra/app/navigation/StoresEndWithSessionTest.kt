// WHAT THIS DEVICE HOLDS OF ONE ACCOUNT'S READS, MET BY THE NEXT READER, on the
// real NavHost and the app's own ways of ending a session: the post it last
// read (`SeenPosts`), whose menu row says whether THAT account kept it
// (ReaderPostMenu.md:7), and the score traces it opened (`TraceSession`).

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performSemanticsAction
import androidx.media3.common.util.UnstableApi
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Page
import com.cogra.domain.PostDetail
import com.cogra.domain.PostView
import com.cogra.domain.UserProfile
import com.cogra.domain.content.SeenPosts
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.identity.LockedSignOut
import com.cogra.domain.identity.SignOut
import com.cogra.domain.score.TraceFetch
import com.cogra.domain.score.TraceSession
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.FakeTraceRepository
import com.cogra.domain.testing.TraceCast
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
import org.robolectric.annotation.Config
import java.time.Instant
import javax.inject.Inject
import com.cogra.app.navigation.PostDetail as PostPage

@UnstableApi
@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h1200dp")
class StoresEndWithSessionTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var locks: FakeDeviceLockRepository

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var traces: FakeTraceRepository

    @Inject lateinit var signOut: SignOut

    @Inject lateinit var endLocalSession: EndLocalSession

    @Inject lateinit var seen: SeenPosts

    @Inject lateinit var held: TraceSession

    @Inject internal lateinit var signInParts: SignInParts

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
        identity.seed = ActorKey.generate().seed()
        locks.sessionAccount = "u1"
        content.listing = listOf(testPost("p1"))
        serve(testPost("p1"))
    }

    @After
    fun tearDown() = VideoStage.release()

    // The post last read (SeenPosts).

    @Test
    fun aGuestReadsAPostOnItsOwnAfterASignOut() {
        theFirstAccountReadThePostItKept()
        runBlocking { signOut.signOut() }
        waitFor(SIGNED_OUT)
        opensThePostAsItsFirstReader()
    }

    @Test
    fun aGuestReadsAPostOnItsOwnAfterAKeepLockedSignOut() {
        theFirstAccountReadThePostItKept()
        assertThat(runBlocking { signOut.signOutKeepingLocked() }).isEqualTo(LockedSignOut.SignedOut)
        waitFor(SIGNED_OUT)
        opensThePostAsItsFirstReader()
    }

    @Test
    fun aGuestReadsAPostOnItsOwnAfterASessionEndedElsewhere() {
        theFirstAccountReadThePostItKept()
        runBlocking { endLocalSession.end() }
        waitFor(SIGNED_OUT)
        opensThePostAsItsFirstReader()
    }

    /** `Create account` over the signed-in state: the switch, then the app from Feed's root (Join.md:59). */
    @Test
    fun theNextAccountReadsAPostOnItsOwn() {
        theFirstAccountReadThePostItKept()
        theDeviceSwitches()
        opensThePostAsItsFirstReader()
    }

    /** A reader's first opening is told of no version "since you opened it" (PostDetail.md:5). */
    @Test
    fun theNextAccountIsOfferedNoNewerVersionOfWhatItNeverOpened() {
        theFirstAccountReadThePostItKept()
        theDeviceSwitches()
        go(PostPage(POST))
        waitFor("detail_body")
        compose.waitForIdle()
        assertThat(shows("postDetail.newerVersion")).isFalse()
    }

    /**
     * The one-clip stream draws the copy the device holds and reads nothing
     * afresh. The stream is opened itself, not through the post's page: the
     * page hands on before a network answers its read, and the scripted read
     * answers at once.
     */
    @Test
    fun theNextAccountsStreamIsNotTheLastOnesCopy() {
        val stream = Reel(CLIP, from = StreamOrigin.Door("notifications").token)
        serve(clip().copy(viewerBookmarkedAt = KEPT_AT))
        startAs("u1")
        compose.runOnIdle { navController.navigate(stream) }
        waitFor(CLIP_MENU)
        serve(clip())
        theDeviceSwitches()

        compose.runOnIdle { navController.navigate(stream) }
        tap(CLIP_MENU)

        waitFor("reel.menuSheet.save")
        assertThat(says("reel.menuSheet.save", UNSAVE)).isFalse()
    }

    // The score traces (TraceSession).

    /** Level one always asks, so a new session never gets as far as an older one's answer. */
    @Test
    fun theNextAccountsTraceIsItsOwn() {
        val first = theFirstAccountWalkedATrace()
        runBlocking { signOut.signOut() }
        waitFor(SIGNED_OUT)
        account.profile = member("u2")
        runBlocking { tokens.save(AuthTokens("access", "refresh", "u2")) }
        waitFor(SCORE)

        // No answer reaches the second account: the fault, and no path of anyone's.
        traces.answers += TraceFetch.Offline
        tap(SCORE)
        waitFor("feedEntry_retry")
        assertThat(shows(PATH)).isFalse()

        // Its own answer: the level below reads that one.
        traces.answers += TraceFetch.Answered(TraceCast.clippedAnswer())
        tap("feedEntry_retry")
        tap(PATH)
        waitFor(PATH_ADDS)
        assertThat(words(PATH_ADDS)).isNotEqualTo(first)
    }

    /**
     * `Sign in` over the join layer over the signed-in state (SignIn.md:7, :13):
     * the account changes with no sign-out, and the app opens afresh. The last
     * account's trace stands nowhere, and its answer is not what the next one meets.
     */
    @Test
    fun theAccountSignedInOverTheJoinLayerIsNotShownTheLastOnesTrace() {
        theFirstAccountWalkedATrace()
        compose.runOnIdle { navController.navigate(Join("invite", "mira")) }
        tap("join.signInDoor")
        waitFor(SIGN_IN)
        account.profile = member("u2")
        compose.pressSignIn()
        waitFor(SCORE)
        follow { held.heldFor("p1") == null }
        assertThat(navController.currentBackStack.value.any { it.destination.hasRoute<ScoreTrace>() }).isFalse()
        assertThat(held.heldFor("p1")).isNull()

        // No answer reaches the second account: it asked, and meets the fault, no path of anyone's.
        traces.answers += TraceFetch.Offline
        tap(SCORE)
        waitFor("feedEntry_retry")
        assertThat(traces.traced).hasSize(2)
        assertThat(shows(PATH)).isFalse()
    }

    /** The first account opens a post it kept; the post is edited after it left. */
    private fun theFirstAccountReadThePostItKept() {
        serve(testPost(POST).copy(viewerBookmarkedAt = KEPT_AT))
        startAs("u1")
        go(PostPage(POST))
        waitFor("detail_body")
        serve(testPost(POST).copy(updatedAt = Instant.EPOCH.plusSeconds(1)))
    }

    /** The menu's row is not the last account's `Unsave` (ReaderPostMenu.md:7). */
    private fun opensThePostAsItsFirstReader() {
        follow { seen.lastSeen(POST) == null }
        go(PostPage(POST))
        tap("postDetail.header.menu")
        waitFor("postDetail.menuSheet.save")
        assertThat(says("postDetail.menuSheet.save", UNSAVE)).isFalse()
    }

    /** The first account opens p1's trace and its strongest path; what that path's row reads. */
    private fun theFirstAccountWalkedATrace(): String {
        traces.answers += TraceFetch.Answered(TraceCast.ownAnswer())
        startAs("u1")
        tap(SCORE)
        tap(PATH)
        waitFor(PATH_ADDS)
        return words(PATH_ADDS)
    }

    private fun startAs(id: String) {
        account.profile = member(id)
        profiles.profile = testProfile(id = id, handle = id)
        runBlocking { tokens.save(AuthTokens("access", "refresh", id)) }
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
                scriptSignIn(signInParts, "u2")
            }
            CograNavGraph(navController = navController)
        }
        waitFor(SCORE)
    }

    private fun theDeviceSwitches() {
        account.profile = member("u2")
        runBlocking { tokens.save(AuthTokens("access", "refresh", "u2")) }
        follow { seen.lastSeen(CLIP) == null && seen.lastSeen(POST) == null }
        compose.runOnIdle { navController.startOnFeedRoot() }
        waitFor(SCORE)
    }

    /**
     * The stores watch the session from a thread of the app's own: a moment for
     * them to follow it. It fails nothing by itself; the screen does.
     */
    private fun follow(done: () -> Boolean) {
        val until = System.nanoTime() + FOLLOW_NANOS
        while (!done() && System.nanoTime() < until) Thread.sleep(FOLLOW_STEP_MS)
    }

    private fun serve(post: PostView) {
        content.details[post.id] = PostDetail(post = post, comments = Page(emptyList(), null, false))
    }

    private fun go(route: PostPage) = compose.runOnIdle { navController.navigate(route) }

    private fun shows(tag: String): Boolean =
        compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    private fun says(tag: String, word: String): Boolean =
        compose.onAllNodes(hasTestTag(tag) and hasText(word)).fetchSemanticsNodes().isNotEmpty()

    private fun words(tag: String): String =
        compose.onAllNodes(hasTestTag(tag) or hasAnyAncestor(hasTestTag(tag)), useUnmergedTree = true)
            .fetchSemanticsNodes()
            .flatMap { it.config.getOrNull(SemanticsProperties.Text).orEmpty() }
            .joinToString(" ") { it.text }

    private fun waitFor(tag: String) = compose.waitUntil("$tag shows", WAIT) { shows(tag) }

    private fun tap(tag: String) {
        waitFor(tag)
        compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).onFirst()
            .performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
    }

    private fun member(id: String) = UserProfile(id, id, null, AccountState.MEMBER, true, invitedBy = null)

    private fun clip(): PostView = testPost(CLIP).copy(
        content = testModeratedField(null),
        attachments = listOf(
            MediaAssetView(
                id = "m-$CLIP",
                url = "https://example.invalid/$CLIP.mp4",
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = 9f / 16f,
                mimeType = "video/mp4",
                durationMs = 8_000,
            ),
        ),
    )

    private companion object {
        const val WAIT = 30_000L
        const val FOLLOW_NANOS = 2_000_000_000L
        const val FOLLOW_STEP_MS = 10L
        const val POST = "kept"
        const val CLIP = "clip"
        val KEPT_AT: Instant = Instant.parse("2026-10-13T12:00:00Z")
        const val UNSAVE = "Unsave"
        const val SIGNED_OUT = "login_browse"
        const val SIGN_IN = "signIn.header"
        const val CLIP_MENU = "reel.rail.menu"
        const val SCORE = "feed.card.actionRow.score"
        const val PATH = "feedEntry.path:1"
        const val PATH_ADDS = "feedEntry.adds"
    }
}
