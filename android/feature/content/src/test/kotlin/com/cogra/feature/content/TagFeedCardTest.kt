// The tag feed card (FeedTagShapes.md; History.md:59, :63): the `#` tile and
// name, the why-line only where the tag reaches the reader through someone,
// the glimpse's newest thing over its author and how many more, the empty
// tag's one line with no age, and the row's doors. web's twin is
// `tag-feed-card.test.tsx`.

package com.cogra.feature.content

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.core.designsystem.DataNode
import com.cogra.domain.history.TagCardTopic
import com.cogra.domain.testing.TestTagged
import com.cogra.domain.testing.testTagCardTopic
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
class TagFeedCardTest {

    @get:Rule
    val compose = createComposeRule()

    private val now = Instant.parse("2026-10-05T10:00:00Z")
    private val node = DataNode("history") / "tagCard"
    private val card = "history.tagCard:saltmaps"

    /** The feed's card, registered under FeedTagShapes, keyed as its node keys it. */
    private val feedCard = DataNode("feed") / "tagCard"
    private val feedCardKeyed = "feed.tagCard:saltmaps"
    private val calls = mutableListOf<String>()

    private fun thing(id: String, title: String, handle: String, hoursAgo: Long, comment: Boolean = false) =
        TestTagged(id, title, handle, now.minusSeconds(hoursAgo * 3_600), comment)

    private fun render(
        tagged: List<TestTagged> = emptyList(),
        through: List<String> = emptyList(),
        node: DataNode = this.node,
        topic: TagCardTopic = testTagCardTopic("saltmaps", tagged),
    ) {
        compose.setContent {
            TagFeedCard(
                topic = topic,
                node = node,
                actions = TagCardActions(
                    onOpen = { calls += "open:$it" },
                    onCompose = { calls += "compose:$it" },
                    onShare = { calls += "share:$it" },
                    stance = { _, _ -> },
                ),
                through = through,
                now = now,
            )
        }
    }

    private val three = listOf(
        thing("p1", "Low tide at six tomorrow", "tobias", 1),
        thing("p2", "Salt maps of the coast road", "sol", 72),
        thing("c1", "Low tide is kinder to the rubbings", "ada", 96, comment = true),
    )

    @Test
    fun theLeadReadsTheTagsNameBesideItsTileAndTheNewestThingsAge() {
        render(three)
        compose.onNodeIn(card, "history.tagCard.name", useUnmergedTree = true).assertTextEquals("#saltmaps")
        compose.onAllNodesWithTag("history.tagCard.mark", useUnmergedTree = true).assertCountEquals(1)
        compose.onNodeIn(card, "history.tagCard.timestamp", useUnmergedTree = true).assertTextEquals("1h")
    }

    @Test
    fun theGlimpseNamesTheNewestOverItsAuthorAndCountsTheRest() {
        render(three)
        compose.onNodeIn(card, "history.tagCard.glimpse.newest", useUnmergedTree = true)
            .assertTextEquals("Low tide at six tomorrow")
        compose.onNodeIn(card, "history.tagCard.glimpse.by", useUnmergedTree = true)
            .assertTextEquals("@tobias · and 2 more")
    }

    @Test
    fun oneThingReadsItsAuthorAlone() {
        render(three.take(1))
        compose.onNodeIn(card, "history.tagCard.glimpse.by", useUnmergedTree = true).assertTextEquals("@tobias")
    }

    @Test
    fun noWhyLineStandsWhenTheTagReachesTheReaderThroughNoOne() {
        render(three)
        compose.onAllNodesWithTag("history.tagCard.through", useUnmergedTree = true).assertCountEquals(0)
    }

    @Test
    fun theWhyLineNamesThePeopleItReachesThrough() {
        render(three, through = listOf("ada", "tobias"))
        compose.onNodeIn(card, "history.tagCard.through", useUnmergedTree = true)
            .assertTextEquals("Reaches you through @ada and @tobias")
    }

