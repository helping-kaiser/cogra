package com.cogra.core.designsystem.v2.media

import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.media3.common.util.UnstableApi
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.shadows.ShadowLog

/**
 * THE STAGE LAW in a real scrolling list (`design/readme.md`, "The
 * feed-video rulings — 2026-09-23"): galleries in a `LazyColumn` under one
 * [ScrollStageHost], scrolled the way a reader scrolls them.
 *
 * `StageElectionTest` pins the rule itself; these pin the wiring — that the
 * frames report where they stand, that the election follows the scroll with
 * the finger still down, and that the clip it names is the one holding
 * [VideoStage]'s player.
 *
 * **The geometry is exact on purpose.** The list is 300 units tall at a
 * density of 1, and every clip is a 200-unit square, so each scroll offset
 * below puts every clip at a visible fraction that can be read off the
 * numbers in the test — nowhere near the gate unless the case is about the
 * gate.
 *
 * **Who plays is read two ways.** [VideoStage.holding] says which clip holds
 * the one player and whether a surface owns it; the app's own trace says
 * which frames the election told to play, so a second frame composing a
 * player it then loses cannot hide behind the first.
 */
// Media3's `UnstableApi` is a lint marker rather than a Kotlin opt-in,
// so it propagates by being applied here — `@OptIn` has no effect on it.
@UnstableApi
@RunWith(RobolectricTestRunner::class)
class ScrollStageTest {

    @get:Rule
    val compose = createComposeRule()

    private lateinit var list: LazyListState

    private lateinit var scope: CoroutineScope

    private var pad by mutableStateOf(false)

    private var sheet by mutableStateOf(false)

    /** The surface is a sheet's own, on a page that announces the sheet. */
    private var thread by mutableStateOf(false)

    private var suppressed = false

    private var opened = 0

    @Before
    fun captureLogs() {
        ShadowLog.clear()
        ShadowLog.stream = null
    }

    @After
    fun tearDown() {
        VideoStage.release()
        VideoPreload.reset()
        VideoSound.reset()
    }

    /** (c) Two clips fully in view on an empty stage: the topmost, not the last to arrive. */
    @Test
    fun anEmptyStageGoesToTheTopmostQualifyingClip() {
        show(A, B, height = 400.dp)

        assertOnStage(A)
    }

    /** (a) A second clip qualifying beside the incumbent changes nothing. */
    @Test
    fun aSecondClipArrivingDoesNotTakeTheStage() {
        show(A, B, C)
        assertOnStage(A)

        // A stands at 150/200, B at 150/200: both past the gate.
        scrollTo(50f)

        assertOnStage(A)
    }

    /**
     * (b) The incumbent falls below the gate mid-gesture, and the next clip
     * takes the stage while the finger is still on the glass — nothing waits
     * for the scroll to settle.
     */
    @Test
    fun theStageChangesHandsMidScrollWithTheFingerDown() {
        show(A, B, C)
        assertOnStage(A)

        compose.onNodeWithTag(LIST).performTouchInput {
            down(center)
            // Well past the touch slop, in steps, the way a finger moves.
            repeat(DRAG_STEPS) { moveBy(Offset(0f, -DRAG_STEP)) }
        }
        compose.waitForIdle()

        // A is below half its height now; B is whole.
        assertThat(list.firstVisibleItemScrollOffset).isGreaterThan(SCROLLED_PAST_A)
        assertOnStage(B)

        compose.onNodeWithTag(LIST).performTouchInput { up() }
    }

    /** (a) Scrolling back up past the playing clip never ricochets to the one above. */
    @Test
    fun scrollingBackUpPastThePlayingClipKeepsItPlaying() {
        show(A, B, C)
        // A at 50/200, B whole: B takes the stage.
        scrollTo(150f)
        assertOnStage(B)

        // Back up: A at 150/200 again, B at 150/200 — both qualify, B keeps it.
        scrollTo(50f)

        assertOnStage(B)
    }

    /** (d) Nothing qualifies, nothing plays — and the parked player stays. */
    @Test
    fun nothingQualifyingMeansNothingPlaysUntilSomethingDoes() {
        show(A, GAP, B)
        assertOnStage(A)

        // A at 80/200, the gap, B at 70/200: nobody past the gate.
        scrollTo(120f)

        assertThat(playingFrames()).isEmpty()
        val parked = VideoStage.holding
        // The player is surrendered, never released: the next clip swaps
        // into the same instance.
        assertThat(parked).isNotNull()
        assertThat(parked?.owner).isNull()

        // B whole again: it takes the empty stage.
        scrollTo(250f)

        assertOnStage(B)
        assertThat(VideoStage.holding?.player).isSameInstanceAs(parked?.player)
    }

