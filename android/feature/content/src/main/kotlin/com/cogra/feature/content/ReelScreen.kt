// THE STREAM (design/designs/canonical/screens/Reel.jsx, behavior/Reel.md):
// the clips at least as tall as they are wide of the list it was opened from
// — the feed, Saved, History, a profile's posts or a tag's page — one at a
// time, paged vertically in that list's order (the rail's acts and its ⋮ come
// later, staged).
//
// HOW IT READS ITS LIST: through a [StreamSource] the shell builds from the
// origin's own ViewModel, reached through the origin's back-stack entry
// (`StreamSource.kt`), so the stream narrows the very list the reader was
// reading and no second copy of it exists to drift from it.

package com.cogra.feature.content

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import coil3.compose.AsyncImage
import com.cogra.core.designsystem.BarGround
import com.cogra.core.designsystem.CograSnackbarHost
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.DeclareBarGround
import com.cogra.core.designsystem.LocalSnackbarHostState
import com.cogra.core.designsystem.NodeSnackbarVisuals
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.ExplainableNumber
import com.cogra.core.designsystem.v2.atom.InlineAction
import com.cogra.core.designsystem.v2.atom.InlineSize
import com.cogra.core.designsystem.v2.media.CoveringLayers
import com.cogra.core.designsystem.v2.media.LocalAutoplaySuppression
import com.cogra.core.designsystem.v2.media.LocalCoveringLayers
import com.cogra.core.designsystem.v2.media.LocalVideoSurfaceType
import com.cogra.core.designsystem.v2.media.MEDIA_DISC_CORNER
import com.cogra.core.designsystem.v2.media.MediaDisc
import com.cogra.core.designsystem.v2.media.ReelCaption
import com.cogra.core.designsystem.v2.media.ReelCaptionPending
import com.cogra.core.designsystem.v2.media.ReelPlate
import com.cogra.core.designsystem.v2.media.ReelRail
import com.cogra.core.designsystem.v2.media.ReelRailAuthor
import com.cogra.core.designsystem.v2.media.RemovedPlaceholder
import com.cogra.core.designsystem.v2.media.SensitiveVeil
import com.cogra.core.designsystem.v2.media.SoundDisc
import com.cogra.core.designsystem.v2.media.VeilFaultsSpeakOn
import com.cogra.core.designsystem.v2.media.VideoControls
import com.cogra.core.designsystem.v2.media.VideoPlayer
import com.cogra.core.designsystem.v2.media.VideoSurfaceType
import com.cogra.core.designsystem.v2.media.clipCannotLoad
import com.cogra.core.designsystem.v2.media.clipHasFrame
import com.cogra.core.designsystem.v2.media.clipIsStalled
import com.cogra.core.designsystem.v2.media.clipShape
import com.cogra.core.designsystem.v2.media.rememberCoveringLayers
import com.cogra.core.designsystem.v2.media.rememberHeadphones
import com.cogra.core.designsystem.v2.media.retryClip
import com.cogra.core.designsystem.v2.token.StreamOverlay
import com.cogra.domain.MediaAssetView
import com.cogra.domain.PostView
import com.cogra.domain.Removal
import com.cogra.domain.ageLadder
import com.cogra.domain.content.SensitiveMark
import com.cogra.domain.content.SensitiveReveals
import com.cogra.domain.content.isRevealed
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.history.SeenTracker
import com.cogra.domain.removal.marked
import com.cogra.domain.score.SCORE_DASH
import com.cogra.domain.score.Standing
import com.cogra.domain.score.Standings
import com.cogra.domain.score.TraceThingKind
import com.cogra.domain.score.cardFigure
import com.cogra.domain.stance.KeptPick
import com.cogra.domain.stance.KeptPickStore
import com.cogra.domain.store.IdentityStore
import com.cogra.feature.content.reply.ReplyTarget
import com.cogra.feature.saved.rememberHiddenSet
import com.cogra.feature.saved.rememberSavedHost
import com.cogra.feature.saved.rememberSavedWrites
import com.cogra.feature.saved.viewState
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.Instant
import javax.inject.Inject
import com.cogra.core.designsystem.R as DesignR

/** The stream as held across the reader's visits to the pages it opens: the trace, a profile, a tag. */
@HiltViewModel
class ReelViewModel @Inject constructor(
    private val reveals: SensitiveReveals,
    private val seen: SeenTracker,
    keptPicks: KeptPickStore,
    private val identity: IdentityStore,
) : ViewModel() {
    private val _session = MutableStateFlow<StreamSession?>(null)
    val session: StateFlow<StreamSession?> = _session.asStateFlow()

    /** SENSITIVE CONTENT KEEPS ITS VEIL, shared with every surface: each body the reader chose to look at. */
    val revealed: StateFlow<Map<String, SensitiveMark>> = reveals.revealed

    fun onReveal(nodeId: String, mark: SensitiveMark) = reveals.reveal(nodeId, mark)

    /**
     * A CLIP STANDING ON THE STAGE IS SEEN, once, whatever list the stream
     * narrows (seam 511 G9; History.md:5): the app's one seen tracker, which
     * ignores an id already reported this session. An origin with a cut of
     * its own — the feed's tail — reports through its own ([StreamSource.onSeen]).
     */
    fun onSeen(postId: String) = seen.saw(listOf(postId))

    /** The reading paused: the stream left. */
    fun onSeenCheckpoint() = seen.flush()

    /** The origin's list as it stands now; the first offer opens the stream on [postId]. */
    internal fun offer(origin: List<PostView>, hasMore: Boolean, postId: String) {
        _session.update { held -> held?.offered(origin, hasMore) ?: StreamSession.open(origin, postId, hasMore) }
    }

    private val _paused = MutableStateFlow<String?>(null)

    /**
     * THE CLIP THE READER PAUSED BY A TAP (`Reel.md:39`, `:41`), held with the
     * stream rather than the screen, so it stands paused when the stream comes
     * back from a page it opened or a sheet over it closes (`:169`).
     */
    val paused: StateFlow<String?> = _paused.asStateFlow()

    fun onPause(postId: String) {
        _paused.value = postId
    }

    fun onPlay(postId: String) = _paused.update { pausedAfterPlay(it, postId) }

    /** A clip took the stage: a pause never carries over to another clip (`Reel.md:47`). */
    fun onStageClip(postId: String) = _paused.update { pausedAfterStage(it, postId) }

    /** The account's kept picks, live: what `reel.caption.pending` reads (Reel.md:71-75). */
    val kept: StateFlow<List<KeptPick>> =
        keptPicks.watch().stateIn(viewModelScope, SharingStarted.WhileSubscribed(SUBSCRIBED_MS), emptyList())

    private val _keyHere = MutableStateFlow(true)

    /** Whether the key is on this device, which turns `Waiting for your key` into `Waiting for your review`. */
    val keyHere: StateFlow<Boolean> = _keyHere.asStateFlow()

    /**
     * The stream came back (ON_RESUME): whether the key is here is read again,
     * so a restore taken on its own screen turns the line (PadPending.md:15).
     */
    fun readKey() {
        viewModelScope.launch { _keyHere.value = identity.actorSeed() != null }
    }

    private val _landingSpent = MutableStateFlow(false)

    /** The reader left the stream for another page: a landing stream counts as any from here on. */
    val landingSpent: StateFlow<Boolean> = _landingSpent.asStateFlow()

    fun leftStream() {
        _landingSpent.value = true
    }
}