    @Test
    fun anEmptyTagKeepsItsCardReadsItsOneLineAndShowsNoAge() {
        render(emptyList())
        compose.onNodeIn(card, "history.tagCard.nothing", useUnmergedTree = true)
            .assertTextEquals("Nothing carries this tag right now.")
        compose.onAllNodesWithTag("history.tagCard.timestamp", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("history.tagCard.glimpse", useUnmergedTree = true).assertCountEquals(0)
    }

    private fun removed(thing: TestTagged) = thing.copy(removed = true)

    // FeedTagShapes.md:29 (jakob 2026-12-11, A4 (b)): every thing removed, on the
    // feed (`feed.tagCard.leftOut`); History's twin below.
    @Test
    fun aTagWhoseEveryThingWasRemovedReadsTheCountAndNoAge() {
        render(three.take(2).map(::removed), node = feedCard)
        compose.onNodeIn(feedCardKeyed, "feed.tagCard.leftOut", useUnmergedTree = true)
            .assertTextEquals("2 removed things aren't shown.")
        compose.onAllNodesWithTag("feed.tagCard.timestamp", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("feed.tagCard.glimpse", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("feed.tagCard.nothing", useUnmergedTree = true).assertCountEquals(0)
    }

    // HistorySearch.md:51 (jakob 2026-12-16, point 6): History's all-removed card keeps
    // its card, `history.tagCard.leftOut` in the glimpse's place, no age.
    @Test
    fun historysAllRemovedCardReadsItsLeftOutLine() {
        render(three.take(2).map(::removed))
        compose.onNodeIn(card, "history.tagCard.leftOut", useUnmergedTree = true)
            .assertTextEquals("2 removed things aren't shown.")
        compose.onAllNodesWithTag("history.tagCard.timestamp", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("history.tagCard.glimpse", useUnmergedTree = true).assertCountEquals(0)
    }

    @Test
    fun oneRemovedThingReadsTheSingular() {
        render(listOf(removed(three.first())), node = feedCard)
        compose.onNodeIn(feedCardKeyed, "feed.tagCard.leftOut", useUnmergedTree = true)
            .assertTextEquals("1 removed thing isn't shown.")
    }

    // FeedTagShapes.md:19, :21: the glimpse steps past a removed newest thing
    // and never names it, its count still counting it.
    @Test
    fun theGlimpseStepsPastARemovedNewestThing() {
        render(listOf(removed(three[0]), three[1], three[2]))
        compose.onNodeIn(card, "history.tagCard.glimpse.newest", useUnmergedTree = true)
            .assertTextEquals("Salt maps of the coast road")
        compose.onNodeIn(card, "history.tagCard.glimpse.by", useUnmergedTree = true)
            .assertTextEquals("@sol · and 2 more")
        compose.onNodeIn(card, "history.tagCard.timestamp", useUnmergedTree = true).assertTextEquals("3d")
    }

    // -- The whole tag, past the three things the card marks --

    /** The older thing a card names once the three newer ones were removed. */
    private val older = thing("p7", "The first salt map", "mira", 240)

    // FeedTagShapes.md:19: "counts the things carrying the tag beside the
    // newest one, removed things included".
    @Test
    fun theHowManyMoreCountsTheWholeTagBesideTheOneItNames() {
        render(topic = testTagCardTopic("saltmaps", three, count = 7), node = feedCard)
        compose.onNodeIn(feedCardKeyed, "feed.tagCard.glimpse.newest", useUnmergedTree = true)
            .assertTextEquals("Low tide at six tomorrow")
        compose.onNodeIn(feedCardKeyed, "feed.tagCard.glimpse.by", useUnmergedTree = true)
            .assertTextEquals("@tobias · and 6 more")
    }

    // FeedTagShapes.md:21: "stepping past a removed one", however far back the
    // newest standing thing is; the card never says everything was removed.
    @Test
    fun theCardNamesAnOlderThingOnceTheThreeNewestWereRemoved() {
        render(topic = testTagCardTopic("saltmaps", three.map(::removed), 7, older), node = feedCard)
        compose.onNodeIn(feedCardKeyed, "feed.tagCard.glimpse.newest", useUnmergedTree = true)
            .assertTextEquals("The first salt map")
        compose.onNodeIn(feedCardKeyed, "feed.tagCard.glimpse.by", useUnmergedTree = true)
            .assertTextEquals("@mira · and 6 more")
        compose.onNodeIn(feedCardKeyed, "feed.tagCard.timestamp", useUnmergedTree = true).assertTextEquals("10d")
        compose.onAllNodesWithTag("feed.tagCard.leftOut", useUnmergedTree = true).assertCountEquals(0)
    }

    @Test
    fun historysCardNamesAnOlderThingOnceTheThreeNewestWereRemoved() {
        render(topic = testTagCardTopic("saltmaps", three.map(::removed), 7, older))
        compose.onNodeIn(card, "history.tagCard.glimpse.newest", useUnmergedTree = true)
            .assertTextEquals("The first salt map")
        compose.onAllNodesWithTag("history.tagCard.leftOut", useUnmergedTree = true).assertCountEquals(0)
    }

    // FeedTagShapes.md:29: "its number the count".
    @Test
    fun theAllRemovedLineCountsTheWholeTag() {
        render(topic = testTagCardTopic("saltmaps", three.map(::removed), 5), node = feedCard)
        compose.onNodeIn(feedCardKeyed, "feed.tagCard.leftOut", useUnmergedTree = true)
            .assertTextEquals("5 removed things aren't shown.")
        compose.onAllNodesWithTag("feed.tagCard.timestamp", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("feed.tagCard.glimpse", useUnmergedTree = true).assertCountEquals(0)
    }

    // A profile carries a tag only through a record made outside CoGra, and the
    // card reads posts and comments alone: it stands, says nothing carries the
    // tag, and never that something was removed.
    @Test
    fun aTagOnlyAProfileCarriesReadsTheEmptyLine() {
        render(topic = testTagCardTopic("saltmaps", count = 1, newest = null, allRemoved = false), node = feedCard)
        compose.onNodeIn(feedCardKeyed, "feed.tagCard.nothing", useUnmergedTree = true)
            .assertTextEquals("Nothing carries this tag right now.")
        compose.onAllNodesWithTag("feed.tagCard.leftOut", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("feed.tagCard.timestamp", useUnmergedTree = true).assertCountEquals(0)
    }

    // -- The marks: the named thing's leads --

    /** The things the glimpse marks, in the order it draws them. */
    private fun marks(glimpse: String): List<String> {
        val prefix = "${glimpse}_mark_"
        val marked = SemanticsMatcher("a mark of $glimpse") {
            it.config.getOrNull(SemanticsProperties.TestTag)?.startsWith(prefix) == true
        }
        return compose.onAllNodes(marked, useUnmergedTree = true).fetchSemanticsNodes()
            .sortedBy { it.positionInRoot.x }
            .map { it.config[SemanticsProperties.TestTag].removePrefix(prefix) }
    }

    // FeedTagShapes.md:23, "leads with the newest thing's cover", the newest
    // being the one that still stands (:21): its mark stands before the
    // removed newer one's, the others in their order behind it.
    @Test
    fun theNamedThingsMarkLeadsARemovedNewerOnes() {
        render(listOf(removed(three[0]), three[1], three[2]), node = feedCard)
        assertThat(marks("feed.tagCard.glimpse")).containsExactly("p2", "p1", "c1").inOrder()
    }

    @Test
    fun historysNamedThingsMarkLeadsARemovedNewerOnes() {
        render(listOf(removed(three[0]), three[1], three[2]))
        assertThat(marks("history.tagCard.glimpse")).containsExactly("p2", "p1", "c1").inOrder()
    }

    // The named thing stands past the three rows: its mark leads all the same,
    // and the row still draws three.
    @Test
    fun anOlderNamedThingsMarkLeadsTheRemovedNewerOnes() {
        render(topic = testTagCardTopic("saltmaps", three.map(::removed), 7, older), node = feedCard)
        assertThat(marks("feed.tagCard.glimpse")).containsExactly("p7", "p1", "p2").inOrder()
    }

    @Test
    fun theMarksKeepTheirOrderWhereTheNewestStands() {
        render(topic = testTagCardTopic("saltmaps", three, count = 7), node = feedCard)
        assertThat(marks("feed.tagCard.glimpse")).containsExactly("p1", "p2", "c1").inOrder()
    }

    @Test
    fun theCardOpensTheTagsPageAndTheActComposesWithTheTagStaged() {
        render(three)
        compose.onNodeWithTag(card).performClick()
        compose.onNodeWithTag("history.tagCard.actionRow.compose", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("history.tagCard.actionRow.share", useUnmergedTree = true).performClick()
        assertThat(calls).containsExactly("open:saltmaps", "compose:saltmaps", "share:saltmaps").inOrder()
    }

    @Test
    fun theWhyLineCountsPastTwoAndCompressesWhereItWouldNotFit() {
        assertThat(reachesThrough(listOf("ada"))).isEqualTo("Reaches you through @ada")
        assertThat(reachesThrough(listOf("ada", "tobias", "mira", "sol")))
            .isEqualTo("Reaches you through @ada and 3 others")
        assertThat(reachesThrough(listOf("a_very_long_handle_indeed", "tobias")))
            .isEqualTo("Through @a_very_long_handle_indeed")
    }
}
