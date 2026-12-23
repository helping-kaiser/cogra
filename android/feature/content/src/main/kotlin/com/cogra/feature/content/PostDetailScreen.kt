package com.cogra.feature.content

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.pullToRefresh
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.ActorChip
import com.cogra.core.designsystem.CograSnackbarHost
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.EdgeSighting
import com.cogra.core.designsystem.ErrorLine
import com.cogra.core.designsystem.LocalCardSettling
import com.cogra.core.designsystem.NameInText
import com.cogra.core.designsystem.NodeSnackbarVisuals
import com.cogra.core.designsystem.PendingMarker
import com.cogra.core.designsystem.ProvideRowLineSlot
import com.cogra.core.designsystem.RowLine
import com.cogra.core.designsystem.RowLineSlotLines
import com.cogra.core.designsystem.SeenCardsEffect
import com.cogra.core.designsystem.SelectableNames
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.rememberRowLineSlot
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograOverflowMenu
import com.cogra.core.designsystem.v2.atom.EmptyState
import com.cogra.core.designsystem.v2.atom.LoadingState
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.core.designsystem.v2.atom.RefreshFault
import com.cogra.core.designsystem.v2.atom.RetriedFault
import com.cogra.core.designsystem.v2.media.CoverKind
import com.cogra.core.designsystem.v2.media.CoveringLayersHost
import com.cogra.core.designsystem.v2.media.CoversSurface
import com.cogra.core.designsystem.v2.media.DetailClip
import com.cogra.core.designsystem.v2.media.LocalCoveringLayers
import com.cogra.core.designsystem.v2.media.MediaItem
import com.cogra.core.designsystem.v2.media.MediaViewer
import com.cogra.core.designsystem.v2.media.SensitiveVeil
import com.cogra.core.designsystem.v2.media.SurfaceCover
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.CommentView
import com.cogra.domain.LicenseChoice
import com.cogra.domain.PostView
import com.cogra.domain.content.SensitiveMark
import com.cogra.domain.content.isRevealed
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.removal.RemovalKind
import com.cogra.domain.removal.payloadRemoved
import com.cogra.domain.saved.SavedWrites
import com.cogra.domain.score.TraceThingKind
import com.cogra.domain.stance.StanceTarget
import com.cogra.feature.content.R
import com.cogra.feature.content.reply.ReplyTarget
import com.cogra.feature.content.reply.ReplyTargetKind
import com.cogra.feature.saved.SavedHost
import com.cogra.feature.saved.asHiddenPerson
import com.cogra.feature.saved.rememberHiddenSet
import com.cogra.feature.saved.rememberSavedHost
import com.cogra.feature.saved.rememberSavedWrites
import com.cogra.feature.stance.StanceControlRoute
import kotlinx.coroutines.launch

@Composable
fun PostDetailRoute(
    postId: String,
    /** The viewer's account id; gates the edit affordance to the creator. */
    viewerId: String?,
    /** Null while the auth phase resolves; the comment/join affordances wait. */
    signedIn: Boolean?,
    onEdit: (String) -> Unit,
    /**
     * The reply wizard, pinned to what it answers — the post for
     * `ReplyEntry` 7, the comment for `ReplyEntry` 5. The target is
     * built here rather than by the caller because this is where the
     * thread's own words are.
     */
    onReply: (ReplyTarget) -> Unit,
    /** `ReplyMedia` 6 — `CommentEdit`, on an own comment. */
    onEditComment: (commentId: String, parentTitle: String) -> Unit,
    onOpenActor: (String) -> Unit,
    /**
     * A person tapped inside the comments sheet — its own door, so the
     * profile it opens can name the sheet as the way back (`Back to the
     * comments`, ProfileOther.md:73). Null routes it through [onOpenActor].
     */
    onOpenCommentActor: ((String) -> Unit)? = null,
    /**
     * A tag tapped inside the comments sheet — a comment's chip or a tag row of
     * its tags-and-references sheet — its own door, so the tag's page names the
     * sheet as the way back (`Back to the comments`, TagPage.md:91; seam 633
     * point 2). Null routes it through [onOpenTopic], the post's own door.
     */
    onOpenCommentTopic: ((String) -> Unit)? = null,
    /** A post opened from inside the comments sheet (`Back to the comments`, PostDetail.md:75); null: [onOpenPost]. */
    onOpenCommentPost: ((String) -> Unit)? = null,
    /** A post cited from the tags-and-references sheet. */
    onOpenPost: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    /** The Reference affordance (D20): compose a post citing this node. */
    onReference: (String) -> Unit,
    onSignInOrJoin: () -> Unit,
    onBack: () -> Unit,
    refreshSignal: Boolean = false,
    onRefreshSignalConsumed: () -> Unit = {},
    /**
     * THE SHEET'S OWN RETURN, not the detail's (jakob 2026-09-15). The
     * thread is the same sheet the feed raises, so a comment coming back
     * signed is answered by the sheet on either surface and this screen
     * only passes the two values through: where the reader was, and
     * which comment the new reply hangs under.
     */
    commentsReturn: CommentsReturn = CommentsReturn(),
    onCommentsReturnConsumed: () -> Unit = {},
    /** The reader's place, on the way out to a composer. */
    onCommentsDepart: (CommentsScroll) -> Unit = {},
    /** The deletion band, while the account's confirmed deletion is in its grace (`FeedDeleting.md:3`). */
    deletionBand: @Composable () -> Unit = {},
    /**
     * The guest gate: non-null means the reader is signed out, and the menu's
     * Report row raises it instead of the confirm (ReportConfirm.md:21).
     */
    onRequireAccount: (() -> Unit)? = null,
    /** Where the reader came from, which the back arrow names (`saved` reads `Back to Saved`). */
    from: String? = null,
    /** A comment to land on: the thread opens over the post, scrolled to it. */
    landOn: String? = null,
    /** The thread stands raised over the post from the first frame, landed on nothing ([PostDetailScreen]). */
    threadUp: Boolean = false,
    /** The landing opens the reply composer aimed at that comment (a comment card's glyph). */
    aimReply: Boolean = false,
    /** Just signed here (`ComposeLanded`): the snackbar says so once. */
    published: Boolean = false,
    /** Opened by the reader's own edit, taken from a card: the edit lands at once (EditCompose.md:133). */
    edited: Boolean = false,
    viewModel: PostDetailViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(postId) { viewModel.start(postId, landOn, edited, opensAsLanding = published || edited) }
    DetailSignals(refreshSignal, onRefreshSignalConsumed, commentsReturn.landed, viewModel)
    // THE PULL REACHES BOTH OWNERS. The thread is the sheet's and the count
    // on the affordance row is this screen's, so one re-pull has to say so
    // twice — otherwise the reader pulls, opens the thread, and reads the
    // page from before the pull.
    var threadToken by remember { mutableIntStateOf(0) }
    // THE PAGE'S REMOVAL, for the post's ⋮ and every comment's in the thread
    // over it: one in flight at a time, and every node drawn through its marks.
    ProvideRemoval {
        PostDetailScreen(
            state = state,
            viewerId = viewerId,
            published = published,
            deletionBand = deletionBand,
            onRefresh = {
                threadToken++
                viewModel.refresh()
            },
            onSwapToNewer = viewModel::swapToNewer,
            onReveal = viewModel::onReveal,
            onEdit = onEdit,
            onOpenActor = onOpenActor,
            onOpenPost = onOpenPost,
            onOpenTopic = onOpenTopic,
            onReference = onReference,
            onShare = { id -> context.sharePost(viewModel.shareUrl(id)) },
            onBack = onBack,
            reportSheet = reportDoor(onRequireAccount, "detail_report_sheet", POST_DETAIL / "reportSheet"),
            stanceControl = nodeStanceControl,
            commentsSheet = { onDismiss ->
                DetailThread(
                    postId = postId,
                    post = state.post,
                    viewerId = viewerId,
                    signedIn = signedIn,
                    onDismiss = onDismiss,
                    onReply = onReply,
                    onEditComment = onEditComment,
                    onOpenActor = onOpenCommentActor ?: onOpenActor,
                    onOpenTopic = onOpenCommentTopic ?: onOpenTopic,
                    onOpenPost = onOpenCommentPost ?: onOpenPost,
                    onReference = onReference,
                    onSignInOrJoin = onSignInOrJoin,
                    onDepart = onCommentsDepart,
                    commentsReturn = commentsReturn,
                    onReturnConsumed = onCommentsReturnConsumed,
                    refreshToken = threadToken,
                    landOn = landOn,
                    aimReply = aimReply,
                    onRequireAccount = onRequireAccount,
                )
            },
            saved = rememberSavedWrites(),
            hidden = rememberHiddenSet(),
            onRequireAccount = onRequireAccount,
            backDescription = postOriginBack(from),
            landOn = landOn,
            threadUp = threadUp,
            // THE READER'S OWN LANDING COUNTS FOR NOTHING (jakob 2026-12-16, PageLanding.kt).
            seen = rememberPageSeenReports(viewModel, ownEditReturned = refreshSignal),
        )
    }
}

