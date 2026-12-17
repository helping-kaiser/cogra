package com.cogra.feature.content

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.ActorChip
import com.cogra.core.designsystem.CollapsingTopBand
import com.cogra.core.designsystem.CollapsingTopBanner
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.EdgeSighting
import com.cogra.core.designsystem.LocalCardSettling
import com.cogra.core.designsystem.LocalSnackbarHostState
import com.cogra.core.designsystem.NodeSnackbarVisuals
import com.cogra.core.designsystem.PendingMarker
import com.cogra.core.designsystem.ProvideRowLineSlot
import com.cogra.core.designsystem.RowLine
import com.cogra.core.designsystem.RowLineSlotLines
import com.cogra.core.designsystem.SeenCardsEffect
import com.cogra.core.designsystem.StanceAxes
import com.cogra.core.designsystem.StanceZeroWords
import com.cogra.core.designsystem.collapsingTop
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.rememberCollapsingTop
import com.cogra.core.designsystem.rememberRowLineSlot
import com.cogra.core.designsystem.surfaceTopAppBarColors
import com.cogra.core.designsystem.v2.atom.BandBell
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograBandBell
import com.cogra.core.designsystem.v2.atom.CograBandChats
import com.cogra.core.designsystem.v2.atom.CograBandIdentity
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograMark
import com.cogra.core.designsystem.v2.atom.EmptyState
import com.cogra.core.designsystem.v2.atom.FilterTrigger
import com.cogra.core.designsystem.v2.atom.LoadingState
import com.cogra.core.designsystem.v2.atom.MoreFault
import com.cogra.core.designsystem.v2.atom.RefreshFault
import com.cogra.core.designsystem.v2.atom.Seam
import com.cogra.core.designsystem.v2.atom.filterTriggerName
import com.cogra.core.designsystem.v2.atom.taskRing
import com.cogra.core.designsystem.v2.atom.taskRingColors
import com.cogra.core.designsystem.v2.media.CoverKind
import com.cogra.core.designsystem.v2.media.CoveringLayers
import com.cogra.core.designsystem.v2.media.CoversSurface
import com.cogra.core.designsystem.v2.media.LocalCoveringLayers
import com.cogra.core.designsystem.v2.media.PreloadClips
import com.cogra.core.designsystem.v2.media.ScrollStageHost
import com.cogra.core.designsystem.v2.media.ScrollStageRow
import com.cogra.core.designsystem.v2.media.SurfaceCover
import com.cogra.core.designsystem.v2.token.Layout
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.LicenseChoice
import com.cogra.domain.PostView
import com.cogra.domain.content.SensitiveMark
import com.cogra.domain.content.isRevealed
import com.cogra.domain.feed.FeedCard
import com.cogra.domain.feed.FeedFilter
import com.cogra.domain.feed.feedFilterSummary
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.removal.RemovalKind
import com.cogra.domain.removal.marked
import com.cogra.domain.saved.SavedWrites
import com.cogra.domain.score.TraceThingKind
import com.cogra.domain.stance.StanceTarget
import com.cogra.feature.content.R
import com.cogra.feature.content.didntsign.ActDidntLandCard
import com.cogra.feature.content.didntsign.DidntSignCard
import com.cogra.feature.content.didntsign.DidntSignDoorViewModel
import com.cogra.feature.content.didntsign.FEED_DIDNT_LAND
import com.cogra.feature.content.didntsign.ProfileChangeDidntLandCard
import com.cogra.feature.content.edit.rememberSlowAnswer
import com.cogra.feature.content.reply.ReplyTarget
import com.cogra.feature.feedfilter.FeedFilterSheet
import com.cogra.feature.saved.LocalSavedHost
import com.cogra.feature.saved.asHiddenPerson
import com.cogra.feature.saved.rememberHiddenSet
import com.cogra.feature.saved.rememberSavedHost
import com.cogra.feature.saved.rememberSavedWrites
import com.cogra.feature.saved.viewState
import com.cogra.feature.stance.StanceControlRoute
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import com.cogra.feature.feedfilter.R as FilterR

/**
 * How many posts short of the end the tail watch sits — the same effective
 * distance as web's `TAIL_DISTANCE` (`infinite-list.ts`): far enough out
 * that the fetch is under way before the reader runs out of posts to read.
 */
internal const val FEED_TAIL_DISTANCE = 5

/**
 * The report confirm over the feed, wearing the registered `feed.reportSheet`
 * (FC-G10); the tag is the fallback the sheet shows only without its node.
 */
internal const val FEED_REPORT_SHEET = "feed_report_sheet"

/** Which post to watch in a list of this length, or -1 when there is none. */
internal fun feedTailIndexOf(count: Int): Int {
    if (count <= 0) return -1
    return maxOf(0, count - FEED_TAIL_DISTANCE)
}

@Suppress("LongMethod") // the route's body is the stateless screen's wiring, one line per forwarded slot
@Composable
fun FeedRoute(
    onOpenPost: (String) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    /**
     * A person tapped inside the comments sheet — its own door, so the
     * profile it opens can name the sheet as the way back (`Back to the
     * comments`, ProfileOther.md:73). Null routes it through [onOpenActor].
     */
    onOpenCommentActor: ((String) -> Unit)? = null,
    /**
     * A tag tapped inside the comments sheet — its own door, so the tag's page
     * names the sheet as the way back (`Back to the comments`, TagPage.md:91).
     * Null routes it through [onOpenTopic].
     */
    onOpenCommentTopic: ((String) -> Unit)? = null,
    /** A post opened from inside the comments sheet (`Back to the comments`, PostDetail.md:75); null: [onOpenPost]. */
    onOpenCommentPost: ((String) -> Unit)? = null,
    /**
     * The band's chats affordance. Null draws no control: the signed-in
     * reader's chat surface is an explicit gap on the canvas
     * (`graph.json`, `"the chat surface (not designed)"`), and a control
     * that opens nothing teaches the reader the band lies.
     */
    onChats: (() -> Unit)? = null,
    /** The band's bell (FeedUnread.md); null for a guest, who has no list. */
    bell: BandBell? = null,
    keyBanner: @Composable () -> Unit = {},
    /** The borrowed-view band, for the reader whose feed is not their own. */
    borrowedViewBand: @Composable () -> Unit = {},
    /** The deletion band, while the account's confirmed deletion is in its grace (`FeedDeleting`). */
    deletionBand: @Composable () -> Unit = {},
    refreshSignal: Boolean = false,
    onRefreshSignalConsumed: () -> Unit = {},
    banners: @Composable () -> Unit = {},
    /**
     * The vouch card (`VouchBack`): the list's first card, above the posts,
     * after the head's notices (ruling 45). The feed's own slot — the own
     * profile carries the banner stack but never this card.
     */
    vouchCard: @Composable () -> Unit = {},
    /**
     * The reader pulled for newer posts: the shell's readers that ride the
     * feed (the borrowed-view band, the vouch card) read again with it.
     */
    onPulled: () -> Unit = {},
    /**
     * A post the wizard staged whose acts were collected before they
     * landed: the label names it, and null means there is nothing to
     * say (`ComposeExpired`).
     */
    expiredLabel: String? = null,
    onExpiredDismissed: () -> Unit = {},
    onOpenDraft: () -> Unit = {},
    /** The reader is an applicant, who cannot post (Feed.md:31). */
    applicant: Boolean = false,
    /**
     * The viewer's account id, for the card's ⋮ — it gates the creator's rows
     * against the reader's, the way the detail's own menu does.
     */
    viewerId: String? = null,
    /** The ⋮'s Edit and Mark-as-sensitive rows, both doors into the edit flow. */
    onEditPost: (String) -> Unit = {},
    /** The ⋮'s Cite row — the composer, with the post staged. */
    onCitePost: (String) -> Unit = {},
    /** Null while the auth phase resolves; the thread's affordances wait. */
    signedIn: Boolean? = null,
    /** The composer the thread's own affordances open (`ReplyEntry` 5, 7). */
    onReply: (ReplyTarget) -> Unit = {},
    /** `ReplyMedia` 6 — `CommentEdit`, on an own comment. */
    onEditComment: (commentId: String, parentTitle: String) -> Unit = { _, _ -> },
    onSignInOrJoin: () -> Unit = {},
    /** The sheet's two-value return — see `CommentsReturn`. */
    commentsReturn: CommentsReturn = CommentsReturn(),
    onCommentsReturnConsumed: () -> Unit = {},
    onCommentsDepart: (CommentsScroll) -> Unit = {},
    /**
     * The guest gate: non-null means the reader is signed out, and the menu's
     * Report row raises it instead of the confirm (ReportConfirm.md:21).
     */
    onRequireAccount: (() -> Unit)? = null,
    /** The bar's Feed slot re-tapped over this root, counted ([FeedReselectEffect]). */
    reselectSignal: Int = 0,
    /** The doors the other kinds' cards and the filter sheet open (FeedKinds.md, FeedSheet.md). */
    kindDoors: FeedKindDoors = FeedKindDoors(),
    /** `feed.didntSign.review`: Didn't sign opens (Feed.md:9, ApplicantFeed.md:7). */
    onOpenDidntSign: () -> Unit = {},
    viewModel: FeedViewModel = hiltViewModel(),
    didntSign: DidntSignDoorViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val didntSignCount by didntSign.count.collectAsStateWithLifecycle()
    // A post the sweep found expired wears the wizard's own card (`ComposeExpired`)
    // when the wizard has not handed one over itself.
    val sweptPost by didntSign.expiredPost.collectAsStateWithLifecycle()
    val sweptPostAt by didntSign.expiredPostAt.collectAsStateWithLifecycle()
    val profileChangeExpired by didntSign.profileChangeExpired.collectAsStateWithLifecycle()
    val profileChangeExpiredAt by didntSign.profileChangeExpiredAt.collectAsStateWithLifecycle()
    val actsNotLanded by didntSign.actsNotLanded.collectAsStateWithLifecycle()
    // The wizard's card arrives with this page: its arrival, kept through a
    // configuration change, orders it among the did-not-land cards (ComposeExpired.md:17).
    val handedAt = rememberSaveable(expiredLabel) { System.currentTimeMillis() }
    val context = LocalContext.current
    val returns = HostReturn(commentsReturn, onCommentsReturnConsumed, rememberCommentReread())
    FeedRouteEffects(viewModel, refreshSignal, onRefreshSignalConsumed)
    // THE FEED'S REMOVAL, for every own card's ⋮ and the thread a count raises:
    // a card removed here stands as its mark in place (RM-G9).
    ProvideRemoval {
        FeedScreen(
            // THE FEED'S THREAD IS THE ONE EVERY LIST RAISES ([ListThread]); a person
            // or a tag tapped in it opens through the sheet's own door.
            commentsSheet = { postId, onDismiss ->
                ListThread(
                    postId = postId,
                    post = state.posts.firstOrNull { it.id == postId },
                    viewerId = viewerId,
                    signedIn = signedIn,
                    onDismiss = onDismiss,
                    doors = CardDoors(
                        onOpenPost = onOpenPost,
                        onOpenComment = { _, _, _ -> },
                        onOpenActor = onOpenActor,
                        onOpenTopic = onOpenTopic,
                        onOpenCommentActor = onOpenCommentActor,
                        onOpenCommentTopic = onOpenCommentTopic,
                        onOpenCommentPost = onOpenCommentPost,
                    ),
                    onCitePost = onCitePost,
                    onReply = onReply,
                    onEditComment = onEditComment,
                    onSignInOrJoin = onSignInOrJoin,
                    returns = returns,
                    onCommentsDepart = onCommentsDepart,
                )
            },
            reportSheet = reportDoor(onRequireAccount, FEED_REPORT_SHEET, FEED / "reportSheet"),
            reselectSignal = reselectSignal,
            onShare = { postId -> context.sharePost(viewModel.shares.post(postId)) },
            state = state,
            expiredLabel = expiredLabel ?: sweptPost,
            expiredAt = if (expiredLabel != null) handedAt else sweptPostAt,
            didntLandAt = profileChangeExpiredAt,
            onExpiredDismissed = then(onExpiredDismissed, didntSign::dismissExpired),
            onOpenDraft = then(didntSign::dismissExpired, onOpenDraft),
            didntLandCard = { position ->
                if (profileChangeExpired) {
                    ProfileChangeDidntLandCard(onDismiss = didntSign::dismissProfileChange, position = position)
                }
            },
            didntLandCards = actsNotLanded.map { act ->
                DidntLandSlot(act.at) { position ->
                    ActDidntLandCard(act, onDismiss = { didntSign.dismissAct(act) }, position = position)
                }
            },
            didntSignCard = { DidntSignCard(count = didntSignCount, onReview = onOpenDidntSign) },
            applicant = applicant,
            onRefresh = then(onPulled, viewModel::refresh),
            onLoadMore = viewModel::loadMore,
            onCardsSeen = viewModel.seenCards::onCardsSeen,
            onCardEdgesSeen = viewModel.seenCards::onCardEdgesSeen,
            onSeenCheckpoint = viewModel.seenCards::onSeenCheckpoint,
            onReveal = viewModel::onReveal,
            onOpenPost = onOpenPost,
            onOpenActor = onOpenActor,
            onOpenTopic = onOpenTopic,
            onChats = onChats,
            bell = bell,
            keyBanner = keyBanner,
            borrowedViewBand = borrowedViewBand,
            deletionBand = deletionBand,
            banners = banners,
            vouchCard = vouchCard,
            viewerId = viewerId,
            onEditPost = onEditPost,
            onCitePost = onCitePost,
            onEditComment = onEditComment,
            returns = returns,
            stanceControl = nodeStanceControl,
            saved = rememberSavedWrites(),
            onRequireAccount = onRequireAccount,
            hidden = rememberHiddenSet(),
            filter = filterCallbacks(viewModel, kindDoors),
            kinds = kindHooks(viewModel, kindDoors, onOpenPost) { url -> context.sharePost(url) },
        )
    }
}

