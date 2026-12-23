package com.cogra.feature.content

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.CommentView
import com.cogra.domain.Outcome
import com.cogra.domain.ReaderStanding
import com.cogra.domain.content.SensitiveMark
import com.cogra.domain.content.SensitiveReveals
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.hidden.HiddenView
import com.cogra.domain.repo.AccountRepository
import com.cogra.domain.repo.ContentRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import javax.inject.Inject

/**
 * One comment's reply branch as a reader has unfolded it — keyed by
 * comment id; absent means the branch is still behind its count.
 */
data class ReplyThread(
    /** Empty until a reader opens the branch: nothing is prefetched (Q49). */
    val items: List<CommentView> = emptyList(),
    val endCursor: String? = null,
    val hasMore: Boolean = false,
    val loading: Boolean = false,
    val failed: Boolean = false,
) {
    /** Asked for, and nothing has arrived yet: the branch has no rows and no place to read on from. */
    val unread: Boolean get() = items.isEmpty() && endCursor == null && (loading || failed)
}

/**
 * Where the reader was in the thread when the sheet gave way to a
 * composer — the LazyColumn's own two numbers.
 *
 * Half of the sheet's return contract. The other half is which comment
 * the new reply hangs under; a landing that reported only "a comment
 * landed" could restore neither.
 */
data class CommentsScroll(val index: Int, val offset: Int)

data class CommentsUiState(
    /**
     * The reader is an applicant (`ReaderStanding`): the thread's two doors
     * into the composer answer in place instead (ReplyEntry.md:25-29).
     */
    val commentLocked: Boolean = false,
    /** Nothing to show yet — the thread's own first read is out. */
    val loading: Boolean = true,
    val comments: List<CommentView> = emptyList(),
    /** The whole thread's size, cursor-independent: the count on the card. */
    val total: Int = 0,
    val endCursor: String? = null,
    val hasMore: Boolean = false,
    val loadingMore: Boolean = false,
    /** The landed-only opt-out; true is the API's own default. */
    val includePending: Boolean = true,
    val transportFault: TransportFault? = null,
    /**
     * The veiled bodies this reader has chosen to look at, against the
     * marks they chose under. App-wide, so a reveal made in the feed is
     * already made in the thread over it.
     */
    val reveals: Map<String, SensitiveMark> = emptyMap(),
    /**
     * One-shot: a comment or an edit signed on the wizard; shown once,
     * then consumed.
     */
    val commentSigned: Boolean = false,
    /** Reply branches a reader has opened (Q49). */
    val replyThreads: Map<String, ReplyThread> = emptyMap(),
    /**
     * One-shot: the top-level comment a landing has made ready — its branch
     * unfolded down to the comment asked for — for the list to scroll to.
     */
    val landingAt: String? = null,
    /**
     * The borrowed view a signed-out reader reads through: its face leads the
     * guest's foot (ReplyEntry.md:35). Null for a signed-in reader, and when
     * the read failed or the server names none: then the foot stands without it.
     */
    val lender: ActorRef? = null,
    /** Comments the thread holds beside its pages; they stand through [shown]. */
    val aside: List<AsideComment> = emptyList(),
    /** Who is hidden, as the reader's acts left it: [shown] cuts the thread by it. */
    val hides: HiddenView = HiddenView(),
    /** The door that opened the thread at one comment; null when none did. */
    val door: ThreadDoor? = null,
)

/**
 * THE COMMENTS SHEET'S OWN STATE, and the reason it has one.
 *
 * The sheet is the one comments surface (jakob 2026-09-15): the count on
 * a feed card raises the same full-function thread the detail's count
 * does. It was a projection of the detail's state machine — it took
 * `PostDetailUiState` whole — which made it unraisable anywhere the
 * detail was not already loaded.
 *
 * So the thread owns itself. One holder per DESTINATION, keyed by post:
 * a sheet over the feed is not a destination of its own
 * (android/CLAUDE.md "Navigation"), so it cannot have a holder per card
 * — [start] rebinds this one to whichever post's count was tapped, the
 * same way the detail's holder rebinds to whichever post was opened.
 */