/** What the stream's doors and lines do, routed by the shell. */
data class ReelDoors(
    /** `reel.backDisc`: the stream closes onto where it was opened, as left (`Reel.md:241`, `:243`). */
    val onBack: () -> Unit,
    /** `reel.rail.author`: the author's profile, its arrow `Back to the stream` (`:105`). */
    val onOpenProfile: (handle: String) -> Unit,
    /**
     * `reel.rail.score`: the trace, `Why this reached you`, in the stream's
     * stack, its arrow `Back to the stream` (`Reel.md:177`), never the post's page.
     */
    val onOpenTrace: (ScoreTap) -> Unit,
    /**
     * A tag row of `postDetail.refsSheet` raised over the stream: the tag's
     * page, its arrow `Back to the stream` (Reel.md:87).
     */
    val onOpenTopic: (name: String) -> Unit = {},
    /** A person row of that sheet, its arrow `Back to the stream` (Reel.md:87). */
    val onOpenRefActor: (handle: String) -> Unit = {},
    /** A post row of that sheet, its arrow `Back to the stream` (Reel.md:87, PostDetail.md:75). */
    val onOpenRefPost: (postId: String) -> Unit = {},
)

/**
 * The stream opened on [postId] from [origin], whose list [source] reads (see
 * the file's head); [viewerId] whose figures the score reads. A door's stream
 * holding one clip ([StreamOrigin.Door]) carries what the door [asks], and the
 * thread's own doors where it raises the thread over the clip ([thread]).
 */
@Composable
fun ReelRoute(
    postId: String,
    origin: StreamOrigin,
    source: StreamSource,
    viewerId: String?,
    doors: ReelDoors,
    viewModel: ReelViewModel = hiltViewModel(),
    scores: ScoreDoorViewModel = hiltViewModel(),
    asks: StreamDoorAsks = StreamDoorAsks(),
    thread: StreamThread? = null,
    /** The rail's acts' doors; null draws the author and the score alone (a host outside the graph). */
    actDoors: StreamActDoors? = null,
    /** A post whose edit, begun from this stream's menu, was just taken (ReelMenu.md:41); null when none. */
    edited: String? = null,
    onEditedConsumed: () -> Unit = {},
    acts: StreamActsViewModel = hiltViewModel(),
) {
    // EVERY CARD AS THIS DEVICE KNOWS IT NOW: a removal taken since the list
    // was read stands as its mark, so the stream no longer carries it.
    val marks = rememberRemovedMarks()
    OfferTheSource(viewModel, source, marks, postId)
    EditedFromTheMenu(edited, acts, onEditedConsumed)
    val session by viewModel.session.collectAsStateWithLifecycle()
    val reads = rememberStreamReads(viewModel, scores, acts)
    val seen = rememberStreamSeen(viewModel, source, landing = asks.landing)
    val snackbar = remember { SnackbarHostState() }
    val hidden = rememberHiddenSet()
    // THE THREAD OVER THE CLIP (Reel.md:17, :229): the clip it stands over, saved
    // so it stands again when the stream comes back from a page it opened.
    var threadFor by rememberSaveable {
        mutableStateOf(postId.takeIf { thread != null && (asks.landOn != null || asks.threadUp) })
    }
    val held = session ?: return
    // A clip gone between the tap and the open leaves no stream to stand.
    if (held.start < 0) {
        LaunchedEffect(Unit) { doors.onBack() }
        return
    }
    val shown = held.shown(reads.edited, marks, hidden.viewState()::hides)
    ProvideThreadCounts {
        ReelScreen(
            session = shown,
            origin = origin,
            originBusy = source.loading || source.failed,
            originFailed = source.failed,
            standing = { post -> reads.standings.of(viewerId, post.id, post.settlesIn(reads.edited)) },
            traceViewer = reads.standings.viewerFor(viewerId),
            revealed = { post -> reads.reveals.isRevealed(post.id, post.sensitiveMark()) },
            onReveal = { post -> viewModel.onReveal(post.id, post.sensitiveMark()) },
            onWantMore = source.onLoadMore,
            onRetry = source.onRetry,
            onSeen = seen.onSeen,
            onSeenCheckpoint = seen.onCheckpoint,
            doors = doors,
            pending = { post -> streamPending(reads.kept, post.id, reads.keyHere) },
            playback = viewModel.playback(reads.paused),
            covered = threadFor != null,
            published = asks.published,
            acts = rememberStreamActs(actDoors, viewerId, acts, snackbar, hidden) { id ->
                if (thread != null) threadFor = id
            },
            snackbar = snackbar,
        )
    }
    val over = threadFor?.let { id -> shown.clips.firstOrNull { it.id == id } }
    if (over != null && thread != null) {
        val landing = asks.takeIf { over.id == postId } ?: StreamDoorAsks()
        StreamThreadSheet(over, viewerId, landing, thread) { threadFor = null }
    }
}

/** The source's list offered to the held stream, as this device marks it, once the one clip a door names is known. */
@Composable
private fun OfferTheSource(
    viewModel: ReelViewModel,
    source: StreamSource,
    marks: Map<String, Removal>,
    postId: String,
) {
    val posts = remember(source.posts, marks) { source.posts.map { it.marked(marks) } }
    LaunchedEffect(posts, source.hasMore, source.waiting) {
        if (!source.waiting) viewModel.offer(posts, source.hasMore, postId)
    }
}

/** What the route reads off its holders, as it stands now. */
private class StreamReads(
    val standings: Standings,
    val reveals: Map<String, SensitiveMark>,
    val paused: String?,
    val kept: List<KeptPick>,
    val keyHere: Boolean,
    val edited: Map<String, PostView?>,
)

@Composable
private fun rememberStreamReads(
    viewModel: ReelViewModel,
    scores: ScoreDoorViewModel,
    acts: StreamActsViewModel,
): StreamReads {
    val standings by scores.standings.collectAsStateWithLifecycle()
    val reveals by viewModel.revealed.collectAsStateWithLifecycle()
    val paused by viewModel.paused.collectAsStateWithLifecycle()
    val kept by viewModel.kept.collectAsStateWithLifecycle()
    val keyHere by viewModel.keyHere.collectAsStateWithLifecycle()
    val edited by acts.edited.collectAsStateWithLifecycle()
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { viewModel.readKey() }
    return StreamReads(standings, reveals, paused, kept, keyHere, edited)
}

/** The reader's pause as the screen takes it ([StreamPlayback]). */
private fun ReelViewModel.playback(paused: String?) = StreamPlayback(
    paused = paused,
    onPause = ::onPause,
    onPlay = ::onPlay,
    onStageClip = ::onStageClip,
)

