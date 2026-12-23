// A frozen account through the real NavHost (AccountFrozen.md,
// AccountFrozenHold.md): the frozen screen stands in place of the whole shell
// wherever the reader was, turns live both ways, opens no link and no door, and
// each kind signs out as its law says.

package com.cogra.app.navigation

import android.content.Intent
import android.hardware.biometrics.BiometricManager
import android.net.Uri
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraph
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.BuildConfig
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.FakeComposeDraftStore
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.Page
import com.cogra.domain.UserProfile
import com.cogra.domain.compose.ComposeDraft
import com.cogra.domain.compose.DraftBodyKind
import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryAccountFreezeStore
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
import org.robolectric.shadow.api.Shadow
import org.robolectric.shadows.ShadowBiometricManager
import javax.inject.Inject
import kotlin.reflect.KClass
import com.cogra.domain.PostDetail as PostDetailView

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class FrozenNavGraphTest {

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

    @Inject lateinit var drafts: FakeComposeDraftStore

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
        content.listing = listOf(testPost("p1"))
        content.details["p1"] = PostDetailView(
            post = testPost("p1"),
            comments = Page(emptyList(), null, hasNextPage = false),
        )
        // A device with nothing to unlock: the key step's one unlock that needs no system prompt.
        Shadow.extract<ShadowBiometricManager>(compose.activity.getSystemService(BiometricManager::class.java))
            .setCanAuthenticate(false)
    }

    private fun signIn() {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
    }

    private fun freeze(kind: AccountFreeze?) {
        runBlocking { freezes.record("u1", kind) }
        compose.waitForIdle()
    }

    private fun render() {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        compose.waitForIdle()
    }

    private fun go(move: () -> Unit) {
        compose.runOnUiThread(move)
        compose.waitForIdle()
    }

    private fun waitForRoute(route: KClass<*>) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.waitForIdle()
            navController.currentBackStackEntry?.destination?.hasRoute(route) == true
        }
        compose.waitForIdle()
    }

    private fun count(tag: String) =
        compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().size

    /** The shell's bottom bar, under whichever screen's name it wears. */
    private fun bars() = compose.onAllNodes(
        SemanticsMatcher("is the bottom bar") { node ->
            node.config.getOrNull(SemanticsProperties.TestTag)
                ?.let { it == "bottom_bar" || it.endsWith(".bottomBar") } == true
        },
        useUnmergedTree = true,
    ).fetchSemanticsNodes().size

    private fun waitForTag(tag: String) = compose.waitUntil(timeoutMillis = 30_000) { count(tag) > 0 }

    /** The frozen screen alone: nothing beneath it, no bar, one line, one act. */
    private fun frozenStandsAlone() {
        waitForRoute(Frozen::class)
        waitForTag("frozen.line")
        compose.waitUntil(timeoutMillis = 30_000) { bars() == 0 && count("feed.card:p1") == 0 }
        assertThat(
            navController.currentBackStack.value.filter { it.destination !is NavGraph },
        ).hasSize(1)
        assertThat(count("frozen.leave")).isEqualTo(1)
        assertThat(runBlocking { tokens.current() }).isNotNull()
    }

    private fun signOut() = compose.onNodeWithTag("frozen.leave").performScrollTo().performClick()

    @Test
    fun `an account known frozen opens the app on the frozen screen`() {
        signIn()
        freeze(AccountFreeze.ORDINARY)
        render()
        frozenStandsAlone()
        waitForTag("frozen.export.show.action")
    }

    // AccountFrozen.md:47: the failed read has its line under the lead, and Sign out stands.
    @Test
    fun `a kept key that is not given has its line on the frozen screen`() {
        signIn()
        freeze(AccountFreeze.ORDINARY)
        render()
        waitForTag("frozen.export.show.action")
        identity.seed = null
        compose.onNodeWithTag("frozen.export.show.action").performScrollTo().performClick()
        waitForTag("key_gate_continue")
        compose.onNodeWithTag("key_gate_continue").performClick()
        waitForTag("frozen.export.fault")
        assertThat(count("frozen.export.lead")).isEqualTo(1)
        assertThat(count("frozen.export.show.action")).isEqualTo(0)
        assertThat(count("frozen.leave")).isEqualTo(1)
    }

    @Test
    fun `a freeze takes the feed's place and its end opens the app again`() {
        signIn()
        render()
        waitForTag("feed.card:p1")
        freeze(AccountFreeze.ORDINARY)
        frozenStandsAlone()

        freeze(null)
        waitForRoute(Feed::class)
        waitForTag("feed.card:p1")
        assertThat(count("frozen.line")).isEqualTo(0)
    }

    @Test
    fun `a freeze takes the place of a post open in another tab, and the tab comes back at its root`() {
        signIn()
        render()
        waitForTag("feed.card:p1")
        go { navController.selectTab(TopLevelTab.EXPLORE, onReselect = {}) }
        go { navController.navigate(PostDetail("p1")) }
        waitForRoute(PostDetail::class)
        freeze(AccountFreeze.HOLD)
        frozenStandsAlone()

        freeze(null)
        waitForRoute(Feed::class)
        go { navController.selectTab(TopLevelTab.EXPLORE, onReselect = {}) }
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<PostDetail>()).isFalse()
    }

    @Test
    fun `a freeze takes the place of settings`() {
        signIn()
        render()
        waitForRoute(Feed::class)
        go { navController.navigate(Settings) }
        waitForTag("settings.header")
        freeze(AccountFreeze.ORDINARY)
        frozenStandsAlone()
        assertThat(count("settings.header")).isEqualTo(0)
    }

    /** The composer is left as any surface is; its draft is the store's and is neither cleared nor lost. */
    @Test
    fun `a freeze over the composer leaves the draft`() {
        signIn()
        val draft = ComposeDraft(DraftBodyKind.entries.first(), title = "half a title")
        drafts.held = draft
        render()
        waitForRoute(Feed::class)
        go { navController.navigate(ComposePost()) }
        waitForRoute(ComposePost::class)
        freeze(AccountFreeze.HOLD)
        frozenStandsAlone()
        assertThat(drafts.held?.title).isEqualTo("half a title")
        signOut()
        waitForRoute(Login::class)
        assertThat(drafts.held?.title).isEqualTo("half a title")
    }

    @Test
    fun `the kinds turn into each other in place`() {
        signIn()
        freeze(AccountFreeze.ORDINARY)
        render()
        frozenStandsAlone()
        waitForTag("frozen.export")
        val entry = navController.currentBackStackEntry?.id

        freeze(AccountFreeze.HOLD)
        compose.waitUntil(timeoutMillis = 30_000) { count("frozen.export") == 0 }
        frozenStandsAlone()
        freeze(AccountFreeze.ORDINARY)
        waitForTag("frozen.export")
        assertThat(navController.currentBackStackEntry?.id).isEqualTo(entry)
    }

    /** A hold that lands over the open sign-out dialog closes it, and it does not come back. */
    @Test
    fun `a hold closes the ordinary sign-out's dialog for good`() {
        signIn()
        identity.forgetOnSignOut = true
        freeze(AccountFreeze.ORDINARY)
        render()
        frozenStandsAlone()
        signOut()
        waitForTag("settings.dialog.erase")
        freeze(AccountFreeze.HOLD)
        compose.waitUntil(timeoutMillis = 30_000) { count("settings.dialog.erase") == 0 }
        freeze(AccountFreeze.ORDINARY)
        waitForTag("frozen.export")
        assertThat(count("settings.dialog.erase")).isEqualTo(0)
        assertThat(identity.custodyPurges).isEqualTo(0)
    }

    @Test
    fun `the ordinary sign-out asks as settings does, and Cancel stays`() {
        signIn()
        identity.forgetOnSignOut = true
        freeze(AccountFreeze.ORDINARY)
        render()
        frozenStandsAlone()
        signOut()
        waitForTag("settings.dialog.erase")
        compose.onNodeWithTag("settings.dialog.recovery").performScrollTo().performClick()
        compose.waitUntil(timeoutMillis = 30_000) { count("settings.dialog.recovery") == 0 }
        // No other screen stands for a frozen account.
        frozenStandsAlone()

        signOut()
        waitForTag("settings.dialog.erase")
        compose.onNodeWithTag("settings.dialog.erase").performScrollTo().performClick()
        waitForRoute(Login::class)
        assertThat(identity.custodyPurges).isEqualTo(1)
    }

    @Test
    fun `the hold's sign-out asks nothing and clears nothing`() {
        signIn()
        identity.forgetOnSignOut = true
        freeze(AccountFreeze.HOLD)
        render()
        frozenStandsAlone()
        signOut()
        waitForRoute(Login::class)
        assertThat(count("settings.dialog")).isEqualTo(0)
        assertThat(runBlocking { tokens.current() }).isNull()
        assertThat(identity.seed).isNotNull()
        assertThat(identity.custodyPurges).isEqualTo(0)
    }

    @Test
    fun `a link opens nothing while frozen and nothing after`() {
        signIn()
        freeze(AccountFreeze.ORDINARY)
        render()
        frozenStandsAlone()
        for (path in listOf("/posts/p1", "/join/0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901")) {
            val link = Intent(Intent.ACTION_VIEW, Uri.parse("${BuildConfig.WEB_ORIGIN}$path"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            go { compose.activity.dispatchNewIntent(link) }
            frozenStandsAlone()
        }
        freeze(null)
        waitForRoute(Feed::class)
    }

    @Test
    fun `Back leaves the app and never reaches the shell`() {
        signIn()
        render()
        waitForTag("feed.card:p1")
        freeze(AccountFreeze.HOLD)
        frozenStandsAlone()
        go { compose.activity.onBackPressedDispatcher.onBackPressed() }
        assertThat(compose.activity.isFinishing).isTrue()
    }

    /** What the shell's snackbar is asked to say while frozen is said neither then nor after. */
    @Test
    fun `the shell's snackbar goes unsaid while frozen`() {
        val frozen = mutableStateOf(true)
        val host = SnackbarHostState()
        compose.setContent {
            SilenceWhileFrozen(frozen.value, host)
            LaunchedEffect(Unit) { host.showSnackbar("said to nobody") }
            if (!frozen.value) SnackbarHost(host)
        }
        compose.waitForIdle()
        assertThat(host.currentSnackbarData).isNull()
        frozen.value = false
        compose.waitForIdle()
        compose.onNode(hasText("said to nobody")).assertDoesNotExist()
    }
}
