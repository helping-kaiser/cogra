package com.cogra.core.designsystem.v2.media

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.drag
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.FastForward
import androidx.compose.material.icons.filled.FastRewind
import androidx.compose.material.icons.filled.Fullscreen
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.R
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.token.MediaOverlay
import com.cogra.core.designsystem.v2.token.Space

/**
 * The control ladder's second rung, laid over the clip it controls
 * (`design/components/media/VideoControls.jsx`).
 *
 * **The anatomy is the platform player's, not ours.** A big centred play/pause
 * flanked by the skips, and a bar along the bottom carrying elapsed, the
 * timeline, the total and the sound — "a transport is the one place in this
 * product where inventing a layout costs the reader something" (`:15-29`).
 *
 * **Nothing touches the bottom edge.** The system gesture zone lives in the
 * last strip of the screen, so a control there is not a control but a swipe
 * that closes the app; the bar is inset by [GESTURE_ZONE] (`:24-27`).
 *
 * **The timeline is a slider, not a progress bar** — "it reports where the clip
 * is and it is how the reader moves it" (`:89-91`) — so it is Material's
 * `Slider`, restyled to the drawn 3dp track and 12dp knob rather than redrawn:
 * the slider role, the drag, the tap anywhere along it and the accessibility
 * actions all come with it
 * (developer.android.com/develop/ui/compose/components/slider).
 *
 * **The sound rides the bar** rather than keeping its disc, because a disc
 * beside a bar is two pieces of chrome for one clip.
 *
 * It takes state and callbacks rather than a `Player`, which is what lets the
 * fullscreen viewer — the ladder's other full-transport surface — wear the same
 * component, and what lets this be tested without a decoder.
 *
 * @param progress where the clip is, 0..1.
 * @param onSeek where the reader put it, 0..1.
 * @param onSkip a step, in milliseconds, signed.
 */
@Composable
fun VideoTransport(
    playing: Boolean,
    elapsedMs: Long,
    durationMs: Long,
    progress: Float,
    muted: Boolean,
    onTogglePlay: () -> Unit,
    onSeek: (Float) -> Unit,
    onSkip: (Long) -> Unit,
    onToggleMute: () -> Unit,
    /**
     * Whether the clip has run out.
     *
     * A clip under this transport STOPS at its end rather than looping, so the
     * stopped state needs a control that says what pressing it does: at the end
     * the play button is a REPLAY (jakob 2026-09-15, hand test). A Play glyph
     * there is the same picture for "resume where you paused" and "start this
     * again from nothing", which are not the same offer.
     */
    ended: Boolean = false,
    /**
     * What the device's bars and cutout take under this bar and at its sides,
     * where the transport reaches the screen's edges.
     *
     * Zero on a framed surface; the fullscreen viewer hands down its own safe
     * area, because [GESTURE_ZONE] alone is the board's allowance for the
     * gesture strip and says nothing about a navigation bar.
     */
    chromeInsets: PaddingValues = PaddingValues(0.dp),
    /**
     * The way into the fullscreen viewer (`VideoControls.jsx:265-267`).
     *
     * Drawn only where it is handed one, which is the master's own condition
     * (`{fullscreen && …}`): THE VIEWER DOES NOT DRAW IT, because "no
     * fullscreen toggle — this IS the fullscreen" (`MediaViewer.jsx:153`).
     */
    onFullscreen: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    Box(modifier = modifier.fillMaxSize().testTag(TRANSPORT_TAG)) {
        // The wash is a gradient rather than a bar, so nothing cuts the frame.
        Box(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .fillMaxHeight(WASH_FRACTION)
                .background(
                    Brush.verticalGradient(
                        listOf(Color.Transparent, MediaOverlay.TransportWash),
                    ),
                ),
        )
        CentreCluster(
            playing = playing,
            ended = ended,
            onTogglePlay = onTogglePlay,
            onSkip = onSkip,
            modifier = Modifier.align(Alignment.Center),
        )
        Bar(
            elapsedMs = elapsedMs,
            durationMs = durationMs,
            progress = progress,
            muted = muted,
            onSeek = onSeek,
            onToggleMute = onToggleMute,
            onFullscreen = onFullscreen,
            chromeInsets = chromeInsets,
            modifier = Modifier.align(Alignment.BottomCenter),
        )
    }
}

