package com.cogra.feature.explore

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.google.common.truth.Truth.assertWithMessage
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The three legal doors on a guest's Explore, at rest and with nothing found
 * (Explore.md:57, ExploreNone.md:9).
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

    /** What each board leaves free under the line. */
    private val under = mapOf("Explore" to 0f, "ExploreNone" to 8f)
    private val pages = mapOf("Explore" to explore(guest), "ExploreNone" to explore(nothing))

    @Test
    fun everyBoardsDoorsStandAndOpen() = everyDoorStandsAndOpens(pages)

    @Test
    fun aSignedInReaderHasNoDoors() = noDoorStandsSignedIn(pages)

    @Test
    fun theLineEndsBothPagesAtTheScreensBottom() {
        show(pages)
        for (name in pages.keys) {
            board = name
            compose.waitForIdle()
            val line = compose.onNodeWithTag("explore.legal", useUnmergedTree = true).getUnclippedBoundsInRoot()
            assertWithMessage(name).that(line.bottom.value + under.getValue(name))
                .isWithin(1f).of(compose.onRoot().getUnclippedBoundsInRoot().bottom.value)
        }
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
