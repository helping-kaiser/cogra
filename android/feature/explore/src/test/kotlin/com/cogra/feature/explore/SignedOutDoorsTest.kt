package com.cogra.feature.explore

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeUp
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.domain.feed.FeedKind
import com.cogra.domain.search.SearchFilter
import com.cogra.domain.search.SearchHit
import com.cogra.domain.search.SearchNode
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.Instant

/**
 * The three legal doors on a guest's Explore: ending the page at rest and where no
 * result row stands (Explore.md:57, ExploreNone.md:9, ExploreUnscoped.md:15), the
 * last of the collapsing top over results (ExploreSearch.md:107, ExploreFilter.md:43).
 * A tall screen, so a page's end is on it.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h1700dp")
class SignedOutDoorsTest {

    @get:Rule
    val compose = createComposeRule()

    private val opened = mutableListOf<LegalDoorPage>()
    private var board by mutableStateOf("")
    private var signedOut by mutableStateOf(true)

    private fun registeredDoors(board: String): List<String> =
        JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject(board).getJSONObject("nodes")
            .keys().asSequence().filter { ".legal" in it }.toList()

    private fun show(screens: Map<String, @Composable () -> Unit>) {
        board = screens.keys.first()
        compose.setContent {
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut) { opened += it }) {
                key(board) { screens.getValue(board)() }
            }
        }
    }

    /** Each board's registered line stands on its screen, and each door opens its page. */
    private fun everyDoorStandsAndOpens(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            val paths = registeredDoors(name)
            assertWithMessage(name).that(paths).hasSize(LegalDoorPage.entries.size + 1)
            paths.forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertIsDisplayed() }
            opened.clear()
            val line = paths.minBy { it.length }
            listOf("imprint", "privacy", "terms").forEach { compose.onNodeWithTag("$line.$it").performClick() }
            assertWithMessage(name).that(opened).containsExactlyElementsIn(LegalDoorPage.entries).inOrder()
        }
    }

    private val doors = ExploreDoors({}, { _, _ -> }, {}, {}, {})
    private val guest = ExploreUiState(resolved = true, reader = null, recents = listOf("coast road"))

    private fun explore(state: ExploreUiState): @Composable () -> Unit = {
        ExploreScreen(state = state, doors = doors, actions = ExploreActions(), onChats = {})
    }

    private val nothing = guest.copy(
        query = "brackish",
        results = ExploreResults(emptyList(), null, false, false, "brackish", guest.filter),
    )

    private val postsAlone = SearchFilter(kinds = setOf(FeedKind.POST))
    private val commentsAlone = SearchFilter(kinds = setOf(FeedKind.COMMENT))

    private fun found(filter: SearchFilter, rows: Int = 60) = guest.copy(
        query = "salt",
        filter = filter,
        results = ExploreResults(List(rows, ::post), null, false, false, "salt", filter),
    )

    private fun post(n: Int) = SearchHit(SearchNode.Post("p$n", "Post $n", Instant.EPOCH, null), score = null)

    /** What each board that ends leaves free under the line. */
    private val under = mapOf("Explore" to 0f, "ExploreNone" to 8f, "ExploreUnscoped" to 8f)
    private val ending = mapOf(
        "Explore" to explore(guest),
        "ExploreNone" to explore(nothing),
        "ExploreUnscoped" to explore(found(commentsAlone, rows = 0)),
    )
    private val pages = ending + ("ExploreSearch" to explore(found(postsAlone)))

    @Test
    fun everyBoardsDoorsStandAndOpen() = everyDoorStandsAndOpens(pages)

    @Test
    fun aSignedInReaderHasNoDoors() = noDoorStandsSignedIn(pages)

    @Test
    fun theLineEndsEachPageAtTheScreensBottom() {
        show(ending)
        for (name in ending.keys) {
            board = name
            compose.waitForIdle()
            val line = compose.onNodeWithTag("explore.legal", useUnmergedTree = true).getUnclippedBoundsInRoot()
            assertWithMessage(name).that(line.bottom.value + under.getValue(name))
                .isWithin(1f).of(compose.onRoot().getUnclippedBoundsInRoot().bottom.value)
        }
    }

    /** The page as [now] has it, over whatever the test changes. */
    private var now by mutableStateOf(guest)

    private fun showNow() {
        val page: @Composable () -> Unit = { explore(now)() }
        show(mapOf("now" to page))
    }

    private fun line() = compose.onNodeWithTag("explore.legal", useUnmergedTree = true).getUnclippedBoundsInRoot()

    private fun lines() = compose.onAllNodesWithTag("explore.legal", useUnmergedTree = true).fetchSemanticsNodes()

    private fun assertTopLine(what: String) {
        assertWithMessage(what).that(lines()).hasSize(1)
        val trigger = compose.onNodeWithTag("explore.filterTrigger", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val list = compose.onNodeWithTag("explore_results").getUnclippedBoundsInRoot()
        assertWithMessage(what).that(line().top.value).isAtLeast(trigger.bottom.value)
        assertWithMessage(what).that(line().bottom.value).isAtMost(list.top.value + 1f)
    }

    // ExploreSearch.md:107.
    @Test
    fun overResultsTheLineIsTheLastOfTheTopAndLeavesAndReturnsWithIt() {
        now = found(postsAlone)
        showNow()
        assertTopLine("results")
        val list = compose.onNodeWithTag("explore_results")
        list.performTouchInput { swipeUp() }
        compose.waitForIdle()
        assertThat(lines()).isEmpty()
        compose.onNodeWithTag("explore.filterTrigger", useUnmergedTree = true).assertDoesNotExist()
        repeat(3) { list.performTouchInput { swipeDown() } }
        compose.waitForIdle()
        assertTopLine("back at the top")
    }

    // ExploreUnscoped.md:15: no result row stands, or the page is a list of results.
    @Test
    fun theSearchScopeLineUnderResultsLeavesTheDoorsInTheTop() {
        val both = SearchFilter(kinds = setOf(FeedKind.POST, FeedKind.COMMENT))
        now = found(both, rows = 2)
        showNow()
        compose.onNodeWithText("Found through people and tags", substring = true).assertIsDisplayed()
        assertTopLine("mixed")
    }

    // Before the first answer, and where it never came, nothing says the page ends.
    @Test
    fun aSearchWithNoAnswerYetCarriesTheLineInTheTop() {
        now = guest.copy(query = "salt", pending = true)
        showNow()
        assertTopLine("asked")
        now = now.copy(slow = true)
        compose.waitForIdle()
        assertTopLine("loading")
        now = now.copy(pending = false, slow = false, failed = true)
        compose.waitForIdle()
        assertTopLine("failed")
    }

    // The last answer decides, so a keystroke moves no door.
    @Test
    fun typingOnMovesNoDoorBeforeTheNextAnswer() {
        for (answered in listOf(found(postsAlone), nothing)) {
            now = answered
            if (board.isEmpty()) showNow()
            compose.waitForIdle()
            val stood = line()
            now = answered.copy(query = answered.query + "s", pending = true)
            compose.waitForIdle()
            assertWithMessage(answered.query).that(lines()).hasSize(1)
            assertWithMessage(answered.query).that(line()).isEqualTo(stood)
        }
    }

    // ExploreFilter.md:43, :45: the sheet stands over the page in a window of its own,
    // so a press beneath the scrim is the scrim's: it closes the sheet and opens no page.
    @Test
    fun theDoorsStayBeneathTheFilterSheetsScrim() {
        now = found(postsAlone)
        showNow()
        compose.onNodeWithTag("explore.filterTrigger", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("explore.filterSheet").assertExists()
        registeredDoors("ExploreFilter").forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertExists() }

        val terms = compose.onNodeWithTag("explore.legal.terms", useUnmergedTree = true)
        val door = terms.fetchSemanticsNode().boundsInRoot.center
        compose.onNodeWithContentDescription("Close sheet").performTouchInput { click(door) }
        compose.waitForIdle()
        assertThat(opened).isEmpty()
        compose.onNodeWithTag("explore.filterSheet").assertDoesNotExist()

        terms.performClick()
        assertThat(opened).containsExactly(LegalDoorPage.TERMS)
    }

    private fun noDoorStandsSignedIn(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        signedOut = false
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            assertWithMessage(name).that(compose.onAllNodesWithText("Imprint").fetchSemanticsNodes()).isEmpty()
        }
    }
}
