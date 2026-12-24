// The tag card's topic over the real contract, on both reads that feed one:
// the feed's `FeedCards` and History's `HistoryPage` (FeedTagShapes.md:19,
// :21, :29; History.md:169). How many things carry the tag, and which newest
// one still stands, are the server's word on the whole tag; the three rows
// are the card's marks.

package com.cogra.network

import com.cogra.domain.Outcome
import com.cogra.domain.feed.FeedCard
import com.cogra.domain.history.HistoryCard
import com.cogra.domain.history.HistoryPage
import com.cogra.domain.history.TagCardTopic
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.allRemoved
import com.cogra.domain.testing.count
import com.cogra.domain.testing.newest
import com.cogra.network.repo.FeedRepositoryImpl
import com.cogra.network.repo.HistoryRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test

class TagCardReadsTest {

    private val tokenStore = FakeTokenStore()

    @get:Rule
    val api = GraphQlServerRule(tokenStore)

    private suspend fun feedTopic(topic: String): TagCardTopic {
        api.enqueue(
            """{"data":{"feed":{"__typename":"FeedConnection","edges":[
               {"__typename":"FeedEdge","node":$topic}]}}}""",
        )
        val cards = FeedRepositoryImpl(api.client, api.guard()).cards(listOf("h1"))
        return ((cards as Outcome.Success).value.single() as FeedCard.Tag).topic
    }

    private suspend fun historyTopic(topic: String): TagCardTopic {
        api.enqueue(
            """{"data":{"me":{"__typename":"User","id":"u1","viewHistory":{
               "__typename":"ViewHistoryConnection","edges":[
                 {"__typename":"ViewHistoryEdge","cursor":"k1","firstSeenAt":"2026-10-04T08:00:00Z","node":$topic}],
               "pageInfo":{"__typename":"PageInfo","hasNextPage":false,"endCursor":"k1"},
               "hasMorePeople":false,"hasMoreTags":false}}}}""",
        )
        val page = HistoryRepositoryImpl(api.client, api.guard()).historyPage(null, emptySet(), null)
        return ((page as Outcome.Success<HistoryPage?>).value!!.entries.single().card as HistoryCard.Tag).topic
    }

    private val standing = listOf(
        taggedPostJson("p1", "Low tide at six", "tobias"),
        taggedCommentJson("c1", "Kinder at low tide", "ada"),
        taggedPostJson("p2", "Salt maps", "sol"),
    )
    private val gone = listOf(
        taggedPostJson("p1", "Low tide at six", "tobias", removed = true),
        taggedCommentJson("c1", "Kinder at low tide", "ada", removed = true),
        taggedPostJson("p2", "Salt maps", "sol", removed = true),
    )

    /** The two facts ride with the value `taggedContent` rides with, or the numbers part. */
    private fun assertTheWholeTagIsRead(body: String) {
        assertThat(body).containsMatch("""taggedContent\(limit: 3, includePending: true\)""")
        assertThat(body).containsMatch("""taggedContentCount\(includePending: true\)""")
        assertThat(body).containsMatch("""newestUnremovedContent\(includePending: true\)""")
    }

    @Test
    fun theFeedsReadAsksForTheWholeTagPendingIncluded() = runTest {
        feedTopic(tagCardJson("saltmaps", 3, standing.first(), standing))
        assertTheWholeTagIsRead(api.server.takeRequest().body.readUtf8())
    }

    @Test
    fun historysReadAsksForTheWholeTagPendingIncluded() = runTest {
        historyTopic(tagCardJson("saltmaps", 3, standing.first(), standing))
        assertTheWholeTagIsRead(api.server.takeRequest().body.readUtf8())
    }

    @Test
    fun theFeedsTopicCountsPastItsThreeRows() = runTest {
        val topic = feedTopic(tagCardJson("saltmaps", 7, standing.first(), standing))
        assertThat(topic.count).isEqualTo(7)
        assertThat(topic.newest?.title).isEqualTo("Low tide at six")
        assertThat(topic.newest?.authorHandle).isEqualTo("tobias")
        assertThat(topic.tagged.map { it.id }).containsExactly("p1", "c1", "p2").inOrder()
    }