/**
 * The big centred play/pause, flanked by the skips.
 *
 * Centred, "because the thumb that reaches for it is not aiming at a corner,
 * and it is the control the reader wants most often" (`VideoControls.jsx:19`).
 */
@Composable
private fun CentreCluster(
    playing: Boolean,
    ended: Boolean,
    onTogglePlay: () -> Unit,
    onSkip: (Long) -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(Space.x6),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        TransportButton(
            label = stringResource(R.string.designsystem_video_rewind),
            glyph = Icons.Filled.FastRewind,
            box = SKIP_DIAMETER,
            glyphSize = SKIP_GLYPH,
            onClick = { onSkip(-VideoStage.SKIP_MS) },
            testTag = "video_rewind",
        )
        // PLAY · PAUSE · REPLAY. The end of a clip that does not loop is a state
        // of its own, and the press there starts the clip again rather than
        // resuming it — so the control SAYS so, both in its label ("labelled by
        // what the press does, not by what the clip is doing") and in its own
        // glyph, never the Play arrow wearing a different name.
        TransportButton(
            label = stringResource(
                when {
                    playing -> R.string.designsystem_video_pause
                    ended -> R.string.designsystem_video_replay
                    else -> R.string.designsystem_video_play
                },
            ),
            glyph = centreGlyph(playing = playing, ended = ended),
            box = PLAY_DIAMETER,
            glyphSize = PLAY_GLYPH,
            plate = MediaOverlay.TransportPlate,
            onClick = onTogglePlay,
            testTag = "video_play_pause",
        )
        TransportButton(
            label = stringResource(R.string.designsystem_video_forward),
            glyph = Icons.Filled.FastForward,
            box = SKIP_DIAMETER,
            glyphSize = SKIP_GLYPH,
            onClick = { onSkip(VideoStage.SKIP_MS) },
            testTag = "video_forward",
        )
    }
}

/**
 * PLAY · PAUSE · REPLAY — the centre slot's three states, as one glyph
 * decision pulled out of the layout so it is checkable without a compose
 * tree (`design/components/media/VideoControls.jsx:207-214`).
 */
internal fun centreGlyph(playing: Boolean, ended: Boolean): ImageVector = when {
    playing -> Icons.Filled.Pause
    ended -> Icons.Filled.Replay
    else -> Icons.Filled.PlayArrow
}

/**
 * Elapsed · the timeline · total · the sound, held clear of the gesture zone.
 *
 * **The row stands at the 48dp floor** (`VideoControls.jsx:237-248` —
 * `minHeight: var(--touch-target-min)`) above the board's [GESTURE_ZONE], and
 * every glyph is centred in that row. The inset is part of the bar's own box
 * rather than padding outside it, because the timeline's target reaches down
 * through it (jakob's ruling 101 — [Timeline]'s `hitBelow`) and a target can
 * only take presses inside the box it stands in.
 */
@Composable
private fun Bar(
    elapsedMs: Long,
    durationMs: Long,
    progress: Float,
    muted: Boolean,
    onSeek: (Float) -> Unit,
    onToggleMute: () -> Unit,
    onFullscreen: (() -> Unit)?,
    chromeInsets: PaddingValues,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            // At the sides a turned phone's cutout and a three-button bar.
            .padding(
                start = Space.x3 + chromeInsets.calculateStartPadding(LocalLayoutDirection.current),
                end = Space.x3 + chromeInsets.calculateEndPadding(LocalLayoutDirection.current),
            )
            // Whatever the device says its bars take stands outside the bar;
            // the board's own allowance for the gesture strip is the bar's
            // lower edge, below the row. Either alone is wrong: the board
            // cannot know the device's bar, and the device's bar is not the
            // whole of the swipe zone the board was drawn against.
            .padding(bottom = chromeInsets.calculateBottomPadding())
            .height(BAR_ROW + GESTURE_ZONE)
            .testTag(BAR_TAG),
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
        verticalAlignment = Alignment.Top,
    ) {
        InRow {
            Text(
                text = formatRunningTime(elapsedMs.toInt()),
                style = MaterialTheme.typography.labelSmall,
                color = MediaOverlay.BadgeInk,
                modifier = Modifier.testTag("video_elapsed"),
            )
        }
        Timeline(
            progress = progress,
            onSeek = onSeek,
            hitBelow = true,
            // The 16dp timeline centred in the 48dp row: its top stands
            // (48 - 16) / 2 below the row's.
            modifier = Modifier
                .weight(1f)
                .padding(top = (BAR_ROW - TIMELINE_HEIGHT) / 2),
        )
        InRow {
            Text(
                text = formatRunningTime(durationMs.toInt()),
                style = MaterialTheme.typography.labelSmall,
                color = MediaOverlay.BadgeInk.copy(alpha = TOTAL_ALPHA),
                modifier = Modifier.testTag("video_duration"),
            )
        }
        // THE SOUND AND THE FULLSCREEN STAND 20dp APART (jakob's ruling 101,
        // `VideoControls.jsx:252-268`): "two 28px boxes whose centres sit 48px
        // apart, so their 48px targets meet and never overlap". Each button
        // already lays out its whole 48dp target around the drawn 28dp disc
        // ([TransportButton]), so the drawn 20dp gap is a layout gap of
        // 20 - (48 - 28) = 0: the targets touch, edge on edge.
        InRow { SoundAndFullscreen(muted = muted, onToggleMute = onToggleMute, onFullscreen = onFullscreen) }
    }
}