/** An edit begun from the stream's menu was taken (ReelMenu.md:41): the clip settles and reads afresh, once. */
@Composable
private fun EditedFromTheMenu(edited: String?, holder: StreamActsViewModel, onConsumed: () -> Unit) {
    LaunchedEffect(edited) {
        if (edited != null) {
            holder.onEdited(edited)
            onConsumed()
        }
    }
}

/** AN EDIT BEGUN FROM THE MENU SETTLES (Reel.md:23) until its fresh read lands; a post still landing settles too. */
private fun PostView.settlesIn(edited: Map<String, PostView?>): Boolean =
    landing.isPending || (id in edited && edited[id] == null)

/**
 * The rail's acts as the route hands them to the screen: the shell's doors,
 * the counts and the share link the stream's own holder keeps, and the one
 * Saved overlay with the hidden set, its aftermath on `reel.snackbar`. Null
 * without [doors]: the author and the score alone.
 */
@Composable
private fun rememberStreamActs(
    doors: StreamActDoors?,
    viewerId: String?,
    holder: StreamActsViewModel,
    snackbar: SnackbarHostState,
    hidden: HiddenSet?,
    onOpenComments: (postId: String) -> Unit,
): StreamActs? {
    val counts by holder.counts.collectAsStateWithLifecycle()
    val saved = rememberSavedHost(rememberSavedWrites(), snackbar, REEL_SNACKBAR, doors?.onRequireAccount, hidden)
    doors ?: return null
    return StreamActs(
        viewerId = viewerId,
        onOpenComments = onOpenComments,
        onEdit = doors.onEdit,
        onCite = doors.onCite,
        onRequireAccount = doors.onRequireAccount,
        onOpenCitingPost = doors.onOpenCitingPost,
        onOpenPerson = doors.onOpenPerson,
        counts = { id -> counts[id] },
        readCounts = holder::readCounts,
        shareUrl = holder::shareUrl,
        saved = saved,
    )
}

/**
 * The held clips as they stand now: an edit begun from the menu wears its
 * fresh read (ReelMenu.md:41), a removal taken since stands as its mark
 * (:69-73), and a hidden person's clips leave the stream at once, whatever list
 * it was opened from (:43-53) — the tapped place kept on the clip that stands.
 */
internal fun StreamSession.shown(
    edited: Map<String, PostView?>,
    marks: Map<String, Removal>,
    hides: (author: String?, origin: String) -> Boolean,
): StreamSession {
    val standing = clips.map { (edited[it.id] ?: it).marked(marks) }.filterNot { hides(it.author?.id, it.id) }
    val tapped = clips.getOrNull(start)?.id
    return copy(clips = standing, start = standing.indexOfFirst { it.id == tapped }.coerceAtLeast(0))
}

/** Where the stream reports its clips seen, and its reading paused. */
private class StreamSeen(val onSeen: (String) -> Unit, val onCheckpoint: () -> Unit)

/**
 * THE LANDING IN THE STREAM IS NO SEEING (`Reel.md:161`, `:163`; jakob
 * 2026-12-16, points 2a and 2b): the stream a door opened as the landing after
 * the reader created or edited the post reports nothing seen — the post joins
 * neither History nor the feed's `Already seen` split by it — until the reader
 * leaves the stream for another page; any later meeting counts as before.
 * The post page's twin is [PageLanding]; a configuration change is no leaving.
 */
@Composable
private fun rememberStreamSeen(viewModel: ReelViewModel, source: StreamSource, landing: Boolean): StreamSeen {
    val spent by viewModel.landingSpent.collectAsStateWithLifecycle()
    val activity = LocalActivity.current
    DisposableEffect(viewModel) {
        onDispose { if (activity?.isChangingConfigurations != true) viewModel.leftStream() }
    }
    val onSeen = source.onSeen ?: viewModel::onSeen
    val onCheckpoint = source.onSeenCheckpoint ?: viewModel::onSeenCheckpoint
    return if (landing && !spent) StreamSeen(onSeen = {}, onCheckpoint = {}) else StreamSeen(onSeen, onCheckpoint)
}

/**
 * `postDetail.threadSheet` over the stream (`Reel.md:11`, `:221`): the one
 * thread, drawn once wherever it is raised, landed on the comment the door
 * named and its composer aimed where the door asked; the clip stands stopped
 * under it while it is up.
 */
@Composable
private fun StreamThreadSheet(
    post: PostView,
    viewerId: String?,
    asks: StreamDoorAsks,
    thread: StreamThread,
    onDismiss: () -> Unit,
) {
    // THE SHEET COMES BACK AS IT WAS LEFT (Reel.md:237; lane F point 4): the
    // door's landing holds only until the reader first leaves the thread for a
    // page; from then on the place it hands up on the way out is what returns,
    // at its offset and with every branch the reader unfolded.
    var left by rememberSaveable(post.id) { mutableStateOf(false) }
    val landing = asks.forThread(left)
    DetailThread(
        postId = post.id,
        post = post,
        viewerId = viewerId,
        signedIn = thread.signedIn,
        onDismiss = onDismiss,
        onReply = thread.onReply,
        onEditComment = thread.onEditComment,
        onOpenActor = thread.onOpenActor,
        onOpenPost = thread.onOpenPost,
        onOpenTopic = thread.onOpenTopic,
        onReference = thread.onReference,
        onSignInOrJoin = thread.onSignInOrJoin,
        onDepart = { place ->
            left = true
            thread.onDepart(place)
        },
        commentsReturn = thread.commentsReturn,
        onReturnConsumed = thread.onReturnConsumed,
        refreshToken = 0,
        landOn = landing.landOn,
        aimReply = landing.aimReply,
        onRequireAccount = thread.onRequireAccount,
    )
}

/**
 * The door's landing as the thread takes it: [landOn] and [aimReply] hold
 * only until the reader first leaves the thread for a page ([left]); from then
 * on the thread comes back as it was left (Reel.md:17, :237), never landed or
 * aimed again — a re-applied aim would open the composer once more.
 */
internal fun StreamDoorAsks.forThread(left: Boolean): ThreadLanding =
    ThreadLanding(landOn = landOn.takeUnless { left }, aimReply = aimReply && !left)

/** What the thread lands on and whether its composer opens aimed there. */
internal data class ThreadLanding(val landOn: String?, val aimReply: Boolean)

/**
 * What a door asked of the stream holding its one clip: [landOn] the comment
 * the thread rises landed on and [aimReply] its composer aimed there
 * (`Reel.md:11`); [published] the create landing's snackbar (`:13`);
 * [landing] the landing after creating or editing, which is no seeing (`:163`).
 */
data class StreamDoorAsks(
    val landOn: String? = null,
    /** The thread stands up from the first frame, landed on nothing (a reply's restore returning, Restore.md:39). */
    val threadUp: Boolean = false,
    val aimReply: Boolean = false,
    val published: Boolean = false,
    val landing: Boolean = false,
)