/**
 * What the route does on its own: a signed act the shell reported reads the
 * feed again, once; and THE FEED IS BACK IN VIEW — its held pages come back
 * wearing any removal taken meanwhile, re-cut under the filter they were made
 * under (CD-4).
 */
@Composable
private fun FeedRouteEffects(viewModel: FeedViewModel, refreshSignal: Boolean, consume: () -> Unit) {
    consumeRefreshSignal(refreshSignal, consume, viewModel::refresh)
    LaunchedEffect(viewModel) { viewModel.onShown() }
}

/** The doors the other kinds' cards and the filter sheet open, routed by the app. */
data class FeedKindDoors(
    /**
     * A comment card's door (FeedKinds.md): the post's comment section landed
     * on the comment, aimReply with the composer aimed at it. Null opens the post.
     */
    val onOpenComment: ((postId: String, commentId: String, aimReply: Boolean) -> Unit)? = null,
    /** A tag card's `Tag a new post with it` (FeedKinds.md): the composer at its first stage, the tag staged. */
    val onComposeWithTag: (String) -> Unit = {},
    /** A stream clip's media tap (`Reel.md:3`): the stream opened on that post; null opens the post. */
    val onOpenStream: ((postId: String) -> Unit)? = null,
    /** A comment's head row naming a comment ([CardDoors.onOpenHeadRow]); null lands as [onOpenComment]. */
    val onOpenHeadRow: ((postId: String, commentId: String) -> Unit)? = null,
)

private fun filterCallbacks(viewModel: FeedViewModel, doors: FeedKindDoors) = FeedFilterCallbacks(
    onApply = viewModel::applyFilter,
    onShowPostsAgain = viewModel::showPostsAgain,
)

private fun kindHooks(
    viewModel: FeedViewModel,
    doors: FeedKindDoors,
    onOpenPost: (String) -> Unit,
    share: (String) -> Unit,
) = FeedKindHooks(
    onOpenComment = doors.onOpenComment ?: { postId, _, _ -> onOpenPost(postId) },
    onShareUrl = share,
    shareUrls = viewModel.shares.urls,
    onComposeWithTag = doors.onComposeWithTag,
    onShareTopic = { name -> share(viewModel.shares.topic(name)) },
    topicStance = feedTopicStanceControl,
    onOpenStream = doors.onOpenStream,
    onOpenHeadRow = doors.onOpenHeadRow,
)

/**
 * The band's filter and its sheet, hoisted ([FeedViewModel]): Done's commit
 * and FeedNothing's way back.
 */
data class FeedFilterCallbacks(
    val onApply: (FeedFilter) -> Unit = {},
    val onShowPostsAgain: () -> Unit = {},
)

/** What the other kinds' cards are handed beyond the feed's doors: their shares, the tag's composer and stance. */
data class FeedKindHooks(
    /** A comment card's doors: the post's comment section landed on it; [aimReply] opens the composer at it. */
    val onOpenComment: (postId: String, commentId: String, aimReply: Boolean) -> Unit = { _, _, _ -> },
    /** Hands an address to the platform's own share sheet. */
    val onShareUrl: (String) -> Unit = {},
    val shareUrls: CardShareUrls = CardShareUrls({ it }, { _, comment -> comment }, { it }),
    val onComposeWithTag: (String) -> Unit = {},
    val onShareTopic: (String) -> Unit = {},
    val topicStance: @Composable (name: String, node: DataNode) -> Unit = { _, _ -> },
    /** A post card's stream clip tap: the stream opened on it ([FeedKindDoors.onOpenStream]). */
    val onOpenStream: ((postId: String) -> Unit)? = null,
    /** A comment's head row naming a comment ([FeedKindDoors.onOpenHeadRow]). */
    val onOpenHeadRow: ((postId: String, commentId: String) -> Unit)? = null,
)

/** The tag card's Affinity control on the feed (FeedTagShapes.md: the face is the reader's own Affinity). */
private val feedTopicStanceControl: @Composable (name: String, node: DataNode) -> Unit = { name, node ->
    StanceControlRoute(
        target = StanceTarget.Topic(name),
        testTagPrefix = "feed_tag_$name",
        axes = StanceAxes.Affinity,
        zeroWords = StanceZeroWords.Disconnected,
        targetLabel = "#$name",
        node = node,
    )
}

/**
 * WHAT IS DRAWN (FeedHidden.md:3, hidden-actors §4.3): the held cards less the
 * hidden people's rows — they leave, the rows behind move up, and nothing
 * marks the space. The ViewModel keeps them, so Undo stands the feed as it was
 * (:11), and a hide made on another surface clears this list on return (:9).
 * A hide that took every drawn card while more wait asks for the next window,
 * since the tail watch has nothing left to hang on.
 */
@Composable
private fun rememberShownFeed(state: FeedUiState, hidden: HiddenSet?, onLoadMore: () -> Unit): FeedUiState {
    val view = hidden.viewState()
    // …and every held card as this device knows it now: a removal taken since
    // the page was read stands as its mark in place, its clip gone from the
    // stage with its payload (RM-G9; the remembered pages pick it up).
    val marks = rememberRemovedMarks()
    val shown = remember(state, view, marks) {
        val kept = state.cards.filterNot { view.hides(it.authorId, it.id) }.map { it.marked(marks) }
        if (kept == state.cards) state else state.copy(cards = kept)
    }
    val emptied = shown.cards.isEmpty() && state.cards.isNotEmpty() && state.hasNextPage
    LaunchedEffect(emptied) { if (emptied) onLoadMore() }
    return shown
}

/** The stance control a route hands its cards: the live control on the node, wearing its registered path. */
internal val nodeStanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit =
    { target, tag, node -> StanceControlRoute(target = StanceTarget.Node(target), testTagPrefix = tag, node = node) }

/** One callback after another — the pull tells the shell, then refreshes. */
private fun then(first: () -> Unit, second: () -> Unit): () -> Unit = {
    first()
    second()
}

/**
 * The feed's registered prefix (`Feed`/`FeedCover` in
 * `design/designs/canonical/nodes.json`): every element those boards name
 * wears its `feed.…` path, so the conformance harness pairs this screen with
 * them by id.
 */
