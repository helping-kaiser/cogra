// THE ASK CARRIES THE LEGAL DOORS (GuestGate.md:33, :35): one line under its two
// answers, whichever screen it opened over, and Back from the page a door opened
// brings the ask back over that screen, in the real NavHost.

package com.cogra.app.navigation

import androidx.compose.runtime.saveable.SaverScope
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.domain.Page
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import org.json.JSONObject
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JoinPromptLegalDoorsTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var content: ScriptedContentRepository

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
        content.listing = listOf(testPost("p1"))
    }

    /** A guest, on [route]. */
    private fun guestOn(route: Any) {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        waitForTag("login_email")
        compose.runOnUiThread { navController.navigate(route) }
    }

    private fun shows(tag: String) =
        compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    private fun waitForTag(tag: String) = compose.waitUntil(timeoutMillis = 30_000) { shows(tag) }

    private fun barSlot(slot: String) = SemanticsMatcher("is the bar's $slot slot") { node ->
        node.config.getOrNull(SemanticsProperties.TestTag)
            ?.let { it == "bar_$slot" || it.endsWith(".bottomBar.${slot}Slot") } == true
    }

    /** Reaches for the profile, which needs an account. */
    private fun raiseTheAsk() {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodes(barSlot("profile")).fetchSemanticsNodes().isNotEmpty()
        }
        compose.waitForIdle()
        compose.onNode(barSlot("profile")).performClick()
        waitForTag(ASK)
    }

    private fun openFromTheAsk(page: String) {
        compose.onNodeWithTag("guestGate.legal.$page").performClick()
        waitForTag("$page.text")
        assertThat(shows(ASK)).isFalse()
    }

    private fun bounds(tag: String): Rect =
        compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot

    /** Every door from [route], and back by the page's own arrow. */
    private fun everyDoorBringsTheAskBackOver(route: Any) {
        guestOn(route)
        raiseTheAsk()
        val beneath = navController.currentBackStackEntry?.id
        for (page in PAGES) {
            openFromTheAsk(page)
            compose.onNodeWithTag("$page.header.back").assertContentDescriptionEquals("Back").performClick()
            waitForTag(ASK)
            assertThat(navController.currentBackStackEntry?.id).isEqualTo(beneath)
        }
        // Answered, it stays answered.
        compose.onNodeWithTag("join_prompt_dismiss").performClick()
        compose.waitForIdle()
        assertThat(shows(ASK)).isFalse()
        assertThat(navController.currentBackStackEntry?.id).isEqualTo(beneath)
    }

    // The board's own width: on the 320 of the default test screen the doors themselves wrap.
    @Test
    @Config(qualifiers = "w390dp-h844dp")
    fun theAskCarriesTheLineAsItsLastCentredUnderItsAnswers() {
        guestOn(Feed)
        raiseTheAsk()
        val registered = JSONObject(File("../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject("GuestGate").getJSONObject("nodes")
            .keys().asSequence().filter { ".legal" in it }.toList()
        assertThat(registered).hasSize(PAGES.size + 1)
        registered.forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertIsDisplayed() }

        val ask = bounds(ASK)
        val doors = PAGES.map { bounds("guestGate.legal.$it") }
        val answers = listOf(bounds("join_prompt_dismiss"), bounds("join_prompt_signin"))
        // Keep browsing stands first (:17), and the dialog is too narrow for both on one line.
        assertThat(answers[0].bottom).isAtMost(answers[1].top)
        assertThat(doors.minOf { it.top }).isAtLeast(answers.maxOf { it.bottom })
        assertThat(doors.map { it.top }.distinct()).hasSize(1)
        assertThat((doors.first().left + doors.last().right) / 2).isWithin(2f).of(ask.center.x)
        with(compose.density) {
            assertThat((ask.bottom - doors.first().bottom).toDp().value).isWithin(1f).of(24f)
        }
    }

    @Test
    fun theArrowBringsTheAskBackOverTheFeed() = everyDoorBringsTheAskBackOver(Feed)

    @Test
    fun theArrowBringsTheAskBackOverExplore() = everyDoorBringsTheAskBackOver(Explore)

    // The comment sheet's foot raises the ask over the sheet, and the sheet is what it comes back over.
    @Test
    fun theArrowBringsTheAskBackOverAnOpenCommentSheet() {
        content.details["p1"] = PostDetailView(
            post = testPost("p1"),
            comments = Page(listOf(testComment("c1")), endCursor = null, hasNextPage = false),
        )
        guestOn(PostDetail("p1"))
        waitForTag("postDetail.card.actionRow.comments")
        compose.onNodeWithTag("postDetail.card.actionRow.comments").performClick()
        waitForTag(SHEET_FOOT)
        compose.onNodeWithTag(SHEET_FOOT).performClick()
        waitForTag(ASK)
        openFromTheAsk("privacy")
        compose.onNodeWithTag("privacy.header.back").performClick()
        waitForTag(ASK)
        assertThat(shows(SHEET_FOOT)).isTrue()
        // The ask is the topmost window: its answer is what a press reaches.
        compose.onNodeWithTag("join_prompt_dismiss").assertIsDisplayed().performClick()
        compose.waitForIdle()
        assertThat(shows(ASK)).isFalse()
        assertThat(shows(SHEET_FOOT)).isTrue()
    }

    @Test
    fun systemBackBringsTheAskBackToo() {
        guestOn(Feed)
        raiseTheAsk()
        openFromTheAsk("terms")
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitForTag(ASK)
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    // Terms.md:69: a page's own doors open the others over it, and only the way back to the screen raises the ask.
    @Test
    fun theAskComesBackOnceThePagesOpenedOverOneAnotherAreLeft() {
        guestOn(Feed)
        raiseTheAsk()
        openFromTheAsk("terms")
        compose.onNodeWithTag("terms.legal.imprint").performScrollTo().performClick()
        waitForTag("imprint.text")
        compose.onNodeWithTag("imprint.header.back").performClick()
        waitForTag("terms.text")
        compose.waitForIdle()
        assertThat(shows(ASK)).isFalse()
        compose.onNodeWithTag("terms.header.back").performClick()
        waitForTag(ASK)
    }

    @Test
    fun theScreenTheAskComesBackOverIsSavedAndTheAskItselfIsNot() {
        val left = ShellState().apply {
            joinPrompt = true
            askOver = "entry-1"
        }
        val saved = with(ShellState.Saver) { SaverScope { true }.save(left) }
        val back = checkNotNull(ShellState.Saver.restore(checkNotNull(saved)))
        assertThat(back.askOver).isEqualTo("entry-1")
        assertThat(back.joinPrompt).isFalse()
        back.forgetAsks()
        assertThat(back.askOver).isNull()
    }

    private companion object {
        const val ASK = "join_prompt"
        const val SHEET_FOOT = "postDetail.threadSheet.foot.addComment"
        val PAGES = listOf("imprint", "privacy", "terms")
    }
}