/** The thread's own doors where the stream raises it, as the post's page hands them ([PostDetailRoute]). */
class StreamThread(
    val signedIn: Boolean?,
    val onReply: (ReplyTarget) -> Unit,
    val onEditComment: (commentId: String, parentTitle: String) -> Unit,
    val onOpenActor: (String) -> Unit,
    val onOpenTopic: (String) -> Unit,
    val onOpenPost: (String) -> Unit,
    val onReference: (String) -> Unit,
    val onSignInOrJoin: () -> Unit,
    val onRequireAccount: (() -> Unit)?,
    val commentsReturn: CommentsReturn = CommentsReturn(),
    val onReturnConsumed: () -> Unit = {},
    val onDepart: (CommentsScroll) -> Unit = {},
)

/**
 * THE READER'S OWN PAUSE (`Reel.md:37-47`, `:169`): [paused] the clip they
 * stopped by a tap on the stage, null while none is; [onStageClip] tells the
 * holder which clip stands, so a swipe forgets the pause.
 */
data class StreamPlayback(
    val paused: String? = null,
    val onPause: (postId: String) -> Unit = {},
    val onPlay: (postId: String) -> Unit = {},
    val onStageClip: (postId: String) -> Unit = {},
)

/**
 * The stream, stateless: [session] the held clips, [origin] the list it was
 * opened from (the way back's name), [originBusy] the origin loading or
 * failed (no ask leaves then), [originFailed] its last further page did not
 * come, [standing] each clip's score face, [revealed] whether the reader has
 * looked under a clip's veil.
 */
@Suppress("LongMethod") // the stream's screen: one forwarded slot per line for each page, plus its layers and sheets
@Composable
internal fun ReelScreen(
    session: StreamSession,
    originBusy: Boolean,
    standing: (PostView) -> Standing,
    revealed: (PostView) -> Boolean,
    onReveal: (PostView) -> Unit,
    onWantMore: () -> Unit,
    onSeen: (postId: String) -> Unit,
    onSeenCheckpoint: () -> Unit,
    doors: ReelDoors,
    origin: StreamOrigin = StreamOrigin.Feed,
    originFailed: Boolean = false,
    onRetry: () -> Unit = onWantMore,
    playback: StreamPlayback = StreamPlayback(),
    /** The view the rail's figures were computed in, handed to the trace (CD-SR1). */
    traceViewer: String? = null,
    /** A sheet stands over the stream: the clip stops under it (`Reel.md:49`, `:83`). */
    covered: Boolean = false,
    /** What a pick kept on each clip's post waits on, `reel.caption.pending` (`Reel.md:71-75`). */
    pending: (PostView) -> StreamPending? = { null },
    /** The landing after the reader created the post: `reel.snackbar` says so, once (`Reel.md:13`). */
    published: Boolean = false,
    /** The rail's acts and the menu's doors; null draws the author and the score alone. */
    acts: StreamActs? = null,
    /** `reel.snackbar`'s host: the route's, which the post's acts answer on too. */
    snackbar: SnackbarHostState = remember { SnackbarHostState() },
) {
    // THE TAGS-AND-REFERENCES SHEET OVER THE STREAM (`Reel.md:83`): raised by a
    // clip's `reel.caption.tagsLine`, the one sheet every host raises.
    var refsFor by rememberSaveable { mutableStateOf<String?>(null) }
    // EVERY LAYER OVER THE STREAM SAYS IT IS UP (Reel.md:57; ReelMenu.md:3): the
    // menu sheet, the opinion pad, a reading, the terms, the report, the
    // think-twice dialog — each a window of its own — announce themselves here,
    // and the clip stops under any of them ([CoveringLayers]).
    val layers = rememberCoveringLayers()
    VeilFaultsSpeakOn(snackbar)
    val sheetUp = covered || refsFor != null || layers.cover != null
    val menu = rememberStreamMenuSheets()
    // THE STATUS STRIP SHOWS THE STREAM'S DARK GROUND with light icons while
    // the stream is up (seam 169, `SystemBars.kt`); the clip itself stops
    // below the strip (`Reel.md:29`).
    DeclareBarGround(BarGround.ForcedDark)
    val pager = rememberPagerState(initialPage = session.start.coerceAtLeast(0)) { session.clips.size }
    StreamEffects(pager, session, originBusy, onWantMore, onSeen, onSeenCheckpoint, playback.onStageClip)
    CompositionLocalProvider(LocalCoveringLayers provides layers, LocalSnackbarHostState provides snackbar) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(StreamOverlay.Ground)
                .dataNode(REEL)
                // The stream is a surface of its own (no Scaffold), so it says
                // itself that its registered ids surface.
                .dataNodeSurface(),
        ) {
            StreamPages(
                pager = pager,
                session = session,
                page = { post, onStage, line ->
                    StreamPage(
                        post = post,
                        onStage = onStage,
                        line = line,
                        onRetry = onRetry,
                        standing = standing(post),
                        veiled = post.isSensitive() && !revealed(post),
                        onReveal = { onReveal(post) },
                        doors = doors,
                        traceViewer = traceViewer,
                        paused = playback.paused == post.id,
                        onPause = { playback.onPause(post.id) },
                        onPlay = { playback.onPlay(post.id) },
                        covered = sheetUp,
                        pending = pending(post),
                        onOpenRefs = { refsFor = post.id },
                        rail = acts?.let { StreamRailActs(it, menu.sheets, snackbar) },
                    )
                },
                origin = origin,
                originFailed = originFailed,
            )
            // A HIDE THAT TOOK EVERY CLIP (ReelMenu.md:47, :49): the stream stays,
            // its back disc the one way out.
            if (session.clips.isEmpty()) StreamEmpty()
            MediaDisc(
                label = origin.backLabel(),
                glyph = Icons.AutoMirrored.Filled.ArrowBack,
                onClick = doors.onBack,
                node = REEL / "backDisc",
                modifier = Modifier.align(Alignment.TopStart).padding(MEDIA_DISC_CORNER),
            )
            StreamSnackbar(published, snackbar, Modifier.align(Alignment.BottomCenter))
        }
        session.clips.firstOrNull { it.id == refsFor }?.let { post ->
            StreamRefsSheet(post, doors) { refsFor = null }
        }
        if (acts != null) StreamMenuSheets(menu, session.clips, acts, snackbar)
    }
}

/**
 * The clips, paged vertically (`Reel.md:121`). A clip draws inside the view
 * hierarchy here, so the page that leaves mid-swipe is clipped by its own
 * bounds and never paints over the status strip: the one case Media3's surface
 * page names TextureView for, where `SurfaceView` "does not meet your needs"
 * (developer.android.com/media/media3/ui/surface). ON THE STAGE IS SETTLED
 * THERE: a clip only partly on screen mid-swipe neither plays nor counts as
 * seen (seam 511 G9). THE LOAD THAT DID NOT COME (`Reel.md:131`): the last held
 * clip stays and plays on, the line at its head.
 */
