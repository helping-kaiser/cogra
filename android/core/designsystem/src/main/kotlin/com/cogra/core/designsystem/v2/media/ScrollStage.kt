package com.cogra.core.designsystem.v2.media

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.node.GlobalPositionAwareModifierNode
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.platform.InspectorInfo
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LifecycleStartEffect

/**
 * THE STAGE LAW (jakob 2026-09-23 — `design/readme.md`, "The feed-video
 * rulings"; the docblock of `design/components/media/MediaAttachment.jsx`):
 * which of a scroll surface's clips is the one playing.
 *
 * Each scroll surface has **one stage**, and a post's clip and a comment's
 * clip compete for the same one. In order:
 *
 * - **(a) Incumbency.** The clip on stage keeps it for as long as it stays
 *   past the 70% gate. Nothing takes the stage from a clip that still
 *   qualifies: a second clip scrolling into view changes nothing, and
 *   scrolling back up past a playing clip never ricochets playback to the
 *   one above — anywhere below the feed's hard top (clause (e)).
 * - **(b) Instant succession.** The moment the incumbent falls below the
 *   gate — or leaves the list outright — the stage is re-decided, mid-scroll
 *   with the finger still down. Nothing waits for the scroll to settle:
 *   jakob rejected the settle-deferral Toro and its descendants use, because
 *   "users are not used to even stop scrolling anymore".
 * - **(c) Topmost when empty.** An empty stage goes to the topmost
 *   qualifying clip in list order. No most-visible arithmetic.
 * - **(d) Nothing qualifies, nothing plays** until something does.
 * - **(e) The hard top re-elects** (jakob 2026-09-30, worded by design for
 *   the Feed behavior sidecar; the same day extended to the comment thread,
 *   at the thread's own hard top): when the scroll settles at the surface's
 *   hard top — where it cannot scroll further up, an overscroll settling
 *   back included, a settle 1px below not — the stage goes to the first
 *   qualifying clip in list order, even over an incumbent that still
 *   qualifies. It is the one boundary of (a): two clips that both fit on
 *   screen at the top would otherwise leave the lower one on stage forever,
 *   since it never leaves the gate, and the first could never play again.
 *   It fires on *landing* there, not while resting there, so an unveil at
 *   the top still steals nothing.
 *
 * A fling needs no clause of its own: incumbents succeed each other faster
 * than playback can start, and a clip that leaves before painting never
 * leaves its still face.
 *
 * **A veiled clip is out of the rotation** (jakob 2026-09-24, backlog item
 * 103: "the sensitive veil covers its clip the same way" a sheet covers a
 * surface). It never qualifies, however much of it shows, so it is never
 * elected and an incumbent the veil falls over surrenders by clause (b).
 * **The unveil is an eligibility change, not a suspension lift** (jakob
 * 2026-09-24, correcting a first build that read it as the sheet's
 * from-empty re-election): a sheet suspends the whole surface's stage, so
 * its dismissal decides from empty — but the veil never stopped the
 * surface's incumbent, so the unveiled clip joins the rotation exactly as a
 * clip scrolling into view does (clause (a)): it changes nothing while an
 * incumbent still qualifies, and takes the stage only by the ordinary law,
 * when the stage is empty or next re-evaluates.
 *
 * **Where the device suppresses autoplay no clip starts on its own**
 * (FeedCover.md:23, :25; Feed.md:43-57 (design round 89 clip return,
 * e976035f5)): the election hands the stage to nobody, a landing at the hard
 * top does nothing, and only the reader's tap on a play disc puts a clip on it
 * ([HandStart]). A clip started that way keeps the stage as any incumbent does,
 * at the hard top included (Feed.md:53), and one started below the gate keeps it
 * while any of it shows, until it has qualified since the tap (:55, :57).
 *
 * **What this decides, and what it does not.** The election says which clip
 * is *entitled* to play. Playing it is still [VideoStage]'s business: the
 * elected frame composes a [VideoPlayer], whose surface claims the one
 * player, and the frame it replaced surrenders. The two are layered on
 * purpose — the stage has one player for the whole app and cannot tell a
 * feed card from a comment, while this has one decision per scroll surface
 * and knows nothing about players.
 */
internal object StageElection {

