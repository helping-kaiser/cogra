// SYSTEM BACK ON A MAIL LINK'S LANDING (jakob 2026-12-22): the pair of lines
// VerifiedApp.md:25-27, VerifyExpired.md:53-57, ResetNew.md:63-65,
// ResetExpired.md:21-23 and DeleteLinkExpired.md:23-25 carry. A link that
// opened the app leaves to the mail; one that opened its landing over the
// running app closes onto that app, untouched, and never leaves it.
//
// `moveTaskToBack` is the whole difference between the two, and the stack
// alone cannot show it, so every case reads it off the activity's shadow.
// The stack is compared by its entries' ids, as LinksOpenOnTopTest does.

package com.cogra.app.navigation

import android.content.Intent
import android.net.Uri
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performTextInput
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.BuildConfig
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedOnboardingRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.UserError
import com.cogra.domain.UserProfile
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import java.io.IOException
import javax.inject.Inject
import kotlin.reflect.KClass
import com.cogra.domain.PostDetail as PostDetailView

private const val DEAD_TITLE = "This link doesn't work anymore"
private const val THREAD_CARD = "postDetail.threadSheet.commentCard"
private const val FEED_CARD = "feed.card"
private const val MANY = 20
private const val SCROLLED_TO = 10

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class MailLinkBackTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var onboarding: ScriptedOnboardingRepository

    @Inject lateinit var deletions: ScriptedAccountDeletionRepository

    private lateinit var navController: TestNavHostController

    private lateinit var launched: Intent

    /** The landings that carry the pair: the link each mail sends, its screen, and what says it stands. */
    private enum class Landing(val path: String, val route: KClass<*>, val stands: SemanticsMatcher) {
        VERIFIED("/verify?token=t", VerifyEmail::class, hasText("Email verified")),
        VERIFY_EXPIRED("/verify?token=t", VerifyEmail::class, hasTestTag("verify.resend")),
        RESET_NEW("/reset?token=t", ResetNew::class, hasTestTag("reset.password.input")),
        RESET_EXPIRED("/reset?token=t", ResetExpired::class, hasText(DEAD_TITLE)),
        DELETE_LINK_EXPIRED("/delete-account?token=t", DeleteAccountConfirmed::class, hasText(DEAD_TITLE)),
    }

    @Before
    fun inject() {
        hilt.inject()
        val posts = (1..MANY).map { testPost("p$it") }
        content.listing = posts
        posts.forEach { post ->
            content.details[post.id] = PostDetailView(
                post = post,
                comments = Page((0 until MANY).map { testComment("c$it") }, null, hasNextPage = false),
            )
        }
    }

    /** The scenario knows its activity by the intent it started it with. */
    @After
    fun restoreLaunchIntent() {
        compose.runOnUiThread { compose.activity.intent = launched }
    }

    private fun member() {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
    }

    /** The server's answer that makes the link open [landing]. */
    private fun answersFor(landing: Landing) {
        when (landing) {
            Landing.VERIFIED -> onboarding.verifyOutcome = Outcome.Success(Unit)
            Landing.VERIFY_EXPIRED -> onboarding.verifyOutcome = refused(ErrorCode.VERIFICATION_TOKEN_INVALID)
            Landing.RESET_NEW -> account.resetLinkCheck = Outcome.Success(true)
            Landing.RESET_EXPIRED -> account.resetLinkCheck = Outcome.Success(false)
            Landing.DELETE_LINK_EXPIRED -> deletions.confirm = refused(ErrorCode.DELETION_TOKEN_INVALID)
        }
    }

    private fun refused(code: ErrorCode) = Outcome.Refused(listOf(UserError(code, "dead")))

    private fun link(path: String, flags: Int) =
        Intent(Intent.ACTION_VIEW, Uri.parse("${BuildConfig.WEB_ORIGIN}$path")).addFlags(flags)

    private fun render(launch: Intent? = null) {
        launched = compose.activity.intent
        if (launch != null) compose.runOnUiThread { compose.activity.intent = launch }
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        compose.waitForIdle()
    }

    /** The mail's link opens the app: the launch intent as Navigation leaves it once it has rebuilt the task. */
    private fun openedCold(landing: Landing) {
        answersFor(landing)
        render(launch = link(landing.path, Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
        waitForLanding(landing)
        // Once only: a second one beneath would be what Back finds.
        val screens = navController.currentBackStack.value.map { it.destination }
        assertWithMessage("the stack: ${screens.map { it.route }}")
            .that(screens.count { it.hasRoute(landing.route) }).isEqualTo(1)
    }

    /** The mail's link reaches the running app, as the platform hands it to a `singleTask` activity. */
    private fun deliver(landing: Landing) {
        answersFor(landing)
        compose.runOnUiThread {
            compose.activity.dispatchNewIntent(link(landing.path, Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        waitForLanding(landing)
    }

    private fun waitForLanding(landing: Landing) {
        waitForRoute(landing.route)
        waitFor(landing.stands)
    }

    private fun go(move: () -> Unit) {
        compose.runOnUiThread(move)
        compose.waitForIdle()
    }

    private fun systemBack() = go { compose.activity.onBackPressedDispatcher.onBackPressed() }

    /** The platform left the app: the task went back to whatever stood before it. */
    private fun leftTheApp(): Boolean = shadowOf(compose.activity).isTaskMovedToBack

    private fun waitFor(matcher: SemanticsMatcher) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodes(matcher).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitForTag(tag: String) = waitFor(hasTestTag(tag))

    /** Idles in every turn: a condition that only reads the stack lets nothing posted to the main thread run. */
    private fun waitForRoute(route: KClass<*>) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.waitForIdle()
            navController.currentBackStackEntry?.destination?.hasRoute(route) == true
        }
        compose.waitForIdle()
    }

    /** Every entry of the stack by its own id: equal lists are the same screens, untouched. */
    private fun stack(): List<String> = navController.currentBackStack.value.map { it.id }

    private fun waitForStack(expected: List<String>) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.waitForIdle()
            stack() == expected
        }
    }

    private fun memberOnTheFeed() {
        member()
        render()
        waitForTag("$FEED_CARD:p1")
    }

    /** A member two screens into Explore. */
    private fun memberDeepInExplore() {
        memberOnTheFeed()
        go { navController.selectTab(TopLevelTab.EXPLORE, onReselect = {}) }
        go { navController.navigate(PostDetail("p1")) }
        waitForRoute(PostDetail::class)
    }

    /** A guest reading a post over the feed, sign-in at the bottom. */
    private fun guestOnAPost() {
        render()
        waitForTag("login_email")
        go { navController.navigate(Feed) }
        waitForTag("$FEED_CARD:p1")
        go { navController.navigate(PostDetail("p1")) }
        waitForRoute(PostDetail::class)
    }

    /** The landing opens over the app as it stands, and Back closes onto exactly that, inside the app. */
    private fun backClosesOntoTheAppAsItStood(landing: Landing) {
        val stood = stack()
        deliver(landing)
        assertThat(stack().dropLast(1)).isEqualTo(stood)
        systemBack()
        waitForStack(stood)
        assertThat(leftTheApp()).isFalse()
        assertThat(compose.activity.isFinishing).isFalse()
    }

    /** The landing opened the app, and Back leaves it; [nextOpen] is all that the app's next open shows. */
    private fun backLeavesToTheMail(landing: Landing, nextOpen: KClass<*>) {
        openedCold(landing)
        assertThat(leftTheApp()).isFalse()
        systemBack()
        assertThat(leftTheApp()).isTrue()
        waitForRoute(nextOpen)
        assertThat(navController.previousBackStackEntry).isNull()
    }

    private fun coldWithASession(landing: Landing) {
        member()
        backLeavesToTheMail(landing, nextOpen = Feed::class)
    }

    // -- The mail link opened the app, signed in: VerifiedApp.md:25, VerifyExpired.md:53,
    //    ResetNew.md:63, ResetExpired.md:21, DeleteLinkExpired.md:23 --

    @Test
    fun coldSignedInVerifiedLeavesToTheMail() = coldWithASession(Landing.VERIFIED)

    @Test
    fun coldSignedInVerifyExpiredLeavesToTheMail() = coldWithASession(Landing.VERIFY_EXPIRED)

    @Test
    fun coldSignedInResetNewLeavesToTheMail() = coldWithASession(Landing.RESET_NEW)

    @Test
    fun coldSignedInResetExpiredLeavesToTheMail() = coldWithASession(Landing.RESET_EXPIRED)

    @Test
    fun coldSignedInDeleteLinkExpiredLeavesToTheMail() = coldWithASession(Landing.DELETE_LINK_EXPIRED)

    // -- …and signed out --

    @Test
    fun coldSignedOutVerifiedLeavesToTheMail() = backLeavesToTheMail(Landing.VERIFIED, Login::class)

    @Test
    fun coldSignedOutVerifyExpiredLeavesToTheMail() = backLeavesToTheMail(Landing.VERIFY_EXPIRED, Login::class)

    @Test
    fun coldSignedOutResetNewLeavesToTheMail() = backLeavesToTheMail(Landing.RESET_NEW, Login::class)

    @Test
    fun coldSignedOutResetExpiredLeavesToTheMail() = backLeavesToTheMail(Landing.RESET_EXPIRED, Login::class)

    @Test
    fun coldSignedOutDeleteLinkExpiredLeavesToTheMail() =
        backLeavesToTheMail(Landing.DELETE_LINK_EXPIRED, Login::class)

    // -- Over the running app, signed in: VerifiedApp.md:27, VerifyExpired.md:57,
    //    ResetNew.md:65, ResetExpired.md:23, DeleteLinkExpired.md:25 --

    @Test
    fun runningSignedInVerifiedClosesOntoTheApp() {
        memberDeepInExplore()
        backClosesOntoTheAppAsItStood(Landing.VERIFIED)
    }

    @Test
    fun runningSignedInVerifyExpiredClosesOntoTheApp() {
        memberDeepInExplore()
        backClosesOntoTheAppAsItStood(Landing.VERIFY_EXPIRED)
    }

    @Test
    fun runningSignedInResetNewClosesOntoTheApp() {
        memberDeepInExplore()
        backClosesOntoTheAppAsItStood(Landing.RESET_NEW)
    }

    @Test
    fun runningSignedInResetExpiredClosesOntoTheApp() {
        memberDeepInExplore()
        backClosesOntoTheAppAsItStood(Landing.RESET_EXPIRED)
    }

    @Test
    fun runningSignedInDeleteLinkExpiredClosesOntoTheApp() {
        memberDeepInExplore()
        backClosesOntoTheAppAsItStood(Landing.DELETE_LINK_EXPIRED)
    }

    // -- …and signed out --

    @Test
    fun runningSignedOutVerifiedClosesOntoTheApp() {
        guestOnAPost()
        backClosesOntoTheAppAsItStood(Landing.VERIFIED)
    }

    @Test
    fun runningSignedOutVerifyExpiredClosesOntoTheApp() {
        guestOnAPost()
        backClosesOntoTheAppAsItStood(Landing.VERIFY_EXPIRED)
    }

    @Test
    fun runningSignedOutResetNewClosesOntoTheApp() {
        guestOnAPost()
        backClosesOntoTheAppAsItStood(Landing.RESET_NEW)
    }

    @Test
    fun runningSignedOutResetExpiredClosesOntoTheApp() {
        guestOnAPost()
        backClosesOntoTheAppAsItStood(Landing.RESET_EXPIRED)
    }

    @Test
    fun runningSignedOutDeleteLinkExpiredClosesOntoTheApp() {
        guestOnAPost()
        backClosesOntoTheAppAsItStood(Landing.DELETE_LINK_EXPIRED)
    }

    /** Sign-in alone beneath looks like a cold open's stack: the running app is still the one returned to. */
    @Test
    fun runningOnSignInClosesOntoSignIn() {
        render()
        waitForTag("login_email")
        backClosesOntoTheAppAsItStood(Landing.RESET_NEW)
        waitForTag("login_email")
    }

    /** VerifiedApp.md:27 over its unanswered check: `verify.fault` stands on the same landing. */
    @Test
    fun runningUnansweredVerificationClosesOntoTheApp() {
        memberDeepInExplore()
        val stood = stack()
        onboarding.verifyOutcome = Outcome.Failed(IOException("offline"))
        go {
            compose.activity.dispatchNewIntent(link(Landing.VERIFIED.path, Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        waitForTag("verify.fault.retry")
        systemBack()
        waitForStack(stood)
        assertThat(leftTheApp()).isFalse()
    }

    /** The app as it stood may be the landing an earlier link opened it on: that one is still a cold one. */
    @Test
    fun aSecondLinkClosesOntoTheFirstLandingWhichStillLeaves() {
        openedCold(Landing.VERIFIED)
        backClosesOntoTheAppAsItStood(Landing.RESET_NEW)
        waitForLanding(Landing.VERIFIED)
        systemBack()
        assertThat(leftTheApp()).isTrue()
    }

    // -- "The app as it stood, untouched", what the stack alone does not say --

    /** The topmost of the cards tagged [prefix] in [list]'s window, and where it stands. */
    private fun topCard(list: String, prefix: String): Pair<String, Float> {
        val window = compose.onNodeWithTag(list).fetchSemanticsNode().boundsInRoot
        val cards = SemanticsMatcher("is a $prefix card") { node ->
            node.config.getOrNull(SemanticsProperties.TestTag)?.startsWith("$prefix:") == true
        }
        return compose.onAllNodes(cards).fetchSemanticsNodes()
            .filter { it.boundsInRoot.bottom > window.top && it.boundsInRoot.top < window.bottom }
            .minBy { it.boundsInRoot.top }
            .let { it.config[SemanticsProperties.TestTag] to it.boundsInRoot.top }
    }

    @Test
    fun theFeedStandsAtTheScrollItWasLeft() {
        memberOnTheFeed()
        compose.onNodeWithTag("feed_list").performScrollToIndex(SCROLLED_TO)
        compose.waitForIdle()
        val before = topCard("feed_list", FEED_CARD)
        assertThat(before.first).isNotEqualTo("$FEED_CARD:p1")
        backClosesOntoTheAppAsItStood(Landing.VERIFIED)
        waitForTag(before.first)
        assertThat(topCard("feed_list", FEED_CARD)).isEqualTo(before)
    }

    @Test
    fun theCommentsSheetStandsOpenAtItsOffset() {
        memberOnTheFeed()
        go { navController.navigate(PostDetail("p1")) }
        waitForTag("postDetail.card.actionRow.comments")
        compose.onNodeWithTag("postDetail.card.actionRow.comments").performClick()
        waitForTag("$THREAD_CARD:c0")
        compose.onNodeWithTag("comments_list").performScrollToIndex(SCROLLED_TO)
        compose.waitForIdle()
        val before = topCard("comments_list", THREAD_CARD).first
        assertThat(before).isNotEqualTo("$THREAD_CARD:c0")
        backClosesOntoTheAppAsItStood(Landing.VERIFY_EXPIRED)
        waitForTag("comments_list")
        compose.waitForIdle()
        assertThat(topCard("comments_list", THREAD_CARD).first).isEqualTo(before)
    }

    @Test
    fun theComposersDraftStandsAsTyped() {
        memberOnTheFeed()
        go { navController.navigate(ComposePost()) }
        waitForTag("wizard_switch_words")
        compose.onNodeWithTag("wizard_switch_words").performClick()
        waitForTag("wizard_body")
        compose.onNodeWithTag("wizard_body").performTextInput("A half written thought")
        backClosesOntoTheAppAsItStood(Landing.RESET_NEW)
        waitForTag("wizard_body")
        compose.onNodeWithTag("wizard_body").assertTextContains("A half written thought")
    }

    /** The tabs left behind keep their own stacks: Explore's post is still there under its slot. */
    @Test
    fun theOtherTabsKeepTheirStacks() {
        memberDeepInExplore()
        val explorePost = navController.currentBackStackEntry?.id
        go { navController.selectTab(TopLevelTab.FEED, onReselect = {}) }
        waitForRoute(Feed::class)
        backClosesOntoTheAppAsItStood(Landing.RESET_EXPIRED)
        go { navController.selectTab(TopLevelTab.EXPLORE, onReselect = {}) }
        waitForRoute(PostDetail::class)
        assertThat(navController.currentBackStackEntry?.id).isEqualTo(explorePost)
    }
}