/**
 * The `from` a post opened from `postDetail.refsSheet` over the stream carries
 * (`Back to the stream`, PostDetail.md:75).
 */
const val POST_FROM_STREAM = "stream"

/**
 * The `from` a post opened from a post's own `postDetail.refsSheet` or
 * `postDetail.citedBySheet` carries (`Back to the post`; Reel.md:247).
 */
const val POST_FROM_POST = "post"

/** The `from` a post opened inside the comments sheet carries (`Back to the comments`, PostDetail.md:75). */
const val POST_FROM_COMMENTS = "comments"

/** The `from` a search result opens a post with (`Back to the search`). */
const val POST_FROM_SEARCH = "search"

/** The `from` the composer's already-published marker opens a post with (`Back to your draft`, PostDetail.md:81). */
const val POST_FROM_DRAFT = "draft"

/** The `from` the reader's own profile opens a post with (`Back to your profile`, ProfilePosts.md:49). */
const val POST_FROM_OWN_PROFILE = "profile"

/** The `from` a card on Saved opens a post with (`Back to Saved`). */
const val POST_FROM_SAVED = "saved"

/** The `from` a card on History opens a post with (`Back to History`). */
const val POST_FROM_HISTORY = "history"

/** The `from` a notification opens a post with (`Back to Notifications`). */
const val POST_FROM_NOTIFICATIONS = "notifications"

/**
 * The `from` a card on a tag's page opens a post or a comment with (`Back to
 * #name`, PostDetail.md:75: "a comment card on a list taking its list's own
 * label"; Reel.md:259 for the stream holding one clip).
 */
fun postFromTag(name: String): String = "$POST_FROM_TAG_PREFIX$name"

private const val POST_FROM_TAG_PREFIX = "tag:"

/** The `from` another's profile opens a post with (`Back to the profile`, ProfilePosts.md:47): web's `u:<handle>`. */
fun postFromProfile(handle: String): String = "u:$handle"

/** The origins with a noun of their own; a profile and a tag carry theirs behind a prefix. */
private val ORIGIN_NOUNS: Map<String?, Int> = mapOf(
    POST_FROM_SAVED to R.string.content_back_saved,
    POST_FROM_HISTORY to R.string.content_back_history,
    POST_FROM_NOTIFICATIONS to R.string.content_back_notifications,
    // A result opened from a standing search (PostDetail's origin nouns; Explore.md:19).
    POST_FROM_SEARCH to R.string.content_back_search,
    POST_FROM_DRAFT to R.string.content_back_draft,
    POST_FROM_OWN_PROFILE to R.string.content_back_own_profile,
    POST_FROM_STREAM to R.string.content_back_stream,
    POST_FROM_COMMENTS to R.string.content_back_comments,
    POST_FROM_POST to R.string.content_trace_back_post,
)

/**
 * The origin-naming table (`Back to Saved`, `Back to Notifications`); null where
 * no origin is named. The stream holding one clip names where its door stood by
 * the same table (Reel.md:247). The page that opens as the landing after an
 * edit begun elsewhere than `postDetail.menuSheet` names where the edit began
 * by it too, `Back to History` or `Back to Saved` among them: the edit's return
 * hands that screen's `from` to the landing (PostDetail.md:75,
 * PostDetailVideo.md:67; jakob 2026-12-17).
 */
@Composable
internal fun postOriginBack(from: String?): String? = when {
    from in ORIGIN_NOUNS -> stringResource(ORIGIN_NOUNS.getValue(from))
    from != null && from.startsWith("u:") -> stringResource(R.string.content_back_profile)
    from != null && from.startsWith(POST_FROM_TAG_PREFIX) ->
        stringResource(R.string.content_reel_back_tag, from.removePrefix(POST_FROM_TAG_PREFIX))
    else -> null
}

/**
 * The back arrow's spoken name: the origin's when one is named, else the
 * feed's, which the origin table gives to a post opened from the feed and to
 * one opened from a link (design/readme.md; PostDetail.md:75).
 */
@Composable
private fun backLabel(named: String?): String = named ?: stringResource(R.string.content_trace_back_feed)

/** The thread the detail raises over the post: the same sheet the feed raises. */
@Composable
internal fun DetailThread(
    postId: String,
    post: PostView?,
    viewerId: String?,
    signedIn: Boolean?,
    onDismiss: () -> Unit,
    onReply: (ReplyTarget) -> Unit,
    onEditComment: (commentId: String, parentTitle: String) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenPost: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    onReference: (String) -> Unit,
    onSignInOrJoin: () -> Unit,
    onDepart: (CommentsScroll) -> Unit,
    commentsReturn: CommentsReturn,
    onReturnConsumed: () -> Unit,
    refreshToken: Int,
    landOn: String?,
    aimReply: Boolean,
    onRequireAccount: (() -> Unit)?,
) {
    CommentsSheetRoute(
        postId = postId,
        viewerId = viewerId,
        signedIn = signedIn,
        onDismiss = onDismiss,
        onReply = { request ->
            val target = request.comment?.asReplyTarget(request.postId) ?: post?.asReplyTarget()
            target?.let(onReply)
        },
        onEditComment = { commentId -> onEditComment(commentId, post?.title?.value.orEmpty()) },
        onOpenActor = onOpenActor,
        onOpenTopic = onOpenTopic,
        onOpenPost = onOpenPost,
        onReference = onReference,
        onSignInOrJoin = onSignInOrJoin,
        onDepart = onDepart,
        commentsReturn = commentsReturn,
        onReturnConsumed = onReturnConsumed,
        refreshToken = refreshToken,
        stanceControl = { target, tag, node ->
            StanceControlRoute(target = StanceTarget.Node(target), testTagPrefix = tag, node = node)
        },
        landOn = landOn,
        aimReply = aimReply,
        onRequireAccount = onRequireAccount,
    )
}

