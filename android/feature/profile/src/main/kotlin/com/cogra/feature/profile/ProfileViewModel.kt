package com.cogra.feature.profile

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.EdgeSighting
import com.cogra.domain.AccountState
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostView
import com.cogra.domain.ProfileComment
import com.cogra.domain.ProfileFigures
import com.cogra.domain.ProfileView
import com.cogra.domain.RecordRow
import com.cogra.domain.history.SeenTracker
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.profile.over
import com.cogra.domain.profile.wearing
import com.cogra.domain.repo.AccountRepository
import com.cogra.domain.repo.ProfileRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * The profile's tab row (`CHRONICLE_TABS`; Profile.md:21) and what stands
 * below it: Posts the person's post cards (ProfilePosts.md:3), Comments their
 * comment cards (ProfileComments.md:3), and the right-most, Everything, the
 * chronicle of all their acts (Profile.md:23). Every profile lands on
 * Posts, from any door, the reader's own and another's (Profile.md:25,
 * ProfileOther.md:21, ProfilePosts.md:5, ProfilePostsOwn.md:3).
 */
enum class ProfileTab(val id: String) {
    POSTS("posts"),
    COMMENTS("comments"),
    EVERYTHING("everything"),
}

data class ProfileUiState(
    /** The handle the page was opened by; null on the reader's own root, which asks for none. */
    val asked: String? = null,
    val loading: Boolean = true,
    /** The read in flight, not the empty screen (PostDetail's twin field). */
    val refreshing: Boolean = false,
    val notFound: Boolean = false,
    /** Full-screen only in the nothing-loaded state (the shared rule). */
    val transportFailed: Boolean = false,
    val profile: ProfileView? = null,
    /** The profile belongs to the signed-in viewer — edit unlocks. */
    val own: Boolean = false,
    /** The viewer is an applicant — the invites entry and a comment's Reply lock. */
    val applicant: Boolean = false,
    /**
     * This is the member who vouched the viewer in, and the pair is still
     * incomplete: the anchor opens the vouch-back (ProfileOther.md:35) —
     * the card put away or not (VouchBack.md:51).
     */
    val vouchesBack: Boolean = false,
    /** The lit tab: Posts on landing, "AND NEVER it lands on Everything or Comments" (ProfileOther.md:21). */
    val tab: ProfileTab = ProfileTab.POSTS,
    /** Everything's chronicle acts in the server's order, the settling posts and comments first. */
    val rows: List<RecordRow> = emptyList(),
    /** The posts view's cards, in the order the read serves. */
    val posts: List<PostView> = emptyList(),
    /** The comments view's cards, in the order the read serves. */
    val comments: List<ProfileComment> = emptyList(),
    /** A page of the standing tab's list is on its way. */
    val rowsLoading: Boolean = false,
    /** A further page failed — the tail shows `Couldn't load more` with Retry. */
    val pageFailed: Boolean = false,
    /**
     * The reader's pull did not arrive while the standing tab lists something
     * (Profile.md:99, ProfileOther.md:113, ProfilePosts.md:33,
     * ProfileComments.md:37): the tab's `refreshFault` stands above its first
     * card or act, what is shown stays, and it goes once a refresh arrives.
     */
    val pullFailed: Boolean = false,
    val endCursor: String? = null,
    val hasMore: Boolean = false,
    /**
     * The header's figures (`ProfileFigures`; Q35, bundles, never
     * records); null until read, and kept
     * through a failed re-read.
     */
    val figures: ProfileFigures? = null,
    /**
     * A profile change closed on while it signs, and what became of it: the
     * line under one's own head (Profile.md:99-101). Folded in by the route
     * from [ProfileChanges], which outlives the edit that began it.
     */
    val changeLine: ProfileChangeLine? = null,
) {
    /**
     * Nobody by this name, or no answer with nothing held: there is no profile
     * to read. No answer stays the last one while Retry reads (ProfileUnreachable.md:19).
     */
    val unread: Boolean get() = (notFound && !loading) || (transportFailed && profile == null)

    /**
     * The handle the header is titled with: the person's (ProfileOther.md:3), none on
     * a deleted account (ProfileDeleted.md:9), and on a page with no profile to read
     * the one that was asked for (ProfileUnreachable.md:5, ProfileNotFound.md:5).
     */
    val titleHandle: String? get() = if (unread) asked else profile?.takeUnless { it.deleted }?.handle

    /** How many cards or acts the standing tab lists. */
    val listed: Int
        get() = when (tab) {
            ProfileTab.POSTS -> posts.size
            ProfileTab.COMMENTS -> comments.size
            ProfileTab.EVERYTHING -> rows.size
        }
}

