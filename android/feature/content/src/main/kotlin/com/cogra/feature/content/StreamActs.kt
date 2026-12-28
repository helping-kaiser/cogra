// THE STREAM'S RAIL ACTS AND ITS MENU (Reel.md:105-109, :191-249; ReelMenu.md;
// `design/components/media/ReelRail.jsx`): the post card's action row turned on
// its side over the clip — the opinion, the comments, the share and the ⋮ —
// each the very act the post's page and its cards offer, never a copy of one:
// the stance control and its pad (`StanceControlRoute`), the thread
// (`DetailThread`), the platform's share sheet (`sharePost`), and the post's one
// menu (`postMenuRows`) with its readings, terms, report and removal. What the
// stream adds is only what the law gives it: the media dress, the counts on the
// menu's two reading rows, and every fault said on `reel.snackbar` rather than
// beside the face. The web's twin is `reel-rail.tsx` with `reel-view.tsx`.

package com.cogra.feature.content

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.LocalStanceFaults
import com.cogra.core.designsystem.NodeSnackbarVisuals
import com.cogra.core.designsystem.StanceFault
import com.cogra.core.designsystem.v2.atom.CograOverflowMenu
import com.cogra.core.designsystem.v2.media.CoverKind
import com.cogra.core.designsystem.v2.media.CoversSurface
import com.cogra.core.designsystem.v2.media.ReelRailItem
import com.cogra.core.designsystem.v2.token.StreamOverlay
import com.cogra.domain.LicenseChoice
import com.cogra.domain.Outcome
import com.cogra.domain.PostView
import com.cogra.domain.di.WebOrigin
import com.cogra.domain.references.CitedByRepository
import com.cogra.domain.removal.payloadRemoved
import com.cogra.domain.repo.ContentRepository
import com.cogra.domain.stance.NodeOpinionsRepository
import com.cogra.domain.stance.StanceTarget
import com.cogra.feature.saved.SavedHost
import com.cogra.feature.saved.asHiddenPerson
import com.cogra.feature.stance.StanceControlRoute
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import com.cogra.core.designsystem.R as DesignR

/**
 * What the menu's two reading rows count (ReelMenu.md:17-23): how many hold an
 * opinion on the post and how many things cite it, each the TOTAL its own sheet
 * lists — the same whole-set reads (`opinionsOn`, `citedBy`), never a first
 * page; null where its read has not answered, and the row keeps its words.
 */
data class StreamCounts(val opinions: Int? = null, val citedBy: Int? = null)

/**
 * The stream's acts' own state: the counts of the clips that stood on the
 * stage, the posts whose edit begun from the stream's menu was just taken
 * (their score settling, Reel.md:23), and the post's link for the share.
 */
@HiltViewModel
class StreamActsViewModel @Inject constructor(
    private val citing: CitedByRepository,
    private val opinions: NodeOpinionsRepository,
    private val content: ContentRepository,
    @WebOrigin private val webOrigin: String,
) : ViewModel() {
    private val _counts = MutableStateFlow<Map<String, StreamCounts>>(emptyMap())
    val counts: StateFlow<Map<String, StreamCounts>> = _counts.asStateFlow()

    private val _edited = MutableStateFlow<Map<String, PostView?>>(emptyMap())

    /**
     * THE CLIPS WHOSE EDIT FROM THE STREAM'S MENU WAS TAKEN (ReelMenu.md:41): the
     * score settles until the post's fresh read lands, and the clip wears that
     * read's words.
     */
    val edited: StateFlow<Map<String, PostView?>> = _edited.asStateFlow()

    /** The link the share hands to the platform's sheet (Reel.md:235). */
    fun shareUrl(postId: String): String = postShareUrl(webOrigin, postId)

    /**
     * The clip on the stage: its two counts are read once per stream — the
     * menu then opens on them, never a figure the stream guessed.
     */
    fun readCounts(postId: String) {
        if (postId in _counts.value) return
        _counts.update { it + (postId to StreamCounts()) }
        viewModelScope.launch {
            val held = async { opinions.opinionsOn(postId) }
            val cites = async { citing.citedBy(postId) }
            val read = StreamCounts(
                opinions = (held.await() as? Outcome.Success)?.value?.size,
                citedBy = (cites.await() as? Outcome.Success)?.value?.size,
            )
            _counts.update { it + (postId to read) }
        }
    }

    /** The reader's edit of [postId], begun from the stream's menu, was taken: it settles, then reads afresh. */
    fun onEdited(postId: String) {
        _edited.update { it + (postId to null) }
        viewModelScope.launch {
            val read = content.post(postId, FEED_PAGE_SIZE, commentsAfter = null, includePending = true)
            val fresh = (read as? Outcome.Success)?.value?.post ?: return@launch
            _edited.update { it + (postId to fresh) }
        }
    }
}