    @Test
    fun historysTopicCountsPastItsThreeRows() = runTest {
        val topic = historyTopic(tagCardJson("saltmaps", 7, standing.first(), standing))
        assertThat(topic.count).isEqualTo(7)
        assertThat(topic.newest?.title).isEqualTo("Low tide at six")
    }

    @Test
    fun theFeedsTopicNamesAnOlderThingPastThreeRemovedOnes() = runTest {
        val older = taggedCommentJson("c9", "The first salt map", "mira")
        val topic = feedTopic(tagCardJson("saltmaps", 4, older, gone))
        assertThat(topic.newest?.title).isEqualTo("The first salt map")
        assertThat(topic.newest?.authorHandle).isEqualTo("mira")
        assertThat(topic.allRemoved).isFalse()
    }

    @Test
    fun historysTopicNamesAnOlderThingPastThreeRemovedOnes() = runTest {
        val older = taggedPostJson("p9", "The first salt map", "mira")
        val topic = historyTopic(tagCardJson("saltmaps", 4, older, gone))
        assertThat(topic.newest?.title).isEqualTo("The first salt map")
        assertThat(topic.allRemoved).isFalse()
    }

    @Test
    fun aTagWhoseEveryThingWasRemovedCountsThemAll() = runTest {
        val topic = feedTopic(tagCardJson("saltmaps", 5, null, gone))
        assertThat(topic.allRemoved).isTrue()
        assertThat(topic.newest).isNull()
        assertThat(topic.count).isEqualTo(5)
    }

    @Test
    fun aTagNothingCarriesIsEmptyAndNotRemoved() = runTest {
        val topic = feedTopic(tagCardJson("saltmaps", 0, null, emptyList()))
        assertThat(topic.count).isEqualTo(0)
        assertThat(topic.newest).isNull()
        assertThat(topic.allRemoved).isFalse()
    }

    /** The card reads posts and comments alone: a profile is no removed thing, and never a crash. */
    @Test
    fun aTagOnlyAProfileCarriesNamesNothingAndCallsNothingRemoved() = runTest {
        val topic = feedTopic(tagCardJson("saltmaps", 1, TAGGED_USER_JSON, listOf(TAGGED_USER_JSON)))
        assertThat(topic.newest).isNull()
        assertThat(topic.allRemoved).isFalse()
        assertThat(topic.tagged).isEmpty()
    }

    private fun media(mime: String, still: String?) =
        """{"__typename":"Attachment","url":"https://m/lead","status":"NORMAL","mimeType":"$mime",
           "coverMedia":${still?.let { """{"__typename":"Attachment","url":"$it","status":"NORMAL"}""" }}}"""

    /** The marks (FeedTagShapes.md:23): a picture's own frame, a clip's still, a removed thing's empty tile. */
    @Test
    fun theRowsAreTheCardsMarks() = runTest {
        val rows = listOf(
            taggedPostJson("p1", "A picture", "tobias", attachments = media("image/jpeg", null)),
            taggedPostJson("p2", "A clip", "sol", attachments = media("video/mp4", "https://m/still")),
            taggedPostJson("p3", "Gone", "ada", removed = true, attachments = media("image/jpeg", null)),
        )
        val topic = feedTopic(tagCardJson("saltmaps", 3, rows.first(), rows))
        assertThat(topic.tagged.map { it.coverUrl })
            .containsExactly("https://m/lead", "https://m/still", null).inOrder()
        assertThat(topic.tagged.map { it.removed }).containsExactly(false, false, true).inOrder()
    }

    /** The named thing leads the marks (FeedTagShapes.md:23), so it brings its own cover past the three rows. */
    @Test
    fun anOlderNamedThingBringsItsOwnCover() = runTest {
        val clip = taggedPostJson("p9", "An old clip", "mira", attachments = media("video/mp4", "https://m/old"))
        val topic = feedTopic(tagCardJson("saltmaps", 4, clip, gone))
        assertThat(topic.newest?.id).isEqualTo("p9")
        assertThat(topic.newest?.coverUrl).isEqualTo("https://m/old")
    }
}