private val FEED = DataNode("feed")

/** A signed act the shell reported asks the feed to read again — once, then the signal is consumed. */
private fun consumeRefreshSignal(signal: Boolean, consume: () -> Unit, refresh: () -> Unit) {
    if (!signal) return
    consume()
    refresh()
}

/**
 * The band's working edge (`CograBand.jsx`, the band law): the screen's own
 * control INBOARD — the feed's filter trigger — then chats, then the bell,
 * right-most (Profile.md:3; ChatsComingSoon.md:3).
 */
@Composable
private fun FeedBandActions(onChats: (() -> Unit)?, bell: BandBell?, band: DataNode, trigger: @Composable () -> Unit) {
    trigger()
    onChats?.let { CograBandChats(it, testTag = "feed_band", node = band) }
    bell?.let { CograBandBell(it, testTag = "feed_band", node = band) }
    // The band's own 16dp end (`CograBand.jsx` `0 var(--space-4)`): the bar's
    // actions row already insets 4dp, so the cluster's last icon ends 16dp in.
    Spacer(Modifier.width(BAND_END_INSET))
}

/** What the top app bar's 4dp actions inset leaves of the band's 16dp end. */
private val BAND_END_INSET = Space.x3

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FeedScreen(
    state: FeedUiState,
    onRefresh: () -> Unit,
    onLoadMore: () -> Unit,
    onOpenPost: (String) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    /** Post cards that stood fully in the viewport (`SeenCardsEffect`). */
    onCardsSeen: (List<String>) -> Unit = {},
    /** Tall cards with an edge on screen this frame (History.md:13). */
    onCardEdgesSeen: (List<EdgeSighting>) -> Unit = {},
    /** The reading paused: the scroll rested, or the reader left. */
    onSeenCheckpoint: () -> Unit = {},
    /** Hands a post to the platform's own share sheet. */
    onShare: (String) -> Unit = {},
    onChats: (() -> Unit)? = null,
    bell: BandBell? = null,
    keyBanner: @Composable () -> Unit = {},
    borrowedViewBand: @Composable () -> Unit = {},
    deletionBand: @Composable () -> Unit = {},
    banners: @Composable () -> Unit = {},
    vouchCard: @Composable () -> Unit = {},
    expiredLabel: String? = null,
    onExpiredDismissed: () -> Unit = {},
    onOpenDraft: () -> Unit = {},
    /** The profile change's did-not-land card (ComposeExpired.md:13), handed its place among the cards. */
    didntLandCard: @Composable (position: Int) -> Unit = {},
    /** The other families' did-not-land cards, each with its arrival (ComposeExpired.md:13, :17). */
    didntLandCards: List<DidntLandSlot> = emptyList(),
    /**
     * When each did-not-land card arrived (ms since the epoch): the post's
     * and the profile change's. They stand newest first (ComposeExpired.md:17);
     * an arrival not known is the newest.
     */
    expiredAt: Long? = null,
    didntLandAt: Long? = null,
    /** The door to Didn't sign, the last of the head cards (Feed.md:5). */
    didntSignCard: @Composable () -> Unit = {},
    /** The reader is an applicant, who cannot post: the empty line never asks for one (Feed.md:31). */
    applicant: Boolean = false,
    /** The viewer's account id; picks the card ⋮'s own-post rows. */
    viewerId: String? = null,
    onEditPost: (String) -> Unit = {},
    onCitePost: (String) -> Unit = {},
    /** The own comment card's Edit row: the comment's edit over the feed. */
    onEditComment: (commentId: String, parentTitle: String) -> Unit = { _, _ -> },
    /** A reader chose to look at one veiled body, as it stands. */
    onReveal: (String, SensitiveMark) -> Unit = { _, _ -> },
    /**
     * The stance control a post card carries (design.md §6), hoisted so
     * the screen stays free of DI and previewable. It is handed the
     * control's data-node, which the card's row names.
     */
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit = { _, _, _ -> },
    /**
     * THE THREAD, OVER THE FEED. A card's comment count raises the same
     * full-function sheet the detail's count does (jakob 2026-09-15) —
     * a layer over this list, never a destination, so the feed keeps its
     * scroll and its pages underneath.
     */
    commentsSheet: @Composable (postId: String, onDismiss: () -> Unit) -> Unit = { _, _ -> },
    /**
     * THE REPORT'S CONFIRM, OVER THE FEED (FeedPostMenu.md:23) — or a guest's
     * join prompt ([reportDoor]) — handed the feed's own snackbar for its
     * aftermath. Hoisted for the same reason the thread is: the confirm sends
     * through a view model this screen keeps out of its own signature.
     */
    reportSheet: ReportSheetSlot = { _, _, _ -> },
    /** What came back from a comment edit or reply signed off the feed, and the one-comment re-read ([EditReturn]). */
    returns: HostReturn = HostReturn(),
    /**
     * The app's one Saved overlay (`SavedWrites`), which the cards' menus
     * save through; null stands their Save rows inert.
     */
    saved: SavedWrites? = null,
    /** The guest gate a signed-out reader's Save opens; null when signed in. */
    onRequireAccount: (() -> Unit)? = null,
    /** The reader's hidden set, which the cards' menus hide through; null stands their Hide rows inert. */
    hidden: HiddenSet? = null,
    /** The bar's Feed slot re-tapped over this root, counted ([FeedReselectEffect]). */
    reselectSignal: Int = 0,
    /** The band's filter trigger and its sheet (FeedSheet.md), hoisted. */
    filter: FeedFilterCallbacks = FeedFilterCallbacks(),
    /** The comment, profile and tag cards' own hooks (FeedKinds.md), and the stream's door. */
    kinds: FeedKindHooks = FeedKindHooks(),
) {
    // THE FILTER SHEET (FeedSheet.md), its trigger's focus and its one polite
    // status — remembered, not saved: a reader who comes back finds the feed,
    // never a sheet still standing over it.
    val sheet = remember { FeedFilterHost() }
    val purpose = stringResource(FilterR.string.feedfilter_purpose)
    // EVERY LAYER RAISED OVER THE FEED SAYS IT IS UP (Feed.md:31-37): the
    // card's menu, the terms and the report's confirm each stop the playing
    // clip while they stand, the way the raised thread does, and the stage
    // re-elects when the last of them drops.
    val drawn = rememberShownFeed(state, hidden, onLoadMore)
    val layers = remember { CoveringLayers() }
    // Which post's report confirm is up. Remembered, not saved: a reader who
    // comes back to the feed finds it as they left it, never a sheet still
    // standing over it (Feed.md:97).
    var reportFor by remember { mutableStateOf<ReportAsk?>(null) }
    // THE FEED'S SNACKBAR (`feed.snackbar`) is the shell's host, which the
    // feed hands its own node. The scope is the screen's, so a confirmation
    // outlives the sheet that raised it.
    val snackbar = LocalSnackbarHostState.current
    val scope = rememberCoroutineScope()
    val notify: (String) -> Unit = { text ->
        scope.launch { snackbar?.showSnackbar(NodeSnackbarVisuals(text, FEED / "snackbar")) }
    }
    // Which post's thread is raised, or null for none. SAVED, not merely
    // remembered: the composer the sheet opens is its own destination,
    // so the feed is left and re-entered rather than covered — and the
    // thread has to be standing again when the reader comes back.
    var commentsFor by rememberSaveable { mutableStateOf<String?>(null) }
    // AN OWN COMMENT CARD'S EDIT RETURNS TO THE FEED, the card settling in place,
    // as on every host ([EditReturn]); a return no thread takes is consumed here.
    val editReturn = rememberEditReturn(returns, threadOpen = commentsFor != null)
    // THE NEXT PAGE ARRIVES BECAUSE THE READER KEPT GOING — no Show more,
    // no page numbers, nothing drawn at rest (design readme §13, the same
    // rule web's `infinite-list.ts` cites). `listState` is the Compose
    // analogue of web's `IntersectionObserver`: `snapshotFlow` turns its
    // `layoutInfo` into a cold flow of scroll-driven snapshots (Android
    // "Compose side-effects" guide, "Restarting effects with LaunchedEffect"
    // / snapshotFlow), so the watch costs nothing while the reader is
    // nowhere near the end and needs no manual scroll listener.
    val listState = rememberLazyListState()
    // The re-tap rungs of the ladder (Feed.md:85-91): up when scrolled, a
    // refresh at the top.
    FeedReselectEffect(signal = reselectSignal, listState = listState, onRefresh = onRefresh)
    // THE CLIPS AHEAD ARE READ BEFORE THE READER GETS THERE: the stage
    // preloads the opening of the clips around the reader, nearest first
    // (`VideoPreload`). The feed knows which posts carry one and where the
    // reader is; the position is read off the layout inside a snapshot, so
    // scrolling moves it without recomposing the screen.
    val clips = remember(drawn.posts) { FeedClips.of(drawn.posts) }
    PreloadClips(clips = clips.urls, focus = { clips.focus(listState.layoutInfo) })
    // The collapsing top (design.md §6): the bar hides scrolling down
    // and returns after a third of a screen of upward scroll; the
    // borrowed-view band and the key banner ride the same region and
    // gate, so they follow the reader.
    //
    // The band's two pieces sit IN the bar rather than in a block of
    // their own above it. Nesting band and cards inside one gate makes
    // the whole 96dp region leave in a single step, which re-clamps the
    // list underneath, and the leftover scroll that produces reads back
    // to the gate as "the reader is at the top" — the region returned
    // the moment it left.
    val collapsingTop = rememberCollapsingTop()
    WatchFeedTail(listState = listState, state = drawn, onLoadMore = onLoadMore)
    // SEEN, AT THE LIST: a card fully in the viewport joins the reader's
    // History, as itself, whatever its kind (History.md). Only the card rows
    // map to an id; the banner and expiry rows are not cards. The raised
    // thread and the filter sheet suspend it: a card under a sheet is not
    // being read.
    val cardIds = remember(drawn.cards) { drawn.cards.mapTo(HashSet()) { it.id } }
    SeenCardsEffect(
        listState = listState,
        nodeIdOf = { key -> (key as? String)?.takeIf { it in cardIds } },
        onSeen = onCardsSeen,
        onEdgesSeen = onCardEdgesSeen,
        onCheckpoint = onSeenCheckpoint,
        suspended = sheet.covers(commentsFor),
    )
    val band = FEED / "band"
    // THE CARDS' MENUS SAVE THROUGH THE ONE OVERLAY AND HIDE THROUGH THE ONE
    // SET, their aftermath on the feed's own snackbar (`saveMenuRow`, `hidePerson`).
    val savedHost = rememberSavedHost(saved, snackbar, FEED / "snackbar", onRequireAccount, hidden)
    // THE OTHER KINDS' CARDS (FeedKinds.md) take the feed's own doors, menus
    // and sheets: a comment card's thread is the feed's, its report the feed's.
    val kindActions = CardActions(
        hooks = CardHooks(
            viewerId = viewerId,
            onShare = kinds.onShareUrl,
            shareUrls = kinds.shareUrls,
            onEditPost = onEditPost,
            onCitePost = onCitePost,
            onEditComment = onEditComment,
            onReveal = onReveal,
            stanceControl = stanceControl,
        ),
        doors = CardDoors(
            onOpenPost,
            kinds.onOpenComment,
            onOpenActor,
            onOpenTopic,
            onOpenHeadRow = kinds.onOpenHeadRow,
        ),
        reveals = state.reveals,
        onOpenComments = { commentsFor = it },
        onReport = { reportFor = it },
        editReturn = editReturn,
    )
    val tagActions = TagCardActions(
        onOpen = onOpenTopic,
        onCompose = kinds.onComposeWithTag,
        onShare = kinds.onShareTopic,
        stance = kinds.topicStance,
    )
    val readingOf: (FeedFilter) -> String = { value ->
        feedFilterSummary(value, state.readerDefault, state.borrowedHandle)
    }
    CompositionLocalProvider(LocalCoveringLayers provides layers, LocalSavedHost provides savedHost) {
        Scaffold(
            modifier = Modifier.dataNodeSurface(),
            topBar = {
                Column {
                    TopAppBar(
                        // A tab root wears the band, never a page title: its
                        // name is the bar slot the reader tapped to get here
                        // (FE-09). The 48dp band is the drawn one (F-10).
                        title = { CograBandIdentity(testTag = "feed_band", node = band) },
                        modifier = Modifier.dataNode(band),
                        actions = {
                            FeedBandActions(onChats, bell, band) {
                                FilterTrigger(
                                    reading = readingOf(state.filter),
                                    purpose = purpose,
                                    onOpen = { sheet.open(state.filter) },
                                    expanded = sheet.isOpen,
                                    node = band / "filterTrigger",
                                    modifier = Modifier.focusRequester(sheet.trigger),
                                )
                            }
                        },
                        expandedHeight = Layout.TopBarHeight,
                        colors = surfaceTopAppBarColors(),
                        scrollBehavior = collapsingTop.scrollBehavior,
                    )
                    // The deletion band rides the root's band, directly under it,
                    // collapsing and returning with it (FeedDeleting.md:5) — full
                    // bleed, its own fill, so outside the banner strip's inset.
                    CollapsingTopBand(collapsingTop) { deletionBand() }
                    CollapsingTopBanner(collapsingTop) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            borrowedViewBand()
                            keyBanner()
                        }
                    }
                }
            },
        ) { padding ->
            val pull = rememberPullAnswer(state.loading)
            PullToRefreshBox(
                isRefreshing = pull.refreshing,
                // A PULL INSIDE THE FILTER SHEET NEVER REFRESHES THE FEED (FeedSheet.md:81).
                onRefresh = sheet.gated(pull.asked(onRefresh)),
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize(),
            ) {
                // The collapsing top wires up inside the pull-to-refresh
                // box, not on the Scaffold: post-scroll flows innermost
                // first, and the refresh gesture would swallow the
                // unconsumed at-the-top leftover — the gate's signal that
                // the reader is back at the top — before an outer gate
                // ever saw it.
                Box(
                    Modifier
                        .fillMaxSize()
                        .collapsingTop(collapsingTop),
                ) {
                    // THE HEAD CARDS RIDE EVERY BRANCH — the status banners, the
                    // vouch card and the did-not-land card — and the feed's own
                    // lines stand under them, in the posts' place (Feed.md:13): an
                    // applicant with an empty feed still sees their application cards.
                    val head: @Composable () -> Unit = {
                        FeedHead(
                            banners,
                            vouchCard,
                            expiredLabel,
                            onExpiredDismissed,
                            onOpenDraft,
                            didntLandSlots = listOf(DidntLandSlot(didntLandAt, didntLandCard)) + didntLandCards,
                            didntSignCard,
                            postAt = expiredAt,
                        )
                    }
                    when {
                        faultWithoutCards(state, drawn) -> FeedLines(head) { FeedFault(onRefresh) }
                        // The empty feed — FeedNothing where every kind is off.
                        !state.loading && drawn.cards.isEmpty() -> FeedEmpty(
                            nothing = state.filter.kinds.isEmpty(),
                            applicant = applicant,
                            head = head,
                            onShowPostsAgain = filter.onShowPostsAgain,
                        )
                        else -> Column(modifier = Modifier.fillMaxSize()) {
                            // ONE STAGE FOR THE FEED (the stage law, design/readme.md
                            // "The feed-video rulings"): its clips compete for one,
                            // the playing clip keeps it while past 70%, and the
                            // topmost qualifying clip takes it the moment it drops.
                            // The raised thread SUSPENDS it (jakob 2026-09-24, the
                            // same rulings): a card under the sheet is not on
                            // screen in the law's sense, however much of it the
                            // window still measures, and the thread's own stage
                            // decides what plays until it drops. Settling at the
                            // feed's hard top hands the stage to the first
                            // qualifying clip (jakob 2026-09-30): two clips that
                            // both fit at the top would otherwise keep the lower
                            // one on stage for good.
                            // Every other sheet or dialog over the feed — the
                            // card's menu, the terms, the report's confirm —
                            // suspends it the same way while it stands
                            // (Feed.md:31-35).
                            ScrollStageHost(
                                listState,
                                suspended = feedCovered(sheet.covers(commentsFor), layers),
                                hardTopReelects = true,
                            ) {
                                // A feed post spans the screen edge to edge,
                                // and 8dp of surface between cards is the seam
                                // (design/readme.md §13). Only the rows that are
                                // not cards keep the gutter.
                                LazyColumn(
                                    state = listState,
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .testTag("feed_list"),
                                    verticalArrangement = Arrangement.spacedBy(Space.x2),
                                ) {
                                    // THE LIST'S HEAD IS ONE ROW, and each of its
                                    // slots spends its 8dp seam only when it draws
                                    // something: an empty slot is no row at all, so
                                    // the first card stands 8dp under the band as
                                    // the board draws it (`_shared.jsx` `FeedList`).
                                    item(key = "feed_banners") { head() }
                                    // A REFRESH THAT DID NOT ARRIVE stands under every
                                    // head card, directly above the first post, the
                                    // posts readable and live under it (Feed.md:13,
                                    // :21; `FeedFirstPage`'s `refreshFault`): the line
                                    // and an outlined Retry on one row. A failed page
                                    // fetch says so at the load-more slot below
                                    // instead (android.md "Degrade, never crash").
                                    if (staleOverCards(state, drawn)) {
                                        item(key = FEED_REFRESH_FAULT) {
                                            RefreshFault(
                                                message = stringResource(R.string.content_feed_fault),
                                                onRetry = onRefresh,
                                                node = FEED / "refreshFault",
                                                modifier = Modifier.padding(horizontal = Space.x4),
                                            )
                                        }
                                    }
                                    val postRow: @Composable (PostView) -> Unit = { post ->
                                        // The row's key again, so the stage can ask
                                        // the list whether this card is still placed.
                                        ScrollStageRow(post.id) {
                                            PostCard(
                                                post = post,
                                                onClick = { onOpenPost(post.id) },
                                                onOpenComments = { commentsFor = post.id },
                                                onOpenPost = onOpenPost,
                                                onOpenActor = onOpenActor,
                                                onOpenTopic = onOpenTopic,
                                                onShare = onShare,
                                                viewerId = viewerId,
                                                onEdit = onEditPost,
                                                onCite = onCitePost,
                                                onReport = { reportFor = ReportAsk(post.id, ReportKind.Post) },
                                                revealed = state.reveals.isRevealed(post.id, post.sensitiveMark()),
                                                onReveal = { onReveal(post.id, post.sensitiveMark()) },
                                                stanceControl = stanceControl,
                                                onOpenStream = kinds.onOpenStream,
                                            )
                                        }
                                    }
                                    // EVERY KIND AS ITS OWN CARD (FeedKinds.md): a post
                                    // as the feed card, a comment, a person and a topic
                                    // as theirs — the same cards History draws.
                                    val cardRow: @Composable (FeedCard) -> Unit = { card ->
                                        KindCard(card, postRow, kindActions, kinds, tagActions)
                                    }
                                    // THE SEEN TAIL (FeedSeenTail.md): the unseen
                                    // cards, then the separator, then the cards the
                                    // reader has already seen — each run in the
                                    // feed's own order. The separator stands only
                                    // once a seen card is drawn, so with nothing
                                    // unseen the feed opens at it.
                                    val split = seenSplit(drawn.cards, state.seenTail)
                                    val unseen = drawn.cards.subList(0, split)
                                    val seen = drawn.cards.subList(split, drawn.cards.size)
                                    items(unseen, key = { it.id }) { cardRow(it) }
                                    if (seen.isNotEmpty()) {
                                        item(key = FEED_SEEN_SEPARATOR) { SeenSeparator() }
                                        items(seen, key = { it.id }) { cardRow(it) }
                                    }
                                    firstPageWait(drawn, state.loading)
                                    // The slot the next page fills. At rest it draws
                                    // nothing — the page comes because the reader
                                    // kept going (`WatchFeedTail` above). In flight
                                    // it is the list's own loading spinner, and a
                                    // page that did not arrive ends the list with
                                    // `Couldn't load more — Retry` (Feed.md:25-27).
                                    val appendFault = state.transportFault == TransportFault.APPEND
                                    if (state.hasNextPage && (state.loadingMore || appendFault)) {
                                        item(key = FEED_TAIL) { FeedTailSlot(state = drawn, onLoadMore = onLoadMore) }
                                    }
                                }
                            }
                        }
                    }
                    // THE WAY BACK UP (FeedScrolled.md), over the list and
                    // directly under the band — never part of the band.
                    FeedBackToTop(
                        bandShown = collapsingTop.showTop,
                        listState = listState,
                        modifier = Modifier.align(Alignment.TopCenter),
                    )
                }
            }
        }
        commentsFor?.let { postId ->
            commentsSheet(postId) { commentsFor = null }
        }
        reportFor?.let { ask ->
            reportSheet(ask, { reportFor = null }, notify)
        }
        FeedFilterLayer(sheet, state, filter, purpose, readingOf)
    }
}