@HiltViewModel
class CommentsViewModel @Inject constructor(
    private val content: ContentRepository,
    private val reveals: SensitiveReveals,
    /** The reader's own account state; collected, so a live landing unlocks the doors. */
    private val standing: ReaderStanding,
    /** Whose view a guest borrows, read for the foot's face. */
    private val account: AccountRepository,
    /** Who the reader hides: a hide and its Undo reach the open thread at the tap. */
    private val hidden: HiddenSet,
) : ViewModel() {

    private val _state = MutableStateFlow(CommentsUiState())
    val state = _state.asStateFlow()

    private var postId: String? = null

    private var lenderRead: Job? = null

    /** The reads of the thread bound now: binding another drops them, so none answers into it. */
    private var bound = SupervisorJob(viewModelScope.coroutineContext.job)

    /**
     * ONE READ OF THE THREAD AT A TIME. Each takes its cursor once the one before
     * it has written, so a further page never lands on a list that was replaced
     * while the page was on its way.
     */
    private val turn = Mutex()

    private val reread = ThreadReread(content, _state)

    /** [HiddenSet.changes] as it stood when the rows held were read: behind it, they are stale. */
    private var readAt = 0

    /**
     * The session the surface resolved. Signed out, the borrowed view is read
     * for the foot's face; signed in or resolving, the foot wears none.
     */
    fun onSession(signedIn: Boolean?) {
        // A read still out from a guest moment must not land a face on a
        // reader who has since signed in.
        lenderRead?.cancel()
        if (signedIn != false) {
            _state.update { it.copy(lender = null) }
            return
        }
        lenderRead = viewModelScope.launch {
            val lender = (account.borrowedView() as? Outcome.Success)?.value
            _state.update { it.copy(lender = lender) }
        }
    }

    init {
        viewModelScope.launch {
            reveals.revealed.collect { revealed -> _state.update { it.copy(reveals = revealed) } }
        }
        viewModelScope.launch {
            standing.state.collect { s -> _state.update { it.copy(commentLocked = s == AccountState.APPLICANT) } }
        }
        viewModelScope.launch {
            hidden.view.collect { view -> _state.update { it.copy(hides = view, door = it.door?.knowing(view)) } }
        }
        // THE SERVER TOOK A HIDE OR AN UNHIDE: what it leaves out of the pages and
        // the counts is another set now, so the open thread is read again.
        viewModelScope.launch { hidden.changes.drop(1).collect { onThread {}?.join() } }
    }

    /**
     * A reader chose to look at a veiled body, as it stands right now.
     * The set is app-wide, so the choice follows the content rather than
     * the surface it was made on.
     */
    fun onReveal(nodeId: String, mark: SensitiveMark) = reveals.reveal(nodeId, mark)

    /**
     * Bind to a post's thread. A second raise of the same thread keeps
     * what is already on screen — including branches the reader had
     * unfolded — rather than reading it again.
     */
    fun start(id: String) {
        if (postId == id) {
            // A reading that did not go through is asked again as the thread is raised.
            onThread {}
            return
        }
        postId = id
        bound.cancel()
        bound = SupervisorJob(viewModelScope.coroutineContext.job)
        // The reveals, the lock and the hides are the READER's, not the thread's: each is
        // collected once, so a fresh state here would lose them until the next
        // change — an applicant's `Add a comment` then opened the composer.
        _state.value = CommentsUiState(
            reveals = _state.value.reveals,
            commentLocked = _state.value.commentLocked,
            hides = _state.value.hides,
        )
        read()
    }

    /** The reader's own re-pull, and what a landing fires. */
    fun refresh() = read()

    /**
     * Runs [read] in its turn on the thread bound now. Rows held from before the
     * server took a hide or an unhide are read again first ([ThreadReread]),
     * unless [fresh]: then [read] replaces them itself.
     */
    private fun onThread(fresh: Boolean = false, read: suspend (postId: String) -> Unit): Job? {
        val id = postId ?: return null
        return viewModelScope.launch(bound) {
            turn.withLock {
                val now = hidden.changes.value
                if (!fresh && readAt != now && !_state.value.loading && reread.inPlace(id)) readAt = now
                read(id)
            }
        }
    }

    private fun read(then: (() -> Unit)? = null) {
        onThread(fresh = true) { id ->
            val now = hidden.changes.value
            // The hidden set comes with the first page, as the feed's does; a set
            // that cannot be read holds no thread back.
            val outcome = coroutineScope {
                val set = async { hidden.ensure() }
                content.comments(id, FEED_PAGE_SIZE, null, _state.value.includePending).also { set.await() }
            }
            when (outcome) {
                is Outcome.Success -> {
                    val thread = outcome.value
                    val reached = doorsComments(content, _state.value)
                    readAt = now
                    _state.update {
                        it.copy(
                            loading = false,
                            transportFault = null,
                            comments = thread?.page?.items.orEmpty(),
                            total = thread?.total ?: 0,
                            endCursor = thread?.page?.endCursor,
                            hasMore = thread?.page?.hasNextPage ?: false,
                            // A page is a snapshot, not a live view
                            // (api-spec.md): the refetched thread is a
                            // new set of nodes, so unfolded branches
                            // start over rather than hanging off ids
                            // this page may not carry.
                            replyThreads = emptyMap(),
                            // What a door reached stands on (ReplyEntry.md:67).
                            aside = reached,
                        )
                    }
                    landing.unfoldAgain()
                    then?.invoke()
                }
                // The thread is what failed, so the fault reads where the
                // thread is — inside the sheet, over the surface below.
                else -> _state.update {
                    it.copy(loading = false, transportFault = TransportFault.REFRESH)
                }
            }
        }
    }

    fun loadMore() {
        if (_state.value.loadingMore || !_state.value.hasMore) return
        _state.update { it.copy(loadingMore = true) }
        onThread { id ->
            val s = _state.value
            if (!s.hasMore) {
                _state.update { it.copy(loadingMore = false) }
                return@onThread
            }
            when (val outcome = content.comments(id, FEED_PAGE_SIZE, s.endCursor, s.includePending)) {
                is Outcome.Success -> _state.update {
                    val page = outcome.value?.page
                    it.copy(
                        loadingMore = false,
                        transportFault = null,
                        comments = it.comments.appendPage(page?.items.orEmpty()) { c -> c.id },
                        endCursor = page?.endCursor,
                        hasMore = page?.hasNextPage ?: false,
                    )
                }
                else -> _state.update {
                    it.copy(loadingMore = false, transportFault = TransportFault.APPEND)
                }
            }
        }
    }

    /** A further page of one comment's replies (the expand affordance). */
    fun onLoadMoreReplies(comment: CommentView) = expand(comment.id)

    private fun expand(commentId: String) {
        // Nothing is prefetched (Q49), so the first expand starts from an
        // empty branch and the read fills it.
        val seeded = _state.value.replyThreads[commentId] ?: ReplyThread()
        if (seeded.loading) return
        val asked = seeded.copy(loading = true, failed = false)
        _state.update { it.copy(replyThreads = it.replyThreads + (commentId to asked)) }
        onThread { readBranch(commentId) }
    }

    /** The next page of one comment's branch, in its turn: read on from the branch as it stands then. */
    private suspend fun readBranch(commentId: String) {
        val s = _state.value
        val seeded = s.replyThreads[commentId] ?: ReplyThread()
        val outcome = content.commentReplies(commentId, FEED_PAGE_SIZE, seeded.endCursor, s.includePending)
        val branch = when (outcome) {
            is Outcome.Success -> ReplyThread(
                items = seeded.items.appendPage(outcome.value.items) { c -> c.id },
                endCursor = outcome.value.endCursor,
                hasMore = outcome.value.hasNextPage,
            )
            else -> seeded.copy(loading = false, failed = true)
        }
        _state.update { it.copy(replyThreads = it.replyThreads + (commentId to branch)) }
    }

    /**
     * A comment or an edit came back signed from the composer.
     *
     * The thread refetches rather than merging the new entry into the
     * page it already holds: a page is a snapshot, not a live view
     * (api-spec.md), and the refetched page is what carries the pending
     * marker the fresh write wears.
     *
     * SHOW THE CONTENT THEY JUST WROTE (jakob 2026-09-15). A reply lands
     * one level down, behind its parent's collapsed count — so a
     * refetch alone would land the reader on a thread that looks
     * unchanged. [parentCommentId] names the comment it hangs under, and
     * that branch unfolds as the page arrives. Null is a comment on the
     * post itself, which is already at the top level.
     */
    fun onCommentLanded(parentCommentId: String?) {
        _state.update { it.copy(commentSigned = true) }
        read(then = { parentCommentId?.let(::expand) })
    }

    fun onCommentSignedShown() = _state.update { it.copy(commentSigned = false) }

    /** Opening the thread landed on one comment (Saved.md); see [CommentLanding]. */
    internal val landing = CommentLanding(content, _state, { read -> onThread(read = read) }, ::readBranch)
}
