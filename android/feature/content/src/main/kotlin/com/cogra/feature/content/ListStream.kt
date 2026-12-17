// A LIST THE STREAM WALKS WHOSE ROWS ARE NOT CARDS (Reel.md:5, :7; lanes F and
// G): Explore's post results and a profile's `Everything` cards name posts by
// id, never as the cards the stream narrows. So the stream reads those posts
// as the feed reads its window (`feed(orderedIds)`, [FeedRepository.window]),
// in the list's own order, and narrows them to its clips as it narrows every
// list. The list's next pages stay the list's own: the stream asks its origin
// for them, and reads the posts they name as they arrive. The web's twin is
// `search-stream.ts` with `origins.ts`' `chronicleOrigin`.

package com.cogra.feature.content

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.cogra.domain.Outcome
import com.cogra.domain.PostView
import com.cogra.domain.content.SeenPosts
import com.cogra.domain.feed.FeedRepository
import com.cogra.domain.feed.MAX_FEED_WINDOW
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The posts a list names, as read: [posts] by id; [answered] every id a read has spoken for, found or not. */
data class ListPosts(val posts: Map<String, PostView> = emptyMap(), val answered: Set<String> = emptySet())

/** The posts behind a list the stream walks, read once per id while the stream stands. */
@HiltViewModel
class ListStreamViewModel @Inject constructor(
    private val feed: FeedRepository,
    private val seen: SeenPosts,
) : ViewModel() {
    private val _read = MutableStateFlow(ListPosts())
    val read: StateFlow<ListPosts> = _read.asStateFlow()

    private val asked = HashSet<String>()

    /**
     * Reads the posts behind [ids] this stream has not asked for yet, a window
     * at a time; a post this device already holds stands at once. A window
     * that fails leaves its ids unanswered-and-unasked, so the next offer asks
     * again; an id the read skips (a pending write that expired) is answered
     * with no post, and the stream passes over it.
     */
    fun read(ids: List<String>) {
        val missing = ids.filter { asked.add(it) }
        if (missing.isEmpty()) return
        val held = missing.mapNotNull(seen::lastSeen)
        if (held.isNotEmpty()) _read.update { it.copy(posts = it.posts + held.associateBy(PostView::id)) }
        missing.chunked(MAX_FEED_WINDOW).forEach { window ->
            viewModelScope.launch {
                when (val answer = feed.window(window)) {
                    is Outcome.Success -> _read.update { now ->
                        now.copy(
                            posts = now.posts + answer.value.associateBy(PostView::id),
                            answered = now.answered + window,
                        )
                    }
                    else -> {
                        asked.removeAll(window.toSet())
                        _read.update { it.copy(answered = it.answered + window) }
                    }
                }
            }
        }
    }
}

/**
 * The [StreamSource] of a list that names its posts by [ids], in its order:
 * [hasMore], [loading], [failed], [onLoadMore] and [onRetry] are the list's own
 * paging. Nothing is offered until every named post has been answered for, so
 * the stream opens on the tapped clip and a later page joins as one.
 */
@Composable
fun rememberListStream(
    holder: ListStreamViewModel,
    ids: List<String>,
    hasMore: Boolean,
    loading: Boolean,
    failed: Boolean,
    onLoadMore: () -> Unit,
    onRetry: () -> Unit,
): StreamSource {
    LaunchedEffect(holder, ids) { holder.read(ids) }
    val read by holder.read.collectAsStateWithLifecycle()
    val posts = remember(ids, read) { ids.mapNotNull { read.posts[it] } }
    return StreamSource(
        posts = posts,
        hasMore = hasMore,
        loading = loading,
        failed = failed,
        onLoadMore = onLoadMore,
        onRetry = onRetry,
        waiting = ids.any { it !in read.answered && it !in read.posts },
    )
}
