// WHAT A READER UNVEILED ENDS WITH THEIR SESSION, on the real NavHost and the
// app's own ways of ending one (ShowSensitiveConfirm.md:13, "for the rest of
// the session"; :25, "NEVER the post unveils" for a guest).

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performSemanticsAction
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.FieldStatus
import com.cogra.domain.Page
import com.cogra.domain.PostDetail
import com.cogra.domain.UserProfile
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.identity.SignOut
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import javax.inject.Inject
import com.cogra.app.navigation.PostDetail as PostPage

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h1200dp")
class RevealsEndWithSessionTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var signOut: SignOut

    @Inject lateinit var endLocalSession: EndLocalSession

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
        val veiled = testPost(VEILED).let { it.copy(content = it.content.copy(status = FieldStatus.SENSITIVE)) }
        content.listing = listOf(testPost("p1"))
        (content.listing + veiled).forEach {
            content.details[it.id] = PostDetail(post = it, comments = Page(emptyList(), null, false))
        }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
    }

    /** The first account signs in and unveils a post through the window. */
    private fun unveiled() {
        runBlocking { tokens.save(AuthTokens("access", "refresh", "u1")) }
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        waitFor(FEED_CARD)
        openPost()
        tap(VEIL)
        tap("feed.dialog.show")
        compose.waitUntil(WAIT) { !shows(VEIL) }
    }

    private fun openPost() {
        compose.runOnIdle { navController.navigate(PostPage(VEILED)) }
        waitFor("detail_body")
    }

    private fun shows(tag: String): Boolean =
        compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(tag: String) = compose.waitUntil("$tag shows", WAIT) { shows(tag) }

    private fun tap(tag: String) {
        waitFor(tag)
        compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).onFirst()
            .performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
    }

    @Test
    fun aGuestMeetsTheVeilAfterASignOut() {
        unveiled()
        runBlocking { signOut.signOut() }
        waitFor(SIGNED_OUT)
        openPost()
        waitFor(VEIL)
    }

    @Test
    fun aGuestMeetsTheVeilAfterASessionEndedElsewhere() {
        unveiled()
        runBlocking { endLocalSession.end() }
        waitFor(SIGNED_OUT)
        openPost()
        waitFor(VEIL)
    }

    @Test
    fun theNextAccountMeetsTheVeil() {
        unveiled()
        runBlocking { tokens.save(AuthTokens("access", "refresh", "u2")) }
        compose.runOnIdle { navController.popBackStack(Feed, inclusive = false) }
        waitFor(FEED_CARD)
        openPost()
        waitFor(VEIL)
    }

    private companion object {
        const val WAIT = 30_000L
        const val VEILED = "text"
        const val VEIL = "detail_veil_reveal"
        const val FEED_CARD = "feed.card:p1"
        const val SIGNED_OUT = "login_browse"
    }
}
