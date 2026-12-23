// HOW THE SIGN-IN SCREEN IS LEFT (SignIn.md:9, :13, :91-97), on the real
// NavHost: over the join layer over a signed-in state, signed out in the app,
// and as the signed-out first screen.

package com.cogra.app.navigation

import android.content.Intent
import android.net.Uri
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraph
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.BuildConfig
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedOnboardingRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.app.di.ScriptedSettingsRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.InviteCheck
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.UserProfile
import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.settings.EmailChangeLinkCheck
import com.cogra.domain.settings.EmailChangeLinkState
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryAccountFreezeStore
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Instant
import javax.inject.Inject
import kotlin.reflect.KClass
import com.cogra.domain.PostDetail as PostDetailView

private const val INVITE = "/join/0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901"
private const val ARROW = "signIn.header.back"

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class SignInDoorsTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var freezes: InMemoryAccountFreezeStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var onboarding: ScriptedOnboardingRepository

    @Inject lateinit var settings: ScriptedSettingsRepository

    @Inject internal lateinit var signInParts: SignInParts

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
        content.listing = listOf(testPost("p1"))
        content.details["p1"] = PostDetailView(
            post = testPost("p1"),
            comments = Page(emptyList(), null, hasNextPage = false),
        )
        onboarding.inviteCheck = Outcome.Success(InviteCheck(true, "mira", Instant.MAX))
    }

    // -- Over the join layer over the signed-in state --

    /** SignIn.md:13 — the app opens where app-open lands for the account signed in, as `Create account` opens it. */
    @Test
    fun aSignInOverTheJoinLayerOpensTheAppForTheAccountSignedIn() {
        signInOverTheJoinLayer()
        serves("u2")
        compose.pressSignIn()
        theAppStandsAtItsStart()
        assertThat(tokens.tokens.value?.accountId).isEqualTo("u2")
        // The tab the last account left two screens deep starts afresh too.
        go { navController.selectTab(TopLevelTab.EXPLORE, onReselect = {}) }
        waitForRoute(Explore::class)
    }

    /** SignIn.md:9 — the layer comes back over the app as it stood, and never the feed. */
    @Test
    fun theArrowBringsTheJoinLayerBack() {
        val layer = signInOverTheJoinLayer()
        compose.onNodeWithTag(ARROW).performClick()
        waitForStack(layer)
    }

    /** SignIn.md:93 — system Back brings it back as the arrow does. */
    @Test
    fun systemBackBringsTheJoinLayerBack() {
        val layer = signInOverTheJoinLayer()
        systemBack()
        waitForStack(layer)
    }

    /** AccountFrozen.md — an account this device knows frozen lands on its one screen, and no feed opens over it. */
    @Test
    fun aFrozenAccountSignedInOverTheJoinLayerLandsOnItsFrozenScreen() {
        signInOverTheJoinLayer()
        serves("u2")
        runBlocking { freezes.record("u2", AccountFreeze.ORDINARY) }
        compose.pressSignIn()
        waitForTag("frozen.line")
        waitForRoute(Frozen::class)
        assertThat(screens()).hasSize(1)
    }

    /** SignIn.md:43 — sign-in stands alone after a taken reset, the old session's token still on the device. */
    @Test
    fun aSignInAfterATakenResetOpensTheApp() {
        memberDeepInExplore()
        deliver("/reset?token=t")
        waitForTag("reset.password.input")
        compose.onNodeWithTag("reset.password.input").performTextInput("a strong password")
        compose.onNodeWithTag("reset.confirm.input").performTextInput("a strong password")
        compose.onNodeWithTag("reset.commit.action").performScrollTo().performClick()
        waitForRoute(Login::class)
        compose.pressSignIn()
        theAppStandsAtItsStart()
    }

    // -- Signed out, in the app --

    /** SignIn.md:95 — the arrow is a link to the bare view, never history. */
    @Test
    fun signedOutTheArrowOpensTheBareFeed() {
        guestsSignInOverAPost()
        compose.onNodeWithTag(ARROW).performClick()
        theAppStandsAtItsStart()
        waitForTag("feed.borrowedViewBand.action")
    }

    /** SignIn.md:91 — system Back opens what the arrow links to. */
    @Test
    fun signedOutSystemBackOpensTheBareFeed() {
        guestsSignInOverAPost()
        systemBack()
        theAppStandsAtItsStart()
        waitForTag("feed.borrowedViewBand.action")
    }

    /** SignIn.md:91, :95 — a join form with no signed-in state behind it is no layer to come back to. */
    @Test
    fun signedOutTheFormIsNotWhatBackOpens() {
        guestsSignInOverTheForm()
        systemBack()
        theAppStandsAtItsStart()
    }

    @Test
    fun signedOutTheFormIsNotWhatTheArrowOpens() {
        guestsSignInOverTheForm()
        compose.onNodeWithTag(ARROW).performClick()
        theAppStandsAtItsStart()
    }

    /** SignIn.md:83 — system Back is a way out: it holds while the sign-in waits on its answer. */
    @Test
    fun systemBackHoldsWhileTheSignInWaits() {
        val answers = CompletableDeferred<Unit>()
        guestOnAPost("u1", answers)
        go { navController.navigate(Login) }
        waitForTag(ARROW)
        compose.pressSignIn()
        waitForText("Signing in…")
        systemBack()
        assertThat(signInStands()).isTrue()
        serves("u1")
        answers.complete(Unit)
        theAppStandsAtItsStart()
    }

    /** SignIn.md:67 — signed out the phase lands the sign-in, once: the held link's landing stays in front. */
    @Test
    fun aSignInHoldingALinkLandsOnThatLinkAndStaysThere() {
        settings.linkCheck = Outcome.Success(
            EmailChangeLinkCheck("sol@example.org", EmailChangeLinkState.PENDING),
        )
        render("u1")
        waitForTag("login_email")
        deliver("/email-change?token=held")
        waitForTag("changeEmail.onward")
        compose.onNodeWithTag("changeEmail.onward").performClick()
        waitForRoute(Login::class)
        serves("u1")
        compose.pressSignIn()
        waitForRoute(ChangeEmailLinked::class)
        waitForTag("changeEmail.onward")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<ChangeEmailLinked>()).isTrue()
    }

    // -- The signed-out first screen --

    /** SignIn.md:97 — no arrow, and nothing of the app's for system Back to open. */
    @Test
    fun theFirstScreenHasNoArrowAndLeavesSystemBackToThePlatform() {
        render("u1")
        waitForTag("login_email")
        theFirstScreenStands()
    }

    /** …the same screen once the reader looked at the feed from it and came back. */
    @Test
    fun theFirstScreenIsStillTheFirstAfterALookAtTheFeed() {
        render("u1")
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForRoute(Feed::class)
        systemBack()
        waitForRoute(Login::class)
        theFirstScreenStands()
    }

    /** …and after a sign-out, which opens sign-in alone. */
    @Test
    fun signInAfterASignOutIsTheFirstScreen() {
        memberDeepInExplore()
        runBlocking { tokens.clear() }
        waitForRoute(Login::class)
        waitForTag("login_email")
        theFirstScreenStands()
    }

    private fun theFirstScreenStands() {
        assertThat(count(ARROW)).isEqualTo(0)
        assertThat(compose.activity.onBackPressedDispatcher.hasEnabledCallbacks()).isFalse()
    }

    /** u1 deep in Explore, an invite's form on top, sign-in on that; the stack as the form stood on it. */
    private fun signInOverTheJoinLayer(): List<String> {
        memberDeepInExplore()
        deliver(INVITE)
        waitForRoute(Join::class)
        val layer = stack()
        opensSignInFromTheForm()
        return layer
    }

    private fun memberDeepInExplore() {
        runBlocking { tokens.save(AuthTokens("access", "refresh", "u1")) }
        identity.seed = ActorKey.generate().seed()
        serves("u1")
        render("u2")
        waitForTag("feed.card:p1")
        go { navController.selectTab(TopLevelTab.EXPLORE, onReselect = {}) }
        go { navController.navigate(PostDetail("p1")) }
        waitForRoute(PostDetail::class)
    }

    private fun guestOnAPost(signsIn: String = "u1", answers: CompletableDeferred<Unit> = CompletableDeferred(Unit)) {
        render(signsIn, answers)
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card:p1")
        go { navController.navigate(PostDetail("p1")) }
        waitForRoute(PostDetail::class)
    }

    private fun guestsSignInOverAPost() {
        guestOnAPost()
        go { navController.navigate(Login) }
        waitForTag(ARROW)
    }

    private fun guestsSignInOverTheForm() {
        guestOnAPost()
        deliver(INVITE)
        waitForRoute(Join::class)
        opensSignInFromTheForm()
    }

    private fun opensSignInFromTheForm() {
        waitForTag("join.signInDoor")
        compose.onNodeWithTag("join.signInDoor").performScrollTo().performClick()
        waitForRoute(Login::class)
        waitForTag(ARROW)
    }

    /** What the server answers about the session's own account from here on. */
    private fun serves(id: String) {
        profiles.profile = testProfile(id = id, handle = id)
        account.profile = UserProfile(id, id, null, AccountState.MEMBER, true, invitedBy = null)
    }

    private fun render(signsIn: String, answers: CompletableDeferred<Unit> = CompletableDeferred(Unit)) {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
                scriptSignIn(signInParts, signsIn, answers)
            }
            CograNavGraph(navController = navController)
        }
        compose.waitForIdle()
    }

    private fun deliver(path: String) = go {
        val link = Intent(Intent.ACTION_VIEW, Uri.parse("${BuildConfig.WEB_ORIGIN}$path"))
        compose.activity.dispatchNewIntent(link.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun go(move: () -> Unit) {
        compose.runOnUiThread(move)
        compose.waitForIdle()
    }

    private fun systemBack() = go { compose.activity.onBackPressedDispatcher.onBackPressed() }

    /** Feed's root and nothing beneath it. */
    private fun theAppStandsAtItsStart() {
        waitForRoute(Feed::class)
        waitForTag("feed.card:p1")
        assertThat(screens()).hasSize(1)
    }

    private fun signInStands() = navController.currentBackStackEntry?.destination?.hasRoute<Login>() == true

    private fun screens() = navController.currentBackStack.value.filter { it.destination !is NavGraph }

    private fun stack(): List<String> = navController.currentBackStack.value.map { it.id }

    private fun count(tag: String) =
        compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().size

    private fun waitForTag(tag: String) = compose.waitUntil("$tag shows", WAIT) { count(tag) > 0 }

    private fun waitForText(text: String) = compose.waitUntil("$text shows", WAIT) {
        compose.onAllNodes(hasText(text), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun waitForStack(expected: List<String>) = compose.waitUntil("the stack is back", WAIT) {
        compose.waitForIdle()
        stack() == expected
    }

    private fun waitForRoute(route: KClass<*>) {
        compose.waitUntil("${route.simpleName} stands", WAIT) {
            compose.waitForIdle()
            navController.currentBackStackEntry?.destination?.hasRoute(route) == true
        }
        compose.waitForIdle()
    }

    private companion object {
        const val WAIT = 30_000L
    }
}