    /** (b) An incumbent that leaves the list in one jump hands the stage on at once. */
    @Test
    fun anIncumbentFlungOutOfTheListHandsTheStageToTheTopmostQualifyingClip() {
        show(A, B, C, D)
        assertOnStage(A)

        // A and B gone; C whole, D at 100/200.
        scrollTo(400f)

        assertOnStage(C)
    }

    /**
     * (b) An incumbent pushed out of view with no scroll at all — the row above
     * it grew — leaves the stage too: the list stops placing its row, which
     * is the same silence a fling leaves.
     */
    @Test
    fun anIncumbentPushedOutOfViewWithoutAScrollLeavesTheStage() {
        // Not zero: an empty row cannot anchor the scroll, and the list would
        // keep A's place by anchoring on A instead.
        var above by mutableStateOf(10.dp)
        compose.setContent {
            OneSurface(height = 300.dp) {
                LazyColumn(state = list, modifier = Modifier.size(WIDTH, 300.dp).testTag(LIST)) {
                    item(key = GAP) { Spacer(Modifier.height(above)) }
                    items(listOf(A, B), key = { it }) { row -> ScrollStageRow(row) { Clip(row) } }
                }
            }
        }
        compose.waitForIdle()
        assertOnStage(A)

        // A and B both below the viewport now.
        above = 300.dp
        compose.waitForIdle()

        assertThat(list.firstVisibleItemIndex).isEqualTo(0)
        assertThat(VideoStage.holding?.owner).isNull()
        assertThat(playingFrames()).isEmpty()
    }

    /**
     * One stage per surface, whatever the clips belong to: two galleries in
     * one row — a post's and the comment under it — compete for the same one.
     */
    @Test
    fun clipsInsideOneRowCompeteForTheSurfacesOneStage() {
        compose.setContent {
            OneSurface(height = 400.dp) {
                LazyColumn(state = list, modifier = Modifier.size(WIDTH, 400.dp).testTag(LIST)) {
                    item(key = A) {
                        ScrollStageRow(A) {
                            Column {
                                Clip(A)
                                Clip(B)
                            }
                        }
                    }
                }
            }
        }
        compose.waitForIdle()

        assertOnStage(A)
    }

    /**
     * (e) THE FOUND BUG (jakob 2026-09-30): the feed's first two clips both
     * fit on screen at the top. Scrolled down, the second takes the stage;
     * scrolled back, it never leaves the gate, so without the hard-top clause
     * the first could never play again. Settling at the hard top hands it back.
     */
    @Test
    fun settlingAtTheFeedsHardTopHandsTheStageToTheFirstQualifyingClip() {
        show(A, B, C, D, height = 400.dp, hardTopReelects = true)
        assertOnStage(A)
        // A at 50/200: B takes the stage.
        settleAt(150f)
        assertOnStage(B)
        // A at 150/200 again, B whole — no ricochet on the way up.
        settleAt(50f)
        assertOnStage(B)

        settleAt(0f)

        assertThat(list.canScrollBackward).isFalse()
        assertOnStage(A)
    }

    /**
     * (e) An overscroll at the hard top — dragged past it, then let go — counts
     * as settling there: the list's offset never left zero. While the finger
     * is still down the scroll has not settled, so the incumbent plays on.
     */
    @Test
    fun anOverscrollAtTheHardTopSettlingBackCountsAsTheHardTop() {
        show(A, B, C, D, height = 400.dp, hardTopReelects = true)
        settleAt(150f)
        settleAt(50f)
        assertOnStage(B)

        compose.onNodeWithTag(LIST).performTouchInput {
            down(center)
            // 50 units to the top, the rest pulls past it.
            repeat(DRAG_STEPS) { moveBy(Offset(0f, OVERSCROLL_STEP)) }
        }
        compose.waitForIdle()

        assertThat(list.firstVisibleItemIndex).isEqualTo(0)
        assertThat(list.firstVisibleItemScrollOffset).isEqualTo(0)
        assertOnStage(B)

        compose.onNodeWithTag(LIST).performTouchInput { up() }
        compose.waitForIdle()

        assertOnStage(A)
    }