/**
 * THE SHEET'S TWO-VALUE RETURN (jakob 2026-09-15).
 *
 * A composer is a destination and the thread is not, so signing one
 * comes back to a sheet that has to be drawn again from nothing. "A
 * reply landed" cannot draw it: the reader has to find themselves where
 * they were, looking at what they just wrote — which sits one level
 * down, behind a count that was collapsed when they left.
 *
 * So the return carries both: [scroll] puts the thread back where it
 * stood, and [parentCommentId] names the branch that unfolds so the new
 * reply is on screen wearing its pending marker. Null [parentCommentId]
 * alongside a landing is a comment on the post itself, already at the
 * top level.
 *
 * [landed] is the third fact and not one of the two: it says whether
 * anything was signed at all. The place comes back from a composer the
 * reader ABANDONED too — leaving one should not cost them their place —
 * and only a landing earns the refetch and the confirmation.
 */
data class CommentsReturn(
    val scroll: CommentsScroll? = null,
    val landed: Boolean = false,
    val parentCommentId: String? = null,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PostDetailScreen(
    state: PostDetailUiState,
    viewerId: String?,
    onRefresh: () -> Unit,
    /** A reader chose to look at one veiled body, as it stands. */
    onReveal: (String, SensitiveMark) -> Unit,
    onEdit: (String) -> Unit,
    /** The reader tapped the newer-version line ([PostDetailUiState.newer]). */
    onSwapToNewer: () -> Unit = {},
    onOpenActor: (String) -> Unit,
    /** A post cited from the tags-and-references sheet. */
    onOpenPost: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    onReference: (String) -> Unit,
    /** Hands this post to the platform's own share sheet. */
    onShare: (String) -> Unit,
    onBack: () -> Unit,
    /**
     * The stance control the post carries (design.md §6), handed the
     * control's data-node, which the card's row names.
     */
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit = { _, _, _ -> },
    /**
     * THE THREAD, WHICH THIS SCREEN NO LONGER OWNS. The sheet is the one
     * comments surface and holds its own state, so the detail supplies
     * only the affordance that raises it and the slot it stands in —
     * exactly what the feed supplies.
     */
    commentsSheet: @Composable (onDismiss: () -> Unit) -> Unit = {},
    deletionBand: @Composable () -> Unit = {},
    /**
     * THE REPORT'S CONFIRM, `postDetail.reportSheet` (ReportConfirm.md) — or
     * a guest's join prompt ([reportDoor]) — over this page, handed the
     * page's own snackbar for its aftermath.
     */
    reportSheet: ReportSheetSlot = { _, _, _ -> },
    /** The app's one Saved overlay, which the menu saves through; null stands its Save row inert. */
    saved: SavedWrites? = null,
    /** The guest gate a signed-out reader's Save opens; null when signed in. */
    onRequireAccount: (() -> Unit)? = null,
    /**
     * The back arrow's spoken name: where the reader came from, by the
     * origin-naming table (`Back to Saved` from a Saved row). Null reads the
     * plain `Back`.
     */
    backDescription: String? = null,
    /**
     * A comment to land on (Saved.md "tap a comment's row"): the thread
     * stands raised over the post from the first frame.
     */
    landOn: String? = null,
    /**
     * The thread stands raised over the post from the first frame with no
     * comment to land on: a reply's restore returning over the post
     * (ReplySealKeyAbsent.md:7, Restore.md:39).
     */
    threadUp: Boolean = false,
    /**
     * The reader's hidden set, which the menu hides through; null stands its
     * Hide row inert. HIDING KEEPS THE READER ON THE POST (ReaderPostMenu.md:15):
     * the person leaves the feed, never this page.
     */
    hidden: HiddenSet? = null,
    /**
     * The post was just signed here (`ComposeLanded`): the page opens wearing
     * Still settling and says so once on its snackbar.
     */
    published: Boolean = false,
    /** Where the post block, once seen on this page, is reported (History.md:5). */
    seen: PageSeenReports = PageSeenReports(),
) {
    // THE POST AS THIS DEVICE KNOWS IT NOW: a removal taken here — or on any
    // surface since this page was read — stands as its mark in place.
    val post = rememberMarked(state.post)
    // THE ANSWER NO IS THE WHOLE SCREEN (PostNotFound.md:3, CommentNotFound.md:3):
    // nothing on it retries and nothing on it acts on a post (:7) — no ⋮, no
    // pull, no thread — even over a post this device still holds from before.
    val unresolved = state.unresolved
    val snackbar = remember { SnackbarHostState() }
    // THE PAGE'S SNACKBAR (`postDetail.snackbar`): the scope is the screen's,
    // so a confirmation outlives the sheet that raised it.
    val scope = rememberCoroutineScope()
    val notify: (String) -> Unit = { text ->
        scope.launch { snackbar.showSnackbar(NodeSnackbarVisuals(text, POST_DETAIL / "snackbar")) }
    }
    LandedSnackbar(published, notify)
    // THE MENU SAVES THROUGH THE ONE OVERLAY AND HIDES THROUGH THE ONE SET, its
    // aftermath on this page's snackbar — `Undo` on `postDetail.snackbar.action`.
    val savedHost = rememberSavedHost(saved, snackbar, POST_DETAIL / "snackbar", onRequireAccount, hidden)
    // Which post's report confirm is up — the post the page is reading.
    var reportFor by remember { mutableStateOf<String?>(null) }
    // THE LICENSE IS NEVER A STATE OF THE CARD (`ReaderPostMenu.jsx:27-29`):
    // one sheet for the screen, raised by the menu row that asked for it.
    // This screen's only such row is the post's own, in the top bar; a
    // comment's is the thread's, and rides the thread.
    var licenseShown by remember { mutableStateOf<LicenseChoice?>(null) }
    var removeOpen by remember { mutableStateOf(false) }
    var reading by remember { mutableStateOf<Reading?>(null) }
    // SAVED, not merely remembered: the composer and the comment editor are
    // their own destinations, so the thread is left and re-entered rather than
    // covered — and every way out of them comes back to it (`ReplyCompose` and
    // `CommentEdit` both cancel and advance to the thread).
    var commentsOpen by rememberSaveable { mutableStateOf(landOn != null || threadUp) }
    // THE PLATFORM'S SHARE SHEET IS A SHEET OVER THE POST TOO
    // (PostDetailVideo.md:41): it rises with the tap that hands the post over,
    // and it is down again when this screen is resumed — the chooser is
    // another activity, and its dismissal is the one thing this activity
    // hears of it (developer.android.com/guide/components/activities/activity-lifecycle,
    // `onResume`).
    var shareUp by remember { mutableStateOf(false) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { shareUp = false }
    val share: (String) -> Unit = { id ->
        shareUp = true
        onShare(id)
    }
    val header = POST_DETAIL / "header"
    // EVERY LAYER OVER THE POST SAYS IT IS UP (PostDetailVideo.md:39-51): the
    // detail clip stops under a sheet or a dialog and pauses under the opinion
    // pad, and what resumes it is its own rule ([CoveringLayers]).
    CoveringLayersHost {
        CoversSurface(open = commentsOpen, kind = CoverKind.Suspend)
        CoversSurface(open = licenseShown != null, kind = CoverKind.Suspend)
        CoversSurface(open = removeOpen, kind = CoverKind.Suspend)
        CoversSurface(open = shareUp, kind = CoverKind.Suspend)
        Scaffold(
            modifier = Modifier.dataNodeSurface(),
            snackbarHost = { CograSnackbarHost(snackbar) },
            topBar = {
                // THE DETAIL'S BAR IS PINNED (jakob 2026-09-15): collapsing the
                // top is the READING SURFACES' motion, not every page's, and
                // this bar is the only place the post's one menu and its way
                // back live (`_shared.jsx:341-346` takes the ⋮ off the card
                // here). A bar that leaves with the scroll takes the post's
                // whole set of acts off screen mid-read, which is not a cost
                // the collapse was ever meant to buy.
                Column {
                    // THE HOUSE PAGE HEADER (`_shared.jsx` `DetailHeader` is a
                    // `PageHeader`): 48dp, 12dp of its own side padding, the
                    // 48dp back target, and the post's ONE ⋮ in the header
                    // placement — pulled 12dp into that padding. No title: the
                    // post's title is the card's heading, above its media.
                    PageHeader(
                        onBack = onBack,
                        backContentDescription = backLabel(backDescription),
                        node = header,
                        action = {
                            DetailMenu(
                                post = post.takeUnless { unresolved },
                                viewerId = viewerId,
                                onEdit = onEdit,
                                onCite = onReference,
                                onRemove = { removeOpen = true },
                                // Over the page — never stacked.
                                onLicense = { license -> licenseShown = license },
                                onCitedBy = { reading = Reading.CitedBy },
                                onOpinions = { reading = Reading.Opinions },
                                onShare = share,
                                onReport = { id -> reportFor = id },
                                node = header / "menu",
                                saved = savedHost,
                            )
                        },
                    )
                    // Directly under the pinned bar, pinned with it (FeedDeleting.md:5).
                    deletionBand()
                }
            },
        ) { padding ->
            // PULL-TO-REFRESH BELONGS TO THE TOP OF THE THREAD: a reader
            // correcting upward from the middle of a long post is scrolling,
            // not asking for a re-read. With a pinned bar there is no collapse
            // left to absorb that correction's leftover, so the rule is stated
            // here instead of riding the bar's motion.
            //
            // IT IS LATCHED AT THE GESTURE'S START, never read live: a drag
            // that travels through the top has ALREADY been spent as scroll,
            // and re-arming as it arrives would turn the tail of every long
            // correction into a refetch. This is the web's own rule — its
            // `usePullToRefresh` asks `atTop()` on `touchstart` and not again
            // (`lib/ui/pull-to-refresh.ts`).
            val listState = rememberLazyListState()
            var pullArmed by remember { mutableStateOf(true) }
            LaunchedEffect(listState) {
                snapshotFlow { listState.isScrollInProgress }.collect { scrolling ->
                    if (scrolling) {
                        pullArmed = listState.firstVisibleItemIndex == 0 &&
                            listState.firstVisibleItemScrollOffset == 0
                    }
                }
            }
            val refreshState = rememberPullToRefreshState()
            // The pull's indicator is no answer to the fault's Retry (PostUnreachable.md:31).
            val pulling = state.refreshing && !state.unreachable
            Box(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
                    .pullToRefresh(
                        // The read in flight, not the empty screen: a post
                        // opened from the feed is already drawn while its read
                        // runs, and an indicator over content the reader can
                        // see says the screen is still arriving when it has
                        // arrived (HT-10).
                        isRefreshing = pulling,
                        state = refreshState,
                        enabled = pullArmed && post != null && !unresolved,
                        onRefresh = onRefresh,
                    ),
            ) {
                Box(Modifier.fillMaxSize()) {
                    when {
                        unresolved -> NotFoundPage(comment = state.commentNotFound)
                        state.unreachable -> UnreachablePage(reading = state.loading, onRetry = onRefresh)
                        // Nothing held and nothing arrived: the reader opened
                        // a post this device has never read. The surface says
                        // what it is doing in a line of text — the boards
                        // give a loading state no spinner
                        // (design/components/states/EmptyState.prompt.md).
                        state.loading && state.post == null -> LoadingState(
                            testTag = "detail_loading",
                            modifier = Modifier.padding(24.dp),
                        )
                        // A transport fault never blanks content already on
                        // screen, and it surfaces where the failed fetch was
                        // requested: a failed refresh above the card, in the
                        // page's flow (PostDetailBody), a failed comments page
                        // at the load-more slot in the thread (android.md
                        // "Degrade, never crash").
                        post != null -> Column(modifier = Modifier.fillMaxSize()) {
                            PostDetailBody(
                                state = state,
                                post = post,
                                listState = listState,
                                onRetryRefresh = onRefresh,
                                onSwapToNewer = onSwapToNewer,
                                onReveal = onReveal,
                                onOpenActor = onOpenActor,
                                onOpenPost = onOpenPost,
                                onOpenTopic = onOpenTopic,
                                onOpenComments = { commentsOpen = true },
                                onShare = share,
                                stanceControl = stanceControl,
                                saved = savedHost,
                                seen = seen,
                            )
                        }
                    }
                }
                PullToRefreshDefaults.Indicator(
                    state = refreshState,
                    isRefreshing = pulling,
                    modifier = Modifier.align(Alignment.TopCenter),
                )
            }
        }

        ThreadOverPost(open = commentsOpen, mayOpen = state.threadMayOpen, sheet = commentsSheet) {
            commentsOpen = false
        }
        // ONLY THE POST'S OWN TERMS REACH THIS MOUNT, so it is never stacked
        // (design/readme.md:2364). A comment's terms are raised from inside the
        // thread and stand over it — that mount moved into the sheet, which is
        // now the one thing that knows it is a sheet over a sheet.
        licenseShown?.let { license ->
            LicenseSheet(
                license = license,
                onDismiss = { licenseShown = null },
                node = POST_DETAIL / "licenseSheet",
            )
        }
        // THE THINK-TWICE DIALOG over this page (RemoveMenu.md:19). Taken, the
        // post stands as Removed here: the header keeps its ⋮, less Edit, Mark
        // as sensitive and Remove, the mark in the words' and pictures' place
        // (Removed.md:3, :11).
        DetailRemoveConfirm(open = removeOpen, post = post, onClose = { removeOpen = false })
        // A READING, over the detail, the post still open beneath it (CitedBy.md:3).
        val readings = postReadings(onOpenPost, onOpenActor, "detail", registered = true)
        ReadingSheet(reading, post?.id, readings) { reading = null }
        // The confirm rises where the menu stood, over this page; it says it
        // is up itself, so the detail clip stops beneath it.
        reportFor?.let { id ->
            reportSheet(ReportAsk(id, ReportKind.Post), { reportFor = null }, notify)
        }
    }
}

/**
 * The thread over the post, while it is [open]. A landing's thread waits for
 * its comment to answer and never opens over one that is not there, nor over
 * the answer no ([mayOpen]; CommentNotFound.md:3).
 */
@Composable
private fun ThreadOverPost(
    open: Boolean,
    mayOpen: Boolean,
    sheet: @Composable (onDismiss: () -> Unit) -> Unit,
    onDismiss: () -> Unit,
) {
    if (open && mayOpen) sheet(onDismiss)
}

/** The post's think-twice dialog over the detail, while [open] and once the post is read. */
@Composable
private fun DetailRemoveConfirm(open: Boolean, post: PostView?, onClose: () -> Unit) {
    if (!open || post == null) return
    RemoveConfirm(
        kind = RemovalKind.Post,
        nodeId = post.id,
        record = post.genesisRecordId,
        onClose = onClose,
        testTag = "post_remove_confirm",
        node = POST_DETAIL / "dialog",
        answerKeyed = true,
    )
}

/**
 * THE ANSWER NO, `PostNotFound` and `CommentNotFound` (their screens'
 * `EmptyState` in a `8px 24px` column): the answer arrived and it was no,
 * so it is the not-found family's calm statement, never `TransportError`'s
 * voice or its colour, and nothing on it retries (PostNotFound.md:5, :7).
 * The header above it keeps only its back arrow.
 */
@Composable
private fun NotFoundPage(comment: Boolean) {
    // The comment that was asked for, before the post that carries it: the
    // link named a comment (CommentNotFound.md:3).
    val (title, testTag) = if (comment) {
        R.string.content_comment_not_found to "detail_comment_not_found"
    } else {
        R.string.content_post_not_found to "detail_not_found"
    }
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = Space.x6, vertical = Space.x2),
    ) {
        // The screen's column stretches the state across its gutters.
        EmptyState(testTag = testTag, title = stringResource(title), modifier = Modifier.fillMaxWidth())
    }
}