/**
 * THE FILTER SHEET'S STATE (FeedSheet.md): whether it stands, what it has
 * staged since it opened — a copy taken at opening, so nothing behind it moves
 * before Done — the trigger it gives focus back to, and the one polite status
 * a Done with changes leaves (FeedFilter.jsx; WCAG 4.1.3).
 */
@Stable
internal class FeedFilterHost {
    var isOpen by mutableStateOf(false)
        private set
    var staged by mutableStateOf(FeedFilter.DEFAULT)
    var said by mutableStateOf("")
        private set
    val trigger = FocusRequester()

    /** The trigger's tap: the sheet stands over the feed, staged from what it shows. */
    fun open(shown: FeedFilter) {
        staged = shown
        isOpen = true
    }

    /**
     * DONE (FeedSheet.md:95-103; CD-1) with [done], or a discard with null: the
     * sheet closes; with changes the feed takes them — one ranking where Kinds
     * changed, a local re-derive otherwise — and one polite status
     * says the trigger's new [name]; unchanged, nothing is asked and nothing is
     * said. Focus returns to the trigger either way.
     */
    fun close(done: FeedFilter?, shown: FeedFilter, name: (FeedFilter) -> String, onApply: (FeedFilter) -> Unit) {
        isOpen = false
        if (done != null && done != shown) {
            said = name(done)
            onApply(done)
        }
        runCatching { trigger.requestFocus() }
    }

