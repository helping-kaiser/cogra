package com.cogra.feature.content

import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.PostView
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** The stream as held: order, the tapped start, the ends (`Reel.md:3`, `:111`-`:129`). */
class StreamSessionTest {

    private val feed = listOf(clip("a"), wide("b"), clip("c"), testPost("d"), clip("e"))

    @Test
    fun theStreamNarrowsTheFeedInItsOrderAndStartsAtTheTappedClip() {
        val session = StreamSession.open(feed, "c", hasMore = false)

        assertThat(session.clips.map(PostView::id)).containsExactly("a", "c", "e").inOrder()
        assertThat(session.start).isEqualTo(1)
    }

    @Test
    fun theEndLineStandsOnlyOnTheLastClipOfAListThatHasNoMore() {
        val session = StreamSession.open(feed, "a", hasMore = false)

        assertThat(session.isEnd(0)).isFalse()
        assertThat(session.isEnd(2)).isTrue()
        assertThat(session.copy(originHasMore = true).isEnd(2)).isFalse()
    }

    @Test
    fun theLastHeldClipAsksForMoreWhileTheOriginHasIt() {
        val session = StreamSession.open(feed, "a", hasMore = true)

        assertThat(session.wantsMore(1)).isFalse()
        assertThat(session.wantsMore(2)).isTrue()
        assertThat(session.copy(originHasMore = false).wantsMore(2)).isFalse()
    }

    @Test
    fun aLoadAppendsItsClipsWithoutMovingTheReader() {
        val session = StreamSession.open(feed, "c", hasMore = true)

        val grown = session.offered(feed + listOf(wide("f"), clip("g")), hasMore = false)

        assertThat(grown.clips.map(PostView::id)).containsExactly("a", "c", "e", "g").inOrder()
        assertThat(grown.start).isEqualTo(1)
        assertThat(grown.originHasMore).isFalse()
    }

    @Test
    fun aHeldClipIsRefreshedInItsPlace() {
        val session = StreamSession.open(feed, "a", hasMore = false)
        val retitled = clip("c").copy(title = testModeratedField("again"))

        val next = session.offered(listOf(clip("a"), retitled, clip("e")), hasMore = false)

        assertThat(next.clips[1].title.value).isEqualTo("again")
    }

    @Test
    fun aHeldClipTheListNoLongerCarriesStaysWhereTheReaderLeftIt() {
        val session = StreamSession.open(feed, "a", hasMore = false)

        val next = session.offered(listOf(clip("a"), clip("e")), hasMore = false)

        assertThat(next.clips.map(PostView::id)).containsExactly("a", "c", "e").inOrder()
    }

    @Test
    fun aTappedClipTheListNoLongerNarrowsToOpensNothing() {
        assertThat(StreamSession.open(feed, "b", hasMore = false).start).isEqualTo(-1)
    }

    private fun clip(id: String, ratio: Float = 9f / 16f): PostView = testPost(id).copy(
        content = testModeratedField(null),
        attachments = listOf(
            MediaAssetView(
                id = "asset-$id",
                url = "https://example.invalid/$id.mp4",
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = ratio,
                mimeType = "video/mp4",
            ),
        ),
    )

    private fun wide(id: String) = clip(id, ratio = 16f / 9f)
}