/**
 * NO ANSWER AT ALL, `PostUnreachable`: the post's first read reached no server
 * and nothing is held, so the fault stands in the post's place over the one
 * way on, Retry (PostUnreachable.md:3-11; its board's `16px 24px` column),
 * and while Retry is [reading] as every first read's fault does (`:31`).
 */
@Composable
private fun UnreachablePage(reading: Boolean, onRetry: () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = Space.x6, vertical = Space.x4),
    ) {
        RetriedFault(reading, loadingTag = "detail_loading") {
            Column(verticalArrangement = Arrangement.spacedBy(Space.x3)) {
                ErrorLine(R.string.content_post_refresh_fault, "detail_transport_error")
                CograButton(
                    text = stringResource(R.string.content_retry),
                    onClick = onRetry,
                    kind = ButtonKind.Outlined,
                    size = ButtonSize.Compact,
                    testTag = "detail_retry",
                    drawnBox = true,
                )
            }
        }
    }
}

/**
 * ON A DETAIL SURFACE THE MENU LIVES UP HERE and the card's own dot yields
 * (`_shared.jsx:341-346`): two dots would be two menus for one post.
 *
 * A REMOVED POST KEEPS THE HEADER'S ⋮ (Removed.md:11, :13; RemovedOther.md:5,
 * :7): the reader's post menu whole, the author's less Edit, Mark as
 * sensitive and Remove — `postMenuRows`' `removed`, as on every card host.
 *
 * It lives in the top bar, over the plain page — never over the comments
 * thread — so it stays unstacked, unlike the comment's own menu.
 */