/**
 * The doors the shell hands the stream's acts (ReelMenu.md:29, :39, :75;
 * CitedBy.md:15, PostOpinions.md:17): the post's edit, the citing wizard,
 * the guest's gate, and where a reading's row leaves to — each page named back
 * to the stream.
 */
class StreamActDoors(
    val onEdit: (postId: String) -> Unit,
    val onCite: (postId: String) -> Unit,
    val onRequireAccount: (() -> Unit)?,
    val onOpenCitingPost: (postId: String) -> Unit,
    val onOpenPerson: (handle: String) -> Unit,
)

/** The menu row's words for [counts], in the post page's words above zero and the plain words otherwise. */
@Composable
internal fun countedReadingLabels(counts: StreamCounts?): Pair<String?, String?> {
    val opinions = counts?.opinions?.takeIf { it > 0 }
        ?.let { pluralStringResource(R.plurals.content_menu_opinions_count, it, it) }
    val citedBy = counts?.citedBy?.takeIf { it > 0 }
        ?.let { stringResource(R.string.content_menu_cited_by_count, it) }
    return citedBy to opinions
}

/**
 * What the rail's acts and the menu's rows open, handed by the route: the
 * thread over the clip, the post's edit and its citing wizard, the guest's
 * gate, and the readings' doors.
 */
@Stable
internal class StreamActs(
    val viewerId: String?,
    val onOpenComments: (postId: String) -> Unit,
    val onEdit: (postId: String) -> Unit,
    val onCite: (postId: String) -> Unit,
    val onRequireAccount: (() -> Unit)?,
    /** A Cited by row's door: the citing post (CitedBy.md:15), named back to the stream. */
    val onOpenCitingPost: (postId: String) -> Unit,
    /** An opinions row's door: the holder's profile (PostOpinions.md:17), named back to the stream. */
    val onOpenPerson: (handle: String) -> Unit,
    val counts: (postId: String) -> StreamCounts? = { null },
    /** The clip on the stage: its counts are read once ([StreamActsViewModel.readCounts]). */
    val readCounts: (postId: String) -> Unit = {},
    val shareUrl: (postId: String) -> String = { "" },
    val saved: SavedHost? = null,
    /** The opinion control on the rail: the system's own ([RailStance]); a test hands its own. */
    val stance: @Composable (post: PostView, node: DataNode, onFault: (StanceFault) -> Unit) -> Unit =
        { post, node, onFault -> RailStance(post, node, onFault) },
)

/** One clip's rail beyond the author and the score: the acts, the menu's sheets, and `reel.snackbar`. */
@Stable
internal class StreamRailActs(val acts: StreamActs, val sheets: StreamSheets, val snackbar: SnackbarHostState)

/** Which of the menu's sheets stands over the stream (ReelMenu.md:31-37, :57); the screen holds it. */
@Stable
internal class StreamSheets(
    val onReading: (Reading, postId: String) -> Unit = { _, _ -> },
    val onLicense: (LicenseChoice) -> Unit = {},
    val onReport: (postId: String) -> Unit = {},
    val onRemove: (PostView) -> Unit = {},
)

/**
 * `reel.rail.stance` (Reel.md:191, :239-243; `ReelRail.jsx`'s `StanceControl
 * overMedia`): the system's own control — the same tap, hold, pad, seal and
 * kept face — in its media dress, the unset face a line face in the caption's
 * white. No line stands beside it: a kept pick's line stands in the caption
 * (`reel.caption.pending`) and a fault is said on `reel.snackbar` ([onFault]).
 */
@Composable
internal fun RailStance(post: PostView, node: DataNode, onFault: (StanceFault) -> Unit) {
    CompositionLocalProvider(LocalStanceFaults provides onFault) {
        StanceControlRoute(
            target = StanceTarget.Node(post.id),
            testTagPrefix = "reel_${post.id}",
            node = node,
            lineFaceInk = StreamOverlay.Ink,
            overMedia = true,
        )
    }
}

/** `reel.rail.comments` (Reel.md:229): the glyph with its count, raising the thread over the clip. */
@Composable
internal fun RailComments(post: PostView, node: DataNode, onOpen: () -> Unit) {
    val count = rememberThreadCount(post.id, post.commentCount)
    ReelRailItem(
        label = pluralStringResource(R.plurals.content_comment_count, count, count),
        glyph = Icons.Filled.ChatBubble,
        count = count.toString(),
        onClick = onOpen,
        node = node,
    )
}

