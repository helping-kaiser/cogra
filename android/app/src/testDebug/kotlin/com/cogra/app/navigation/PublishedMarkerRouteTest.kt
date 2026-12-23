// THE ALREADY-PUBLISHED MARKER, walked on the real NavHost from its press
// (ComposeDetailsReused.md:11, :19; PostDetail.md:81): the post it names opens
// over the composer, its arrow reads `Back to your draft`, and Back finds the
// details stage with the draft as it was left. The door alone is
// PostDoorOriginsTest's, the label alone DetailBackLabelTest's.

package com.cogra.app.navigation

import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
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
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.FakeComposeDraftStore
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedMediaRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.UserProfile
import com.cogra.domain.compose.ComposeDraft
import com.cogra.domain.compose.DraftAsset
import com.cogra.domain.compose.DraftBodyKind
import com.cogra.domain.media.PublishedPlacement
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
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
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

// Native graphics: the draft's picture is a real one, read and re-encoded by the app's own processor.
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class PublishedMarkerRouteTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var media: ScriptedMediaRepository

    @Inject lateinit var drafts: FakeComposeDraftStore

    private lateinit var navController: TestNavHostController

    @Before
    fun aKeptDraftWhosePictureIsAlreadyPublished() {
        hilt.inject()
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        content.details["p-old"] = PostDetailView(
            post = testPost("p-old"),
            comments = Page(emptyList(), null, hasNextPage = false),
        )
        media.placement = Outcome.Success(PublishedPlacement("p-old", Instant.now().minusSeconds(86_400L * 3)))
        drafts.held = ComposeDraft(DraftBodyKind.Media, assets = listOf(DraftAsset(picture())))
    }

    private fun picture(): String {
        val file = File(compose.activity.cacheDir, "published.png")
        file.outputStream().use {
            Bitmap.createBitmap(80, 100, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, it)
        }
        return Uri.fromFile(file).toString()
    }

    private fun waitUntil(condition: () -> Boolean) = compose.waitUntil(timeoutMillis = 30_000, condition)

    private fun waitForTag(tag: String) = waitUntil {
        compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun press(tag: String) {
        waitUntil { compose.onAllNodes(hasTestTag(tag) and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag(tag).performClick()
    }

    private inline fun <reified T : Any> onTop(): Boolean =
        navController.currentBackStackEntry?.destination?.hasRoute<T>() == true

    /** The draft taken up and walked to the details stage, a title typed there; the composer's entry. */
    private fun onTheDetailsStage(): String {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        waitUntil { onTop<Feed>() }
        compose.runOnUiThread { navController.navigate(ComposePost()) }
        press("wizard_draft_continue")
        press("wizard_pick_next")
        press("composeCrop.next")
        waitForTag(MARKER)
        compose.onNodeWithTag(TITLE_FIELD).performScrollTo().performTextInput(TITLE)
        compose.waitForIdle()
        return checkNotNull(navController.currentBackStackEntry).id
    }

    /** The marker pressed: the post it names stands over the composer, its arrow named for the draft. */
    private fun openTheNamedPost() {
        compose.onNodeWithTag(MARKER).performScrollTo().performClick()
        waitUntil { onTop<PostDetail>() }
        assertThat(navController.currentBackStackEntry?.toRoute<PostDetail>()?.postId).isEqualTo("p-old")
        waitForTag(ARROW)
        compose.onNodeWithTag(ARROW).assertContentDescriptionEquals("Back to your draft")
    }

    /** The same composer, on the details stage, with everything the author had there. */
    private fun theDraftStandsAsItWasLeft(composer: String) {
        waitUntil { onTop<ComposePost>() }
        assertThat(navController.currentBackStackEntry?.id).isEqualTo(composer)
        waitForTag(MARKER)
        compose.onNode(hasTestTag(TITLE_FIELD) and hasText(TITLE)).assertExists()
        assertThat(compose.onAllNodesWithTag("wizard_draft_offer").fetchSemanticsNodes()).isEmpty()
        assertThat(drafts.held?.title).isEqualTo(TITLE)
        assertThat(drafts.held?.assets).hasSize(1)
    }

    @Test
    fun theMarkerOpensItsPostAndTheArrowLeadsBackToTheDraft() {
        val composer = onTheDetailsStage()
        openTheNamedPost()
        compose.onNodeWithTag(ARROW).performClick()
        theDraftStandsAsItWasLeft(composer)
    }

    @Test
    fun theSystemsBackFromThePostLeadsToTheDraftToo() {
        val composer = onTheDetailsStage()
        openTheNamedPost()
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        theDraftStandsAsItWasLeft(composer)
    }

    private companion object {
        const val MARKER = "composeDetails.published"
        const val ARROW = "postDetail.header.back"
        const val TITLE_FIELD = "composeDetails.title.input"
        const val TITLE = "Low tide, second look"
    }
}