    /** (a) at its boundary: a settle one unit below the hard top never re-elects upward. */
    @Test
    fun settlingOnePixelBelowTheHardTopNeverReelectsUpward() {
        show(A, B, C, D, height = 400.dp, hardTopReelects = true)
        settleAt(150f)
        assertOnStage(B)

        // A at 199/200, B whole: both qualify, and the incumbent keeps it.
        settleAt(1f)

        assertThat(list.canScrollBackward).isTrue()
        assertOnStage(B)
    }

    /** Feed.md:69, :71 (design round 89 clip return, e976035f5) — paused on stage, then played on. */
    @Test
    fun thePadPausesTheClipOnStageAndItsClosingPlaysItOn() {
        show(A, B, C)
        val player = checkNotNull(VideoStage.holding?.player)
        compose.runOnIdle { player.seekTo(REACHED_MS) }

        padOpen(true)
        assertOnStage(A)
        assertThat(player.playWhenReady).isFalse()

        padOpen(false)
        assertOnStage(A)
        assertThat(player.playWhenReady).isTrue()
        assertThat(player.currentPosition).isEqualTo(REACHED_MS)
    }

    /** Feed.md:69 — never the stage changes hands under the pad, even where the hard top would re-elect. */
    @Test
    fun underThePadTheStageNeverChangesHands() {
        show(A, B, C, D, height = 400.dp, hardTopReelects = true)
        settleAt(150f)
        assertOnStage(B)

        padOpen(true)
        settleAt(0f)
        assertOnStage(B)

        padOpen(false)
        assertOnStage(B)
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
    }

    /** FeedCover.md:21, :25 — suppressed, no clip starts, and each wears its play disc in the sound disc's place. */
    @Test
    fun suppressedNoClipStartsAndEachWearsItsPlayDisc() {
        suppressed = true
        show(A, B, height = 400.dp)

        assertThat(VideoStage.holding).isNull()
        assertThat(playingFrames()).isEmpty()
        disc(A).assertExists()
        disc(B).assertExists()
        compose.onNodeWithTag(SOUND_DISC, useUnmergedTree = true).assertDoesNotExist()
    }

    /** FeedCover.md:17 — allowed, there is no play disc: the clip plays under its sound disc. */
    @Test
    fun allowedNoClipWearsAPlayDisc() {
        show(A, B, height = 400.dp)

        assertOnStage(A)
        disc(A).assertDoesNotExist()
        disc(B).assertDoesNotExist()
        compose.onNodeWithTag(SOUND_DISC, useUnmergedTree = true).assertExists()
    }

    /** FeedCover.md:27, Feed.md:53 — the disc plays its clip, never opens the post, and the hard top leaves it. */
    @Test
    fun thePlayDiscPlaysItsClipAndTheHardTopLeavesItOnStage() {
        suppressed = true
        show(A, B, C, D, height = 400.dp, hardTopReelects = true)

        disc(B).performClick()
        compose.waitForIdle()

        assertOnStage(B)
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
        assertThat(opened).isEqualTo(0)
        disc(B).assertDoesNotExist()
        disc(A).assertExists()

        settleAt(50f)
        settleAt(0f)
        assertOnStage(B)
    }

    /** Feed.md:55, :57 — started below the gate, it plays while any of it shows; then nobody follows it. */
    @Test
    fun aClipStartedBelowTheGatePlaysWhileAnyOfItShows() {
        suppressed = true
        show(A, B, C, D)
        scrollTo(100f)

        disc(A).performClick()
        compose.waitForIdle()
        assertOnStage(A)
        scrollTo(180f)
        assertOnStage(A)

        scrollTo(250f)
        assertThat(playingFrames()).isEmpty()
        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
    }

    /** Feed.md:47 — suppressed, the outgoing clip freezes on the frame it reached and nobody plays. */
    @Test
    fun suppressedAnOutgoingClipFreezesOnTheFrameItReached() {
        suppressed = true
        show(A, B, C, D)
        disc(A).performClick()
        compose.waitForIdle()
        compose.runOnIdle { VideoStage.holding?.player?.seekTo(REACHED_MS) }

        scrollTo(100f)

        assertFrozen(A)
    }