    /** Whether a layer covers the feed: the raised thread or this sheet. */
    fun covers(commentsFor: String?): Boolean = commentsFor != null || isOpen

    /** A PULL INSIDE THE FILTER SHEET NEVER REFRESHES THE FEED (FeedSheet.md:81). */
    fun gated(refresh: () -> Unit): () -> Unit = { if (!isOpen) refresh() }
}

/**
 * The sheet over the feed while it stands, and the polite status region,
 * mounted from the start: assistive technology announces only changes to a
 * region it already watches. It draws nothing.
 */
@Composable
private fun FeedFilterLayer(
    sheet: FeedFilterHost,
    state: FeedUiState,
    filter: FeedFilterCallbacks,
    purpose: String,
    readingOf: (FeedFilter) -> String,
) {
    val close: (FeedFilter?) -> Unit = { done ->
        sheet.close(done, state.filter, { filterTriggerName(readingOf(it), purpose) }, filter.onApply)
    }
    if (sheet.isOpen) {
        FeedFilterSheet(
            staged = sheet.staged,
            onStage = { sheet.staged = it },
            // Reset stages the READER'S default (FeedSheet.md:53), never CoGra's.
            onReset = { sheet.staged = state.readerDefault },
            onDone = { close(sheet.staged) },
            // The scrim, a swipe down and Back drop what is staged (:85-87).
            onDismiss = { close(null) },
            node = FILTER_SHEET,
            borrowedHandle = state.borrowedHandle,
        )
    }
    Box(
        Modifier
            .size(1.dp)
            .testTag(FEED_FILTER_STATUS)
            .semantics {
                liveRegion = LiveRegionMode.Polite
                if (sheet.said.isNotEmpty()) contentDescription = sheet.said
            },
    )
}

/** The polite status a Done with changes leaves (FeedSheet.md:95). */
internal const val FEED_FILTER_STATUS = "feed_filter_status"

/** The feed's filter sheet (`feed.filterSheet`, registered by design round 25). */
private val FILTER_SHEET = FEED / "filterSheet"

/** FeedNothing's empty state (`feed.nothing`, registered by design round 25). */
private val NOTHING = FEED / "nothing"

/** The feed's own first page (`FeedFirstPage`, registered under the feed's prefix). */
private val LOADING = FEED / "loading"
private val FAULT = FEED / "fault"
private val EMPTY = FEED / "empty"

/**
 * THE FEED'S HEAD CARDS, the list's first row in every branch (Feed.md:13;
 * `Feed.jsx`, `ApplicantFeed.jsx`): the status banners — the security notice
 * and the applicant's cards — then the vouch card, then the did-not-land cards,
 * newest first, then the door to Didn't sign, the last of them (Feed.md:5).
 * Each is a card of the list, full width, its 8dp seam spent only when it
 * draws something (`_shared.jsx` `FeedList`).
 */
@Composable
private fun FeedHead(
    banners: @Composable () -> Unit,
    vouchCard: @Composable () -> Unit,
    expiredLabel: String?,
    onExpiredDismissed: () -> Unit,
    onOpenDraft: () -> Unit,
    didntLandSlots: List<DidntLandSlot>,
    didntSignCard: @Composable () -> Unit,
    /** When the post's did-not-land card arrived ([postDidNotLandLeads]). */
    postAt: Long?,
) {
    // "Your post didn't land." The canonical `ComposeExpired` board puts
    // this at the top of the feed the author returns to, rather than in
    // the composer they have already left: a `TaskCard` in the FeedList,
    // full width, as the vouch card stands.
    val postCard: @Composable (position: Int) -> Unit = { position ->
        expiredLabel?.let { label ->
            SeamedSlot {
                ExpiredCard(label, onExpiredDismissed, onOpenDraft, FEED_DIDNT_LAND.keyed("$position"))
            }
        }
    }
    Column {
        // The applicant's task cards are cards of the list, full width
        // (`ApplicantFeed.jsx`): the stack keeps the gutter for its other rows.
        SeamedSlot { banners() }
        // The vouch card is a feed card, full-width, above the posts (`VouchBack.jsx`).
        SeamedSlot { vouchCard() }
        // THE DID-NOT-LAND CARDS STAND NEWEST FIRST, whichever kind
        // (ComposeExpired.md:19, jakob 2026-12-04 question 13): the others newest
        // first, the post's before the first of them it is newer than.
        // A slot with no arrival stands nothing (none raised). EACH CARD IS KEYED BY ITS
        // PLACE, newest first, counted from 1, whatever its kind (ComposeExpired, round 88
        // lane H): two cards may share a kind, so the kind could not tell them apart.
        val slots = didntLandSlots.filter { it.at != null }.sortedByDescending { it.at }
        val postBefore = slots.indexOfFirst { postDidNotLandLeads(postAt, it.at) }.takeIf { it >= 0 } ?: slots.size
        val postStands = expiredLabel != null
        var position = 0
        slots.forEachIndexed { index, slot ->
            if (index == postBefore && postStands) postCard(++position)
            val place = ++position
            SeamedSlot { slot.content(place) }
        }
        if (postBefore == slots.size && postStands) postCard(++position)
        SeamedSlot { didntSignCard() }
    }
}

/** A did-not-land card that is not the post's, and when it arrived (null while none stands). */
data class DidntLandSlot(val at: Long?, val content: @Composable (position: Int) -> Unit)

/**
 * Whether the post's did-not-land card stands above the profile change's:
 * newest first, as the rows on DidntSign stand (ComposeExpired.md:17). An
 * arrival not known is the newest, and with one card alone it leads; two that
 * arrived together keep the post first. web's twin is `postNoticeLeads`.
 */
internal fun postDidNotLandLeads(postAt: Long?, profileChangeAt: Long?): Boolean =
    postAt == null || profileChangeAt == null || postAt >= profileChangeAt

/**
 * A feed with no cards to stand: its [head] cards, then the feed's own [line]
 * under them in the posts' place, at the 16dp inset and the list's 8dp seam
 * (Feed.md:13; `FeedFirstPage`'s `0 16px`).
 */
@Composable
private fun FeedLines(head: @Composable () -> Unit, line: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState()),
    ) {
        head()
        SeamedSlot { Gutter(line) }
    }
}

/**
 * THE FIRST PAGE DID NOT ARRIVE, nothing on screen (Feed.md:17-19;
 * `FeedFirstPage`'s `fault`): the whole list's fault, `Notifications`' shape —
 * `TransportError`'s line in the failure colour over an outlined small
 * `Retry` at the start, announced politely as this client's error lines are.
 * The line names the feed, never posts.
 */
@Composable
private fun FeedFault(onRetry: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(FAULT)
            .padding(vertical = Space.x2),
        horizontalAlignment = Alignment.Start,
        verticalArrangement = Arrangement.spacedBy(Space.x3),
    ) {
        Text(
            text = stringResource(R.string.content_feed_fault),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
        CograButton(
            text = stringResource(R.string.content_retry),
            onClick = onRetry,
            kind = ButtonKind.Outlined,
            size = ButtonSize.Compact,
            testTag = (FAULT / "retry").tag,
        )
    }
}

/**
 * THE EMPTY FEED: FeedNothing where every kind is off (the client never
 * ranked), else the feed's own empty line under the head cards (Feed.md:29,
 * :31; `FeedFirstPage`'s `empty`) — a member's asks for the first post, an
 * applicant's does not, since an applicant cannot post.
 */