private const val PAGE = 20

/**
 * One profile — the viewer's own (null handle) or any actor's by handle —
 * with the list its tab row stands over: the person's posts and comments as
 * the feed's own cards, and the authored chronicle on Everything (roadmap
 * "Slice 2.1": the honest labelled history).
 *
 * Opening someone else's profile adds the profile to the reader's History
 * ("WHEN a profile opens -> the profile joins History", History.md:11) —
 * a page event, reported to the [SeenTracker] the moment the profile is
 * read, and sent at once: the opening is its own checkpoint. The profile
 * alone: its posts and comments join only as the reader scrolls each fully
 * into view ([onCardsSeen]). The reader's own profile is not reported — it
 * is where History's own door stands (ProfileOwnMenu.md:3, :15), and a
 * reader who has seen nothing must still find History empty there.
 *
 * The lit tab is the destination's saved state ([saved]): each opening is a
 * fresh back-stack entry and lands on Posts, a return to the entry finds the
 * tab it was left on (ProfilePosts.md:77), and a process the OS ended in the
 * background restores it (design/readme.md §4, "restores by the platform's
 * convention — Android's saved state").
 *
 * THE HEAD WEARS A CHANGE THIS DEVICE SIGNED FROM ITS FIRST FRAME
 * (ProfileEditSeal.md:45, AvatarSeal.md:37, Profile.md:97): the profile under
 * the edit keeps its head, and a change taken since lays what was signed over
 * it ([SignedProfile]) until the return's read answers, so the values from
 * before the edit never stand under the snackbar.
 */