@Composable
private fun DetailMenu(
    post: PostView?,
    viewerId: String?,
    onEdit: (String) -> Unit,
    onCite: (String) -> Unit,
    onRemove: () -> Unit,
    onLicense: (LicenseChoice) -> Unit,
    onCitedBy: () -> Unit,
    onOpinions: () -> Unit,
    onShare: (String) -> Unit,
    onReport: (String) -> Unit,
    node: DataNode,
    saved: SavedHost?,
) {
    if (post == null) return
    val own = viewerId != null && post.author?.id == viewerId
    // THE NARROW PHONE'S MENU HOLDS THE SHARE IT TOOK (design/readme.md,
    // jakob 2026-09-17, sharpened 2026-09-22 — PR #794): the detail's own
    // ⋮ is the reader's menu too (`_shared.jsx:341-346` — the card's own
    // dot yields to it).
    val narrow = isNarrowShareWidth()
    val shareRow: (() -> Unit)? = if (!own && narrow) {
        { onShare(post.id) }
    } else {
        null
    }
    val menuSheet = POST_DETAIL / "menuSheet"
    CograOverflowMenu(
        items = postMenuRows(
            own = own,
            handle = post.author?.handle,
            license = post.license,
            onEdit = { onEdit(post.id) },
            onCite = { onCite(post.id) },
            onRemove = onRemove,
            onLicense = { onLicense(post.license) },
            onCitedBy = onCitedBy,
            onOpinions = onOpinions,
            onShare = shareRow,
            testTagPrefix = "detail_menu",
            onReport = { onReport(post.id) },
            // Both of the detail's menus are registered whole — the reader's
            // (ReaderPostMenu) and the author's (RemoveMenu) — so every row
            // wears its `postDetail.menuSheet` path.
            rowNode = { row -> menuSheet / row.nodeName },
            saveRow = saved?.menuRow(post.id, post.viewerBookmarkedAt, "detail_menu_save"),
            hideRow = post.author?.let { saved?.hideRow(it.asHiddenPerson(), post.id, "detail_menu_hide") },
            removed = post.payloadRemoved,
        ),
        contentDescription = stringResource(R.string.content_menu_post),
        testTag = node.tag,
        sheetNode = menuSheet,
        pulled = true,
    )
}

/**
 * A VIDEO POST'S DETAIL IS ITS OWN BOARD (`screens/PostDetailVideo.jsx`): the
 * clip leaves the card body, heads the column above it, and wears the full
 * transport. A post of pictures is untouched — its gallery is still the card's
 * body. A removed record has no clip to raise.
 */
private fun PostView.detailClip(): MediaItem? =
    if (payloadRemoved) null else attachments.firstOrNull { it.isVideo }?.toItem()

/**
 * THE CARD'S OWN LINE IN ITS SLOT (RowSigning.md:25): a save or unsave of this
 * post that did not go through, or its removal closed on (RemoveConfirm.md
 * :23-29, :37).
 */
