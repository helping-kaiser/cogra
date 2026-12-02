// THE STREAM (design/designs/canonical/screens/Reel.jsx, behavior/Reel.md):
// the feed's clips at least as tall as they are wide, one at a time, paged
// vertically in the feed's order — the slice the feed opens (slice 1 of the
// Reel; the other origins, the rail's acts and its ⋮ come later, staged).
//
// HOW IT READS THE FEED: the Feed root's own ViewModel, reached through the
// Feed back-stack entry by the shell — Navigation's documented way to share a
// ViewModel with a destination below on the stack
// (developer.android.com/training/dependency-injection/hilt-jetpack#viewmodel-navigation,
// `hiltViewModel(backStackEntry)`). So the stream narrows the very list the
// reader was reading, with its loaded pages, its frozen order and its pager,
// and no second copy of the feed exists to drift from it.

package com.cogra.feature.content

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.BarGround
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.DeclareBarGround
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.ExplainableNumber
import com.cogra.core.designsystem.v2.media.LocalAutoplaySuppression
import com.cogra.core.designsystem.v2.media.LocalVideoSurfaceType
import com.cogra.core.designsystem.v2.media.MEDIA_DISC_CORNER
import com.cogra.core.designsystem.v2.media.MediaDisc
import com.cogra.core.designsystem.v2.media.ReelCaption
import com.cogra.core.designsystem.v2.media.ReelPlate
import com.cogra.core.designsystem.v2.media.ReelRail
import com.cogra.core.designsystem.v2.media.ReelRailAuthor
import com.cogra.core.designsystem.v2.media.SensitiveVeil
import com.cogra.core.designsystem.v2.media.SoundDisc
import com.cogra.core.designsystem.v2.media.VideoControls
import com.cogra.core.designsystem.v2.media.VideoPlayer
import com.cogra.core.designsystem.v2.media.VideoSurfaceType
import com.cogra.core.designsystem.v2.media.clipHasFrame
import com.cogra.core.designsystem.v2.token.StreamOverlay
import com.cogra.domain.PostView
import com.cogra.domain.content.isRevealed
import com.cogra.domain.feed.FeedCard
import com.cogra.domain.removal.marked
import com.cogra.domain.score.SCORE_DASH
import com.cogra.domain.score.Standing
import com.cogra.domain.score.cardFigure
import com.cogra.feature.saved.rememberHiddenSet
import com.cogra.feature.saved.viewState
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import javax.inject.Inject
import com.cogra.core.designsystem.R as DesignR

/** The stream as held across the reader's visits to the detail and the profile it opens. */
@HiltViewModel
class ReelViewModel @Inject constructor() : ViewModel() {
    private val _session = MutableStateFlow<StreamSession?>(null)
    val session: StateFlow<StreamSession?> = _session.asStateFlow()

    /** The origin's list as it stands now; the first offer opens the stream on [postId]. */
    internal fun offer(origin: List<PostView>, hasMore: Boolean, postId: String) {
        _session.update { held -> held?.offered(origin, hasMore) ?: StreamSession.open(origin, postId, hasMore) }
    }
}

/** What the stream's doors and lines do, routed by the shell. */
data class ReelDoors(
    /** `reel.backDisc`: the stream closes onto the feed it narrowed (`Reel.md:107`). */
    val onBack: () -> Unit,
    /** `reel.rail.author`: the author's profile, its arrow `Back to the stream` (`:105`). */
    val onOpenProfile: (handle: String) -> Unit,
    /** `reel.rail.score`: the post's detail, its arrow `Back to the stream` (`:33`). */
    val onOpenPost: (postId: String) -> Unit,
)

/**
 * The stream opened from the feed on [postId]. [origin] is the Feed root's
 * own ViewModel (see the file's head); [viewerId] whose figures the score
 * reads.
 */