@Composable
private fun FeedEmpty(
    nothing: Boolean,
    applicant: Boolean,
    head: @Composable () -> Unit,
    onShowPostsAgain: () -> Unit,
) {
    if (nothing) {
        FeedNothing(head, onShowPostsAgain)
        return
    }
    val line = if (applicant) R.string.content_feed_empty_applicant else R.string.content_feed_empty
    FeedLines(head) {
        EmptyState(testTag = EMPTY.tag, title = stringResource(line), registered = true)
    }
}

/**
 * FEEDNOTHING (FeedNothing.md; `EmptyState.jsx`): every kind switched off —
 * allowed at the chip, answered here: the line says what is off and `Show
 * posts again` is the way back, an outlined small button. It stands alone:
 * no seen separator, no seen rows. The [head] cards still ride it, as every
 * branch of the feed carries them, the line under them (Feed.md:13).
 */
@Composable
private fun FeedNothing(
    head: @Composable () -> Unit,
    onShowPostsAgain: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(bottom = Space.x2),
    ) {
        head()
        // The board's own `8 24` body (FeedNothing.jsx): the slot's seam is its 8 on top.
        SeamedSlot {
            EmptyState(
                testTag = NOTHING.tag,
                title = stringResource(R.string.content_feed_nothing),
                registered = true,
                modifier = Modifier.padding(horizontal = Space.x6),
                action = {
                    CograButton(
                        text = stringResource(R.string.content_feed_show_posts_again),
                        onClick = onShowPostsAgain,
                        kind = ButtonKind.Outlined,
                        size = ButtonSize.Compact,
                        testTag = (NOTHING / "action").tag,
                    )
                },
            )
        }
    }
}

/**
 * Every kind's feed card (FeedKinds.md): a post as the list's own [post] row;
 * a comment, a person and a topic as their own cards (FeedCommentShapes,
 * FeedProfileShapes, FeedTagShapes) — the same cards History and Saved stand,
 * wearing `feed.commentCard`, `feed.profileCard` and `feed.tagCard`.
 */
@Composable
private fun KindCard(
    card: FeedCard,
    post: @Composable (PostView) -> Unit,
    actions: CardActions,
    kinds: FeedKindHooks,
    tags: TagCardActions,
) {
    val doors = actions.doors
    when (card) {
        // A FEED COMMENT CARD CARRIES NO VIEW-REPLIES LINE (FeedKinds.md:19).
        is FeedCard.Comment -> ListCommentCard(
            listed = card.comment,
            target = card.target,
            threadPostId = card.threadPostId,
            node = FEED / "commentCard",
            testTagPrefix = "feed_comment_${card.comment.id}",
            actions = actions,
            menu = FEED_COMMENT_MENU,
        )
        is FeedCard.Person -> ProfileFeedCard(
            profile = card.profile,
            node = FEED / "profileCard",
            testTagPrefix = "feed_person_${card.profile.id}",
            viewerId = actions.viewerId,
            onOpen = { doors.onOpenActor(card.profile.handle) },
            onShare = { actions.onShare(kinds.shareUrls.profile(card.profile.handle)) },
            onMention = { actions.onCitePost(card.profile.id) },
            stanceControl = actions.stanceControl,
        )
        is FeedCard.Tag -> TagFeedCard(topic = card.topic, node = FEED / "tagCard", actions = tags)
        // A post is the feed's own card, drawn by the list's own row.
        is FeedCard.Post -> post(card.post)
    }
}

/**
 * Whether something covers the feed's stage (Feed.md:31-35): the raised
 * thread or the filter sheet ([covered]), or any other sheet or dialog
 * announced into [layers]. The opinion pad only pauses (:39) and is not a
 * cover here.
 */
private fun feedCovered(covered: Boolean, layers: CoveringLayers): Boolean =
    covered || layers.cover == SurfaceCover.Suspended

/**
 * THE NEXT PAGE ARRIVES BECAUSE THE READER KEPT GOING (design readme §13,
 * the same rule web's `infinite-list.ts` cites): no button, no page
 * numbers — nothing drawn at rest. `listState` is the Compose analogue of
 * web's `IntersectionObserver`: `snapshotFlow` turns its `layoutInfo` into
 * a cold flow of scroll-driven snapshots (Android "Compose side-effects"
 * guide, "Restarting effects with LaunchedEffect" / snapshotFlow), so the
 * watch costs nothing while the reader is nowhere near the end and needs
 * no manual scroll listener.
 *
 * The watch sits `FEED_TAIL_DISTANCE` posts short of the end — the same
 * effective distance as web's `TAIL_DISTANCE` — so the fetch is already
 * under way before the reader runs out of posts to read. It is rebuilt
 * whenever the posts, `hasNextPage`, or the fault change, and a page that
 * failed is not re-asked automatically (`transportFault != APPEND`); the
 * drawn Retry is the way back, same as web.
 */
@Composable
private fun WatchFeedTail(
    listState: LazyListState,
    state: FeedUiState,
    onLoadMore: () -> Unit,
) {
    LaunchedEffect(state.cards, state.hasNextPage, state.transportFault) {
        if (!state.hasNextPage || state.transportFault == TransportFault.APPEND) return@LaunchedEffect
        val tailId = state.cards.getOrNull(feedTailIndexOf(state.cards.size))?.id ?: return@LaunchedEffect
        snapshotFlow { listState.layoutInfo.visibleItemsInfo.any { it.key == tailId } }
            .distinctUntilChanged()
            .filter { it }
            .collect { onLoadMore() }
    }
}

/**
 * The slot the next page fills — drawn only while a fetch is in flight or
 * one failed; at rest (`WatchFeedTail` above) nothing is drawn here at all.
 *
 * A PAGE THAT DID NOT ARRIVE ENDS THE LIST (Feed.md:25; `Feed`'s `load` =
 * `more`): the posts stay and the quiet `Couldn't load more — Retry` row
 * stands under the last of them, never in the failure colour. Its Retry asks
 * the page again (:27): the row holds through the first 200ms, so a quick
 * answer never flashes, and past that `Loading…` stands in its place. A page
 * the reader's scroll asked for keeps the list's own spinner.
 */
@Composable
private fun FeedTailSlot(state: FeedUiState, onLoadMore: () -> Unit) {
    val failed = state.transportFault == TransportFault.APPEND
    var late by remember(state.loadingMore) { mutableStateOf(false) }
    LaunchedEffect(state.loadingMore) {
        if (state.loadingMore) {
            delay(MORE_LOADING_AFTER_MS)
            late = true
        }
    }
    when {
        failed && !(state.loadingMore && late) -> MoreFault(
            onRetry = onLoadMore,
            node = FEED / "moreFault",
            // The board's `0 12px` around the row and its own `8px 4px 16px`.
            modifier = Modifier.padding(start = Space.x4, end = Space.x4, top = Space.x2, bottom = Space.x4),
        )
        failed -> LoadingState(
            testTag = "feed_loading_more",
            modifier = Modifier.padding(start = Space.x4, end = Space.x4, top = Space.x2, bottom = Space.x4),
        )
        else -> Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(
                modifier = Modifier
                    .padding(8.dp)
                    .testTag("feed_loading_more"),
            )
        }
    }
}

/** The tail slot's list key. */
private const val FEED_TAIL = "feed_tail"

/** A retried next page says `Loading…` only once it is this late (Feed.md:27). */
internal const val MORE_LOADING_AFTER_MS = 200L

/** The list's slot for the first page while it is not yet in. */
private const val FEED_FIRST_PAGE = "feed_first_page"

/** The refresh fault's list key, never a post id. */
private const val FEED_REFRESH_FAULT = "feed_refresh_fault"

/**
 * The pull's own spinner (design/readme.md "Loading": the pull-to-refresh
 * spinner "answers the gesture at once, because the pull itself asked for
 * it"): [refreshing] only from a pull until that pull's load ends. A read
 * nobody pulled waits on the ladder in the list's place instead.
 */
@Stable
private class PullAnswer(private val loading: () -> Boolean) {
    var pulled by mutableStateOf(false)

    val refreshing: Boolean get() = pulled && loading()

    /** [refresh], marked as asked by the pull. */
    fun asked(refresh: () -> Unit): () -> Unit = {
        pulled = true
        refresh()
    }
}

@Composable
private fun rememberPullAnswer(loading: Boolean): PullAnswer {
    val current by rememberUpdatedState(loading)
    val answer = remember { PullAnswer { current } }
    LaunchedEffect(loading) { if (!loading) answer.pulled = false }
    return answer
}

/** The no-cards fault — but a retried read leaves it for the ladder, timing its own wait. */
private fun faultWithoutCards(state: FeedUiState, drawn: FeedUiState): Boolean =
    state.transportFault != null && !state.loading && drawn.cards.isEmpty()

/** The with-content stale line: never over a first page not yet in. */
private fun staleOverCards(state: FeedUiState, drawn: FeedUiState): Boolean =
    state.transportFault == TransportFault.REFRESH && drawn.cards.isNotEmpty()

/** THE FIRST PAGE, NOT YET IN: the ladder where the cards will stand, under the head row. */
private fun LazyListScope.firstPageWait(drawn: FeedUiState, loading: Boolean) {
    if (drawn.cards.isEmpty()) {
        item(key = FEED_FIRST_PAGE) { FeedFirstPageWait(loading) }
    }
}

/**
 * The feed's first page, not yet in: M3's ladder and nothing else
 * (design/readme.md "Loading"; EmptyState.prompt.md) — nothing under 200ms,
 * then `Loading…` in the slot the cards will take, never a spinner. The wait
 * is keyed on the read: a read that starts again times its own 200ms.
 */
@Composable
private fun FeedFirstPageWait(waiting: Boolean) {
    if (rememberSlowAnswer(waiting)) {
        Gutter { LoadingState(testTag = LOADING.tag) }
    }
}

/**
 * The gutter the cards no longer take.
 *
 * Words never touch the screen edge — only media does — so everything
 * in the list that is not a full-width card keeps the 16dp inset the
 * card now owns internally.
 */
@Composable
private fun Gutter(content: @Composable () -> Unit) {
    Box(Modifier.padding(horizontal = Space.x4)) { content() }
}

