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

    /** Reel.md:147 (design round 89 reel fill, d0a3c5c6c) — a list's end says so, one clip long or not. */
    @Test
    fun everyListSaysItsLastClip() {
        val lists = listOf(
            StreamOrigin.Feed,
            StreamOrigin.Saved,
            StreamOrigin.History,
            StreamOrigin.Search,
            StreamOrigin.Profile(own = true),
            StreamOrigin.Profile(own = false),
            StreamOrigin.Everything(own = true),
            StreamOrigin.Everything(own = false),
            StreamOrigin.Tag("stillwater"),
        )
        val long = StreamSession.open(feed, "a", hasMore = false)
        val single = StreamSession.open(listOf(clip("a")), "a", hasMore = false)

        lists.forEach { origin ->
            assertThat(long.saysLastClip(2, origin)).isTrue()
            assertThat(long.saysLastClip(0, origin)).isFalse()
            assertThat(long.copy(originHasMore = true).saysLastClip(2, origin)).isFalse()
            assertThat(single.saysLastClip(0, origin)).isTrue()
        }
    }

    /** Reel.md:149 (design round 89 reel fill, d0a3c5c6c) — a post's own view is no list: a landing, a link, a door. */
    @Test
    fun aPostsOwnViewNeverSaysItsLastClip() {
        val single = StreamSession.open(listOf(clip("a")), "a", hasMore = false)

        listOf(null, "notifications", "post", "comments", "stream", "saved", "history", "search", "profile")
            .forEach { from -> assertThat(single.saysLastClip(0, StreamOrigin.Door(from))).isFalse() }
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