/** The bar's sound and fullscreen, as the one pair ruling 101 spaces (see [Bar]). */
@Composable
private fun SoundAndFullscreen(muted: Boolean, onToggleMute: () -> Unit, onFullscreen: (() -> Unit)?) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(PAIR_GAP - (BAR_TARGET - BAR_CONTROL)),
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.testTag(PAIR_TAG),
    ) {
        TransportButton(
            label = stringResource(
                if (muted) R.string.designsystem_video_unmute else R.string.designsystem_video_mute,
            ),
            glyph = if (muted) {
                Icons.AutoMirrored.Filled.VolumeOff
            } else {
                Icons.AutoMirrored.Filled.VolumeUp
            },
            box = BAR_CONTROL,
            glyphSize = BAR_GLYPH,
            onClick = onToggleMute,
            testTag = "video_mute",
        )
        // THE BAR ENDS IN THE WAY INTO THE VIEWER (`VideoControls.jsx:265-267`).
        // It is the transport's own route there; the clip's surface tap is the
        // other (graph.json, `PostDetailVideo` via 19 and via 3).
        if (onFullscreen != null) {
            TransportButton(
                label = stringResource(R.string.designsystem_video_fullscreen),
                glyph = Icons.Filled.Fullscreen,
                box = BAR_CONTROL,
                glyphSize = BAR_GLYPH,
                onClick = onFullscreen,
                testTag = "video_fullscreen",
            )
        }
    }
}

/** One of the bar's glyphs, centred in the 48dp row above the gesture-zone inset. */
@Composable
private fun InRow(content: @Composable () -> Unit) {
    Box(modifier = Modifier.height(BAR_ROW), contentAlignment = Alignment.Center) { content() }
}

/**
 * The timeline, drawn to the board and operated by Material.
 *
 * The track is the drawn 3dp hairline and the knob the drawn 12dp dot; what
 * `Slider` keeps is everything that is not drawing — the slider role and its
 * range info, the tap anywhere, the drag along it, and the keyboard.
 *
 * The `thumb`/`track` overload is `@ExperimentalMaterial3Api`, and it is the
 * one Material's own custom-slider sample uses. The alternative is redrawing
 * the slider outright, which would mean re-implementing the gesture and the
 * semantics this component exists to keep.
 *
 * **`hitBelow`** (jakob's ruling 101 — design/readme.md §13, "The clip detail
 * rulings"; `VideoControls.jsx:109-113`): on the transport's bar the space
 * above the timeline is the clip's own tap, so the 48dp target cannot centre
 * on the track. It hangs DOWN from the timeline's top instead — "through the
 * bar's lower half and the gesture-zone inset to the frame's bottom edge … so
 * the clip's own tap above it stays whole. The ink does not move."
 *
 * Material's `Slider` sizes its own pointer area to what it draws, whatever
 * height it is handed, so the reach below it is a box of the target's height
 * with the 16dp slider at its top: a press on the slider is the slider's, and
 * a press or a drag on the reach below it seeks by the same x, through
 * Compose's own gesture primitives (`awaitEachGesture`, `awaitFirstDown`,
 * `drag` — developer.android.com/develop/ui/compose/touch-input/pointer-input/drag-swipe-fling).
 * The slider keeps the role, the range and the keyboard.
 */
