package com.cogra.feature.content

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.Outcome
import com.cogra.domain.PostView
import com.cogra.domain.content.LandingSignal
import com.cogra.domain.content.SeenPosts
import com.cogra.domain.content.SensitiveMark
import com.cogra.domain.content.SensitiveReveals
import com.cogra.domain.di.WebOrigin
import com.cogra.domain.history.SeenTracker
import com.cogra.domain.repo.ContentRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Which of the detail view's three authoring surfaces a tag gesture
 * belongs to (F9, F10). One set of callbacks serves all three — the
 * sections differ only in which submit they ride.
 */
enum class TagTarget { COMMENT, REPLY, EDIT }

data class PostDetailUiState(
    /**
     * There is nothing to show yet. Distinct from [refreshing]: a post
     * the device had already read paints while its own read is still
     * out, so the screen is busy without being empty (HT-10).
     */
    val loading: Boolean = true,
    /**
     * A read the reader ASKED for is in flight — what the
     * pull-to-refresh indicator says. The screen's own opening read
     * never sets it: an indicator answers the gesture that started it,
     * and nothing else.
     */
    val refreshing: Boolean = false,
    /** The post on screen: the version the detail opened on, until the reader asks for another. */
    val post: PostView? = null,
    /**
     * A newer version a fresh read found while [post] was being read —
     * an edit, or a changed tag or citation set — waiting behind
     * PostDetail.md's line until the reader taps it ([DetailLanding]).
     */
    val newer: PostView? = null,
    /** The landed-only opt-out; true is the API's own default. */
    val includePending: Boolean = true,
    /** The post's id resolved to nothing: the whole screen is `PostNotFound` (PostNotFound.md:3). */
    val notFound: Boolean = false,
    /**
     * The comment the detail was opened to land on resolved to nothing: the
     * whole screen is `CommentNotFound`, and no thread opens
     * (CommentNotFound.md:3).
     */
    val commentNotFound: Boolean = false,
    /**
     * The comment to land on is still being looked up. The thread waits for
     * the answer, so it never opens over a comment that is not there.
     */
    val landingPending: Boolean = false,
    val transportFault: TransportFault? = null,
    /**
     * The veiled bodies this reader has chosen to look at — the post's
     * and every comment's alike — against the marks they chose under.
     * App-wide, so a reveal made in the feed is already made here.
     */
    val reveals: Map<String, SensitiveMark> = emptyMap(),
) {
    /**
     * The answer no (PostNotFound.md:3, CommentNotFound.md:3): the whole
     * screen, where nothing retries and nothing acts on a post (:7).
     */
    val unresolved: Boolean get() = notFound || commentNotFound

    /** The first read reached no server and nothing is held (PostUnreachable.md:3). */
    val unreachable: Boolean get() = transportFault != null && post == null

    /** One of the three pages that stand in the post's place, whose header names the feed for a cold entry. */
    val nothingToRead: Boolean get() = unresolved || unreachable

    /** The thread may stand over the post: it is there, and so is any comment to land on. */
    val threadMayOpen: Boolean get() = !unresolved && !landingPending
}

/**
 * One post, as its own surface reads it.
 *
 * NOT its thread: the comments sheet is the one comments surface and
 * owns its own state ([CommentsViewModel]), because the same sheet is
 * raised over the feed, where no detail is loaded. What the detail
 * keeps of the thread is the count on the post's affordance row, which
 * is a fact about the post.
 */