    /**
     * How much of a clip has to be on screen before it may play — the 70%
     * gate (`design/readme.md` §13, the video conform round).
     *
     * High rather than a bare majority: two clips can be on screen at once
     * on a tall display, and the bar for "the reader is looking at this one"
     * has to be more than half a card.
     */
    const val GATE = 0.7f

    /**
     * Who holds the stage, given who held it and where every clip stands.
     *
     * A pure function of its arguments, so each clause of the law is
     * testable without composing anything.
     *
     * @param incumbent the clip on stage before this decision, or null.
     * @param places every clip on the surface, by its key. A clip that left
     *   the list is simply absent.
     * @param landedAtHardTop whether the scroll has just settled at the
     *   surface's hard top — clause (e) — so the stage is decided afresh.
     * @param autoplayAllowed whether a clip may start on its own.
     * @param handStart the clip the reader started by its play disc, or null.
     */
    fun <K : Any> elect(
        incumbent: K?,
        places: Map<K, StagePlace>,
        landedAtHardTop: Boolean = false,
        autoplayAllowed: Boolean = true,
        handStart: HandStart<K>? = null,
    ): K? {
        // (a) The incumbent keeps the stage while it qualifies. A clip
        // joining the rotation — scrolled into view, or its veil lifting —
        // changes nothing here. (e) Landing at the hard top is the one
        // boundary: there the incumbent's claim lapses, unless the reader
        // started it or nothing could follow it.
        val byHand = handStart?.takeIf { it.key == incumbent }
        val lapses = landedAtHardTop && autoplayAllowed && byHand == null
        if (!lapses && incumbent != null && places[incumbent]?.holds(byHand) == true) return incumbent
        if (!autoplayAllowed) return null
        // (b), (c), (d), (e): otherwise the stage goes to the topmost
        // qualifying clip — decided now, whatever the scroll is doing — or to
        // nobody.
        return places.entries
            .filter { it.value.qualifies }
            .minWithOrNull(compareBy<Map.Entry<K, StagePlace>>({ it.value.top }, { it.value.page }))
            ?.key
    }

    private fun StagePlace.holds(byHand: HandStart<*>?): Boolean =
        qualifies || (byHand?.qualifiedSinceTap == false && !veiled && visible > 0f)
}

/**
 * The clip the reader started by its play disc.
 *
 * @property qualifiedSinceTap whether it has stood past the gate since the tap:
 *   until then it holds the stage with any of it on screen (Feed.md:55).
 */
@Immutable
internal data class HandStart<out K>(val key: K, val qualifiedSinceTap: Boolean)

/**
 * Where one clip stands on its surface, as the last layout pass measured it.
 *
 * @property top the frame's top edge in the window. In a vertical list the
 *   order of the tops IS the list order, nested comment threads included.
 * @property page the frame's page within its gallery: two clips side by side
 *   in one pager share a top, and the gallery's own order ranks them.
 * @property visible how much of the frame is on screen, as a fraction of its
 *   own height.
 * @property row the key of the lazy-list item the frame stands in
 *   ([ScrollStageRow]), or null outside any — the part of the place the list,
 *   not the frame, is the authority on.
 * @property veiled whether a sensitive veil ([LocalStageVeil]) covers the
 *   frame now: a veiled clip never qualifies, however much of it shows.
 */
@Immutable
internal data class StagePlace(
    val top: Float,
    val page: Int,
    val visible: Float,
    val row: Any? = null,
    val veiled: Boolean = false,
) {
    val qualifies: Boolean get() = !veiled && visible >= StageElection.GATE
}

/** A frame's key on its stage: itself alone, and the clip it shows, by which a stage left and made anew knows it. */
internal class StageClip(val url: String?)

/**
 * The clip on stage as its screen was left or a layer covered it, for the
 * return: whether the [headphones] came out meanwhile, so that it is the
 * device's stop ([DeviceStops]) and not the clip's turn to play on.
 *
 * Saved, because a page or a tab over the surface takes its stage with it.
 */
internal class StageLeaving(
    private val headphones: Headphones? = null,
    private val clip: MutableState<String?> = mutableStateOf(null),
) {
    /** [key]'s clip was on stage; an empty stage keeps the clip still to be answered for. */
    fun left(key: Any?) {
        headphones?.leaving()
        clip.value = (key as? StageClip)?.url ?: return
    }

    /** [key]'s clip is on stage now. The first one there after the return settles it. */
    fun back(key: Any?) {
        val cameOut = headphones?.cameOut() == true
        val left = clip.value
        clip.value = null
        if (cameOut && left != null && (key as? StageClip)?.url == left) DeviceStops.stopped(left)
    }
}