@Composable
fun Timeline(
    progress: Float,
    onSeek: (Float) -> Unit,
    modifier: Modifier = Modifier,
    hitBelow: Boolean = false,
) {
    if (!hitBelow) {
        TimelineSlider(progress = progress, onSeek = onSeek, modifier = modifier)
        return
    }
    val seek by rememberUpdatedState(onSeek)
    Box(
        modifier = modifier
            .height(BAR_TARGET)
            .testTag(TIMELINE_TARGET_TAG)
            .pointerInput(Unit) {
                val along = { x: Float -> if (size.width == 0) 0f else (x / size.width).coerceIn(0f, 1f) }
                awaitEachGesture {
                    val down = awaitFirstDown()
                    seek(along(down.position.x))
                    drag(down.id) { change ->
                        seek(along(change.position.x))
                        change.consume()
                    }
                }
            },
    ) {
        TimelineSlider(progress = progress, onSeek = onSeek, modifier = Modifier.fillMaxWidth())
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TimelineSlider(
    progress: Float,
    onSeek: (Float) -> Unit,
    modifier: Modifier = Modifier,
) {
    val seekLabel = stringResource(R.string.designsystem_video_seek)
    Slider(
        value = progress.coerceIn(0f, 1f),
        onValueChange = onSeek,
        modifier = modifier
            .height(TIMELINE_HEIGHT)
            .testTag(TIMELINE_TAG)
            .semantics { contentDescription = seekLabel },
        colors = SliderDefaults.colors(
            thumbColor = MaterialTheme.colorScheme.primary,
            activeTrackColor = MaterialTheme.colorScheme.primary,
            inactiveTrackColor = MediaOverlay.TimelineTrack,
        ),
        thumb = {
            Box(
                modifier = Modifier
                    .size(KNOB)
                    .clip(RoundedCornerShape(KNOB / 2))
                    .background(MaterialTheme.colorScheme.primary),
            )
        },
        track = { state ->
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(TRACK)
                    .testTag(TIMELINE_INK_TAG),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .clip(RoundedCornerShape(TRACK / 2))
                        .background(MediaOverlay.TimelineTrack),
                )
                Box(
                    modifier = Modifier
                        .fillMaxWidth(state.value.coerceIn(0f, 1f))
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(TRACK / 2))
                        .background(MaterialTheme.colorScheme.primary),
                )
            }
        },
    )
}

/**
 * THE STREAM'S SEEK LINE (`VideoControls.jsx:295-297` `SeekLine`, the
 * timeline `thin` and `hitAbove`): a 3dp line of ink with no knob, and a 48dp
 * target RISING from the track — "its touch target is 48dp, rising from the
 * track, with reel.caption standing clear above that target" (`Reel.md:55`).
 * The ink sits at the target's bottom edge and does not move.
 *
 * A press or a drag anywhere on the target seeks by the same x, through
 * Compose's own gesture primitives (`awaitEachGesture`, `awaitFirstDown`,
 * `drag` — developer.android.com/develop/ui/compose/touch-input/pointer-input/drag-swipe-fling),
 * the reach [Timeline]'s `hitBelow` uses. With no slider to lend it one, the
 * line states the slider's semantics itself: its range and the `setProgress`
 * action (developer.android.com/develop/ui/compose/accessibility/semantics),
 * so a screen reader adjusts it as it would a `Slider`.
 */