@Composable
private fun StreamPages(
    pager: PagerState,
    session: StreamSession,
    page: @Composable (post: PostView, onStage: Boolean, line: StreamLine?) -> Unit,
    origin: StreamOrigin,
    originFailed: Boolean,
) {
    CompositionLocalProvider(LocalVideoSurfaceType provides VideoSurfaceType.TextureView) {
        VerticalPager(
            state = pager,
            key = { at -> session.clips[at].id },
            modifier = Modifier.fillMaxSize(),
        ) { at ->
            val line = when {
                session.saysLastClip(at, origin) -> StreamLine.End
                originFailed && session.wantsMore(at) -> StreamLine.Fault
                else -> null
            }
            page(session.clips[at], at == pager.settledPage, line)
        }
    }
}

/**
 * `reel.snackbar` (`Reel.md:13`, `:205-207`): the house snackbar at its place
 * above the bar, the light bar over the stream — the dark theme's inverse
 * ground the stream wears. The create landing's line once, the post's acts'
 * aftermath (Saved, the hide's Undo, a report), the opinion's signed line and
 * the hold's faults all say themselves here.
 */
@Composable
private fun StreamSnackbar(published: Boolean, host: SnackbarHostState, modifier: Modifier) {
    val scope = rememberCoroutineScope()
    LandedSnackbar(published) { text ->
        scope.launch { host.showSnackbar(NodeSnackbarVisuals(text, REEL / "snackbar")) }
    }
    CograSnackbarHost(host, modifier = modifier, testTag = (REEL / "snackbar").tag)
}

/** `reel.stage.empty` (ReelMenu.md:47): `Nothing here yet.` centred on the stream's black. */
@Composable
private fun BoxScope.StreamEmpty() {
    Box(Modifier.align(Alignment.Center).dataNode(REEL / "stage" / "empty")) {
        Text(
            text = stringResource(R.string.content_reel_empty),
            style = MaterialTheme.typography.titleMedium,
            color = StreamOverlay.Ink,
            modifier = Modifier.dataNode(REEL / "stage" / "empty" / "title"),
        )
    }
}

/**
 * What the stream does on its own: it counts the clip standing on the stage
 * seen, once, where its origin keeps a seen record (seam 511 G9: History.md:5,
 * `feed-ranking.md:765-767`); it asks the origin for its next page while the
 * last held clip stands and the origin has more — again after a page that
 * brought no clip (`Reel.md:131`); and it tells History the reading paused when
 * it leaves.
 */
@Composable
private fun StreamEffects(
    pager: PagerState,
    session: StreamSession,
    originBusy: Boolean,
    onWantMore: () -> Unit,
    onSeen: (String) -> Unit,
    onSeenCheckpoint: () -> Unit,
    onStageClip: (String) -> Unit,
) {
    val clips by rememberUpdatedState(session.clips)
    val seen by rememberUpdatedState(onSeen)
    val staged by rememberUpdatedState(onStageClip)
    LaunchedEffect(pager) {
        snapshotFlow { pager.settledPage }.collect { page ->
            clips.getOrNull(page)?.let {
                staged(it.id)
                seen(it.id)
            }
        }
    }
    val wantsMore = session.wantsMore(pager.settledPage) && !originBusy
    LaunchedEffect(wantsMore, session.clips.size) { if (wantsMore) onWantMore() }
    val checkpoint by rememberUpdatedState(onSeenCheckpoint)
    DisposableEffect(Unit) { onDispose { checkpoint() } }
}

/** One clip's screen: its stage, its discs, its rail and its caption. */
@Composable
private fun StreamPage(
    post: PostView,
    onStage: Boolean,
    line: StreamLine?,
    onRetry: () -> Unit,
    standing: Standing,
    veiled: Boolean,
    onReveal: () -> Unit,
    doors: ReelDoors,
    traceViewer: String?,
    paused: Boolean,
    onPause: () -> Unit,
    onPlay: () -> Unit,
    covered: Boolean,
    pending: StreamPending?,
    onOpenRefs: () -> Unit,
    rail: StreamRailActs? = null,
) {
    if (rail != null) ReadCountsOnStage(post.id, onStage, rail.acts.readCounts)
    BoxWithConstraints(modifier = Modifier.fillMaxSize().clipToBounds()) {
        // A REMOVAL TAKEN WHILE THE STREAM STANDS ON IT (ReelMenu.md:69-73): its
        // mark in the clip's place, the rail and the handle staying, the discs
        // and the seek line gone, and never the next clip by itself.
        if (post.removed) {
            StreamRemovalMark(post)
        } else {
            StreamClip(post, onStage, veiled, onReveal, paused, onPause, onPlay, covered)
        }
        StreamRail(post, standing, traceViewer, doors, rail)
        StreamCaption(
            post = post,
            veiled = veiled,
            onReveal = onReveal,
            notice = line,
            onRetry = onRetry,
            pending = pending,
            onOpenRefs = onOpenRefs,
            // At most half the stage once unfolded (Reel.md:73); folded back by a swipe (:79).
            maxHeight = maxHeight / 2,
            onStage = onStage,
        )
    }
}

/**
 * Whether the clip stands paused on its own frame, and how it plays on. THE
 * ARRIVAL READS SUPPRESSION (`Reel.md:135`, `:137`): the tapped clip and every
 * clip a swipe brings stand paused with the play disc until its tap — read
 * each time a clip takes the stage, never followed. THE PAUSED LOOK IS
 * SUPPRESSION'S (`:39`): the reader's own pause wears the same play disc.
 */
private class ClipPlay(
    suppressed: Boolean,
    paused: Boolean,
    private val started: MutableState<Boolean>,
    /** A layer covers the clip, or its lifting is still to be answered ([rememberHeadphones]). */
    val held: Boolean,
    private val onPlay: () -> Unit,
) {
    val showsPlay: Boolean = (suppressed && !started.value) || paused

    fun play() {
        started.value = true
        onPlay()
    }
}

@Composable
private fun rememberClipPlay(
    postId: String,
    onStage: Boolean,
    paused: Boolean,
    covered: Boolean,
    onPause: () -> Unit,
    onPlay: () -> Unit,
): ClipPlay {
    val context = LocalContext.current
    val suppression = LocalAutoplaySuppression.current
    var suppressed by remember(postId, onStage) { mutableStateOf(onStage && suppression.suppressed(context)) }
    val started = remember(postId, onStage) { mutableStateOf(false) }
    // COMING BACK IS AN ARRIVAL TOO, from a page the stream opened and from the
    // background alike: suppressed, the clip stands paused though the reader had
    // started it (Reel.md:191, :201 (design round 89 clip return, e976035f5)).
    var left by remember { mutableStateOf(false) }
    // The headphones came out meanwhile: the system's pause, held with the
    // stream like the reader's own, and standing from this frame on.
    val headphones = rememberHeadphones()
    val pause by rememberUpdatedState(onPause)
    val under by rememberUpdatedState(covered)
    fun hearHeadphones() {
        if (headphones.cameOut() && onStage) {
            suppressed = true
            started.value = false
            pause()
        }
    }
    LifecycleStartEffect(postId, onStage) {
        if (left) {
            suppressed = onStage && suppression.suppressed(context)
            started.value = false
            left = false
        }
        hearHeadphones()
        // The layer still stands over the clip: its lifting is a return too.
        if (under) headphones.leaving()
        onStopOrDispose {
            left = true
            headphones.leaving()
        }
    }
    // Held until the lifting is answered, so a stopped clip never plays for a frame.
    var held by remember { mutableStateOf(false) }
    LaunchedEffect(covered, onStage) {
        when {
            covered -> headphones.leaving()
            held -> hearHeadphones()
        }
        held = covered
    }
    val play by rememberUpdatedState(onPlay)
    return ClipPlay(suppressed, paused, started, held = covered || held) { play() }
}

