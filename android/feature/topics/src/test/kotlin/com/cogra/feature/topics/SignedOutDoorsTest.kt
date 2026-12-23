package com.cogra.feature.topics

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.domain.TaggedContentKind
import com.cogra.domain.TaggedContentView
import com.cogra.domain.TaggedNode
import com.cogra.domain.testing.testHashtag
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The three legal doors on a guest's tag page
 * (TagPage.md:121-127, TagPageEmpty.md:15).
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

    private val cardsHost: TopicCardsHost = { _, content ->
        content(
            TopicCards(
                post = { _, _ -> Box(Modifier.fillMaxWidth().height(CARD)) },
                comment = { _, _ -> Box(Modifier.fillMaxWidth().height(CARD)) },
            ),
        )
    }

    private fun tag(state: TopicUiState): @Composable () -> Unit = {
        TopicScreen(name = "rust", state = state, onRefresh = {}, onBack = {}, cardsHost = cardsHost)
    }

    private fun tagged(id: String) = TaggedContentView(
        kind = TaggedContentKind.POST,
        id = id,
        title = "A post",
        snippet = "body",
        authorHandle = "alice",
        authorDisplayName = "Alice",
        relevance = 0.1,
        confidence = 1.0,
        pending = false,
        node = TaggedNode.Post(testPost(id)),
    )

    private val listed = TopicUiState(
        loading = false,
        hashtag = testHashtag("rust"),
        content = (1..30).map { tagged("p$it") },
    )
    private val empty = TopicUiState(loading = false, hashtag = testHashtag("rust"))
    private val pages = mapOf("TagPage" to tag(listed), "TagPageEmpty" to tag(empty))

    // TagPage.md:121-127: the page's own two faults end with the line.
    private val unread = mapOf(
        "failed" to tag(TopicUiState(loading = false, transportFailed = true)),
        "notFound" to tag(TopicUiState(loading = false, notFound = true)),
    )

    @Test
    fun everyBoardsDoorsStandAndOpen() = everyDoorStandsAndOpens(pages)

    @Test
    fun aTagThatDidNotComeEndsWithTheDoors() = theDoorsStandUnnamed(unread)

    @Test
    fun aSignedInReaderHasNoDoors() = noDoorStandsSignedIn(pages + unread)

    @Test
    fun onAListTheLineIsTheLastOfTheTopAndLeavesWithIt() {
        show(pages)
        val line = compose.onNodeWithTag("tagPage.legal", useUnmergedTree = true).getUnclippedBoundsInRoot()
        assertThat(line.bottom.value).isLessThan(HALF_THE_SCREEN)
        compose.onRoot().performTouchInput { swipeUp() }
        compose.waitForIdle()
        assertThat(compose.onAllNodesWithTag("tagPage.legal").fetchSemanticsNodes()).isEmpty()
    }

    // TagPageEmpty.md:15: a page that ends carries it at its foot.
    @Test
    fun onATagNothingCarriesTheLineStandsAtTheFoot() {
        show(mapOf("TagPageEmpty" to tag(empty)))
        val line = compose.onNodeWithTag("tagPage.legal", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val bottom = compose.onRoot().getUnclippedBoundsInRoot().bottom.value
        assertThat(line.bottom.value).isWithin(1f).of(bottom - FOOT_MARGIN)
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

    /** A board that registers no name for the line: its words, once. */
    private fun theDoorsStandUnnamed(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            opened.clear()
            listOf("Imprint", "Privacy Policy", "Terms").forEach {
                compose.onNodeWithText(it).assertIsDisplayed().performClick()
            }
            assertWithMessage(name).that(opened).containsExactlyElementsIn(LegalDoorPage.entries).inOrder()
        }
    }

    private companion object {
        val CARD = 200.dp
        const val HALF_THE_SCREEN = 850f
        const val FOOT_MARGIN = 32f
    }
}