/**
 * One scroll surface's stage: the clips on it, and which of them holds it.
 *
 * **Measured every frame, decided once per change.** A clip's place moves on
 * every layout pass while its list scrolls, so it is written into a snapshot
 * map that nothing composes from; the election reads that map through
 * `snapshotFlow`, which runs once the frame's layout has been committed —
 * every clip's place from the same pass, never one fresh beside one stale.
 * Only [holder] is composed from, and it changes only when the stage does,
 * so a scroll recomposes the two frames that swapped and nothing else
 * (developer.android.com/develop/ui/compose/side-effects, `snapshotFlow`).
 *
 * **The list says which rows are there; the frames say where they stand.** A
 * lazy list keeps rows it has just scrolled away composed but UNPLACED, ready
 * to come back, and an unplaced node gets no callback at all — no detach, no
 * reset, no position — so a row flung out in one frame would keep its last
 * place, fully visible, and hold the stage forever. The node-level hook for
 * unplacement (`OnUnplacedModifierNode`) is internal to Compose UI 1.9, and
 * Compose's own `onVisibilityChanged` does not see unplacement either: its
 * rect bookkeeping drops a node only on detach or deactivation. What the
 * platform does document for "which items are showing" is the list's own
 * `LazyListState.layoutInfo` (developer.android.com/develop/ui/compose/lists,
 * "React to scroll position"), rewritten on every measure pass. So when
 * [placedRows] is given, a place counts only while its row is among the rows
 * the list laid out in that same pass; a frame's geometry is always fresh
 * while its row is placed, because a placed row that moves reports again.
 *
 * **A sheet over the surface suspends its stage** (jakob 2026-09-24,
 * `design/readme.md`, "The feed-video rulings": "a clip behind a sheet is not
 * on screen in the law's sense"). Visibility is measured in the frame's own
 * window, so a clip under a raised sheet still stands past the gate — the
 * geometry cannot see the sheet, and the surface that raised it has to say so.
 * While [suspended] answers true nobody holds the stage, and that is not a
 * clause of the election but the absence of one: the elected frame drops its
 * player and surrenders it, exactly as when it leaves the gate. When the
 * suspension lifts, the stage is decided afresh from an empty stage — the
 * law's topmost qualifying clip, claiming the player anew.
 *
 * **The opinion pad pauses it and changes nothing else.** While [padOver]
 * answers true the holder keeps the stage and its clip stands still ([paused]):
 * "the playing clip pauses on the frame it reached AND NEVER the stage changes
 * hands", and the closing resumes "that same clip … AND NEVER the stage
 * re-elects", under suppressed autoplay included (Feed.md:69, :71 (design round
 * 89 clip return, e976035f5)). So no election runs under it.
 *
 * **Whether autoplay is suppressed is asked when it matters** — as the stage is
 * made, when a clip would start, and at the return to the screen — and not on
 * every frame of a scroll: the answer is a call into the system. A flip while a
 * clip plays stops nothing ([AutoplaySuppression]).
 *
 * **Landing at the hard top re-decides it** (clause (e) of [StageElection]).
 * "Settles" is the list's own word for it: no scroll in progress — no drag,
 * no fling, no programmatic scroll — and nothing left to scroll backward
 * (`ScrollableState.isScrollInProgress`, `canScrollBackward`). An overscroll
 * pull at the top is a drag the list could not consume, so letting it go is
 * a landing too; the list's own offset never left zero, which is what makes
 * it count. The election fires on the edge into that state, never while
 * resting in it.
 *
 * @param placedRows the keys of the rows the list placed in its latest pass,
 *   read inside the election's snapshot; null for a stage with no list.
 * @param suspended whether a sheet covers the surface, read inside the same
 *   snapshot.
 * @param padOver whether the opinion pad stands over the surface.
 * @param suppression whether the device suppresses autoplay, asked now.
 * @param restingAtHardTop whether the list is at rest at its hard top, read
 *   inside the same snapshot; null for a surface whose hard top re-elects
 *   nothing.
 * @param leaving what the surface's last leaving says of its clip.
 */