/** The clip on its stage, under its veil; [onTap] null takes no tap. */
@Composable
private fun StreamStage(
    clip: MediaAssetView,
    live: Boolean,
    veiled: Boolean,
    onReveal: () -> Unit,
    playing: Boolean,
    onTap: (() -> Unit)?,
    tapLabel: String,
    onSystemPause: () -> Unit,
) {
    val tap by rememberUpdatedState(onTap)
    SensitiveVeil(
        veiled = veiled,
        onReveal = onReveal,
        modifier = Modifier.fillMaxSize(),
        veilText = stringResource(DesignR.string.sensitive_veil_label),
        testTag = (REEL / "stage" / "veil").tag,
    ) {
        Box(
            Modifier
                .fillMaxSize()
                .dataNode(REEL / "stage")
                .stageTap(enabled = onTap != null) { tap?.invoke() }
                .then(
                    if (onTap == null) {
                        Modifier
                    } else {
                        Modifier.semantics {
                            onClick(label = tapLabel) {
                                tap?.invoke()
                                true
                            }
                        }
                    },
                ),
        ) {
            // A VEILED CLIP NEVER PLAYS (ReelSensitive.md:5): no player is
            // composed under the veil, so nothing claims the stage.
            if (live) {
                // The post's own word on the shape, else the player's (Reel.md:37
                // (design round 89 reel fill, d0a3c5c6c)); never the reserving square.
                val shape = clip.statedRatio ?: clipShape(clip.url)
                VideoPlayer(
                    url = clip.url,
                    posterUrl = null,
                    autoplay = playing,
                    durationMs = clip.durationMs,
                    controls = VideoControls.Stream,
                    contentScale = streamScale(shape),
                    videoAspectRatio = shape,
                    contentDescription = clip.altText,
                    chromeInsets = PaddingValues(bottom = SEEK_BOTTOM),
                    seekNode = REEL / "seekLine",
                    modifier = Modifier.fillMaxSize(),
                    overlay = { Washes() },
                    onSystemPause = onSystemPause,
                )
            }
        }
    }
}

/** The disc in the stage's top corner: the play disc while the clip stands paused, else the sound disc. */
@Composable
private fun BoxScope.StreamCorner(showsPlay: Boolean, onPlay: () -> Unit) {
    val corner = Modifier.align(Alignment.TopEnd).padding(MEDIA_DISC_CORNER)
    if (showsPlay) {
        MediaDisc(
            label = stringResource(R.string.content_reel_play),
            glyph = Icons.Filled.PlayArrow,
            onClick = onPlay,
            node = REEL / "playDisc",
            modifier = corner,
        )
    } else {
        SoundDisc(node = REEL / "soundDisc", modifier = corner)
    }
}

/** The clip on its stage, its corner disc and its wait: a clip that stands, never a removed one. */
@Composable
private fun BoxScope.StreamClip(
    post: PostView,
    onStage: Boolean,
    veiled: Boolean,
    onReveal: () -> Unit,
    paused: Boolean,
    onPause: () -> Unit,
    onPlay: () -> Unit,
    covered: Boolean,
) {
    val clip = post.attachments.single()
    val play = rememberClipPlay(post.id, onStage, paused, covered, onPause, onPlay)
    val live = onStage && !veiled
    val cannotLoad = live && clipCannotLoad(clip.url)
    StreamStage(
        clip = clip,
        live = live,
        veiled = veiled,
        onReveal = onReveal,
        // Stopped under a sheet; played on when it closes only if the
        // reader had not paused it (`Reel.md:85`, `:169`).
        playing = !play.showsPlay && !play.held,
        // A TAP ON THE CLIP PAUSES IT, A TAP AGAIN PLAYS IT (`Reel.md:39`,
        // `:41`): only once its first picture has come, so a clip still
        // loading — or one that cannot load — answers nothing, and carries no
        // action (`:269`). A sheet over the stream takes its own taps (`:49`).
        onTap = (if (play.showsPlay) play::play else onPause)
            .takeIf { live && !covered && !cannotLoad && clipHasFrame(clip.url) },
        // THE PAUSE HAS A NAME (Reel.md:267, :269; jakob 2026-12-16): the
        // clip's own action reads `Pause` while it plays and `Play` while it
        // stands paused, so a reader who cannot tap the frame reaches it too.
        tapLabel = stringResource(
            if (play.showsPlay) R.string.content_reel_play_action else R.string.content_reel_pause_action,
        ),
        // Stopped by the system it stands paused as the reader's own pause does.
        onSystemPause = onPause,
    )
    if (cannotLoad) {
        StageUnloaded(cover = clip.cover?.takeUnless { it.status.hidden() }?.url, onRetry = { retryClip(clip.url) })
    }
    if (live) StreamCorner(showsPlay = play.showsPlay, onPlay = play::play)
    StageLoading(waiting = live && !cannotLoad && (!clipHasFrame(clip.url) || clipIsStalled(clip.url)))
}

/**
 * `reel.stage.removalMark` (ReelMenu.md:69-73): the removal's mark, its line
 * and when, centred on the stage clear of the rail, in the clip's place.
 */
@Composable
private fun BoxScope.StreamRemovalMark(post: PostView) {
    RemovedPlaceholder(
        reason = removalReason(post.removal, post.moderation),
        modifier = Modifier.align(Alignment.Center).padding(start = CAPTION_START, end = CAPTION_END),
        timestamp = post.removal?.let { ageLadder(it.at, Instant.now()) },
        node = REEL / "stage" / "removalMark",
    )
}

/**
 * THE STAGE'S TAP "where no other control stands" (`Reel.md:39`): the rail,
 * the caption's controls and the discs stand above the stage and take their
 * own taps first. The seek line is the one control drawn INSIDE the stage
 * (the player's own chrome), and it seeks on its press without consuming it,
 * so its 48dp target over the bar — [SEEK_BOTTOM] plus the target (`:55`) —
 * is left to it here. A drag is the pager's: past the touch slop the tap is
 * cancelled (`detectTapGestures`).
 */
private fun Modifier.stageTap(enabled: Boolean, onTap: () -> Unit): Modifier = if (!enabled) {
    this
} else {
    pointerInput(Unit) {
        val seekReach = (SEEK_BOTTOM + SEEK_TARGET).toPx()
        detectTapGestures { at -> if (at.y < size.height - seekReach) onTap() }
    }
}