/**
 * `reel.rail.share`: the platform's own share sheet with the post's link, THE
 * CLIP PAUSED UNDER IT as under the opinion pad, by the same path every layer
 * over the stream takes ([CoversSurface]): played on when the sheet closes, save
 * where the reader had paused it (Reel.md:249, :251 (design round 89 reel fill,
 * d0a3c5c6c); jakob 2026-12-22).
 *
 * THE SHEET IS DOWN WHEN THIS SCREEN IS RESUMED. The chooser is an activity
 * over this one: its opening pauses this activity, and `onResume` is what a
 * paused activity hears when it is in front again
 * (developer.android.com/guide/components/activities/activity-lifecycle,
 * "onPause", "onResume"). The Sharesheet itself reports only a target chosen,
 * never its closing (developer.android.com/training/sharing/send, "Get
 * information about sharing"). Saved, because a configuration change under the
 * sheet recreates this activity while the sheet still stands. The lifecycle is
 * the stream's own entry's, so a stream left meanwhile never plays on.
 */
@Composable
internal fun RailShare(post: PostView, node: DataNode, url: (String) -> String) {
    val context = LocalContext.current
    var sheetUp by rememberSaveable { mutableStateOf(false) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { sheetUp = false }
    CoversSurface(open = sheetUp, kind = CoverKind.Pause)
    ReelRailItem(
        label = stringResource(R.string.content_share_post),
        glyph = Icons.Filled.Share,
        onClick = {
            sheetUp = true
            context.sharePost(url(post.id))
        },
        node = node,
    )
}

/**
 * `reel.rail.menu` and `reel.menuSheet` (Reel.md:107, :109; ReelMenu.md): the
 * post's ⋮, named `More on this post` as the card's is, raising the post's one
 * menu — the reader's rows or the own ones — with no Share row (ReelMenu.md:13),
 * the reading rows carrying their counts (:17-23). Every row does what the
 * post page's does; the sheets it raises stand over the stream ([StreamSheets]).
 */
@Composable
internal fun RailMenu(post: PostView, acts: StreamActs, sheets: StreamSheets, node: DataNode) {
    val own = acts.viewerId != null && post.author?.id == acts.viewerId
    val (citedByLabel, opinionsLabel) = countedReadingLabels(acts.counts(post.id))
    val sheet = REEL_MENU_SHEET
    val label = stringResource(R.string.content_menu_post)
    CograOverflowMenu(
        items = postMenuRows(
            own = own,
            handle = post.author?.handle,
            license = post.license,
            onEdit = { acts.onEdit(post.id) },
            onCite = { acts.onCite(post.id) },
            onRemove = { sheets.onRemove(post) },
            onLicense = { sheets.onLicense(post.license) },
            onCitedBy = { sheets.onReading(Reading.CitedBy, post.id) },
            onOpinions = { sheets.onReading(Reading.Opinions, post.id) },
            onShare = null,
            testTagPrefix = "reel_menu",
            onReport = { sheets.onReport(post.id) },
            rowNode = { row -> sheet / row.nodeName },
            saveRow = acts.saved?.menuRow(post.id, post.viewerBookmarkedAt, "reel_menu_save"),
            hideRow = post.author?.let { acts.saved?.hideRow(it.asHiddenPerson(), post.id, "reel_menu_hide") },
            removed = post.payloadRemoved,
            citedByLabel = citedByLabel,
            opinionsLabel = opinionsLabel,
        ),
        contentDescription = label,
        testTag = node.tag,
        sheetNode = sheet,
        trigger = { open ->
            ReelRailItem(label = label, glyph = Icons.Filled.MoreVert, onClick = open, node = node)
        },
    )
}

/**
 * The counts read for the clip that stands on the stage (ReelMenu.md:17-23),
 * once per stream: the menu then opens on totals the stream already holds.
 */
@Composable
internal fun ReadCountsOnStage(postId: String, onStage: Boolean, read: (String) -> Unit) {
    LaunchedEffect(postId, onStage) { if (onStage) read(postId) }
}

/** The stream's menu sheet (`nodes.json` `reel.menuSheet`). */
internal val REEL_MENU_SHEET = DataNode("reel") / "menuSheet"

/**
 * THE HOLD'S FAULTS ON `reel.snackbar` (Reel.md:195, :197, :203): `That didn't
 * sign.` with Retry, which signs the same hold again, or the write rule's
 * `Signing limit reached for now.` with no Retry — never a line beside the face.
 */
@Composable
internal fun rememberFaultSaying(snackbar: SnackbarHostState): (StanceFault) -> Unit {
    val scope = rememberCoroutineScope()
    val didntSign = stringResource(DesignR.string.row_line_didnt_sign)
    val limit = stringResource(DesignR.string.stance_write_rule_row)
    val retry = stringResource(DesignR.string.row_line_retry)
    return { fault ->
        scope.launch {
            when (fault) {
                is StanceFault.DidntSign -> {
                    val asked = NodeSnackbarVisuals(didntSign, REEL_SNACKBAR, actionLabel = retry)
                    val answer = snackbar.showSnackbar(asked)
                    if (answer == SnackbarResult.ActionPerformed) fault.retry()
                }
                StanceFault.WriteRule -> snackbar.showSnackbar(NodeSnackbarVisuals(limit, REEL_SNACKBAR))
            }
        }
    }
}