@Stable
internal class ScrollStage(
    private val placedRows: (() -> Set<Any>)? = null,
    private val suspended: () -> Boolean = { false },
    private val padOver: () -> Boolean = { false },
    private val suppression: () -> Boolean = { false },
    private val restingAtHardTop: (() -> Boolean)? = null,
    private val leaving: StageLeaving = StageLeaving(),
) {

    private val places = mutableStateMapOf<Any, StagePlace>()

    /** The key of the clip holding the stage, or null when nothing plays. */
    var holder: Any? by mutableStateOf(null)
        private set

    /** Whether the holder's clip stands still where it is: the opinion pad is over the surface. */
    val paused: Boolean get() = padOver() || padHeld

    /** Whether autoplay is suppressed, as last asked: a clip that is not playing then wears its play disc. */
    var suppressed: Boolean by mutableStateOf(suppression())
        private set

    /** The clip that held the stage last, now that nobody does: it stands on the frame it reached. */
    var rested: Any? by mutableStateOf(null)
        private set

    /**
     * The pad has been over the surface since the holder was noted for its
     * lifting ([StageLeaving]); let go only once that is answered, so a clip the
     * device stopped meanwhile never plays for a frame.
     */
    private var padHeld: Boolean by mutableStateOf(false)

    private var handStart: HandStart<Any>? = null

    /** The clip suppression kept off the stage, so a scroll past it asks once. */
    private var refused: Any? = null

    /** A clip reports where it stands. Called from layout, every frame. */
    fun report(key: Any, place: StagePlace) {
        if (places[key] != place) places[key] = place
    }

    /** A clip left the surface — scrolled out of the list, or gone from it. */
    fun leave(key: Any) {
        places.remove(key)
    }

    /** How much of [key]'s frame was last on screen, for the trace. */
    fun visibleOf(key: Any): Float = places[key]?.visible ?: 0f

    /**
     * A clip's page, row or veil changed without its frame moving — so
     * without a new report — and the place it stands in keeps its geometry.
     */
    fun amend(key: Any, page: Int, row: Any?, veiled: Boolean) {
        val place = places[key] ?: return
        if (place.page != page || place.row != row || place.veiled != veiled) {
            places[key] = place.copy(page = page, row = row, veiled = veiled)
        }
    }

    /**
     * The reader pressed [key]'s play disc: it plays where it stands and is the
     * stage's incumbent (FeedCover.md:27).
     */
    fun handStart(key: Any) {
        handStart = HandStart(key, qualifiedSinceTap = places[key]?.qualifies == true)
        rested = null
        leaving.back(null)
        holder = key
    }

    /**
     * The screen shows again after it was left. Suppressed, "NEVER a clip plays
     * AND the clip that was playing stands frozen on the frame it reached,
     * wearing its play disc" (Feed.md:87); otherwise the stage is as it was
     * (:85), its clip stopped if the headphones came out meanwhile.
     */
    fun returned() {
        suppressed = suppression()
        refused = null
        if (holder != null) leaving.back(holder)
        // The pad still stands over the clip: its lifting is a return too.
        if (padHeld) leaving.left(holder)
        if (suppressed) rest()
    }

    /**
     * Re-decides the stage every time a clip's place, its veil, the list's
     * rows, the suspension, or the rest at the hard top change — and holds
     * nobody while the surface is suspended, and whoever held it while the pad
     * is over it.
     */
    suspend fun run() {
        var wasResting = false
        snapshotFlow {
            Reading(
                places = if (suspended()) null else standing(),
                resting = restingAtHardTop?.invoke() == true,
                paused = padOver(),
                suppressed = suppressed,
            )
        }
            .collect { now ->
                val landed = now.resting && !wasResting
                wasResting = now.resting
                when {
                    now.places == null -> {
                        refused = null
                        leaving.left(holder)
                        padHeld = false
                        rest()
                    }

                    now.paused -> if (!padHeld) {
                        leaving.left(holder)
                        padHeld = true
                    }

                    else -> {
                        if (padHeld) leaving.back(holder)
                        padHeld = false
                        decide(now.places, landed)
                    }
                }
            }
    }

    private fun decide(places: Map<Any, StagePlace>, landed: Boolean) {
        handStart = handStart?.let { if (places[it.key]?.qualifies == true) it.copy(qualifiedSinceTap = true) else it }
        var next = StageElection.elect(holder, places, landed, handStart = handStart)
        // Only a clip that would start is a question to the device.
        if (next != null && next != holder && !mayStart(next)) {
            next = StageElection.elect(holder, places, landed, autoplayAllowed = false, handStart = handStart)
        }
        when (next) {
            holder -> Unit

            null -> rest()

            else -> {
                handStart = null
                rested = null
                leaving.back(next)
                holder = next
            }
        }
    }

    private fun mayStart(key: Any): Boolean {
        if (!suppressed || key != refused) {
            suppressed = suppression()
            refused = key.takeIf { suppressed }
        }
        return !suppressed
    }

    /** Nobody holds the stage; the clip that did stands where it is, and the next decision asks afresh. */
    private fun rest() {
        holder?.let {
            rested = it
            refused = null
        }
        holder = null
        handStart = null
    }

    /** One consistent read of the surface: who stands where, whether the list rests at its hard top, and the rest. */
    private data class Reading(
        val places: Map<Any, StagePlace>?,
        val resting: Boolean,
        val paused: Boolean,
        val suppressed: Boolean,
    )

    /** The places that count now: all of them, less those whose row the list did not place. */
    private fun standing(): Map<Any, StagePlace> {
        val rows = placedRows?.invoke() ?: return places.toMap()
        return places.filterValues { it.row == null || it.row in rows }
    }
}

