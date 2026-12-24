// The topic screen's state holder (hashtag.md; roadmap "Slice 2.3"):
// the name and its tagged content — the fold read from the Type's own
// side. A read-only surface: every write toward a topic is a Tag act
// staged from the content that carries it (hashtag.md §4), so nothing
// here signs.

package com.cogra.feature.topics

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.EdgeSighting
import com.cogra.domain.HashtagView
import com.cogra.domain.Outcome
import com.cogra.domain.TaggedContentView
import com.cogra.domain.TaggedNode
import com.cogra.domain.di.WebOrigin
import com.cogra.domain.feed.CommittedFeedFilter
import com.cogra.domain.feed.FeedFilter
import com.cogra.domain.feed.ReaderDefaults
import com.cogra.domain.history.SeenTracker
import com.cogra.domain.removal.admitsRemoved
import com.cogra.domain.repo.TopicRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class TopicUiState(
    val loading: Boolean = true,
    /** Null only for a name the substrate cannot carry (D3's ASCII charset). */
    val notFound: Boolean = false,
    val transportFailed: Boolean = false,
    /** The fault's `Retry` is reading: it stands until the page's whole read answers (TagPage.md:121). */
    val retrying: Boolean = false,
    val hashtag: HashtagView? = null,
    val content: List<TaggedContentView> = emptyList(),
    val contentLoading: Boolean = false,
    /**
     * How many removed things the feed's filter left out of the last read
     * (TagPage.md:63, :65): taken at the read, so a thing removed from the
     * page's own menu stands as its mark and never joins the count.
     */
    val leftOut: Int = 0,
) {
    /** Nothing stands because the filter left every tagged thing out, not because nothing carries the tag (:65). */
    val onlyRemoved: Boolean get() = content.isEmpty() && leftOut > 0

    /** The tag could not be read, or there is no such tag. */
    val unread: Boolean get() = !loading && (notFound || transportFailed || retrying)
}

@HiltViewModel
class TopicViewModel @Inject constructor(
    private val topics: TopicRepository,
    private val seenTracker: SeenTracker,
    @WebOrigin private val webOrigin: String,
    private val readerDefaults: ReaderDefaults,
    private val committed: CommittedFeedFilter,
) : ViewModel() {

    private val _state = MutableStateFlow(TopicUiState())
    val state = _state.asStateFlow()

    /** Post and comment cards that stood fully in the viewport, in order. */
    fun onCardsSeen(nodeIds: List<String>) = seenTracker.saw(nodeIds)

    /** Tall cards with an edge on screen; each joins once both edges have been. */
    fun onCardEdgesSeen(sightings: List<EdgeSighting>) =
        sightings.forEach { seenTracker.sawEdges(it.nodeId, top = it.top, bottom = it.bottom) }

    /** The reading paused — the scroll rested or the reader left. */
    fun onSeenCheckpoint() = seenTracker.flush()

    /** What the stance row's share hands over: the tag's own web address, as a tag card's share does. */
    fun shareUrl(name: String): String = "$webOrigin/topics/$name"

    private var name: String? = null
    private var started = false

    /** Route entry: the canonical name from the chip/route that opened this screen. */
    fun start(name: String) {
        if (started) return
        started = true
        this.name = name
        refresh()
    }

    /**
     * THE PAGE IS ONE READ (TagPage.md:109-111): the name, then what carries it,
     * in one sequence, so neither answer can land over the other's. A first
     * read that gets no answer — either half — stands as the page's one fault;
     * a page already drawn keeps what it drew.
     */
    fun refresh() {
        val n = name ?: return
        if (_state.value.retrying) return
        _state.update { it.copy(retrying = it.unread) }
        viewModelScope.launch {
            if (readHashtag(n)) readContent(n)
            _state.update { it.copy(retrying = false) }
        }
    }

    /** The name's own read; true when the page goes on to read what carries it. */
    private suspend fun readHashtag(n: String): Boolean = when (val outcome = topics.hashtag(n)) {
        is Outcome.Success -> {
            val hashtag = outcome.value
            if (hashtag == null) {
                _state.update { it.copy(loading = false, notFound = true) }
                false
            } else {
                _state.update {
                    it.copy(loading = false, notFound = false, transportFailed = false, hashtag = hashtag)
                }
                true
            }
        }
        // A refusal is no answer about the tag, so never the answer no.
        is Outcome.Refused, is Outcome.Failed -> {
            val firstRead = _state.value.hashtag == null
            _state.update { it.copy(loading = false, transportFailed = firstRead) }
            !firstRead
        }
    }

    private suspend fun readContent(n: String) {
        _state.update { it.copy(contentLoading = true) }
        when (val outcome = topics.taggedContent(n)) {
            is Outcome.Success -> {
                // THE TAG PAGE FOLLOWS THE FEED'S REMOVED SWITCH (TagPage.md:59-61):
                // the filter the feed opens with — the one its Done committed on
                // this device, else the reader's saved default — read each time
                // the page is derived, so a removal taken from this page's own
                // menu stands as its mark until the next read. A removed post and
                // a removed comment alike (round 58).
                val feedFilter = committed.now() ?: readerDefaults.now()
                val listed = outcome.value.filter { it.admittedBy(feedFilter) }
                _state.update {
                    it.copy(contentLoading = false, content = listed, leftOut = outcome.value.size - listed.size)
                }
            }
            // NO ANSWER IS NOT AN EMPTY TAG (TagPage.md:109, :117): a first read
            // that found nothing stands as the fault, never as `Nothing carries
            // this tag right now.`; rows already drawn stay.
            else -> _state.update { it.copy(contentLoading = false, transportFailed = it.content.isEmpty()) }
        }
    }
}

/** Whether the feed's [filter] lets this row stand: a removed post or comment only with Also show → Removed on. */
private fun TaggedContentView.admittedBy(filter: FeedFilter): Boolean = when (val node = node) {
    is TaggedNode.Post -> filter.admitsRemoved(node.post)
    is TaggedNode.Comment -> filter.admitsRemoved(node.listed.comment)
    null -> true
}