@Composable
fun ReelRoute(
    postId: String,
    origin: FeedViewModel,
    viewerId: String?,
    doors: ReelDoors,
    viewModel: ReelViewModel = hiltViewModel(),
    scores: ScoreDoorViewModel = hiltViewModel(),
) {
    val feed by origin.state.collectAsStateWithLifecycle()
    // THE FEED AS IT IS DRAWN (FeedScreen's own cut): the hidden people's rows
    // out, every card as this device knows it now.
    val hidden = rememberHiddenSet().viewState()
    val marks = rememberRemovedMarks()
    val posts = remember(feed.cards, hidden, marks) {
        feed.cards.filterNot { hidden.hides(it.authorId, it.id) }
            .mapNotNull { (it.marked(marks) as? FeedCard.Post)?.post }
    }
    LaunchedEffect(posts, feed.hasNextPage) { viewModel.offer(posts, feed.hasNextPage, postId) }
    val session by viewModel.session.collectAsStateWithLifecycle()
    val standings by scores.standings.collectAsStateWithLifecycle()
    val held = session ?: return
    // A clip gone between the tap and the open leaves no stream to stand.
    if (held.start < 0) {
        LaunchedEffect(Unit) { doors.onBack() }
        return
    }
    ReelScreen(
        session = held,
        originBusy = feed.loadingMore || feed.transportFault != null,
        standing = { post -> standings.of(viewerId, post.id, post.landing.isPending) },
        revealed = { post -> feed.reveals.isRevealed(post.id, post.sensitiveMark()) },
        onReveal = { post -> origin.onReveal(post.id, post.sensitiveMark()) },
        onWantMore = origin::loadMore,
        onSeen = { id -> origin.seenCards.onCardsSeen(listOf(id)) },
        onSeenCheckpoint = origin.seenCards::onSeenCheckpoint,
        doors = doors,
    )
}

/**
 * The stream, stateless: [session] the held clips, [originBusy] the origin
 * loading or failed (no ask leaves then), [standing] each clip's score face,
 * [revealed] whether the reader has looked under a clip's veil.
 */
@Composable
fun ReelScreen(
    session: StreamSession,
    originBusy: Boolean,
    standing: (PostView) -> Standing,
    revealed: (PostView) -> Boolean,
    onReveal: (PostView) -> Unit,
    onWantMore: () -> Unit,
    onSeen: (postId: String) -> Unit,
    onSeenCheckpoint: () -> Unit,
    doors: ReelDoors,
) {
    // THE STATUS STRIP SHOWS THE STREAM'S DARK GROUND with light icons while
    // the stream is up (seam 169, `SystemBars.kt`); the clip itself stops
    // below the strip (`Reel.md:7`).
    DeclareBarGround(BarGround.ForcedDark)
    val pager = rememberPagerState(initialPage = session.start) { session.clips.size }
    StreamEffects(pager, session, originBusy, onWantMore, onSeen, onSeenCheckpoint)
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(StreamOverlay.Ground)
            .dataNode(REEL),
    ) {
        // A clip draws inside the view hierarchy here, so the page that leaves
        // mid-swipe is clipped by its own bounds and never paints over the
        // status strip: the one case Media3's surface page names TextureView
        // for, where `SurfaceView` "does not meet your needs"
        // (developer.android.com/media/media3/ui/surface).
        CompositionLocalProvider(LocalVideoSurfaceType provides VideoSurfaceType.TextureView) {
            VerticalPager(
                state = pager,
                key = { page -> session.clips[page].id },
                modifier = Modifier.fillMaxSize(),
            ) { page ->
                val post = session.clips[page]
                StreamPage(
                    post = post,
                    // ON THE STAGE IS SETTLED THERE: a clip only partly on
                    // screen mid-swipe neither plays nor counts as seen
                    // (seam 511 G9).
                    onStage = page == pager.settledPage,
                    end = session.isEnd(page),
                    standing = standing(post),
                    veiled = post.isSensitive() && !revealed(post),
                    onReveal = { onReveal(post) },
                    doors = doors,
                )
            }
        }
        MediaDisc(
            label = stringResource(R.string.content_reel_back_feed),
            glyph = Icons.AutoMirrored.Filled.ArrowBack,
            onClick = doors.onBack,
            node = REEL / "backDisc",
            modifier = Modifier.align(Alignment.TopStart).padding(MEDIA_DISC_CORNER),
        )
    }
}