/**
 * The stage of the scroll surface this composition is inside, provided by
 * [ScrollStageHost]. Null outside any: a gallery there is its own surface.
 */
internal val LocalScrollStage = staticCompositionLocalOf<ScrollStage?> { null }

/**
 * The key of the lazy-list row this composition stands in, provided by
 * [ScrollStageRow]. Null outside any.
 */
internal val LocalScrollStageRow = staticCompositionLocalOf<Any?> { null }

/**
 * Whether this composition stands under a sensitive veil, provided by
 * [SensitiveVeil] and [SensitiveVeilCompact]: a clip under one stands on its
 * stage out of the rotation.
 *
 * Dynamic rather than static because it changes on the reveal, and only the
 * frames that read it should recompose when it does.
 */
internal val LocalStageVeil = compositionLocalOf { false }

/**
 * A stage, and the election that keeps it decided for as long as it is
 * composed. With [list], only clips in the rows it placed may hold it; while
 * [suspended], none may; with [hardTopReelects], landing at the list's hard
 * top decides it afresh. The opinion pad announces itself into the page's own
 * registry ([CoversSurface]), so the stage hears it there, whichever host this is.
 */
@Composable
internal fun rememberScrollStage(
    list: LazyListState? = null,
    suspended: Boolean = false,
    hardTopReelects: Boolean = false,
): ScrollStage {
    // The latest answer, read by the long-lived election rather than restarting
    // it (developer.android.com/develop/ui/compose/side-effects,
    // `rememberUpdatedState`): the stage keeps its places across a suspension.
    val covered = rememberUpdatedState(suspended)
    val layers = LocalCoveringLayers.current
    val suppression = LocalAutoplaySuppression.current
    val context = LocalContext.current
    val headphones = rememberHeadphones()
    val clip = rememberSaveable { mutableStateOf<String?>(null) }
    val leaving = remember(headphones, clip) { StageLeaving(headphones, clip) }
    val stage = remember(list, hardTopReelects, layers, suppression, context, leaving) {
        ScrollStage(
            placedRows = list?.let { { it.layoutInfo.visibleItemsInfo.mapTo(HashSet()) { item -> item.key } } },
            suspended = { covered.value },
            padOver = { layers?.padUp == true },
            suppression = { suppression.suppressed(context) },
            restingAtHardTop = list?.takeIf { hardTopReelects }
                ?.let { { !it.isScrollInProgress && !it.canScrollBackward } },
            leaving = leaving,
        )
    }
    LaunchedEffect(stage) { stage.run() }
    // Registered before any clip on the stage registers its own, so a clip that
    // must not play on the return never starts.
    val left = remember(stage) { mutableStateOf(false) }
    LifecycleStartEffect(stage) {
        if (left.value) stage.returned()
        onStopOrDispose {
            left.value = true
            leaving.left(stage.holder)
        }
    }
    return stage
}