    /** Feed.md:67 — a sheet over a hand-started clip: afterwards it stands on its frame, its play disc back. */
    @Test
    fun suppressedAHandStartedClipStandsFrozenAfterTheSheet() {
        suppressed = true
        show(A, B, C)
        disc(A).performClick()
        compose.waitForIdle()
        compose.runOnIdle { VideoStage.holding?.player?.seekTo(REACHED_MS) }

        sheet = true
        compose.waitForIdle()
        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
        sheet = false
        compose.waitForIdle()

        assertFrozen(A)
    }

    /** Feed.md:65 — autoplay allowed again by the time the sheet closes: the topmost clip plays. */
    @Test
    fun suppressionIsAskedAgainWhenTheSheetCloses() {
        suppressed = true
        show(A, B, C)
        sheet = true
        compose.waitForIdle()
        suppressed = false

        sheet = false
        compose.waitForIdle()

        assertOnStage(A)
        disc(A).assertDoesNotExist()
    }

    /** Feed.md:71 — "under suppressed autoplay included"; and a pad that paused nothing starts nothing. */
    @Test
    fun suppressedThePadsClosingPlaysOnOnlyWhatItPaused() {
        suppressed = true
        show(A, B, C)
        padOpen(true)
        padOpen(false)
        assertThat(VideoStage.holding).isNull()

        disc(A).performClick()
        compose.waitForIdle()
        padOpen(true)
        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
        padOpen(false)

        assertOnStage(A)
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
    }

    /** FeedCover.md:23 — it keeps the stage, so no other clip starts in its place. */
    @Test
    fun aClipTheDeviceStoppedKeepsTheStageStill() {
        show(A, B, height = 400.dp)

        deviceStops(A)

        assertFrozen(A)
        disc(A).assertExists()
        disc(B).assertDoesNotExist()
        assertThat(playingFrames()).isEmpty()
    }

    /** "the clip has not played since": neither a scroll away and back nor the hard top starts it. */
    @Test
    fun aClipTheDeviceStoppedStaysStoppedWhenItIsScrolledBack() {
        show(A, B, C, D, hardTopReelects = true)
        deviceStops(A)
        scrollTo(200f)
        assertOnStage(C)

        settleAt(0f)

        disc(A).assertExists()
        assertThat(VideoStage.holding?.player?.playWhenReady ?: false).isFalse()
        disc(A).performClick()
        compose.waitForIdle()
        assertOnStage(A)
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
    }

    /** ReplyMedia.md:19, :21 — the pad over the thread, on a page that counts as covered by the thread's sheet. */
    @Test
    fun thePadPausesASheetsOwnClipWhereThePageCountsTheSheet() {
        thread = true
        show(A, B, C)
        assertOnStage(A)

        padOpen(true)
        assertThat(VideoStage.holding?.url).isEqualTo(url(A))
        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
        padOpen(false)

        assertOnStage(A)
        assertThat(VideoStage.holding?.player?.playWhenReady).isTrue()
    }

    /** What the player's report of the device's stop leaves behind ([DeviceStops]; `AudioFocusTest` has the report). */
    private fun deviceStops(name: String) {
        compose.runOnIdle {
            VideoStage.holding?.player?.seekTo(REACHED_MS)
            VideoStage.holding?.player?.pause()
            DeviceStops.stopped(url(name))
        }
        compose.waitForIdle()
    }

    private fun disc(name: String) = compose.onNodeWithTag("stage.$name.media.frame.playDisc", useUnmergedTree = true)

    private fun assertFrozen(name: String) {
        assertThat(playingFrames()).isEmpty()
        disc(name).assertExists()
        assertThat(VideoStage.holding?.url).isEqualTo(url(name))
        assertThat(VideoStage.holding?.owner).isNotNull()
        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
        assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(REACHED_MS)
        compose.onNodeWithTag(SOUND_DISC, useUnmergedTree = true).assertDoesNotExist()
    }

    private fun padOpen(open: Boolean) {
        pad = open
        compose.waitForIdle()
    }

    private fun show(vararg rows: String, height: Dp = 300.dp, hardTopReelects: Boolean = false) {
        compose.setContent {
            OneSurface(height = height, hardTopReelects = hardTopReelects) {
                LazyColumn(state = list, modifier = Modifier.size(WIDTH, height).testTag(LIST)) {
                    items(rows.toList(), key = { it }) { row ->
                        if (row == GAP) {
                            Spacer(Modifier.height(GAP_HEIGHT))
                        } else {
                            ScrollStageRow(row) { Clip(row) }
                        }
                    }
                }
            }
        }
        compose.waitForIdle()
    }

