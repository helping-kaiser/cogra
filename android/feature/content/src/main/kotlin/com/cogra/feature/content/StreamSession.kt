package com.cogra.feature.content

import com.cogra.domain.PostView

/**
 * THE STREAM AS THE READER HOLDS IT: the clips of the list it was opened from,
 * narrowed by [isStreamClip] in that list's order (`Reel.md:3`), with the
 * tapped clip first on screen (`:41`).
 *
 * **Held, never re-ordered under the reader.** The first offer fixes the
 * order; a later offer of the same list — its next page loaded, a figure
 * fetched again — refreshes each held clip in its place and appends the clips
 * it did not hold, after the last. Nothing the reader has passed moves, so the
 * clip on screen keeps its index and a swipe back finds what it left.
 *
 * Paging is the pager's; this only says where the list ends: the stream never
 * wraps either way (`:47`, `:59`), and the last clip's line stands once the
 * origin holds nothing more (`:57`).
 */
internal data class StreamSession(
    val clips: List<PostView>,
    /** Where the tapped clip stands in [clips]. */
    val start: Int,
    /** The origin has rows it has not loaded yet. */
    val originHasMore: Boolean,
) {
    /** Whether the line `That's the last clip here.` stands over the clip at [page]. */
    fun isEnd(page: Int): Boolean = !originHasMore && page == clips.lastIndex

    /** Whether the clip at [page] is the last held while the origin has more to give. */
    fun wantsMore(page: Int): Boolean = originHasMore && page >= clips.lastIndex

    /** The same stream, offered [origin]'s list again. */
    fun offered(origin: List<PostView>, hasMore: Boolean): StreamSession {
        val fresh = origin.streamClips()
        val byId = fresh.associateBy(PostView::id)
        val held = clips.map { byId[it.id] ?: it }
        val heldIds = held.mapTo(HashSet(), PostView::id)
        return copy(clips = held + fresh.filterNot { it.id in heldIds }, originHasMore = hasMore)
    }

    companion object {
        /**
         * The stream opened on [postId] in [origin]. A tapped clip the list no
         * longer narrows to — gone between the tap and the open — leaves an
         * empty stream, which the screen closes.
         */
        fun open(origin: List<PostView>, postId: String, hasMore: Boolean): StreamSession {
            val clips = origin.streamClips()
            return StreamSession(clips, start = clips.indexOfFirst { it.id == postId }, originHasMore = hasMore)
        }
    }
}