@HiltViewModel
class ProfileViewModel @Inject constructor(
    private val saved: SavedStateHandle,
    private val profiles: ProfileRepository,
    private val account: AccountRepository,
    private val seenTracker: SeenTracker,
    private val signed: SignedProfile,
) : ViewModel() {

    private val _state = MutableStateFlow(
        ProfileUiState(tab = saved.get<String>(TAB)?.let(::tabById) ?: ProfileTab.POSTS),
    )
    val state = _state.asStateFlow()

    private var handle: String? = null
    private var started = false

    /** The profile as the last read served it, before anything signed is laid over it. */
    private var read: ProfileView? = null

    init {
        // A change laid or let go while the profile stands — taken under the
        // edit it opened, or dropped with the account — re-dresses the head
        // the screen holds, so the return draws it from its first frame.
        viewModelScope.launch {
            signed.laid.collect { laid ->
                val held = read ?: return@collect
                _state.update { it.copy(profile = held.wearing(laid.over(held.id))) }
            }
        }
    }

    /** The standing tab's read: a tab switch cancels it, so an old tab's page never lands on the new one. */
    private var rowsJob: Job? = null

    /** Route entry: null opens the viewer's own profile. */
    fun start(handle: String?) {
        if (started) return
        started = true
        this.handle = handle
        _state.update { it.copy(asked = handle) }
        refresh()
    }

    fun refresh() = reread(quiet = false)

    /**
     * A return from a taken edit or a changed handle: the profile "reads
     * profile.identity's facts again beneath them" (Profile.md:97) — quietly;
     * the platform's refresh indicator is the pull's (Profile.md:93).
     */
    fun onReturn() = reread(quiet = true)

    private fun reread(quiet: Boolean) {
        // PostDetailViewModel's twin: a profile already on screen keeps
        // its content and shows the pull indicator; only the
        // nothing-loaded state goes full-screen (the shared degrade
        // rule this mirrors).
        _state.update { it.copy(loading = it.profile == null, refreshing = it.refreshing || !quiet) }
        viewModelScope.launch {
            val read = readProfile(pulled = !quiet) ?: return@launch
            loadRows(reset = true, pulled = !quiet)
            loadFigures(read.id)
        }
    }

    /** One read of the profile this screen is on, folded into state. */
    private suspend fun readProfile(pulled: Boolean): ProfileView? {
        val viewer = when (val outcome = account.me()) {
            is Outcome.Success -> outcome.value
            is Outcome.Refused -> null
            is Outcome.Failed -> null
        }
        val target = handle
        // Marked before the read leaves: only a read asked after a change was
        // taken confirms it.
        val asked = signed.asked()
        return when (val outcome = if (target == null) profiles.myProfile() else profiles.profileByHandle(target)) {
            is Outcome.Success -> {
                val profile = outcome.value
                if (profile == null) {
                    _state.update { it.copy(loading = false, refreshing = false, notFound = true) }
                    null
                } else {
                    val own = viewer != null && viewer.id == profile.id
                    // The server is the truth about the profile: its answer
                    // replaces what was signed before this read was asked, and
                    // the head wears only what was taken since.
                    signed.answered(asked, profile.id)
                    read = profile
                    _state.update {
                        it.copy(
                            loading = false,
                            refreshing = false,
                            notFound = false,
                            transportFailed = false,
                            profile = profile.wearing(signed.laid.value.over(profile.id)),
                            own = own,
                            applicant = viewer?.accountState == AccountState.APPLICANT,
                            vouchesBack = viewer?.accountState == AccountState.MEMBER &&
                                viewer.invitedBy?.id == profile.id &&
                                !viewer.hasReciprocated,
                        )
                    }
                    if (target != null && !own) {
                        seenTracker.saw(listOf(profile.id))
                        seenTracker.flush()
                    }
                    profile
                }
            }
            is Outcome.Refused -> {
                // The own-profile read refused: the session is gone; the
                // auth-state holder navigates.
                _state.update { it.copy(loading = false, refreshing = false, notFound = true) }
                null
            }
            is Outcome.Failed -> {
                // The fault reflects the last completed fetch: loaded
                // content stays; only the nothing-loaded state goes
                // full-screen (the shared degrade rule).
                _state.update { it.readFailed(pulled) }
                null
            }
        }
    }

    /**
     * ONLY THE LIST BELOW THE TAB ROW CHANGES (ProfilePosts.md:35): the
     * header stays as it was, and the new tab reads its own list from its
     * first page — Everything's chronicle first read here, never on the
     * landing. A tap on the standing tab changes nothing (:45). The tab
     * chosen is kept in the entry's saved state.
     */
    fun onTabChange(tab: ProfileTab) {
        if (tab == _state.value.tab) return
        saved[TAB] = tab.id
        _state.update {
            it.copy(
                tab = tab,
                rows = emptyList(),
                posts = emptyList(),
                comments = emptyList(),
                endCursor = null,
                hasMore = false,
                pageFailed = false,
                pullFailed = false,
            )
        }
        loadRows(reset = true)
    }

    fun onLoadMore() = loadRows(reset = false)

    /**
     * RETRY ASKS AGAIN FOR THE PAGE THAT DID NOT ARRIVE (ProfileMoreFailed.md):
     * the first page when nothing has landed yet, else the next one.
     */
    fun onRetryPage() {
        val s = _state.value
        loadRows(reset = s.listed == 0 && s.endCursor == null)
    }

    /**
     * What the list reports as the reader sees it: post and comment cards
     * that stood fully in the viewport (History.md:11), tall cards whose two
     * edges have each been on screen (:13), and the reading's pause, which
     * sends them.
     */
    val seen = ProfileSeen(
        onCardsSeen = { nodeIds -> seenTracker.saw(nodeIds) },
        onCardEdgesSeen = { sightings: List<EdgeSighting> ->
            sightings.forEach { seenTracker.sawEdges(it.nodeId, top = it.top, bottom = it.bottom) }
        },
        onCheckpoint = { seenTracker.flush() },
    )

    /**
     * The header's figures, read beside the list. A failed read leaves
     * the figures as they were: the header draws what it has, never a false
     * zero.
     */
    private fun loadFigures(actorId: String) {
        viewModelScope.launch {
            val figures = (profiles.figures(actorId) as? Outcome.Success)?.value ?: return@launch
            _state.update { it.copy(figures = figures) }
        }
    }

    private fun loadRows(reset: Boolean, pulled: Boolean = false) {
        val s = _state.value
        val author = s.profile?.id ?: return
        if (reset) {
            rowsJob?.cancel()
        } else if (rowsJob?.isActive == true || !s.hasMore) {
            return
        }
        val after = if (reset) null else s.endCursor
        _state.update { it.copy(rowsLoading = true, pageFailed = false) }
        val pull = pulled && reset
        rowsJob = viewModelScope.launch {
            when (s.tab) {
                ProfileTab.POSTS -> land(profiles.profilePosts(author, after), reset, pull) { page ->
                    copy(posts = joined(posts, page.items, reset) { it.id })
                }
                ProfileTab.COMMENTS -> land(profiles.profileComments(author, after), reset, pull) { page ->
                    copy(comments = joined(comments, page.items, reset) { it.comment.id })
                }
                // A settling entry and the record it lands as share a key, so
                // a page that serves the record after the held settling copy
                // keeps the one row; a pull replaces the list.
                ProfileTab.EVERYTHING -> land(profiles.chronicle(author, PAGE, after), reset, pull) { page ->
                    copy(rows = joined(rows, page.items, reset) { it.id })
                }
            }
        }
    }

    /**
     * One page of the standing tab's list, folded in: its items, its cursor, or
     * the failed tail. A first page that arrives is the refresh arriving, so a
     * pull's line goes with it; a pull's first page that does not arrive over a
     * listing tab is the pull's line above the list, never the next page's.
     */
    private fun <T> land(
        outcome: Outcome<Page<T>>,
        reset: Boolean,
        pulled: Boolean,
        into: ProfileUiState.(Page<T>) -> ProfileUiState,
    ) {
        when (outcome) {
            is Outcome.Success -> _state.update {
                it.into(outcome.value).copy(
                    rowsLoading = false,
                    endCursor = outcome.value.endCursor,
                    hasMore = outcome.value.hasNextPage,
                    pullFailed = it.pullFailed && !reset,
                )
            }
            // The rows already on screen stay as they were, readable and live
            // (ProfileMoreFailed.md:7), and so does their cursor; a first page
            // that fails stands the same quiet row with Retry where the list
            // would have.
            is Outcome.Refused, is Outcome.Failed -> _state.update {
                if (pulled && it.pullFaultStands()) {
                    it.copy(rowsLoading = false, pullFailed = true)
                } else {
                    it.copy(rowsLoading = false, pageFailed = true)
                }
            }
        }
    }

    private companion object {
        /** The lit tab's id in the entry's saved state. */
        const val TAB = "profile_tab"
    }
}