/**
 * Gives a scroll surface its one stage: every clip composed inside [content]
 * competes for it, and none outside does.
 *
 * Wrap the scrolling list itself, handing over its [list] state, and wrap each
 * row that can hold a clip in a [ScrollStageRow] under the row's own key — the
 * list's layout is what says which of those rows are still on screen. A sheet
 * raised over a list is a surface of its own and hosts its own — a comment
 * thread over the feed does not share the feed's stage — while a post's clips
 * and a comment's clips inside one list do share it, which is the law's "the
 * same one".
 *
 * **Raising the sheet suspends the stage beneath it** (jakob 2026-09-24,
 * `design/readme.md`, "The feed-video rulings": "a sheet over a surface
 * suspends that surface's stage"). The surface that owns the sheet's open
 * state passes it as [suspended]: its playing clip stops, and the sheet's own
 * stage then decides by the law what plays — not whichever player happened to
 * claim last. Dismissing the sheet lifts it, and the stage is decided again
 * as if the list had scrolled.
 *
 * **The feed and the comment thread pass [hardTopReelects]** (clause (e) of
 * [StageElection], jakob 2026-09-30): settling at the top of the list hands
 * the stage to the first qualifying clip, even over an incumbent that still
 * qualifies — each surface at its own hard top.
 */
@Composable
fun ScrollStageHost(
    list: LazyListState,
    suspended: Boolean = false,
    hardTopReelects: Boolean = false,
    content: @Composable () -> Unit,
) {
    CompositionLocalProvider(
        LocalScrollStage provides rememberScrollStage(list, suspended, hardTopReelects),
        content = content,
    )
}

/**
 * One row of a [ScrollStageHost]'s list, under the same [key] the row was
 * given in the list (`items(..., key = ...)`): a clip inside it counts for the
 * stage only while the list has this row placed.
 */
@Composable
fun ScrollStageRow(key: Any, content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalScrollStageRow provides key, content = content)
}

/**
 * Puts this frame on [stage] under [key]: its place after every layout pass
 * that moves it, and its departure when it leaves the composition.
 *
 * Measured through layout rather than a scroll listener: `boundsInWindow` is
 * already clipped to what is on screen, so its height against the frame's own
 * is the fraction showing, and `positionInWindow` is where the frame starts
 * whether or not it is clipped.
 *
 * A row the list stops placing without disposing it is not this node's to
 * notice — it gets no callback — and is answered by the list's own layout
 * through [row] ([ScrollStage]).
 *
 * A veiled frame still stands on the stage — out of the rotation, not off
 * the surface — so that the stage sees its veil lift and evaluates it like
 * any other place, joining the rotation without displacing a qualifying
 * incumbent ([StageElection]).
 */
internal fun Modifier.standOn(stage: ScrollStage, key: Any, page: Int, row: Any?, veiled: Boolean): Modifier =
    this then StandOnElement(stage, key, page, row, veiled)

private data class StandOnElement(
    val stage: ScrollStage,
    val key: Any,
    val page: Int,
    val row: Any?,
    val veiled: Boolean,
) : ModifierNodeElement<StandOnNode>() {
    override fun create() = StandOnNode(stage, key, page, row, veiled)

    override fun update(node: StandOnNode) {
        if (node.stage !== stage || node.key !== key) node.leave()
        node.stage = stage
        node.key = key
        node.page = page
        node.row = row
        node.veiled = veiled
        stage.amend(key, page, row, veiled)
    }

    override fun InspectorInfo.inspectableProperties() {
        name = "standOn"
        properties["page"] = page
        properties["row"] = row
        properties["veiled"] = veiled
    }
}

private class StandOnNode(
    var stage: ScrollStage,
    var key: Any,
    var page: Int,
    var row: Any?,
    var veiled: Boolean,
) : Modifier.Node(),
    GlobalPositionAwareModifierNode {

    override fun onGloballyPositioned(coordinates: LayoutCoordinates) {
        val height = coordinates.size.height
        val visible = if (height == 0) {
            0f
        } else {
            (coordinates.boundsInWindow().height / height.toFloat()).coerceIn(0f, 1f)
        }
        stage.report(
            key,
            StagePlace(
                top = coordinates.positionInWindow().y,
                page = page,
                visible = visible,
                row = row,
                veiled = veiled,
            ),
        )
    }

    override fun onDetach() = leave()

    fun leave() = stage.leave(key)
}