/**
 * HOW A CLIP MEETS THE STREAM'S STAGE, by its own shape [ratio], width over
 * height — the stream's one decision, never the viewers' or the card's
 * (Reel.md:29-41 (design round 89 reel fill, d0a3c5c6c); jakob 2026-12-22):
 *
 * - 9:16 or taller: AS TALL AS THE STAGE. On a stage taller for its width than
 *   the clip its sides are cut evenly, however much that takes, and nothing
 *   above or below (`:31`, `:35`); on a wider one the black stands beside it
 *   (`:41`).
 * - wider than that: WHOLE, the black above and below on a phone (`:39`).
 *
 * Null is a shape nobody knows yet, so there is no picture to fit.
 */
internal fun streamScale(ratio: Float?): ContentScale =
    if (ratio != null && ratio <= NINE_SIXTEEN * NEAR_NINE_SIXTEEN) ContentScale.FillHeight else ContentScale.Fit

/** An upright phone clip's shape, width over height. */
private const val NINE_SIXTEEN = 9f / 16f

/**
 * A clip an encoder left a hair wider still counts as 9:16: one percent of it
 * (Reel.md:33 (design round 89 reel fill, d0a3c5c6c)), the web's own bound
 * (`stream-clip.ts`). 1080 x 1918 fills; 1080 x 1900 stands whole.
 */
private const val NEAR_NINE_SIXTEEN = 1.01f

/** What the stream's plate says at the caption's head, if anything. */
private enum class StreamLine {
    End,
    Fault,
}

/**
 * G5 — THE ONE FUNCTION FOR A CLIP WAITING FOR ITS PICTURE (jakob, seam 513
 * item 29.2: "before the first picture and during a stall"): before the first
 * frame the stage is black, in a stall the frozen frame stands, and once
 * [LOADING_AFTER_MS] of either wait pass `Loading…` stands on the stream's
 * plate, centred on the stage — never in the caption's place, so the last
 * clip's line (`Reel.md:127`) stands beside it (seam 525). The seek line stays
 * in a stall.
 */
@Composable
private fun BoxScope.StageLoading(waiting: Boolean) {
    var overdue by remember(waiting) { mutableStateOf(false) }
    LaunchedEffect(waiting) {
        if (waiting) {
            delay(LOADING_AFTER_MS)
            overdue = true
        }
    }
    if (waiting && overdue) {
        // Its own line beside any the caption's head carries: a plate line
        // stands until the clip leaves (`Reel.md:217`).
        ReelPlate(
            text = stringResource(R.string.content_reel_loading),
            node = REEL / "stage" / "loading",
            modifier = Modifier.align(Alignment.Center),
        )
    }
}

/**
 * A CLIP THAT CANNOT LOAD (Reel.md:165-173): its [cover], whole at its own 4:5
 * and centred on the stream's black, once that cover has loaded (`:167`); and
 * `reel.stage.retry`, the outlined `Retry`, alone and centred with no sentence
 * — on the cover (`unloaded`, `:169`), or on the black where no cover could
 * be shown (`unloaded-bare`, `:171`), the keys the registry gives its two
 * faces and the web's `video-player.tsx` wears. The press asks for the clip
 * again, and it plays in the cover's place once it loads (`:173`).
 */
@Composable
internal fun BoxScope.StageUnloaded(cover: String?, onRetry: () -> Unit) {
    var coverLoaded by remember(cover) { mutableStateOf(false) }
    Box(
        Modifier.matchParentSize().background(StreamOverlay.Ground),
        contentAlignment = Alignment.Center,
    ) {
        if (cover != null) {
            AsyncImage(
                model = cover,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onSuccess = { coverLoaded = true },
                onError = { coverLoaded = false },
                // Held invisible until it has loaded, so a cover still on its
                // way never stands half-drawn behind the Retry.
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(COVER_RATIO)
                    .alpha(if (coverLoaded) 1f else 0f)
                    // Not a registered node (the board names none): a test handle only.
                    .testTag(STAGE_COVER_TAG),
            )
        }
        CograButton(
            text = stringResource(R.string.content_reel_retry),
            onClick = onRetry,
            kind = ButtonKind.Outlined,
            size = ButtonSize.Compact,
            testTag = (REEL / "stage" / "retry").keyed(if (coverLoaded) "unloaded" else "unloaded-bare").tag,
        )
    }
}

/** The cover's own shape on the stream when its clip cannot load (Reel.md:167). */
private const val COVER_RATIO = 4f / 5f

/** The unloaded cover's test handle; the registry names no node for it. */
internal const val STAGE_COVER_TAG = "reel_stage_cover"

/** The two washes (`Reel.jsx:250-255`): chrome over photography needs its own contrast. */
@Composable
private fun BoxScope.Washes() {
    Box(
        Modifier
            .align(Alignment.TopCenter)
            .fillMaxWidth()
            .height(WASH_TOP)
            .background(Brush.verticalGradient(listOf(StreamOverlay.WashTop, Color.Transparent)))
            .dataNode(REEL / "washTop"),
    )
    Box(
        Modifier
            .align(Alignment.BottomCenter)
            .fillMaxWidth()
            .height(WASH_BOTTOM)
            .background(Brush.verticalGradient(listOf(Color.Transparent, StreamOverlay.WashBottom)))
            .dataNode(REEL / "washBottom"),
    )
}

/**
 * The rail (`ReelRail.jsx`), in its ruled order top to bottom (Reel.md:105):
 * the author, the opinion, the comments, the share, the score, the ⋮. With no
 * [rail] — a host outside the app's graph — the author and the score alone.
 */
@Composable
private fun BoxScope.StreamRail(
    post: PostView,
    standing: Standing,
    traceViewer: String?,
    doors: ReelDoors,
    rail: StreamRailActs?,
) {
    val node = REEL / "rail"
    ReelRail(
        node = node,
        modifier = Modifier
            .align(Alignment.BottomEnd)
            .padding(end = RAIL_END, bottom = RAIL_BOTTOM),
    ) {
        post.author?.let { author ->
            ReelRailAuthor(
                name = author.displayName ?: author.handle,
                avatarUrl = author.avatar?.url,
                onOpenProfile = { doors.onOpenProfile(author.handle) },
                node = node / "author",
            )
        }
        if (rail != null) {
            rail.acts.stance(post, node / "stance", rememberFaultSaying(rail.snackbar))
            RailComments(post, node / "comments") { rail.acts.onOpenComments(post.id) }
            RailShare(post, node / "share", rail.acts.shareUrl)
        }
        // THE SCORE IS THE DOOR TO THE TRACE, whichever face it wears, as on
        // every other host (`Reel.md:113`, `:115`, `:187`): the card's figure,
        // a dash where none was found, the bare glyph over `Still settling`
        // while it settles. The tap hands the trace what the stream holds — the
        // post's cover and the view its figure came from (CD-SR1).
        val settling = standing == Standing.Settling
        ExplainableNumber(
            label = stringResource(R.string.content_feed_score),
            value = when (standing) {
                is Standing.Figure -> cardFigure(standing.score)
                Standing.Dash -> SCORE_DASH
                Standing.Settling -> null
            },
            pending = if (settling) stringResource(DesignR.string.pending_settling) else null,
            onOpen = {
                doors.onOpenTrace(
                    ScoreTap(
                        targetId = post.id,
                        kind = TraceThingKind.POST,
                        settling = settling,
                        viewer = traceViewer.takeUnless { settling },
                        cover = postCover(post),
                    ),
                )
            },
            overMedia = true,
            // ONE DOOR, KEYED BY THE FACE IT WEARS (`Reel.jsx:70-71`).
            node = (node / "score").keyed(standing.face()),
        )
        if (rail != null) RailMenu(post, rail.acts, rail.sheets, node / "menu")
    }
}