/**
 * A head slot of the feed's list: whatever it draws stands under the list's
 * 8dp seam, and a slot that draws nothing takes no room and no seam.
 */
@Composable
private fun SeamedSlot(content: @Composable () -> Unit) {
    Layout(content = content) { measurables, constraints ->
        val placeables = measurables.map { it.measure(constraints.copy(minHeight = 0)) }
        val drawn = placeables.sumOf { it.height }
        val seam = if (drawn > 0) Space.x2.roundToPx() else 0
        layout(constraints.maxWidth, drawn + seam) {
            var y = seam
            placeables.forEach {
                it.place(0, y)
                y += it.height
            }
        }
    }
}

/** The separator's list key — never a post id, so no post-keyed watch reads it as a card. */
internal const val FEED_SEEN_SEPARATOR = "feed_seen_separator"

/**
 * Where the drawn cards cross into the seen tail: the index of the first
 * card under `feed.seenSeparator`, or the card count when none is drawn
 * yet. The derive stands every tail row after every unseen one, so the
 * cards split at one point.
 */
internal fun seenSplit(cards: List<FeedCard>, seenTail: Set<String>): Int {
    val first = cards.indexOfFirst { it.id in seenTail }
    return if (first < 0) cards.size else first
}

/**
 * `feed.seenSeparator` (FeedSeenTail.md, the `FeedSeenTail` board): a
 * hairline with "Already seen" centred on it, quiet, and no control — the
 * system's one seam ([Seam]) with the feed's own words.
 */
@Composable
private fun SeenSeparator() {
    Seam(stringResource(R.string.content_feed_seen_separator), node = FEED / "seenSeparator")
}

/**
 * `ComposeExpired` — a staged batch collected before it landed.
 *
 * The tone is the whole point: nothing was spent, and the draft is
 * already saved, so this states two facts and offers the draft back. No
 * error colouring — an expiry is the substrate working as designed, not
 * a failure the author caused.
 */
@Composable
private fun ExpiredCard(
    label: String,
    onDismiss: () -> Unit,
    onOpenDraft: () -> Unit,
    /** `feed.didntLand` keyed by its place among the cards (ComposeExpired, round 88). */
    node: DataNode,
) {
    // `TaskCard` (`_shared.jsx`): a `Card` — surface-card, the medium rung,
    // padding 16, gap 12 — wearing the task ring OUTSIDE its padding; the
    // title in title-medium beside the mark, the body in body-medium
    // secondary, the two `sm` answers at the end. The feed card's ground,
    // not the olive: it says how things stand, nothing is the reader's to do.
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(node)
            .clip(MaterialTheme.shapes.medium)
            .background(MaterialTheme.colorScheme.surfaceContainerHighest)
            .taskRing(taskRingColors(), MaterialTheme.shapes.medium)
            .padding(Space.x4 + 2.dp),
        verticalArrangement = Arrangement.spacedBy(Space.x3),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(Space.x3),
        ) {
            Text(
                text = stringResource(R.string.content_expired_title),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f).semantics { heading() }.dataNode(node / "title"),
            )
            CograMark(size = 20.dp)
        }
        Text(
            text = stringResource(R.string.content_expired_body, label),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.dataNode(node / "body"),
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(Space.x2, Alignment.End),
        ) {
            CograButton(
                text = stringResource(R.string.content_expired_dismiss),
                onClick = onDismiss,
                kind = ButtonKind.Text,
                size = ButtonSize.Compact,
                testTag = (node / "dismiss").tag,
            )
            CograButton(
                text = stringResource(R.string.content_expired_open),
                onClick = onOpenDraft,
                size = ButtonSize.Compact,
                testTag = (node / "openDraft").tag,
            )
        }
    }
}

/**
 * The summary card's heading.
 *
 * It stays outside the veil (D12): a reader has to be able to tell what
 * they are choosing not to look at. And it clamps to ONE line — the
 * collapse order gives the title away before media or the affordance
 * row ever shrink.
 */
@Composable
private fun SummaryTitle(post: PostView, node: DataNode) {
    post.title.value?.takeIf { it.isNotEmpty() }?.let { title ->
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.dataNode(node),
        )
    }
}

/**
 * Where a post card stands: the card's registered node, the sheets its ⋮
 * raises, the scope its fallback tags read under (`<tag>_post_<id>`,
 * `<tag>_<id>`), and which menu rows the host's board registers. The feed's
 * is [FEED_PLACEMENT]; Saved places the same card (Saved.md: "the same card
 * the feed draws, fully live").
 */
internal data class CardPlacement(
    val card: DataNode,
    val menuSheet: DataNode?,
    val licenseSheet: DataNode?,
    val tag: String,
    val menuRows: Set<PostMenuRow>,
    /** The own menu's think-twice dialog, where the surface's board registers one (`feed.dialog`). */
    val dialog: DataNode? = null,
    /** The card stands on its author's own page, a profile's posts view: the chip is inert (ProfilePosts.md:25). */
    val authorHere: Boolean = false,
    /** A row flag stands attached above the card — the tag page's claim — so its top-left corner squares. */
    val attach: Boolean = false,
)

/**
 * The rows a host's post menus register under its sheet: the reader's and the
 * author's own — `feed.menuSheet.*` (FeedPostMenu, FeedPostMenuOwn), and the
 * same set under `history.`, `saved.` and `profile.menuSheet` (HistoryPostMenu,
 * SavedPostMenu, ProfilePostsMenu and their own boards).
 */
internal val POST_MENU_ROWS = setOf(
    PostMenuRow.Save,
    PostMenuRow.Cite,
    PostMenuRow.Hide,
    PostMenuRow.CitedBy,
    PostMenuRow.Opinions,
    PostMenuRow.License,
    PostMenuRow.Report,
    PostMenuRow.Edit,
    PostMenuRow.MarkSensitive,
    PostMenuRow.Remove,
)

/**
 * The feed's comment card menu: `feed.menuSheet`, its registered rows
 * (FeedCommentMenu, FeedCommentMenuOwn).
 */
internal val FEED_COMMENT_MENU = CommentMenuPlacement(
    sheet = FEED / "menuSheet",
    rows = setOf(
        CommentMenuRow.Save,
        CommentMenuRow.Cite,
        CommentMenuRow.Hide,
        CommentMenuRow.Edit,
        CommentMenuRow.Remove,
        CommentMenuRow.CitedBy,
        CommentMenuRow.Opinions,
        CommentMenuRow.License,
        CommentMenuRow.Report,
    ),
)

internal val FEED_PLACEMENT = CardPlacement(
    card = FEED / "card",
    menuSheet = FEED / "menuSheet",
    licenseSheet = FEED / "licenseSheet",
    tag = "feed",
    menuRows = POST_MENU_ROWS,
    dialog = FEED / "dialog",
)

@Composable
internal fun PostCard(
    post: PostView,
    onClick: () -> Unit,
    /** The count's own destination: the comments sheet, over the feed. */
    onOpenComments: () -> Unit,
    /** A post cited from the tags-and-references sheet. */
    onOpenPost: (String) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenTopic: (String) -> Unit,
    /** The platform's own share sheet, for this post. */
    onShare: (String) -> Unit,
    /** The viewer's account id; picks the own-post rows over the reader's. */
    viewerId: String?,
    /** The ⋮'s Edit and Mark-as-sensitive rows, both doors into the edit flow. */
    onEdit: (String) -> Unit,
    /** The ⋮'s Cite row — the composer, with this post staged. */
    onCite: (String) -> Unit,
    /** The ⋮'s Report row — the feed's confirm, or the guest gate. */
    onReport: () -> Unit,
    revealed: Boolean,
    onReveal: () -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
    placement: CardPlacement = FEED_PLACEMENT,
    /** A stream clip's media tap ([mediaDoor]); null opens the post. */
    onOpenStream: ((postId: String) -> Unit)? = null,
) {
    // The instance the board keys by author handle is keyed here by the
    // post's id — the same key the web's card carries, so the harness pairs
    // both platforms' cards with one live post.
    // THE CARD AS THIS DEVICE KNOWS IT NOW: a removal taken since the post was
    // read — on this card or anywhere — stands as its mark in place (RM-G9),
    // remembered pages included.
    val shown = post.marked(rememberRemovedMarks())
    val card = placement.card
    val tag = "${placement.tag}_post_${post.id}"
    Card(
        shape = cardShape(placement.attach),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = wordsDoor(shown, onOpenStream, onClick))
            .dataNode(card.keyed(shown.id)),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            // THE CARD'S ONE RHYTHM (`Card.jsx` `--card-gap`): 12dp between
            // its children, and the 4dp seam only inside a words post's text
            // block (`TitledBody`).
            verticalArrangement = Arrangement.spacedBy(Space.x3),
        ) {
            CardMenuHeader(
                post = shown,
                viewerId = viewerId,
                onOpenActor = onOpenActor,
                onOpenPost = onOpenPost,
                onEdit = onEdit,
                onCite = onCite,
                onReport = onReport,
                onShare = onShare,
                node = card,
                placement = placement,
            )
            TitledBody(shown, title = { SummaryTitle(shown, card / "title") }) {
                PostBody(
                    content = shown.content,
                    description = shown.description,
                    attachments = shown.attachments,
                    attachmentsStatus = shown.attachmentsStatus,
                    moderation = shown.moderation,
                    removal = shown.removal,
                    testTagPrefix = tag,
                    node = card,
                    collapsed = true,
                    bleed = Space.x4,
                    // The whole gallery is one target opening the post: a
                    // reader scrolling the feed is choosing between posts,
                    // not looking at one picture. Which page they were on is
                    // the DETAIL's question — "the card's tap opens the post,
                    // the post's tap opens the frame"
                    // (`ViewerPicture.jsx:2-3`) — so it is dropped here.
                    onOpenMedia = mediaDoor(shown, onOpenStream, onClick).open,
                    openMediaLabel = mediaDoor(shown, onOpenStream, onClick).label,
                    revealed = revealed,
                    onReveal = onReveal,
                )
            }
            CardTopicsLine(
                post = shown,
                onOpenTopic = onOpenTopic,
                onOpenActor = onOpenActor,
                onOpenPost = onOpenPost,
                node = card / "tagsLine",
                testTagPrefix = tag,
            )
            // `Still settling` stands after the tags line, directly above the
            // row, and never in the row's line slot (`PostCard.jsx`).
            if (shown.landing.isPending) PendingMarker(testTag = "${placement.tag}_post_pending_${shown.id}")
            CardRow(shown, card, tag, onOpenComments, onShare, stanceControl)
        }
    }
}

