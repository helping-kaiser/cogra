// EVERY LINK THAT TRAVELS OPENS THE APP (jakob 2026-12-17; auth.md "Link
// URLs"), each by the layer law (design/readme.md §4, *Navigation*): over a
// tab, ON TOP of the state the app was in, back returning to exactly that
// state; cold, back landing on the owning tab's root — Feed for a post, a
// comment and a profile, Explore for a tag. The reader's own profile is the
// Profile tab's root (Profile.md:29). The verification mail's link opens
// VerifiedApp or VerifyExpired (VerifiedApp.md, VerifyExpired.md).
//
// The real NavHost over the fake DI graph: a warm link rides the activity's
// own onNewIntent dispatch, a cold one its launch intent.

package com.cogra.app.navigation

import android.content.Intent
import android.net.Uri
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import androidx.navigation.toRoute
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
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.testComment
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
import java.time.Instant
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

/** A real UUID: the invite door's paste extraction demands one. */
private const val INVITE_ID = "0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901"

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class AppLinkNavigationTest {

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

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
        val post = testPost("p1")
        content.listing = listOf(post)
        content.details["p1"] = PostDetailView(
            post = post,
            comments = Page(listOf(testComment("c1")), null, hasNextPage = false),
        )
        profiles.others["mira"] = testProfile(id = "u2", handle = "mira")
    }

    private fun member() {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
    }

    private fun link(path: String, origin: String = BuildConfig.WEB_ORIGIN) =
        Intent(Intent.ACTION_VIEW, Uri.parse("$origin$path"))

    private lateinit var launched: Intent

    /**
     * The scenario knows its activity by the intent it started it with, so a
     * cold launch's is put back before the rule closes the scenario.
     */
    @After
    fun restoreLaunchIntent() {
        compose.runOnUiThread { compose.activity.intent = launched }
    }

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

    /** A link tapped with the app open: `onNewIntent`, on the main thread as the platform calls it. */
    private fun deliver(intent: Intent) {
        compose.runOnUiThread { compose.activity.dispatchNewIntent(intent) }
        compose.waitForIdle()
    }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitUntilOn(predicate: () -> Boolean) {
        compose.waitUntil(timeoutMillis = 30_000) { predicate() }
        compose.waitForIdle()
    }

    private fun current() = navController.currentBackStackEntry

    private fun below() = navController.previousBackStackEntry

    private fun onPost(id: String) = current()?.let {
        it.destination.hasRoute<PostDetail>() && it.toRoute<PostDetail>().postId == id
    } == true

    // -- Warm: over a tab, on top of the state the app was in --

    /** design/readme.md §4: a shared post opens ON TOP of the state the app was in, and back returns to it. */
    @Test
    fun aWarmPostLinkOpensOverTheTabTheReaderStoodInAndBackReturnsThere() {
        member()
        render()
        waitForTag("feed.card:p1")
        compose.runOnUiThread { navController.selectTab(TopLevelTab.EXPLORE, onReselect = {}) }
        waitUntilOn { current()?.destination?.hasRoute<Explore>() == true }

        deliver(link("/posts/p1"))
        waitUntilOn { onPost("p1") }
        assertThat(current()?.destination.tab()).isEqualTo(TopLevelTab.EXPLORE)
        assertThat(below()?.destination?.hasRoute<Explore>()).isTrue()
        // "nowhere — a link": `Back to feed`, wherever the reader stood (the post detail's origin table).
        waitForTag("postDetail.header.back")
        compose.onNodeWithTag("postDetail.header.back").assertContentDescriptionEquals("Back to feed")

        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitUntilOn { current()?.destination?.hasRoute<Explore>() == true }
    }

    /**
     * design/readme.md §4 "Landing on a comment is one statement for every deep
     * link": `?comment=` lands the thread on it; the web's in-app parameters
     * never fire an author's landing from a shared link.
     */
    @Test
    fun aWarmCommentLinkLandsTheThreadOnItAndNeverAnAuthorsLanding() {
        member()
        render()
        waitForTag("feed.card:p1")

        deliver(link("/posts/p1?comment=c1&published=1&edited=1&from=saved"))
        waitUntilOn { onPost("p1") }
        val route = current()!!.toRoute<PostDetail>()
        assertThat(route).isEqualTo(PostDetail("p1", commentId = "c1"))
        waitForTag("postDetail.threadSheet.commentCard:c1")
    }

    /** The filter claims `http` beside `https`; an `http://` link reads as the origin's own. */
    @Test
    fun anHttpLinkOfTheHostOpensLikeItsHttpsTwin() {
        member()
        render()
        waitForTag("feed.card:p1")

        val host = Uri.parse(BuildConfig.WEB_ORIGIN).host
        deliver(link("/posts/p1", origin = "http://$host"))
        waitUntilOn { onPost("p1") }
    }

    /** Profile.md:27, :29 — the reader's own profile link opens the Profile tab at its root. */
    @Test
    fun theReadersOwnProfileLinkOpensTheProfileTabAtItsRoot() {
        member()
        render()
        waitForTag("feed.card:p1")

        deliver(link("/u/jakob"))
        waitUntilOn { current()?.let { TopLevelTab.PROFILE.isRoot(it) } == true }
    }

    /** A shared profile opens as a drill-in over the state the app was in. */
    @Test
    fun anotherReadersProfileLinkOpensOverTheFeed() {
        member()
        render()
        waitForTag("feed.card:p1")

        deliver(link("/u/mira"))
        waitUntilOn { current()?.destination?.hasRoute<Profile>() == true }
        assertThat(current()!!.toRoute<Profile>().handle).isEqualTo("mira")
        assertThat(below()?.destination?.hasRoute<Feed>()).isTrue()
    }

    /** The web's opinions address opens the page over the profile it counts, on the side `?tab=by` names. */
    @Test
    fun anOpinionsLinkOpensThePageOverItsProfile() {
        member()
        render()
        waitForTag("feed.card:p1")

        deliver(link("/u/mira/opinions?tab=by"))
        waitUntilOn { current()?.destination?.hasRoute<ProfileStances>() == true }
        assertThat(current()!!.toRoute<ProfileStances>()).isEqualTo(ProfileStances("mira", given = true))
        assertThat(below()?.toRoute<Profile>()?.handle).isEqualTo("mira")
    }

    // -- Warm over a screen of no tab: on top of it, back to it as left (seam 702) --

    /** design/readme.md §4: "Following a link never costs the reader what they were doing" — sign-in stays beneath. */
    @Test
    fun aWarmPostLinkOverSignInOpensOnTopAndBackReturnsToSignIn() {
        render()
        waitForTag("login_email")

        deliver(link("/posts/p1"))
        waitUntilOn { onPost("p1") }
        assertThat(below()?.destination?.hasRoute<Login>()).isTrue()

        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitUntilOn { current()?.destination?.hasRoute<Login>() == true }
        waitForTag("login_email")
    }

    /** design/readme.md §4, seam 702: a half-filled Join form is still there, as left, after back. */
    @Test
    fun aWarmPostLinkOverAHalfFilledJoinFormKeepsTheForm() {
        onboarding.inviteCheck = Outcome.Success(InviteCheck(true, "mira", Instant.MAX))
        render()
        waitForTag("login_email")
        compose.runOnUiThread { navController.navigate(InviteEntry()) }
        waitForTag("inviteEntry.link.input")
        compose.onNodeWithTag("inviteEntry.link.input").performTextInput(INVITE_ID)
        compose.onNodeWithTag("inviteEntry.commit.action").performScrollTo().performClick()
        waitForTag("join.handle.input")
        compose.onNodeWithTag("join.handle.input").performTextInput("noor")

        deliver(link("/posts/p1"))
        waitUntilOn { onPost("p1") }
        assertThat(below()?.destination?.hasRoute<Join>()).isTrue()

        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitUntilOn { current()?.destination?.hasRoute<Join>() == true }
        waitForTag("join.handle.input")
        compose.onNodeWithTag("join.handle.input").assertTextEquals("noor")
    }

    // -- Cold: back lands on the owning tab's root --

    /** design/readme.md §4: opened cold, a post's back lands on Feed's root. */
    @Test
    fun aColdPostLinkOpensOverFeedsRoot() {
        member()
        render(launch = link("/posts/p1"))
        waitUntilOn { onPost("p1") }
        assertThat(below()?.destination?.hasRoute<Feed>()).isTrue()
        assertThat(current()?.destination.tab()).isEqualTo(TopLevelTab.FEED)
    }

    /** design/readme.md §4: opened cold, a tag's back lands on Explore's root. */
    @Test
    fun aColdTagLinkOpensOverExploresRoot() {
        member()
        render(launch = link("/topics/tidepools"))
        waitUntilOn { current()?.destination?.hasRoute<Topic>() == true }
        assertThat(current()!!.toRoute<Topic>().name).isEqualTo("tidepools")
        assertThat(below()?.destination?.hasRoute<Explore>()).isTrue()
    }

    /** A post is a public read: a reader with no session meets it, Feed's guest root beneath. */
    @Test
    fun aColdPostLinkOpensForAGuestOverTheGuestFeed() {
        render(launch = link("/posts/p1"))
        waitUntilOn { onPost("p1") }
        assertThat(below()?.destination?.hasRoute<Feed>()).isTrue()
    }

    // -- The verification link (VerifiedApp.md, VerifyExpired.md) --

    /** VerifiedApp.md:3, :13-15 — signed out, the link verifies and the way on reads Sign in. */
    @Test
    fun theVerificationLinkVerifiesSignedOutAndItsWayOnIsSignIn() {
        render()
        waitForTag("login_email")
        assertThat(navController.handleDeepLink(link("/verify?token=t1"))).isTrue()
        waitForTag("verify.title")
        compose.onNodeWithTag("verify.title").assertTextEquals("Email verified")
        assertThat(onboarding.verifiedTokens).containsExactly("t1")
        compose.onNodeWithTag("verify.onward").assertTextEquals("Sign in").performClick()
        waitUntilOn { current()?.destination?.hasRoute<Login>() == true }
    }

    /** VerifiedApp.md:9-11, :17-19 — warm and signed in, Go to the feed lands where app-open lands. */
    @Test
    fun aWarmVerificationLinkSignedInGoesToTheFeed() {
        member()
        render()
        waitForTag("feed.card:p1")

        deliver(link("/verify?token=t2"))
        waitForTag("verify.title")
        assertThat(onboarding.verifiedTokens).containsExactly("t2")
        compose.onNodeWithTag("verify.onward").assertTextEquals("Go to the feed").performClick()
        waitUntilOn { current()?.destination?.hasRoute<Feed>() == true }
    }

    /** VerifiedApp.md:3, :17 — opened cold with a session, the landing stands where the feed would have opened. */
    @Test
    fun aColdVerificationLinkSignedInStandsAndGoesToTheFeed() {
        member()
        render(launch = link("/verify?token=t3"))
        waitForTag("verify.title")
        assertThat(onboarding.verifiedTokens).containsExactly("t3")
        compose.onNodeWithTag("verify.onward").assertTextEquals("Go to the feed").performClick()
        waitUntilOn { current()?.destination?.hasRoute<Feed>() == true }
    }

    /**
     * VerifiedApp.md:23 — back leaves to the mail; a session's next open of the
     * app stands on the feed, never on the sign-in the graph starts from.
     */
    @Test
    fun backFromAColdVerificationLinkLeavesTheFeedBeneathASession() {
        member()
        render(launch = link("/verify?token=t4"))
        waitForTag("verify.title")
        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitUntilOn { current()?.destination?.hasRoute<Feed>() == true }
        assertThat(below()).isNull()
    }

    /** The reader's own profile opened over a landing with no tab beneath: back returns to the landing. */
    @Test
    fun theOwnProfileLinkOverALandingReturnsToIt() {
        member()
        render(launch = link("/verify?token=t5"))
        waitForTag("verify.title")
        deliver(link("/u/jakob"))
        waitUntilOn { current()?.let { TopLevelTab.PROFILE.isRoot(it) } == true }
        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitUntilOn { current()?.destination?.hasRoute<VerifyEmail>() == true }
    }

    /** ResetNew.md:3 — the reset link opened cold with a session opens its form, never the feed in its place. */
    @Test
    fun aColdResetLinkSignedInOpensTheNewPasswordStep() {
        member()
        render(launch = link("/reset?token=r1"))
        waitForTag("reset.password.input")
        assertThat(current()?.destination?.hasRoute<ResetNew>()).isTrue()
    }

    /** VerifyExpired.md:3 — a spent link opens VerifyExpired in the landing's place. */
    @Test
    fun aSpentVerificationLinkOpensVerifyExpired() {
        onboarding.verifyOutcome = Outcome.Refused(listOf(UserError(ErrorCode.VERIFICATION_TOKEN_INVALID, "spent")))
        render()
        waitForTag("login_email")
        navController.handleDeepLink(link("/verify?token=spent"))
        waitForTag("verify.resend")
        compose.onNodeWithTag("verify.title").assertTextEquals("This link doesn't work anymore")
    }

    /** VerifyExpired.md:3 — a bare `/verify` carries no token: the dead link's page, nothing sent. */
    @Test
    fun aBareVerifyLinkIsTheDeadLinksPageAndSendsNothing() {
        render()
        waitForTag("login_email")
        assertThat(navController.handleDeepLink(link("/verify"))).isTrue()
        waitForTag("verify.resend")
        assertThat(onboarding.verifiedTokens).isEmpty()
    }
}
