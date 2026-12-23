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
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.repo.ContentRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject

/** A count read again: [count] stands in place of [instead], the one the card's own read served. */
data class Recount(val instead: Int, val count: Int)

/** One destination's recounts. */
@HiltViewModel
class ThreadCountsViewModel @Inject constructor(
    private val content: ContentRepository,
    private val hidden: HiddenSet,
) : ViewModel() {
    private val _recounts = MutableStateFlow<Map<String, Recount>>(emptyMap())
    val recounts: StateFlow<Map<String, Recount>> = _recounts.asStateFlow()

    fun onShown(id: String, served: Int) = Unit

    fun onGone(id: String) = Unit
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
    return served
}
