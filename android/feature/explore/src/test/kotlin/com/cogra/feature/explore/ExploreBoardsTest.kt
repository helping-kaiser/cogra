// Every path the registry names for the three searching boards a guest meets
// with the legal doors: ExploreSearch, ExploreFilter and ExploreUnscoped, each
// drawn in its own states.

package com.cogra.feature.explore

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.domain.feed.FeedKind
import com.cogra.domain.search.SearchFilter
import com.cogra.domain.search.SearchHit
import com.cogra.domain.search.SearchNode
import com.google.common.truth.Truth.assertThat
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h1700dp")
class ExploreBoardsTest {

    @get:Rule
    val compose = createComposeRule()

    private val now = Instant.parse("2026-10-28T12:00:00Z")
    private val guest = ExploreUiState(resolved = true, reader = null, query = "salt")
    private val member = ExploreUiState(resolved = true, reader = "me", query = "salt")

    private fun answer(vararg hits: SearchHit, query: String = "salt", filter: SearchFilter = SearchFilter()) =
        ExploreResults(hits.toList(), null, false, false, query, filter)

    /**
     * Both sections, each with a row the reader reaches over one beyond their
     * reach; a tag says by whom under a person's cue (ExploreSearch.md:67).
     */
    private val ranked = answer(
        SearchHit(SearchNode.Tag("t1", "saltmaps"), 8.4),
        SearchHit(SearchNode.Tag("t2", "saltpans"), null),
        SearchHit(SearchNode.Post("p1", "Salt maps", now.minusSeconds(7_200), null), 9.1),
        SearchHit(SearchNode.Post("p2", "First try", now.minusSeconds(7_200), null), null),
        query = "@sol salt",
    )
    private val comments = SearchFilter(kinds = setOf(FeedKind.COMMENT))

    /** Each path [board] registers stands in one of [states]; the bar is the shell's, tested there. */
    private fun everyPathStands(board: String, vararg states: ExploreUiState, afterwards: () -> Unit = {}) {
        var state by mutableStateOf(states.first())
        compose.setContent {
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(state.guest) {}) {
                key(state) {
                    ExploreScreen(
                        state = state,
                        doors = ExploreDoors({}, { _, _ -> }, {}, {}, {}),
                        actions = ExploreActions(),
                        now = now,
                    )
                }
            }
        }
        val worn = states.flatMap {
            state = it
            compose.waitForIdle()
            afterwards()
            compose.waitForIdle()
            compose.onAllNodes(SemanticsMatcher("any") { true }, useUnmergedTree = true)
                .fetchSemanticsNodes()
                .mapNotNull { node -> node.config.getOrNull(SemanticsProperties.TestTag)?.substringBefore(':') }
        }.toSet()
        val registered = JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject(board).getJSONObject("nodes").keys().asSequence()
            .filterNot { it.startsWith("explore.bottomBar") }.toSet()
        assertThat(registered).isNotEmpty()
        assertThat(registered - worn).isEmpty()
    }

    @Test
    fun theResults() = everyPathStands("ExploreSearch", member.copy(results = ranked), guest.copy(results = ranked))

    @Test
    fun theFilterSheetOverTheResults() = everyPathStands(
        "ExploreFilter",
        member.copy(results = ranked),
        guest.copy(results = ranked),
    ) {
        compose.onNodeWithTag("explore.filterTrigger", useUnmergedTree = true).performClick()
    }

    @Test
    fun theSearchScopeLine() = everyPathStands(
        "ExploreUnscoped",
        guest.copy(filter = comments, results = answer(filter = comments)),
    )
}