/**
 * WHERE A FAILED PULL SAYS ITS LINE: over a tab that lists something
 * (Profile.md:99, ProfileOther.md:113, ProfilePosts.md:33, ProfileComments.md:37
 * — each "GIVEN … stand on screen"). An empty tab's failed pull is unruled and
 * the boards draw no line there; the day it is ruled to show, this returns
 * `true` and the line stands over the empty tab too.
 */
internal fun ProfileUiState.pullFaultStands(): Boolean = listed > 0

/** The profile's own read did not arrive: a pull over a listing tab says so above the list. */
private fun ProfileUiState.readFailed(pulled: Boolean): ProfileUiState = copy(
    loading = false,
    refreshing = false,
    transportFailed = profile == null,
    pullFailed = pullFailed || (pulled && pullFaultStands()),
)

/** The tab a saved id names; an id no tab carries any more names none. */
private fun tabById(id: String): ProfileTab? = ProfileTab.entries.firstOrNull { it.id == id }

/**
 * A page joined to the list: a first page replaces it; a further page joins
 * below it, any item it already holds skipped — a thing that lands between two
 * fetches can move below the cursor the walk resumes from (web's
 * `appendDeduped`). A key is never held twice, not even within one page: the
 * list's lazy keys must be unique, and a settling entry and the record it lands
 * as share one.
 */
private fun <T> joined(current: List<T>, page: List<T>, reset: Boolean, key: (T) -> String): List<T> {
    if (reset) return page.distinctBy(key)
    val held = current.mapTo(HashSet(), key)
    return current + page.filterNot { key(it) in held }.distinctBy(key)
}