/**
 * What the stream does on its own: it counts the clip standing on the stage
 * seen, once (seam 511 G9: History.md:5, `feed-ranking.md:765-767`); it asks
 * the feed for its next window while the last held clip stands and the feed
 * has more — again after a window that brought no clip (`Reel.md:61`); and it
 * tells History the reading paused when it leaves.
 */
@Composable
private fun StreamEffects(
    pager: PagerState,
    session: StreamSession,
    originBusy: Boolean,
    onWantMore: () -> Unit,
    onSeen: (String) -> Unit,
    onSeenCheckpoint: () -> Unit,
) {
    val clips by rememberUpdatedState(session.clips)
    val seen by rememberUpdatedState(onSeen)
    LaunchedEffect(pager) {
        snapshotFlow { pager.settledPage }.collect { page -> clips.getOrNull(page)?.let { seen(it.id) } }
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
    end: Boolean,
    standing: Standing,
    veiled: Boolean,
    onReveal: () -> Unit,
    doors: ReelDoors,
) {
    val clip = post.attachments.single()
    val context = LocalContext.current
    val suppression = LocalAutoplaySuppression.current
    // THE ARRIVAL READS SUPPRESSION (`Reel.md:65`, `:67`): the tapped clip and
    // every clip a swipe brings stand paused on their own frame with the play
    // disc until its tap — read each time a clip takes the stage, never followed.
    val suppressed = remember(post.id, onStage) { onStage && suppression.suppressed(context) }
    var started by remember(post.id, onStage) { mutableStateOf(false) }
    val showsPlay = suppressed && !started
    Box(modifier = Modifier.fillMaxSize().clipToBounds()) {
        SensitiveVeil(
            veiled = veiled,
            onReveal = onReveal,
            modifier = Modifier.fillMaxSize(),
            veilText = stringResource(DesignR.string.sensitive_veil_label),
            testTag = (REEL / "stage" / "veil").tag,
        ) {
            Box(Modifier.fillMaxSize().dataNode(REEL / "stage")) {
                // A VEILED CLIP NEVER PLAYS (ReelSensitive.md:5): no player is
                // composed under the veil, so nothing claims the stage.
                if (onStage && !veiled) {
                    VideoPlayer(
                        url = clip.url,
                        posterUrl = null,
                        autoplay = !showsPlay,
                        durationMs = clip.durationMs,
                        controls = VideoControls.Stream,
                        contentScale = streamScale(clip.aspectRatio),
                        videoAspectRatio = clip.aspectRatio,
                        contentDescription = clip.altText,
                        chromeInsets = PaddingValues(bottom = SEEK_BOTTOM),
                        seekNode = REEL / "seekLine",
                        modifier = Modifier.fillMaxSize(),
                        overlay = { Washes() },
                    )
                }
            }
        }
        if (onStage && !veiled) {
            val corner = Modifier.align(Alignment.TopEnd).padding(MEDIA_DISC_CORNER)
            if (showsPlay) {
                MediaDisc(
                    label = stringResource(R.string.content_reel_play),
                    glyph = Icons.Filled.PlayArrow,
                    onClick = { started = true },
                    node = REEL / "playDisc",
                    modifier = corner,
                )
            } else {
                SoundDisc(node = REEL / "soundDisc", modifier = corner)
            }
        }
        StageLoading(waiting = onStage && !veiled && !clipHasFrame(clip.url))
        StreamRail(post, standing, doors)
        StreamCaption(
            post = post,
            veiled = veiled,
            onReveal = onReveal,
            notice = if (end) StreamLine.End else null,
        )
    }
}

/**
 * G3 — THE ONE SWITCH FOR A CLIP NOT THE STAGE'S SHAPE (jakob, seam 513 item
 * 29): the whole clip, screen-wide, centred on the stream's black, never
 * cropped — "we never show less of the video". Every shape fits; a crop
 * would be [ContentScale.Crop] here.
 */
internal fun streamScale(@Suppress("UNUSED_PARAMETER") ratio: Float): ContentScale = ContentScale.Fit

/** What the stream's plate says at the caption's head, if anything. */
private enum class StreamLine {
    End,
}

/**
 * G5 — THE ONE FUNCTION FOR A CLIP WITHOUT ITS PICTURE YET (jakob, seam 513
 * item 29): before the first frame the stage is black, and once
 * [LOADING_AFTER_MS] pass with none `Loading…` stands on the stream's plate,
 * centred on the stage — never in the caption's place, so the last clip's line
 * (`Reel.md:57`) stands beside it (seam 525). A stall mid-play says nothing new.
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
        // stands until the clip leaves (`Reel.md:93`).
        ReelPlate(
            text = stringResource(R.string.content_reel_loading),
            node = REEL / "stage" / "loading",
            modifier = Modifier.align(Alignment.Center),
        )
    }
}

/** The two washes (`Reel.jsx:116-127`): chrome over photography needs its own contrast. */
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
 * The rail as this slice draws it (`ReelRail.jsx`): the author and the score
 * door, in their ruled places. The stance, comments, share and ⋮ come with
 * the rail's acts (slice 3) — never drawn inert.
 */
@Composable
private fun BoxScope.StreamRail(post: PostView, standing: Standing, doors: ReelDoors) {
    val rail = REEL / "rail"
    ReelRail(
        node = rail,
        modifier = Modifier
            .align(Alignment.BottomEnd)
            .padding(end = RAIL_END, bottom = RAIL_BOTTOM),
    ) {
        post.author?.let { author ->
            ReelRailAuthor(
                name = author.displayName ?: author.handle,
                avatarUrl = author.avatar?.url,
                onOpenProfile = { doors.onOpenProfile(author.handle) },
                node = rail / "author",
            )
        }
        // THE SCORE IS THE DOOR TO THE POST, whichever face it wears
        // (`Reel.md:31-39`): the card's figure, a dash where none was found,
        // the bare glyph over `Still settling` while it settles.
        val settling = standing == Standing.Settling
        ExplainableNumber(
            label = stringResource(R.string.content_feed_score),
            value = when (standing) {
                is Standing.Figure -> cardFigure(standing.score)
                Standing.Dash -> SCORE_DASH
                Standing.Settling -> null
            },
            pending = if (settling) stringResource(DesignR.string.pending_settling) else null,
            onOpen = { doors.onOpenPost(post.id) },
            overMedia = true,
            // ONE DOOR, KEYED BY THE FACE IT WEARS (`Reel.jsx:70-71`).
            node = (rail / "score").keyed(standing.face()),
        )
    }
}

@Composable
private fun BoxScope.StreamCaption(post: PostView, veiled: Boolean, onReveal: () -> Unit, notice: StreamLine?) {
    val caption = REEL / "caption"
    ReelCaption(
        handle = post.author?.handle,
        title = post.title.value,
        description = post.description.value,
        moreLabel = stringResource(R.string.content_more),
        node = caption,
        notice = notice?.let { line ->
            {
                ReelPlate(
                    text = stringResource(
                        when (line) {
                            StreamLine.End -> R.string.content_reel_last_clip
                        },
                    ),
                    // Keyed by its value (`Reel.jsx:72-73`).
                    node = (caption / "notice").keyed(
                        when (line) {
                            StreamLine.End -> "end"
                        },
                    ),
                )
            }
        },
        modifier = Modifier
            .align(Alignment.BottomStart)
            .padding(start = CAPTION_START, end = CAPTION_END, bottom = CAPTION_BOTTOM),
        descriptionVeil = { content ->
            // The words veil with the clip (ReelSensitive.md:17), on the
            // existing veil until the stream's own dress (slice 4).
            SensitiveVeil(veiled = veiled, onReveal = onReveal, testTag = (caption / "show").tag, content = content)
        },
    )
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
private val CAPTION_BOTTOM = 66.dp
private val RAIL_BOTTOM = 96.dp

/** `left: 16, right: 76` (`ReelCaption.jsx:57-58`); the rail's `right: 4` (`ReelRail.jsx:174`). */
private val CAPTION_START = 16.dp
private val CAPTION_END = 76.dp
private val RAIL_END = 4.dp

/** `height: 140` and `260` (`Reel.jsx:120,125`). */
private val WASH_TOP = 140.dp
private val WASH_BOTTOM = 260.dp

/** G5's wait before `Loading…` (seam 513 item 29). */
private const val LOADING_AFTER_MS = 200L
