// THE TAG PAGE'S LEFT-OUT LINE (TagPage.md:61-65; round 83, F2 and H7): the
// quiet `{n} removed things aren't shown.` under what stands, its "?" and the
// `Removed things` dialog, and the all-removed empty place.

package com.cogra.feature.topics

import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.cogra.domain.TaggedContentKind
import com.cogra.domain.TaggedContentView
import com.cogra.domain.TaggedNode
import com.cogra.domain.testing.testHashtag
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h2000dp")
class TopicLeftOutTest {

    @get:Rule
    val compose = createComposeRule()

    private val cardsHost: TopicCardsHost = { _, content ->
        content(
            TopicCards(
                post = { post, node -> Text(post.id, modifier = Modifier.testTag(node.keyed(post.id).tag)) },
                comment = { listed, node ->
                    Text(listed.comment.id, modifier = Modifier.testTag(node.keyed(listed.comment.id).tag))
                },
            ),
        )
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

    private fun render(state: TopicUiState) {
        compose.setContent {
            TopicScreen(
                name = "rust",
                state = state,
                onRefresh = {},
                onBack = {},
                stanceControl = null,
                backDescription = null,
                onShare = {},
                cardsHost = cardsHost,
            )
        }
    }

    private fun page(leftOut: Int, vararg ids: String) = TopicUiState(
        loading = false,
        hashtag = testHashtag("rust"),
        content = ids.map(::tagged),
        leftOut = leftOut,
    )

    // :61 — under the last listed thing, the plural, with the "?" at its end.
    @Test
    fun theLineStandsUnderTheLastListedThing() {
        render(page(2, "p1"))
        compose.onNodeWithTag("tagPage.leftOut.line").assertTextEquals("2 removed things aren't shown.")
        val card = compose.onNodeWithTag("tagPage.card:p1").getUnclippedBoundsInRoot()
        val line = compose.onNodeWithTag("tagPage.leftOut").getUnclippedBoundsInRoot()
        assertThat(line.top.value).isAtLeast(card.bottom.value)
        compose.onNodeWithTag("tagPage.leftOut.help").assertExists()
        compose.onNodeWithTag("tagPage.empty").assertDoesNotExist()
    }

    // :61 — one left out reads in the house's singular, the numeral kept.
    @Test
    fun oneLeftOutReadsInTheSingular() {
        render(page(1, "p1"))
        compose.onNodeWithTag("tagPage.leftOut.line").assertTextEquals("1 removed thing isn't shown.")
    }

    // :61 — nothing left out, no line.
    @Test
    fun nothingLeftOutDrawsNoLine() {
        render(page(0, "p1"))
        compose.onAllNodesWithTag("tagPage.leftOut").assertCountEquals(0)
    }

    // :65 — the "?" is named by its dialog and opens `Removed things`, Close its one answer.
    @Test
    fun theHelpOpensRemovedThingsAndCloses() {
        render(page(2, "p1"))
        compose.onNodeWithContentDescription("Removed things").performClick()
        compose.onNodeWithText("Removed things").assertExists()
        compose.onNodeWithText(
            "A removed post or comment still carries its tag. Its content is gone, but the thing is still " +
                "there, so the tag counts it.",
        ).assertExists()
        compose.onNodeWithText(
            "This list follows your feed's filter: while Removed is off there, removed things are left out here.",
        ).assertExists()
        compose.onNodeWithTag("topic_left_out_dialog_close").assertTextEquals("Close").performClick()
        compose.onAllNodesWithTag("topic_left_out_dialog").assertCountEquals(0)
    }

    // :63 — every tagged thing removed, Removed off: the all-removed sentence, the line and "?" under it.
    @Test
    fun everyThingRemovedSaysOnlyRemovedThingsCarryIt() {
        render(page(3))
        compose.onNodeWithTag("tagPage.empty").assertTextEquals("Only removed things carry this tag right now.")
        compose.onAllNodesWithText("Nothing carries this tag right now.").assertCountEquals(0)
        compose.onNodeWithTag("tagPage.leftOut.line").assertTextEquals("3 removed things aren't shown.")
        compose.onAllNodesWithTag("tagPage.leftOut").assertCountEquals(1)
        val empty = compose.onNodeWithTag("tagPage.empty").getUnclippedBoundsInRoot()
        val line = compose.onNodeWithTag("tagPage.leftOut").getUnclippedBoundsInRoot()
        assertThat(line.top.value).isAtLeast(empty.bottom.value)
    }

    // TagPageEmpty.md:3 — a name nothing carries keeps its own sentence and no line.
    @Test
    fun aNameNothingCarriesKeepsItsSentence() {
        render(page(0))
        compose.onNodeWithTag("tagPage.empty").assertTextEquals("Nothing carries this tag right now.")
        compose.onAllNodesWithTag("tagPage.leftOut").assertCountEquals(0)
    }
}