@Composable
private fun BoxScope.StreamCaption(
    post: PostView,
    veiled: Boolean,
    onReveal: () -> Unit,
    notice: StreamLine?,
    onRetry: () -> Unit,
    pending: StreamPending?,
    onOpenRefs: () -> Unit,
    maxHeight: Dp,
    onStage: Boolean,
) {
    val caption = REEL / "caption"
    val pendingText = pending?.let {
        stringResource(
            when (it) {
                StreamPending.KEY -> DesignR.string.stance_kept_waiting_key
                StreamPending.REVIEW -> DesignR.string.stance_kept_waiting_review
            },
        )
    }
    ReelCaption(
        handle = post.author?.handle,
        title = post.title.value,
        description = post.description.value,
        moreLabel = stringResource(R.string.content_more),
        lessLabel = stringResource(R.string.content_less),
        maxHeight = maxHeight,
        foldKey = onStage,
        node = caption,
        notice = notice?.let { line -> { StreamNoticePlate(line, caption / "notice", onRetry) } },
        modifier = Modifier
            .align(Alignment.BottomStart)
            .padding(start = CAPTION_START, end = CAPTION_END, bottom = CAPTION_BOTTOM),
        descriptionVeil = { content ->
            // The words veil with the clip (ReelSensitive.md:17), on the
            // existing veil until the stream's own dress (slice 4).
            SensitiveVeil(veiled = veiled, onReveal = onReveal, testTag = (caption / "show").tag, content = content)
        },
        pending = pendingText?.let { text -> { ReelCaptionPending(text, node = caption / "pending") } },
        // THE POST CARD'S OWN TAGS-AND-REFERENCES LINE, closing the caption
        // (`Reel.md:77-83`): ONE control — the whole line opens the sheet, its
        // chips inert inside it — drawn at 34 and answering at 48, absent with
        // no tag and no reference. Outside the description's veil, so it stays
        // readable over a veiled clip (ReelSensitive.md).
        tagsLine = {
            TopicsLine(
                topics = post.topics,
                referenceCount = post.citationCount,
                onOpenTopic = {},
                testTagPrefix = "reel",
                onOpen = onOpenRefs,
                node = caption / "tagsLine",
                overMedia = true,
            )
        },
    )
}

/**
 * `postDetail.refsSheet` over the stream (`Reel.md:83-87`): the sheet drawn
 * once, one path wherever it is raised — its rows reading the cited things
 * as it rises — and every row leaving for its page reading `Back to the stream`.
 */
@Composable
private fun StreamRefsSheet(post: PostView, doors: ReelDoors, onDismiss: () -> Unit) {
    RefsSheet(
        topics = post.topics,
        node = post.citingNode,
        referenceCount = post.citationCount,
        held = post.references,
        onDismiss = onDismiss,
        onOpenTopic = doors.onOpenTopic,
        onOpenActor = doors.onOpenRefActor,
        onOpenPost = doors.onOpenRefPost,
        testTagPrefix = "reel",
        registered = POST_DETAIL / "refsSheet",
    )
}

/**
 * The caption's head line on the stream's plate, keyed by its value
 * (`Reel.jsx:181-193`): `end` and `fault` as drawn. The load that did not
 * come carries its `Retry`, named `Retry loading more`, asking the origin's
 * next page again (`Reel.md:131`, `:133`).
 */
@Composable
private fun StreamNoticePlate(line: StreamLine, notice: DataNode, onRetry: () -> Unit) {
    val key = when (line) {
        StreamLine.End -> "end"
        StreamLine.Fault -> "fault"
    }
    val text = stringResource(
        when (line) {
            StreamLine.End -> R.string.content_reel_last_clip
            StreamLine.Fault -> R.string.content_reel_more_failed
        },
    )
    val retry: (@Composable () -> Unit)? = if (line == StreamLine.Fault) {
        {
            InlineAction(
                text = stringResource(R.string.content_reel_retry),
                onClick = onRetry,
                size = InlineSize.Small,
                contentDescription = stringResource(R.string.content_reel_retry_more),
                node = (notice / "retry").keyed(key),
            )
        }
    } else {
        null
    }
    ReelPlate(text = text, node = notice.keyed(key), action = retry)
}

/** The board's `state` value whose face the score door wears (`Reel.jsx:144-152`). */
private fun Standing.face(): String = when (this) {
    is Standing.Figure -> "playing"
    Standing.Dash -> "moved"
    Standing.Settling -> "settling"
}

/** The post's whole body is marked sensitive (one state, D12). */
private fun PostView.isSensitive(): Boolean = isSensitive(content, description, attachmentsStatus)

/** The stream's registered prefix (`nodes.json` `reel`). */
private val REEL = DataNode("reel")

/** The board's distances over the bar (`Reel.jsx:141,178,198`): the stage now ends at the bar's top (seam 513 G14). */
private val SEEK_BOTTOM = 4.dp

/** `reel.seekLine`'s touch target, 48dp rising from its track (`Reel.md:55`). */
private val SEEK_TARGET = 48.dp
private val CAPTION_BOTTOM = 66.dp
private val RAIL_BOTTOM = 96.dp

/** `left: 16, right: 76` (`ReelCaption.jsx:57-58`); the rail's `right: 4` (`ReelRail.jsx:174`). */
private val CAPTION_START = 16.dp
private val CAPTION_END = 76.dp
private val RAIL_END = 4.dp

/**
 * The top wash `height: 140` (`Reel.jsx:120`); the bottom one rises 195 from
 * the stage's foot, the bar's top edge (`_shared.jsx` `REEL_WASH_BOTTOM`).
 */
private val WASH_TOP = 140.dp
private val WASH_BOTTOM = 195.dp

/** G5's wait before `Loading…` (seam 513 item 29). */
private const val LOADING_AFTER_MS = 200L

/** How long the kept picks stay watched once the stream stops collecting them (a configuration change). */
private const val SUBSCRIBED_MS = 5_000L

/** The paused clip once [postId] is played: no pause left on it. */
internal fun pausedAfterPlay(paused: String?, postId: String): String? = paused.takeUnless { it == postId }

/** The paused clip once [postId] takes the stage: only its own pause stands (`Reel.md:47`). */
internal fun pausedAfterStage(paused: String?, postId: String): String? = paused.takeIf { it == postId }