@Composable
private fun rememberDetailRowLine(saved: SavedHost?, postId: String): (@Composable () -> Unit)? {
    val removal = rememberRemovalLine(postId)
    val line = saved?.comfortLine(postId) ?: removal
    return line?.let { { RowLine(it, "detail_row_line") } }
}

/**
 * A REFRESH THAT DID NOT ARRIVE WITH THE POST ON SCREEN (PostDetail.md:15;
 * `PostDetail`'s `read` = `refresh-failed`): the feed's refresh shape with the
 * post's noun, directly above the post, which stays readable and live under
 * it; Retry reads the post again and the line goes once a read arrives (:17).
 * The board's `8px 16px 0`, and the column's 12px gap under it.
 */
@Composable
private fun DetailRefreshFault(shown: Boolean, onRetry: () -> Unit) {
    if (!shown) return
    RefreshFault(
        message = stringResource(R.string.content_post_refresh_fault),
        onRetry = onRetry,
        node = POST_DETAIL / "refreshFault",
        modifier = Modifier.padding(start = Space.x4, end = Space.x4, top = Space.x2, bottom = 12.dp),
    )
}

@Composable
private fun PostDetailBody(
    state: PostDetailUiState,
    post: PostView,
    /** Hoisted: the refresh gesture is gated on this list's own place. */
    listState: LazyListState,
    /** The refresh fault's Retry: the post is read again (PostDetail.md:17). */
    onRetryRefresh: () -> Unit,
    onSwapToNewer: () -> Unit,
    /** A reader chose to look at one veiled body, as it stands. */
    onReveal: (String, SensitiveMark) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    /** A post cited from the tags-and-references sheet. */
    onOpenPost: (String) -> Unit,
    /** `ReplyEntry`: the affordance row's count raises the thread. */
    onOpenComments: () -> Unit,
    /** Hands this post to the platform's own share sheet. */
    onShare: (String) -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
    saved: SavedHost?,
    seen: PageSeenReports,
) {
    // A removed post keeps its skeleton and loses everything the payload
    // carried: the license, the topics and the citations rode it away.
    val removed = post.payloadRemoved
    val clip = post.detailClip()
    // THE FULLSCREEN VIEWER, over one of this post's attachments (DV-01/H-25).
    // Null is closed; the number is which attachment it opened on. It is held
    // here rather than in the card because "it never changes the underlying
    // route" (`MediaViewer.jsx:26`) — a layer over this screen, so this screen
    // owns whether it is up.
    var viewerAt by rememberSaveable { mutableStateOf<Int?>(null) }
    // THE CLIP'S TAP OPENS THE VIEWER, wherever the page was opened from: the
    // page holds a clip wider than tall, never one the stream carries
    // (PostDetailVideo.md, jakob 2026-12-16, point 5h).
    val openClip = { viewerAt = 0 }
    val attachments = remember(post.attachments) { post.attachments.map { it.toItem() } }
    // ONE SCOPE FOR THE WHOLE POST (jakob 2026-09-24, the detail-clip veil
    // ruling; `SensitiveScope` in design/components/honesty/SensitiveVeil.jsx):
    // the detail clip and the card body beneath it are two veils over one
    // body, so they read one revealed-state and one tap lifts both. The same
    // set the feed reads: a reader who already chose to look at this post is
    // not asked again on the way in.
    val mark = post.sensitiveMark()
    val revealed = state.reveals.isRevealed(post.id, mark)
    val reveal = { onReveal(post.id, mark) }
    val clipVeiled = !revealed && isSensitive(post.content, post.description, post.attachmentsStatus)

    // Never under the veil: nothing of a veiled clip plays, and the viewer
    // would show it bare.
    TurnToLandscapeOpensTheViewer(
        waits = viewerAt == null && clip != null && !clipVeiled && clip.aspectRatio > 1f,
        onTurn = { viewerAt = 0 },
    )

    PostBlockSeen(listState, post.id, seen, viewerUp = viewerAt != null)

    // The post is a card here too, edge to edge — on the boards the post
    // wears the card and the thread stands in its own sheet over it, not as
    // a second half of this page.
    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .testTag("detail_list"),
        // THE POST STANDS FLUSH UNDER THE HEADER (`_shared.jsx` `DetailColumn`,
        // padding `0 0 8px 0`): the clip, the newer-version line or the card
        // heads the column with no seam above it.
        contentPadding = PaddingValues(bottom = Space.x4),
        verticalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        item(key = DETAIL_BLOCK_KEY) {
            // THE CLIP HEADS THE COLUMN, FLUSH ON THE CARD (ruling 100,
            // `DetailClip.prompt.md:15` — "one block, no gap between them"),
            // and IN THE SAME ROW as the card: it scrolls with the page
            // (PostDetailVideo.md:5), and a lazy list disposes a row scrolled
            // out of view — a clip in a row of its own would surrender its
            // player there and stop, where the law says it plays on (:11).
            // The card's row is on screen for as long as any of the post is.
            Column(modifier = Modifier.fillMaxWidth().testTag(DETAIL_BLOCK_TAG)) {
                // BETWEEN THE HEADER AND THE POST (PostDetail.md:7;
                // PostDetailVideo.md:65 — "under the header", so above a video
                // post's clip too), in this same row: in the page's flow, it
                // scrolls away with the post and is never pinned (:11).
                NewerVersionLine(state.newer != null, onSwapToNewer, POST_DETAIL / "newerVersion")
                DetailRefreshFault(state.transportFault == TransportFault.REFRESH, onRetryRefresh)
                if (clip != null) {
                    // The clip's two routes into the viewer — the bar's
                    // fullscreen toggle and the clip's own tap (graph.json,
                    // `PostDetailVideo` via 19 and via 3; PostDetailVideo.md:35/37).
                    // A post carries one clip, so the viewer opens on it.
                    VeiledDetailClip(clip, veiled = clipVeiled, onReveal = reveal, onOpenViewer = openClip)
                }
                DetailCard(
                    post = post,
                    removed = removed,
                    commentCount = rememberThreadCount(post.id, (state.newer ?: post).commentCount),
                    mediaAbove = clip != null,
                    // THE POST'S TAP OPENS THE FRAME (graph.json, `PostDetail`
                    // via 4), on the page the reader was looking at.
                    onOpenMedia = { page -> viewerAt = page },
                    revealed = revealed,
                    onReveal = reveal,
                    onOpenActor = onOpenActor,
                    onOpenTopic = onOpenTopic,
                    onOpenPost = onOpenPost,
                    onOpenComments = onOpenComments,
                    onShare = onShare,
                    stanceControl = stanceControl,
                    rowLine = rememberDetailRowLine(saved, post.id),
                )
            }
        }
    }

    // Over everything, answering to nothing behind it.
    viewerAt?.let { at ->
        MediaViewer(
            items = attachments,
            index = at,
            onClose = { viewerAt = null },
        )
    }
}