@Composable
fun SeekLine(
    progress: Float,
    onSeek: (Float) -> Unit,
    modifier: Modifier = Modifier,
    node: DataNode? = null,
) {
    val seek by rememberUpdatedState(onSeek)
    val seekLabel = stringResource(R.string.designsystem_video_seek)
    val at = progress.coerceIn(0f, 1f)
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(BAR_TARGET)
            .semantics {
                contentDescription = seekLabel
                progressBarRangeInfo = ProgressBarRangeInfo(at, 0f..1f)
                setProgress { value ->
                    seek(value.coerceIn(0f, 1f))
                    true
                }
            }
            .pointerInput(Unit) {
                val along = { x: Float -> if (size.width == 0) 0f else (x / size.width).coerceIn(0f, 1f) }
                awaitEachGesture {
                    val down = awaitFirstDown()
                    seek(along(down.position.x))
                    drag(down.id) { change ->
                        seek(along(change.position.x))
                        change.consume()
                    }
                }
            },
        contentAlignment = Alignment.BottomStart,
    ) {
        // The registered `seekLine` names the line as drawn, its 3dp of ink
        // (`VideoControls.jsx:139`); the target above it is its reach.
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(TRACK)
                .then(if (node != null) Modifier.dataNode(node) else Modifier.testTag(SEEK_LINE_INK_TAG)),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .clip(RoundedCornerShape(TRACK / 2))
                    .background(MediaOverlay.TimelineTrack),
            )
            Box(
                modifier = Modifier
                    .fillMaxWidth(at)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(TRACK / 2))
                    .background(MaterialTheme.colorScheme.primary),
            )
        }
    }
}

/** The seek line's 3dp ink, as distinct from its 48dp target. */
internal const val SEEK_LINE_INK_TAG = "video_seek_line_ink"

@Composable
private fun TransportButton(
    label: String,
    glyph: ImageVector,
    box: Dp,
    glyphSize: Dp,
    onClick: () -> Unit,
    testTag: String,
    plate: Color = Color.Transparent,
) {
    Box(
        modifier = Modifier
            // THE TARGET IS 48dp EVEN WHERE THE DISC IS DRAWN AT 28 — the
            // product's own floor ("touch targets never below 48px",
            // design/readme.md §4) and Material's ("touch targets should be at
            // least 48 x 48 dp",
            // developer.android.com/develop/ui/compose/accessibility). This is
            // Compose's own way to honour it: the plate the board drew keeps its
            // size and only what the finger can hit grows, so the bar reads as
            // drawn and the sound and fullscreen discs stop being a near miss.
            // Web makes the same trade through `cg-hit`.
            .minimumInteractiveComponentSize()
            .size(box)
            .clip(RoundedCornerShape(box / 2))
            .background(plate)
            .clickable(onClick = onClick)
            .semantics { contentDescription = label }
            .testTag(testTag),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = glyph,
            contentDescription = null,
            tint = MediaOverlay.BadgeInk,
            modifier = Modifier.size(glyphSize),
        )
    }
}

/** The inset that keeps the bar clear of the system gesture zone
 * (`VideoControls.jsx:43` — `export const GESTURE_ZONE = 16`). */
val GESTURE_ZONE = 16.dp

internal const val TRANSPORT_TAG = "video_transport"
internal const val TIMELINE_TAG = "video_timeline"

/** The timeline's drawn track — the ink, as distinct from the slider's target. */
internal const val TIMELINE_INK_TAG = "video_timeline_ink"

/** The timeline's grown target on the bar (ruling 101): the slider and the reach below it. */
internal const val TIMELINE_TARGET_TAG = "video_timeline_target"

/** The bar's own box: the 48dp row and the gesture-zone inset beneath it. */
internal const val BAR_TAG = "video_bar"

/** The sound and fullscreen pair (ruling 101). */
internal const val PAIR_TAG = "video_bar_pair"

/** `height: "45%"` — the wash's share of the frame (`VideoControls.jsx:177`). */
private const val WASH_FRACTION = 0.45f

/** `opacity: 0.85` on the total (`VideoControls.jsx:221`). */
private const val TOTAL_ALPHA = 0.85f

private val PLAY_DIAMETER = 64.dp
private val PLAY_GLYPH = 34.dp
private val SKIP_DIAMETER = 44.dp
private val SKIP_GLYPH = 26.dp
private val BAR_CONTROL = 28.dp
private val BAR_GLYPH = 20.dp

/**
 * The 48dp target every bar control reaches (design/readme.md §4, "touch
 * targets never below 48px"; Material's `minimumInteractiveComponentSize`).
 */
internal val BAR_TARGET = 48.dp

/** The bar's row, at the target's floor (`VideoControls.jsx:243`). */
private val BAR_ROW = BAR_TARGET

/** `gap: var(--space-5)` between sound and fullscreen (`VideoControls.jsx:257`). */
internal val PAIR_GAP = 20.dp
private val TIMELINE_HEIGHT = 16.dp
private val TRACK = 3.dp
private val KNOB = 12.dp