    /**
     * One scroll surface at a density of 1, so a unit of scroll is a unit of
     * layout — its stage hosted on the list, the way the feed and the thread
     * host theirs.
     */
    @Composable
    private fun OneSurface(height: Dp, hardTopReelects: Boolean = false, content: @Composable () -> Unit) {
        list = rememberLazyListState()
        scope = rememberCoroutineScope()
        CompositionLocalProvider(
            LocalDensity provides Density(1f),
            LocalAutoplaySuppression provides remember { AutoplaySuppression { suppressed } },
        ) {
            Cogra2PreviewTheme {
                CoveringLayersHost {
                    CoversSurface(open = pad, kind = CoverKind.Pause)
                    CoversSurface(open = thread, kind = CoverKind.Suspend)
                    ScrollStageHost(list, suspended = sheet, hardTopReelects = hardTopReelects) {
                        Column(Modifier.size(WIDTH, height)) { content() }
                    }
                }
            }
        }
    }

    @Composable
    private fun Clip(name: String) {
        MediaGallery(
            items = listOf(MediaItem(url = null, aspectRatio = 1f, videoUrl = url(name), durationMs = 5_000)),
            onOpen = { opened++ },
            frameRatio = 1f,
            maxHeight = CLIP,
            node = DataNode("stage.$name.media"),
        )
    }

    private fun scrollTo(offset: Float) {
        compose.runOnIdle {
            val current = list.firstVisibleItemIndex * ROW + list.firstVisibleItemScrollOffset
            list.dispatchRawDelta(offset - current)
        }
        compose.waitForIdle()
    }

    /**
     * A scroll that runs and then settles at [offset], the way a fling or a
     * scroll-to-top does: in progress for its frames, at rest at the end.
     * [scrollTo] moves the list without ever being in progress, which is
     * the wrong instrument for a clause about settling.
     */
    private fun settleAt(offset: Float) {
        compose.runOnIdle {
            val current = list.firstVisibleItemIndex * ROW + list.firstVisibleItemScrollOffset
            scope.launch { list.animateScrollBy(offset - current) }
        }
        compose.waitForIdle()
        assertThat(list.isScrollInProgress).isFalse()
        assertThat(list.firstVisibleItemIndex * ROW + list.firstVisibleItemScrollOffset).isEqualTo(offset.toInt())
    }

    private fun assertOnStage(name: String) {
        assertThat(playingFrames()).containsExactly(VideoTrace.clip(url(name)))
        val holding = VideoStage.holding
        assertThat(holding?.url).isEqualTo(url(name))
        assertThat(holding?.owner).isNotNull()
    }

    /** The frames whose latest autoplay decision was to play, by trace name. */
    private fun playingFrames(): Set<String> = ShadowLog.getLogsForTag(VideoTrace.TAG)
        .map { it.msg }
        .filter { it.startsWith("autoplay") }
        .map { line -> line.split(Regex("\\s+")).let { it[1] to it.last() } }
        .fold(mutableMapOf<String, String>()) { latest, (clip, verdict) -> latest.apply { put(clip, verdict) } }
        .filterValues { it == "play=true" }
        .keys

    private fun url(name: String) = "https://example.invalid/$name.mp4"

    private companion object {
        const val LIST = "stage_list"
        const val SOUND_DISC = "video_mute"
        const val A = "clip-a"
        const val B = "clip-b"
        const val C = "clip-c"
        const val D = "clip-d"
        const val GAP = "gap"

        val WIDTH = 200.dp
        val CLIP = 200.dp
        val GAP_HEIGHT = 150.dp

        /** A clip row's height in scroll units — every row a clip in the scrolled cases. */
        const val ROW = 200

        const val REACHED_MS = 2_000L

        const val DRAG_STEPS = 10
        const val DRAG_STEP = 15f

        /** Ten of these carry the list well past its top from an offset of 50, touch slop and all. */
        const val OVERSCROLL_STEP = 20f

        /** Past this, A shows under half of itself. */
        const val SCROLLED_PAST_A = 100
    }
}