/**
 * THE POST'S OWN PAGE IS A SEEING, for every post (jakob 2026-12-09;
 * History.md:5, :7): the block — clip and card, one row — is tracked as a
 * list of one by the lists' own rule ([SeenCardsEffect]), wholly in view or
 * both edges of a tall post. A removed post counts as its card does in a list.
 * While a sheet, a dialog or the fullscreen viewer ([viewerUp]) covers the
 * page, nothing under it is on screen; the opinion pad only pauses the clip,
 * and the post stays in view.
 */
@Composable
private fun PostBlockSeen(listState: LazyListState, postId: String, seen: PageSeenReports, viewerUp: Boolean) {
    val layers = LocalCoveringLayers.current
    SeenCardsEffect(
        listState = listState,
        nodeIdOf = { key -> postId.takeIf { key == DETAIL_BLOCK_KEY } },
        onSeen = seen.onSeen,
        onEdgesSeen = seen.onEdgesSeen,
        onCheckpoint = seen.onCheckpoint,
        suspended = layers?.cover == SurfaceCover.Suspended || viewerUp,
    )
}

/**
 * The detail clip in its own veil: a sensitive clip WEARS ITS OWN VEIL IN
 * PLACE — never demoted into the card. The veil is the post body's full face
 * over the clip's frame, and under it the clip is out of the stage and carries
 * no transport ([DetailClip]; PostDetailVideoSensitive.md:3-7).
 */
@Composable
private fun VeiledDetailClip(
    clip: MediaItem,
    veiled: Boolean,
    onReveal: () -> Unit,
    onOpenViewer: () -> Unit,
) {
    SensitiveVeil(
        veiled = veiled,
        onReveal = onReveal,
        modifier = Modifier.fillMaxWidth(),
        testTag = DETAIL_CLIP_VEIL_TAG,
    ) {
        DetailClip(item = clip, onOpenViewer = onOpenViewer)
    }
}

/**
 * The post's title on its own page, never clamped, and selectable: it is
 * content (design/readme.md §4). Nothing stands for an untitled post.
 */
@Composable
private fun DetailTitle(title: String?, card: DataNode) {
    title?.takeIf { it.isNotEmpty() }?.let {
        SelectableNames(listOf(it)) {
            NameInText(
                text = it,
                style = MaterialTheme.typography.headlineSmall,
                modifier = Modifier.dataNode(card / "title"),
            )
        }
    }
}

/** The post itself, as the card it wears on every surface. */
@Composable
private fun DetailCard(
    post: PostView,
    removed: Boolean,
    /**
     * The thread's size, from the freshest read: the freeze governs the post,
     * and the thread is the sheet's own read, so its count is never held.
     */
    commentCount: Int,
    /** The gallery's tap, handed the page under the reader's thumb. */
    onOpenMedia: (Int) -> Unit,
    /** The clip stands above this card, so the body draws no gallery. */
    mediaAbove: Boolean,
    /** The post's one revealed-state, shared with the detail clip's veil. */
    revealed: Boolean,
    onReveal: () -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    onOpenPost: (String) -> Unit,
    onOpenComments: () -> Unit,
    onShare: (String) -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
    /** The card's own row line, for its slot under the action row. */
    rowLine: (@Composable () -> Unit)? = null,
) {
    // Keyed by the post's id, the key the feed's card and the web's carry.
    val card = POST_DETAIL / "card"
    Card(modifier = Modifier.fillMaxWidth().dataNode(card.keyed(post.id))) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(Space.x4),
            // The card's one rhythm (`Card.jsx` `--card-gap`), as the feed's.
            verticalArrangement = Arrangement.spacedBy(Space.x3),
        ) {
            // PEOPLE FIRST: the author leads, above the content and never
            // below it as a byline — including on a media post. On the video
            // detail the clip is above the CARD, so the chip leads the card
            // rather than the screen.
            ContentCardHeader(
                author = post.author,
                at = post.createdAt,
                onOpenActor = onOpenActor,
                testTagPrefix = "detail",
                node = card,
            )
            // The title titles the thing, so it stands above the media rather
            // than in the bar: below the picture it would read as a caption,
            // and the caption as a second one. The detail is the read surface,
            // so it never clamps.
            val title: @Composable () -> Unit = { DetailTitle(post.title.value, card) }
            // Media, words and description are one region because the veil
            // covers them as one state (D12); the title stays outside it.
            TitledBody(post, title) {
                PostBody(
                    content = post.content,
                    description = post.description,
                    attachments = post.attachments,
                    attachmentsStatus = post.attachmentsStatus,
                    moderation = post.moderation,
                    removal = post.removal,
                    testTagPrefix = "detail",
                    node = card,
                    modifier = Modifier.testTag("detail_body"),
                    bleed = Space.x4,
                    mediaAbove = mediaAbove,
                    onOpenMedia = onOpenMedia,
                    revealed = revealed,
                    onReveal = onReveal,
                    selectable = true,
                )
            }
            DetailCardFoot(
                post = post,
                removed = removed,
                commentCount = commentCount,
                onOpenTopic = onOpenTopic,
                onOpenActor = onOpenActor,
                onOpenPost = onOpenPost,
                onOpenComments = onOpenComments,
                onShare = onShare,
                stanceControl = stanceControl,
                node = card,
                rowLine = rowLine,
            )
        }
    }
}

/**
 * What closes the detail's card: the markers, the one topics line, and the
 * row of acts.
 *
 * The row is the same one the card wears (`PostCard.jsx`) — stance, comment,
 * share — and it is the skeleton a removal leaves standing, because no record
 * leaves the graph and no removal is silent.
 */