/** Where a card's media tap goes, and the door's own name where it is not the card's. */
private class MediaDoor(val open: (page: Int) -> Unit, val label: String?)

/**
 * THE CARD'S MEDIA DOOR: the card's own tap opens the post — except a stream
 * clip's (`Reel.md:3`, [isStreamClip]) where the list has a stream to open,
 * whose tap opens the stream on it, its door named `Open the stream`
 * (FeedShapes.md:15). A wide clip still opens its post; so does every list
 * that hands no [onOpenStream].
 */
@Composable
private fun mediaDoor(post: PostView, onOpenStream: ((String) -> Unit)?, onClick: () -> Unit): MediaDoor {
    val stream = onOpenStream?.takeIf { post.isStreamClip() }
        ?: return MediaDoor(open = { onClick() }, label = null)
    return MediaDoor(open = { stream(post.id) }, label = stringResource(R.string.content_reel_open_stream))
}

/**
 * Stance, score, comment, share — the master's row (see `PostAffordanceRow`)
 * — and the row line under the face. THE COUNT RAISES THE THREAD
 * (graph.json: every `comment count` edge advances to `ReplyEntry`), which
 * is the master's own destination — the card's tap, its fallback, opens the
 * post instead.
 */
@Composable
private fun CardRow(
    post: PostView,
    card: DataNode,
    tag: String,
    onOpenComments: () -> Unit,
    onShare: (String) -> Unit,
    stanceControl: @Composable (target: String, testTagPrefix: String, node: DataNode?) -> Unit,
) {
    // ONE ROW-LINE SLOT UNDER THE ROW (RowSigning.md:25, :37; PadPending.md:5):
    // the row and its slot are one child of the card, so the slot stands its
    // own 4dp under the row rather than the card's 12dp seam.
    val slot = rememberRowLineSlot()
    Column {
        ProvideRowLineSlot(slot) {
            PostAffordanceRow(
                commentCount = post.commentCount,
                onOpenComments = onOpenComments,
                onShare = { onShare(post.id) },
                testTagPrefix = tag,
                node = card / "actionRow",
                score = {
                    ScoreSlot(
                        targetId = post.id,
                        kind = TraceThingKind.POST,
                        pending = post.landing.isPending,
                        cover = postCover(post),
                        node = card / "actionRow" / "score",
                        testTag = "${tag}_score",
                    )
                },
            ) {
                // One `Still settling` per card (PadPendingReview.md:23): the card's own.
                CompositionLocalProvider(LocalCardSettling provides post.landing.isPending) {
                    stanceControl(post.id, tag, card / "actionRow" / "stance")
                }
            }
        }
        // The card's own line: a save or unsave of this post that did not go
        // through, or its removal closed on (FeedRemoveConfirm.md:23-31).
        val removal = rememberRemovalLine(post.id)
        val own = LocalSavedHost.current?.comfortLine(post.id) ?: removal
        RowLineSlotLines(slot, hostLine = own?.let { { RowLine(it, "${tag}_row_line") } })
    }
}

/**
 * THE CARD'S HEADER AND THE ⋮ IT CARRIES, with the sheets its rows raise.
 *
 * The menu OWNS ITS OWN STATE here rather than the screen's, the way
 * `CardTopicsLine` owns the refs sheet beside it: a feed is a list of cards,
 * and the terms a reader asked for belong to the card they asked from — a
 * screen-level sheet would show one card's license over another's. Only one
 * card's sheet is ever composed, so every card's wears the one registered
 * `feed.menuSheet` (FeedPostMenu.md) without two ever standing at once.
 */
@Composable
private fun CardMenuHeader(
    post: PostView,
    viewerId: String?,
    onOpenActor: (String) -> Unit,
    /** A Cited by row's door: the post a citing artifact opens (CitedBy.md:15). */
    onOpenPost: (String) -> Unit,
    onEdit: (String) -> Unit,
    onCite: (String) -> Unit,
    onReport: () -> Unit,
    onShare: (String) -> Unit,
    node: DataNode,
    placement: CardPlacement,
) {
    var licenseShown by remember { mutableStateOf<LicenseChoice?>(null) }
    var removeOpen by remember { mutableStateOf(false) }
    var reading by remember { mutableStateOf<Reading?>(null) }
    CoversSurface(open = licenseShown != null, kind = CoverKind.Suspend)
    CoversSurface(open = removeOpen, kind = CoverKind.Suspend)
    val menuSheet = placement.menuSheet
    val tag = "${placement.tag}_${post.id}"
    // A REMOVED POST KEEPS ITS ⋮ ON EVERY HOST (FeedRemoved.md:9,
    // FeedRemovedMenu.md:5, FeedRemovedMenuOwn.md:5): the reader's menu
    // whole, the author's less Edit, Mark as sensitive and Remove.
    val own = viewerId != null && post.author?.id == viewerId
    // THE NARROW PHONE'S MENU HOLDS THE SHARE IT TOOK (design/readme.md,
    // jakob 2026-09-17, sharpened 2026-09-22 — PR #794): only the reader's
    // menu gains it, and only where the row itself sheds it (`isNarrowShareWidth`).
    val narrow = isNarrowShareWidth()
    val shareRow: (() -> Unit)? = if (!own && narrow) {
        { onShare(post.id) }
    } else {
        null
    }
    ContentCardHeader(
        author = post.author,
        at = post.createdAt,
        onOpenActor = onOpenActor,
        authorHere = placement.authorHere,
        testTagPrefix = tag,
        menu = postMenuRows(
            own = own,
            handle = post.author?.handle,
            license = post.license,
            onEdit = { onEdit(post.id) },
            onCite = { onCite(post.id) },
            onRemove = { removeOpen = true },
            onLicense = { licenseShown = post.license },
            onCitedBy = { reading = Reading.CitedBy },
            onOpinions = { reading = Reading.Opinions },
            onShare = shareRow,
            // The rows sit under the trigger's own tag, which
            // `ContentCardHeader` derives the same way.
            testTagPrefix = "${tag}_menu",
            onReport = onReport,
            rowNode = { row -> menuSheet?.div(row.nodeName)?.takeIf { row in placement.menuRows } },
            saveRow = LocalSavedHost.current?.menuRow(
                post.id,
                post.viewerBookmarkedAt,
                "${tag}_menu_save",
            ),
            hideRow = post.author?.let {
                LocalSavedHost.current?.hideRow(it.asHiddenPerson(), post.id, "${tag}_menu_hide")
            },
            removed = post.removed,
        ),
        menuContentDescription = stringResource(R.string.content_menu_post),
        menuSheetNode = menuSheet,
        node = node,
    )
    licenseShown?.let { license ->
        LicenseSheet(license = license, onDismiss = { licenseShown = null }, node = placement.licenseSheet)
    }
    if (removeOpen) CardRemoveConfirm(post, placement, tag, onClose = { removeOpen = false })
    // A READING, over the host, the list still open beneath it (CitedBy.md:5).
    ReadingSheet(reading, post.id, postReadings(onOpenPost, onOpenActor, tag)) { reading = null }
}

/**
 * THE OWN MENU OFF THE DETAIL (RM-G9; FeedRemoveConfirm on the feed): the same
 * confirm as the detail's, over the surface the menu was opened from. Taken,
 * the card stands as its mark in place — NEVER the post leaves without a mark
 * (RemoveConfirm.md:11) — its ⋮ kept, less Edit, Mark as sensitive and Remove.
 */
@Composable
private fun CardRemoveConfirm(post: PostView, placement: CardPlacement, tag: String, onClose: () -> Unit) {
    RemoveConfirm(
        kind = RemovalKind.Post,
        nodeId = post.id,
        record = post.genesisRecordId,
        onClose = onClose,
        testTag = "${tag}_remove_confirm",
        node = placement.dialog,
    )
}

/**
 * The card's one line for tags and citations, and the sheet its counts open.
 *
 * THE COUNTS ARE THE WAY IN on a summary card (graph.json: every `reference
 * count` edge advances to `RefsSheet`), and the chips still reach the topic
 * screen beside them — the master's own split against a detail surface, where
 * the whole line is the opener instead.
 */
@Composable
private fun CardTopicsLine(
    post: PostView,
    onOpenTopic: (String) -> Unit,
    onOpenActor: (String) -> Unit,
    onOpenPost: (String) -> Unit,
    node: DataNode,
    testTagPrefix: String,
) {
    var refsOpen by rememberSaveable { mutableStateOf(false) }
    // A sheet over the feed like any other (Feed.md:31).
    CoversSurface(open = refsOpen, kind = CoverKind.Suspend)
    TopicsLine(
        topics = post.topics,
        referenceCount = post.citationCount,
        onOpenTopic = onOpenTopic,
        testTagPrefix = testTagPrefix,
        onOpenReferences = { refsOpen = true },
        node = node,
    )
    if (refsOpen) {
        // The card carries the count; the sheet reads the rows as it rises.
        RefsSheet(
            topics = post.topics,
            node = post.citingNode,
            referenceCount = post.citationCount,
            held = post.references,
            onDismiss = { refsOpen = false },
            onOpenTopic = onOpenTopic,
            onOpenActor = onOpenActor,
            onOpenPost = onOpenPost,
            testTagPrefix = testTagPrefix,
            // One sheet wherever a card raises it (FeedKinds.md:41, History.md:67, Saved.md:41, TagPage.md:37).
            registered = POST_DETAIL / "refsSheet",
        )
    }
}
