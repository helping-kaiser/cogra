// THE COMMENT COUNTS OF THE CARDS ON SCREEN AFTER A HIDE (ReplyEntry.md:63).
// Every count a reader sees counts only what they can see, so a hide or its
// Undo moves the counts on cards read before it: a feed card's, the detail's,
// a clip's rail, a listed comment's `View N replies`. The counts alone are
// read again; the lists they stand in keep every card and place they had.

package com.cogra.feature.content

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.cogra.domain.Outcome
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.repo.ContentRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** A count read again: [count] stands in place of [instead], the one the card's own read served. */
data class Recount(val instead: Int, val count: Int)

/**
 * One destination's recounts. It knows which cards are on screen, and asks
 * their counts again once the server has taken a hide or an unhide; a card that
 * comes on screen later, from a list read before that, asks as it appears.
 */
@HiltViewModel
class ThreadCountsViewModel @Inject constructor(
    private val content: ContentRepository,
    private val hidden: HiddenSet,
) : ViewModel() {
    private val _recounts = MutableStateFlow<Map<String, Recount>>(emptyMap())
    val recounts: StateFlow<Map<String, Recount>> = _recounts.asStateFlow()

    /** The cards on screen, by the post or comment each counts, with the count its own read served. */
    private val onScreen = mutableMapOf<String, Int>()

    /** [HiddenSet.changes] each card's count was last read after; one not here was read by its list. */
    private val readAt = mutableMapOf<String, Int>()

    private val born = hidden.changes.value
    private var asking: Job? = null

    init {
        viewModelScope.launch { hidden.changes.drop(1).collect { ask() } }
    }

    fun onShown(id: String, served: Int) {
        onScreen[id] = served
        if (stale(id)) ask()
    }

    fun onGone(id: String) {
        onScreen.remove(id)
    }

    private fun stale(id: String): Boolean = (readAt[id] ?: born) != hidden.changes.value

    /**
     * Reads every stale card on screen, in as few reads as they fit, once the
     * cards have settled: a scroll brings many in at once, and a read a newer
     * change overtook is dropped rather than shown.
     */
    private fun ask() {
        asking?.cancel()
        asking = viewModelScope.launch {
            delay(SETTLE_MS)
            val at = hidden.changes.value
            onScreen.keys.filter(::stale).chunked(ContentRepository.MAX_THREAD_COUNTS).forEach { ids ->
                // An unanswered read leaves the counts as they stood; the next change or card asks again.
                val counts = (content.threadCounts(ids) as? Outcome.Success)?.value ?: return@forEach
                ids.forEach { readAt[it] = at }
                val read = ids.mapNotNull { id ->
                    val served = onScreen[id] ?: return@mapNotNull null
                    counts[id]?.let { id to Recount(served, it) }
                }
                _recounts.update { it + read }
            }
        }
    }

    private companion object {
        const val SETTLE_MS = 100L
    }
}

/** The destination's recounts; null outside the app's graph (previews), where a count stands as served. */
val LocalThreadCounts = compositionLocalOf<ThreadCountsViewModel?> { null }

/** Provides [LocalThreadCounts], the destination's own, to [content]. */
@Composable
fun ProvideThreadCounts(viewModel: ThreadCountsViewModel = hiltViewModel(), content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalThreadCounts provides viewModel, content = content)
}

/**
 * The comment count the card of [id] shows: [served], or the count read again
 * in its place. A later read of the card's own list serves another number, and
 * that one stands.
 */
@Composable
internal fun rememberThreadCount(id: String, served: Int): Int {
    val holder = LocalThreadCounts.current ?: return served
    DisposableEffect(holder, id, served) {
        holder.onShown(id, served)
        onDispose { holder.onGone(id) }
    }
    val recounts by holder.recounts.collectAsStateWithLifecycle()
    return recounts[id]?.takeIf { it.instead == served }?.count ?: served
}