@Composable
private fun DetailCardFoot(
    post: PostView,
    removed: Boolean,
    commentCount: Int,
    onOpenTopic: (String) -> Unit,
    /** The sheet the topics line opens: a mention lands on the profile. */
    onOpenActor: (String) -> Unit,
    /** …and a cited post or comment on the post carrying it. */
    onOpenPost: (String) -> Unit,
    /** `ReplyEntry`: the affordance row's count raises the thread. */
    onOpenComments: () -> Unit,
    onShare: (String) -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
    node: DataNode,
    rowLine: (@Composable () -> Unit)?,
) {
    // The license, the topics and the citations rode the payload away.
    if (!removed) {
        // THE WHOLE LINE IS THE OPENER on a detail surface (`TopicsLine.jsx`),
        // and what it opens is the sheet the counts have always pointed at.
        var refsOpen by rememberSaveable { mutableStateOf(false) }
        // A sheet over the post (PostDetailVideo.md:41).
        CoversSurface(open = refsOpen, kind = CoverKind.Suspend)
        TopicsLine(
            topics = post.topics,
            referenceCount = post.citationCount,
            onOpenTopic = onOpenTopic,
            testTagPrefix = "detail_post",
            onOpen = { refsOpen = true },
            node = node / "tagsLine",
        )
        if (refsOpen) {
            // The detail's own read carries the list; a post painted off a
            // card ([com.cogra.domain.content.SeenPosts]) has the count only,
            // and its sheet reads the rows if it rises before the read lands.
            RefsSheet(
                topics = post.topics,
                node = post.citingNode,
                referenceCount = post.citationCount,
                held = post.references,
                onDismiss = { refsOpen = false },
                onOpenTopic = onOpenTopic,
                onOpenActor = onOpenActor,
                onOpenPost = onOpenPost,
                testTagPrefix = "detail_post",
                registered = POST_DETAIL / "refsSheet",
            )
        }
    }
    // `Still settling` stands after the tags line, directly above the row,
    // and never in the row's line slot (`PostCard.jsx`).
    if (post.landing.isPending) {
        PendingMarker(testTag = "detail_pending")
    }
    // ONE ROW-LINE SLOT UNDER THE ROW (RowSigning.md:25; PostDetail.md:67-69;
    // RemoveConfirm.md:37): the row and its slot are one child of the card.
    val slot = rememberRowLineSlot()
    Column {
        ProvideRowLineSlot(slot) {
            PostAffordanceRow(
                commentCount = commentCount,
                onOpenComments = onOpenComments,
                onShare = { onShare(post.id) },
                testTagPrefix = "detail_post",
                node = node / "actionRow",
                // THE DETAIL WEARS ITS POST'S STANDING (PostDetail.md:17-19): the
                // figure the latest fetch of the post found, wherever the detail
                // was opened from; a post still settling reads the dash
                // (ComposeLanded.md:5).
                score = {
                    ScoreSlot(
                        targetId = post.id,
                        kind = TraceThingKind.POST,
                        pending = post.landing.isPending,
                        cover = postCover(post),
                        node = node / "actionRow" / "score",
                        testTag = "detail_post_score",
                        dashWhileSettling = true,
                    )
                },
            ) {
                // One `Still settling` per card (PadPendingReview.md:23): the card's own.
                CompositionLocalProvider(LocalCardSettling provides post.landing.isPending) {
                    stanceControl(post.id, "detail_post", node / "actionRow" / "stance")
                }
            }
        }
        RowLineSlotLines(slot, hostLine = rowLine)
    }
}

/**
 * The detail's registered prefix (`PostDetail` in
 * `design/designs/canonical/nodes.json`): every element the board names
 * wears its `postDetail.…` path.
 */
internal val POST_DETAIL = DataNode("postDetail")

/**
 * The post, as the composer's target card reads it (`ReplyEntry` 7).
 *
 * A post leads with its title; the line under it is the body, clipped,
 * because the card gives it one line either way.
 */
internal fun PostView.asReplyTarget(): ReplyTarget = ReplyTarget(
    id = id,
    postId = id,
    kind = ReplyTargetKind.Post,
    title = title.value.orEmpty(),
    snippet = content.value.orEmpty().clipForCard(),
    authorHandle = author?.handle.orEmpty(),
    avatarUrl = author?.avatar?.url,
)

/**
 * The comment, as the composer's target card reads it (`ReplyEntry` 5).
 *
 * A comment has no title, so its own opening words become one — the
 * card's two lines are then the answer's subject and its context, the
 * way a post's title and body are.
 */
internal fun CommentView.asReplyTarget(postId: String? = null): ReplyTarget = ReplyTarget(
    id = id,
    postId = postId,
    kind = ReplyTargetKind.Comment,
    title = content.value.orEmpty().clipForCard(TARGET_TITLE_CHARS),
    snippet = content.value.orEmpty().clipForCard(),
    authorHandle = author?.handle.orEmpty(),
    avatarUrl = author?.avatar?.url,
)

/**
 * The card draws one line, and a route carries what it is given — so
 * the words are clipped where they are read rather than where they are
 * drawn.
 */
private fun String.clipForCard(limit: Int = TARGET_SNIPPET_CHARS): String =
    if (length <= limit) this else take(limit).trimEnd() + "…"

/** The detail clip's own veil; its reveal button is `${DETAIL_CLIP_VEIL_TAG}_reveal`. */
internal const val DETAIL_CLIP_VEIL_TAG = "detail_clip_veil"

/** The clip and the card as the one block the board draws, in the list's one row. */
internal const val DETAIL_BLOCK_TAG = "detail_block"

/** The block's row key, which the seen effect maps to the post on screen. */
private const val DETAIL_BLOCK_KEY = "detail_block"

/**
 * Where a page reports its post block seen: the same three reports a list
 * hands `SeenCardsEffect`. The defaults report nothing (previews, tests that
 * do not read History).
 */
@Immutable
data class PageSeenReports(
    val onSeen: (nodeIds: List<String>) -> Unit = {},
    val onEdgesSeen: (sightings: List<EdgeSighting>) -> Unit = {},
    val onCheckpoint: () -> Unit = {},
)

private const val TARGET_TITLE_CHARS = 48
private const val TARGET_SNIPPET_CHARS = 120

/** `ComposeLanded`'s snackbar, verbatim. */
const val LANDED_SNACKBAR = "Signed — it's in the thread now, still settling."

/**
 * The page's two signals from the back stack: a re-read asked from elsewhere,
 * and a reply landed from the thread.
 */
@Composable
private fun DetailSignals(
    refresh: Boolean,
    onRefreshConsumed: () -> Unit,
    replyLanded: Boolean,
    viewModel: PostDetailViewModel,
) {
    // In an effect, not the composition body: a recomposition that never
    // commits would otherwise consume the signal and fire the refetch
    // anyway. The signal is the reader's own edit of this post, taken and
    // returned here (`openPostAfterOwnEdit`): the return is a landing, marked
    // before the signal is consumed, so no frame between counts it as a seeing.
    LaunchedEffect(refresh) {
        if (refresh) {
            viewModel.landAfterOwnEdit()
            onRefreshConsumed()
            viewModel.refresh()
        }
    }
    // A reply landing changes the POST's own comment count, which is read
    // with the post rather than with the thread. The reader asked for a
    // reply, not for the post's newest version: the count read holds another
    // version behind the line like any other read.
    LaunchedEffect(replyLanded) { if (replyLanded) viewModel.recount() }
}

/**
 * Where this frame reports the post block: nowhere while the page is the
 * reader's own landing after creating or editing it (PageLanding.kt). The
 * landing ends when the reader leaves the page for another: the page's
 * composition goes. A configuration change also disposes it, and is no leaving.
 */
@Composable
private fun rememberPageSeenReports(
    viewModel: PostDetailViewModel,
    ownEditReturned: Boolean,
): PageSeenReports {
    val state by viewModel.landing.collectAsStateWithLifecycle()
    val activity = LocalActivity.current
    DisposableEffect(viewModel) {
        onDispose { if (activity?.isChangingConfigurations != true) viewModel.leftPage() }
    }
    val landing = pageCountsForNothing(state, ownEditReturned)
    return if (landing) PageSeenReports() else viewModel.seenReports
}

/**
 * `ComposeLanded`: the page opens on the post just signed and says so ONCE —
 * saved, so a return to this page down the back stack never says it twice.
 */
@Composable
internal fun LandedSnackbar(published: Boolean, notify: (String) -> Unit) {
    var said by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(published) {
        if (published && !said) {
            said = true
            notify(LANDED_SNACKBAR)
        }
    }
}
