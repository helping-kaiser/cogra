// A LINK OVER THE RUNNING APP OPENS ON TOP OF WHERE IT STANDS (jakob
// 2026-12-22, seam 751; design/readme.md §4, *Navigation*): the invite, the
// ask and the four mailed links, signed in and signed out, each compared by
// the stack's own entries — the same entries after Back are the same screens
// with the state they kept. Cold, a session has Feed's root beneath and never
// sign-in, the graph's start.
//
// The shared kinds (a post, a comment, a profile, a tag) are AppLinkNavigationTest's.

package com.cogra.app.navigation

import android.content.Intent
import android.net.Uri
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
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
import com.cogra.domain.InviteCheck
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.UserError
import com.cogra.domain.UserProfile
import com.cogra.domain.invites.AskLinkCheck
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
import com.cogra.domain.testing.ScriptedInvitesRepository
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
import java.io.IOException
import java.time.Instant
import javax.inject.Inject
import kotlin.reflect.KClass
import com.cogra.domain.PostDetail as PostDetailView

private const val LINK_ID = "0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901"
private const val INVITE = "/join/$LINK_ID"
private const val ASK = "/vouch/$LINK_ID"
private const val VERIFY = "/verify?token=t"
private const val RESET = "/reset?token=t"
private const val EMAIL_CHANGE = "/email-change?token=t"
private const val DELETION = "/delete-account?token=t"

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class LinksOpenOnTopTest {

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

    @Inject lateinit var invites: ScriptedInvitesRepository

    @Inject lateinit var deletions: ScriptedAccountDeletionRepository

    private lateinit var navController: TestNavHostController

    private lateinit var launched: Intent

    @Before
    fun inject() {
        hilt.inject()
        content.listing = listOf(testPost("p1"))
        content.details["p1"] = PostDetailView(
            post = testPost("p1"),
            comments = Page(emptyList(), null, hasNextPage = false),
        )
        onboarding.inviteCheck = Outcome.Success(InviteCheck(true, "mira", Instant.MAX))
        invites.askLinks[LINK_ID] = AskLinkCheck(usable = true, applicantHandle = "noor", reason = null)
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

    /** As the platform hands it over: a `singleTask` activity's link carries the new-task flag. */
    private fun link(path: String, flags: Int = Intent.FLAG_ACTIVITY_NEW_TASK) =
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

    /** The link that opened the app, as Navigation leaves the launch intent once it has rebuilt the task. */
    private fun openedBy(path: String) =
        render(launch = link(path, Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))

    private fun deliver(path: String) {
        compose.runOnUiThread { compose.activity.dispatchNewIntent(link(path)) }
        compose.waitForIdle()
    }

    private fun go(move: () -> Unit) {
        compose.runOnUiThread(move)
        compose.waitForIdle()
    }

    private fun systemBack() = go { compose.activity.onBackPressedDispatcher.onBackPressed() }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitForText(text: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()
        }
    }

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

    /** A member two screens into Explore. */
    private fun memberDeepInExplore(): List<String> {
        member()
        render()
        waitForTag("feed.card:p1")
        go { navController.selectTab(TopLevelTab.EXPLORE, onReselect = {}) }
        go { navController.navigate(PostDetail("p1")) }
        waitForRoute(PostDetail::class)
        return stack()
    }

    /** A guest reading a post over the feed, sign-in at the bottom. */
    private fun guestOnAPost(): List<String> {
        render()
        waitForTag("login_email")
        go { navController.navigate(Feed) }
        waitForTag("feed.card:p1")
        go { navController.navigate(PostDetail("p1")) }
        waitForRoute(PostDetail::class)
        return stack()
    }

    private fun opensOnTopAndBackReturns(stood: List<String>, path: String, landing: KClass<*>) {
        deliver(path)
        waitForRoute(landing)
        assertThat(stack().dropLast(1)).isEqualTo(stood)
        systemBack()
        waitForStack(stood)
    }

    // -- Running, signed in --

    /** Join.md:7, :21 — jakob's own finding, by the arrow. */
    @Test
    fun aMembersInviteLinkOpensOnTopAndTheArrowReturns() {
        val stood = memberDeepInExplore()
        deliver(INVITE)
        waitForRoute(Join::class)
        assertThat(stack().dropLast(1)).isEqualTo(stood)
        waitForTag("join.header.back")
        compose.onNodeWithTag("join.header.back").performClick()
        waitForStack(stood)
    }

    @Test
    fun aMembersInviteLinkOpensOnTopAndSystemBackReturns() =
        opensOnTopAndBackReturns(memberDeepInExplore(), INVITE, Join::class)

    @Test
    fun aMembersAskLinkOpensOnTopAndBackReturns() =
        opensOnTopAndBackReturns(memberDeepInExplore(), ASK, VouchAsk::class)

    @Test
    fun aMembersVerificationLinkOpensOnTopAndLeavesTheAppAsItStood() =
        opensOnTopAndBackReturns(memberDeepInExplore(), VERIFY, VerifyEmail::class)

    @Test
    fun aMembersResetLinkOpensOnTopAndLeavesTheAppAsItStood() =
        opensOnTopAndBackReturns(memberDeepInExplore(), RESET, ResetNew::class)

    @Test
    fun aMembersEmailChangeLinkOpensOnTopAndBackReturns() =
        opensOnTopAndBackReturns(memberDeepInExplore(), EMAIL_CHANGE, ChangeEmailLinked::class)

    @Test
    fun aMembersDeletionLinkOpensOnTopAndBackReturns() =
        opensOnTopAndBackReturns(memberDeepInExplore(), DELETION, DeleteAccountConfirmed::class)

    /** JoinInvalid.md:13, Main.md:23 — a dead invite link moves nothing. */
    @Test
    fun aMembersDeadInviteLinkMovesNothing() {
        onboarding.inviteCheck = Outcome.Success(null)
        val stood = memberDeepInExplore()
        deliver(INVITE)
        waitForText("This invite link has expired.")
        waitForStack(stood)
    }

    /** The check finds no answer: the door stands for the retry, and its Back returns to the app too. */
    @Test
    fun anInviteLinksUnansweredDoorReturnsToWhereTheAppStood() {
        onboarding.inviteCheck = Outcome.Failed(IOException("offline"))
        val stood = memberDeepInExplore()
        opensOnTopAndBackReturns(stood, INVITE, InviteEntry::class)
    }

    /** ResetExpired.md:21 — the page a spent link turns into stands over the same place. */
    @Test
    fun aSpentResetLinksPageStillStandsOnTop() {
        account.resetLinkCheck = Outcome.Success(false)
        opensOnTopAndBackReturns(memberDeepInExplore(), RESET, ResetExpired::class)
    }

    /** DeleteLinkExpired.md:23 — the dead landing leaves with the reader and is not the app's next screen. */
    @Test
    fun aDeadDeletionLinkLeavesTheAppAsItStood() {
        deletions.confirm = Outcome.Refused(listOf(UserError(ErrorCode.DELETION_TOKEN_INVALID, "dead")))
        val stood = memberDeepInExplore()
        deliver(DELETION)
        waitForText("This link doesn't work anymore")
        systemBack()
        waitForStack(stood)
    }

    /** Over a screen no tab owns, a landing's way on still opens on what stood. */
    @Test
    fun aLandingsWayOnKeepsAScreenOfNoTabBeneath() {
        member()
        render()
        waitForTag("feed.card:p1")
        go { navController.navigate(Restore) }
        waitForRoute(Restore::class)
        val stood = stack()
        deliver(EMAIL_CHANGE)
        waitForTag("changeEmail.onward")
        compose.onNodeWithTag("changeEmail.onward").performScrollTo().performClick()
        waitForRoute(Settings::class)
        assertThat(stack().take(stood.size)).isEqualTo(stood)
    }

    /** ResetNew.md:35 — a taken reset signs this device out: nothing of the session stands under sign-in. */
    @Test
    fun aTakenResetOverASessionOpensSignInAlone() {
        memberDeepInExplore()
        deliver(RESET)
        waitForTag("reset.password.input")
        compose.onNodeWithTag("reset.password.input").performTextInput("a strong password")
        compose.onNodeWithTag("reset.confirm.input").performTextInput("a strong password")
        compose.onNodeWithTag("reset.commit.action").performScrollTo().performClick()
        waitForRoute(Login::class)
        assertThat(navController.previousBackStackEntry).isNull()
    }

    // -- Running, signed out --

    @Test
    fun aGuestsInviteLinkOpensOnTopAndBackReturns() =
        opensOnTopAndBackReturns(guestOnAPost(), INVITE, Join::class)

    @Test
    fun aGuestsAskLinkOpensOnTopAndBackReturns() =
        opensOnTopAndBackReturns(guestOnAPost(), ASK, VouchAsk::class)

    @Test
    fun aGuestsVerificationLinkOpensOnTopAndLeavesTheAppAsItStood() =
        opensOnTopAndBackReturns(guestOnAPost(), VERIFY, VerifyEmail::class)

    @Test
    fun aGuestsResetLinkOpensOnTopAndLeavesTheAppAsItStood() =
        opensOnTopAndBackReturns(guestOnAPost(), RESET, ResetNew::class)

    @Test
    fun aGuestsEmailChangeLinkOpensOnTopAndBackReturns() =
        opensOnTopAndBackReturns(guestOnAPost(), EMAIL_CHANGE, ChangeEmailLinked::class)

    @Test
    fun aGuestsDeletionLinkOpensOnTopAndBackReturns() =
        opensOnTopAndBackReturns(guestOnAPost(), DELETION, DeleteAccountConfirmed::class)

    /** VouchAsk.md:43 — over sign-in the ask's arrow returns to sign-in, not to the feed a cold ask opens. */
    @Test
    fun anAskLinkOverSignInReturnsToSignIn() {
        render()
        waitForTag("login_email")
        opensOnTopAndBackReturns(stack(), ASK, VouchAsk::class)
    }

    /** design/readme.md §4 — a half-filled form waits under the landing as it was left. */
    @Test
    fun aMailedLinkOverAHalfFilledFormKeepsTheForm() {
        render()
        waitForTag("login_email")
        deliver(INVITE)
        waitForTag("join.handle.input")
        compose.onNodeWithTag("join.handle.input").performTextInput("noor")
        opensOnTopAndBackReturns(stack(), VERIFY, VerifyEmail::class)
        waitForTag("join.handle.input")
        compose.onNodeWithTag("join.handle.input").assertTextEquals("noor")
    }

    // -- Cold --

    private fun coldBackLandsOnFeedsRoot(path: String, landing: KClass<*>) {
        member()
        openedBy(path)
        waitForRoute(landing)
        systemBack()
        waitForRoute(Feed::class)
        assertThat(navController.previousBackStackEntry).isNull()
    }

    /** Join.md:21 — opened cold on a session, the form closes onto the signed-in state, never sign-in. */
    @Test
    fun aColdInviteLinkOnASessionReturnsToTheFeed() = coldBackLandsOnFeedsRoot(INVITE, Join::class)

    /** VouchAsk.md:47 — and system Back answers as the arrow does. */
    @Test
    fun aColdAskLinkOnASessionReturnsToTheFeed() = coldBackLandsOnFeedsRoot(ASK, VouchAsk::class)

    @Test
    fun aColdEmailChangeLinkOnASessionLeavesTheFeedBeneath() =
        coldBackLandsOnFeedsRoot(EMAIL_CHANGE, ChangeEmailLinked::class)

    @Test
    fun aColdDeletionLinkOnASessionLeavesTheFeedBeneath() =
        coldBackLandsOnFeedsRoot(DELETION, DeleteAccountConfirmed::class)

    /** VerifiedApp.md:3, :15 — the landing waits for the session's answer, then stands, session or none. */
    @Test
    fun aColdVerificationLinkSignedOutStands() {
        openedBy(VERIFY)
        waitForTag("verify.title")
        compose.onNodeWithTag("verify.onward").assertTextEquals("Sign in")
    }

    /** Signed out, the form a cold invite link opens stands over sign-in, the signed-out first screen. */
    @Test
    fun aColdInviteLinkSignedOutReturnsToSignIn() {
        openedBy(INVITE)
        waitForRoute(Join::class)
        assertThat(navController.previousBackStackEntry?.destination?.hasRoute<Login>()).isTrue()
        systemBack()
        waitForRoute(Login::class)
    }
}