@HiltViewModel
class PostDetailViewModel @Inject constructor(
    private val content: ContentRepository,
    private val landings: LandingSignal,
    private val reveals: SensitiveReveals,
    private val seen: SeenPosts,
    @WebOrigin private val webOrigin: String,
    seenTracker: SeenTracker,
) : ViewModel() {

    private val _state = MutableStateFlow(PostDetailUiState())
    val state = _state.asStateFlow()

    /**
     * THE POST'S OWN PAGE IS A SEEING, for every post (jakob 2026-12-09;
     * History.md:5, :7): the page reports its post block by the lists' own
     * rule, to the one tracker the lists report to — except the reader's own
     * landing after creating or editing it ([landing], PageLanding.kt).
     */
    val seenReports = PageSeenReports(
        onSeen = seenTracker::saw,
        onEdgesSeen = { sightings ->
            sightings.forEach { seenTracker.sawEdges(it.nodeId, top = it.top, bottom = it.bottom) }
        },
        onCheckpoint = seenTracker::flush,
    )

    private val _landing = MutableStateFlow(PageLanding.NOT_OPENED)

    /** Where this page stands toward its landing ([PageLanding]). */
    val landing = _landing.asStateFlow()

    /** The reader's own edit of this post was taken and returned here: the return is a landing too. */
    fun landAfterOwnEdit() {
        _landing.value = PageLanding.LANDING
    }

    /** The reader left the page for another (not a configuration change): a later meeting counts. */
    fun leftPage() {
        if (_landing.value == PageLanding.LANDING) _landing.value = PageLanding.MET
    }

    /** What the share control hands to the platform's own sheet. */
    fun shareUrl(postId: String): String = postShareUrl(webOrigin, postId)

    /**
     * A reader chose to look at a veiled body, as it stands right now.
     *
     * The set is app-wide, so this same choice unveils the card the
     * reader arrived from — the reveal follows the content, not the
     * screen (jakob 2026-08-31).
     */
    fun onReveal(nodeId: String, mark: SensitiveMark) = reveals.reveal(nodeId, mark)

    private var postId: String? = null

    init {
        viewModelScope.launch {
            reveals.revealed.collect { revealed -> _state.update { it.copy(reveals = revealed) } }
        }
    }

    /**
     * Opens [id]. [afterOwnEdit] — the reader's own edit opened this page
     * (EditCompose.md:133) — makes the opening read the reader's ask: the edit
     * they just signed lands over the copy this device held, never behind
     * `Edited since you opened it`.
     */
    fun start(id: String, landOn: String? = null, afterOwnEdit: Boolean = false, opensAsLanding: Boolean = false) {
        if (postId == id) return
        postId = id
        _landing.value = if (opensAsLanding) PageLanding.LANDING else PageLanding.MET
        landOn?.let(::lookUpLanding)
        // The post the reader just tapped is already on this device, so
        // the screen opens on it and the read catches up behind. Only
        // the post: the thread is always the fresh read's, so a comment
        // never shows from a page nobody asked for.
        seen.lastSeen(id)?.let { held -> _state.update { it.copy(loading = false, post = held) } }
        // The opening read is the screen's own, not a gesture the reader
        // made, so it says nothing while it runs: the held post is
        // already painted and an indicator over content the reader can
        // see claims the screen is still arriving when it has arrived
        // (F2-9). Only a reader's own pull reports itself. Nor is it the
        // reader asking for the newest, so a newer version it finds waits
        // behind the line rather than landing over the opened one — unless
        // the reader's own edit opened the page, which asked for exactly it.
        read(indicate = false, asked = afterOwnEdit)
    }

    /**
     * Asks whether the comment to land on exists. Only the answer no — a read
     * that arrived and named nothing — is `CommentNotFound`. A removed comment
     * still answers (it keeps its place under its mark, CommentNotFound.md:9),
     * and a read that failed or was refused leaves the thread to open as it
     * always has: a fault is never the answer no (CommentNotFound.md:5).
     */
    private fun lookUpLanding(commentId: String) {
        _state.update { it.copy(landingPending = true) }
        viewModelScope.launch {
            val answer = content.commentAnswers(commentId)
            val missing = answer is Outcome.Success && answer.value == null
            _state.update { it.copy(landingPending = false, commentNotFound = missing) }
        }
    }

    /**
     * The reader tapped the line: the newer version swaps in place and the
     * line goes (PostDetail.md:13).
     */
    fun swapToNewer() = _state.update { state ->
        state.newer?.let { newer -> state.copy(post = newer, newer = null) } ?: state
    }

    /**
     * A reply landed from the thread: the post's own count moved, which is
     * read with the post. The reader asked for a reply, not for the post's
     * newest version, so another version this read finds waits like any.
     */
    fun recount() = read(indicate = true, asked = false)

    // As in FeedViewModel: the fault reflects the last COMPLETED
    // fetch — so a failed retry never flashes the error surface —
    // and carries which fetch failed, so it surfaces where that
    // fetch was requested.

    /**
     * The landed-only opt-out. The cursor namespaces differ, so a
     * change restarts the walk rather than continuing the held one.
     */
    fun setIncludePending(include: Boolean) {
        if (_state.value.includePending == include) return
        _state.update { it.copy(includePending = include) }
        // The reader's own switch: what it shows is theirs to see at once.
        refresh()
    }

    /**
     * The reader's own re-pull — the one read that reports itself, and a
     * reader asking for the newest: it lands over the opened version.
     */
    fun refresh() = read(indicate = true, asked = true)

    /**
     * THE LATEST READ ANSWERS: a read started while another is out cancels
     * it, so an older answer never lands second — and, with the hold, never
     * raises the line to offer a version older than the one on screen.
     */
    private var latestRead: Job? = null

    private fun read(indicate: Boolean, asked: Boolean) {
        val id = postId ?: return
        _state.update { it.copy(loading = it.post == null, refreshing = indicate) }
        val includePending = _state.value.includePending
        latestRead?.cancel()
        latestRead = viewModelScope.launch {
            when (
                val outcome =
                    content.post(id, FEED_PAGE_SIZE, commentsAfter = null, includePending = includePending)
            ) {
                is Outcome.Success -> {
                    val detail = outcome.value
                    if (detail == null) {
                        _state.update {
                            it.copy(
                                loading = false,
                                refreshing = false,
                                notFound = true,
                                transportFault = null,
                            )
                        }
                    } else {
                        // This read is the device's freshest word on
                        // where the post stands; the feed card the
                        // reader came from is still holding the state
                        // its own page carried.
                        landings.observed(detail.post.id, detail.post.landing, includePending)
                        // The freshest word this device has: the next
                        // open of this post starts from it.
                        seen.saw(detail.post)
                        _state.update {
                            val settled = it.copy(loading = false, refreshing = false, transportFault = null)
                            // Only another version waits; every other landing
                            // IS the newest, so nothing older is left to offer
                            // and the line goes.
                            if (landingOf(it.post, detail.post, asked) == DetailLanding.HOLD) {
                                settled.copy(newer = detail.post)
                            } else {
                                settled.copy(post = detail.post, newer = null)
                            }
                        }
                    }
                }
                is Outcome.Refused -> _state.update {
                    it.copy(loading = false, refreshing = false, notFound = true)
                }
                is Outcome.Failed -> _state.update {
                    it.copy(loading = false, refreshing = false, transportFault = TransportFault.REFRESH)
                }
            }
        }
    }
}
