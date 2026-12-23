package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.Layout
import com.cogra.core.designsystem.v2.token.ThemePreviews

/**
 * THE ENTRY HEAD (`design/components/brand/EntryHead.jsx`; jakob 2026-12-21,
 * N6 and N7): the walk drawn still with the wordmark at its top left. Sign-in
 * and the invite door wear the full one on the brand wash
 * ([EntryHeadFull], through [EntrancePage]); the join form wears the quiet
 * one behind its inviter's picture ([EntryHeadQuiet]).
 *
 * DECORATION: hidden from assistive technology, no control, no motion. It has
 * no registered name, so it wears a plain tag.
 */
internal const val ENTRY_HEAD_TAG = "entry_head"

/** The wash's height, and where the sheet starts under the 48dp header, over the wash's foot. */
internal val EntryWashHeight = 300.dp
internal val EntrySheetTop = 236.dp

/** The quiet head's height, and the inviter's picture's top inside it: the walk's pick. */
private val EntryQuietHeight = 132.dp
val EntryQuietPick = 56.dp

/** Stands at the screen's top, behind the header its placer draws over it. */
@Composable
internal fun EntryHeadFull(modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val still = remember { entryStillFull() }
    Box(
        modifier
            .fillMaxWidth()
            .height(EntryWashHeight)
            .background(AngledGradientBrush(colors.heroWash(), colors.heroWashStops()))
            .entryDecoration(),
    ) {
        val ink = colors.walkColors(onWash = true)
        Canvas(Modifier.fillMaxSize()) { drawWalk(still, ink) }
        Wordmark(Modifier.padding(start = Layout.ScreenGutter, top = FULL_WORDMARK_TOP))
    }
}

/**
 * Stands behind its placer's content, on the plain ground, out to the
 * screen's edges past the 24dp gutter the placer sits in. The placer pads
 * itself [EntryQuietPick] at its top, so the picture lands on the walk's pick.
 */
@Composable
fun EntryHeadQuiet(modifier: Modifier = Modifier) {
    val still = remember { entryStillQuiet() }
    Box(
        modifier
            .bleedHorizontally(Layout.ScreenGutter)
            .fillMaxWidth()
            .height(EntryQuietHeight)
            .entryDecoration(),
    ) {
        val ink = MaterialTheme.colorScheme.walkColors(onWash = false)
        Canvas(Modifier.fillMaxSize()) { drawWalk(still, ink) }
        Wordmark(Modifier.padding(start = Layout.ScreenGutter, top = QUIET_WORDMARK_TOP))
    }
}

private fun Modifier.entryDecoration(): Modifier = this
    .clipToBounds()
    .testTag(ENTRY_HEAD_TAG)
    .clearAndSetSemantics { hideFromAccessibility() }

private val FULL_WORDMARK_TOP = 64.dp
private val QUIET_WORDMARK_TOP = 4.dp

/**
 * `--surface-hero` (`design/tokens/semantic.css`): the wash's three stops. The
 * first is `secondary-container` and the last `surface`; the middle one is no
 * role of the scheme, so it is written here and `EntryHeadTest` pins all three
 * to `design/tokens.json`.
 */
@Suppress("MagicNumber")
internal fun ColorScheme.heroWash(): List<Color> = if (isDark) {
    listOf(Color(0xFF743918), Color(0xFF3A2417), Color(0xFF151312))
} else {
    listOf(Color(0xFFFEAA81), Color(0xFFFFDDC9), Color(0xFFFFF8F6))
}

@Suppress("MagicNumber")
internal fun ColorScheme.heroWashStops(): List<Float> = listOf(0f, if (isDark) 0.52f else 0.46f, 1f)

/**
 * THE WORDMARK (`design/components/brand/Wordmark.jsx`): `cogra` in Figtree
 * 700, the mark standing in for the g on the glyph's own metrics. It is a
 * drawing, so its size does not follow the reader's text size.
 */
@Composable
private fun Wordmark(modifier: Modifier = Modifier) {
    val density = LocalDensity.current
    val size = with(density) { WORDMARK_SIZE.toSp() }
    val style = TextStyle(
        // The theme's own face: the app's Figtree, the platform's in a preview.
        fontFamily = MaterialTheme.typography.headlineSmall.fontFamily,
        fontWeight = FontWeight.Bold,
        fontSize = size,
        lineHeight = size,
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
        letterSpacing = WORDMARK_TRACKING.em,
        color = MaterialTheme.colorScheme.primary,
    )
    Row(modifier) {
        Text("co", Modifier.alignByBaseline(), style = style, softWrap = false)
        CograMark(
            size = WORDMARK_SIZE * MARK_SIZE,
            modifier = Modifier
                .alignBy { it.measuredHeight - with(density) { (WORDMARK_SIZE * MARK_DROP).roundToPx() } }
                .layout { measurable, constraints ->
                    val mark = measurable.measure(constraints)
                    layout((WORDMARK_SIZE * MARK_ADVANCE).roundToPx(), mark.height) {
                        mark.place((WORDMARK_SIZE * MARK_BEARING).roundToPx(), 0)
                    }
                },
        )
        Text("ra", Modifier.alignByBaseline(), style = style, softWrap = false)
    }
}

private val WORDMARK_SIZE = 32.dp
private const val WORDMARK_TRACKING = -0.01f

// The mark on the g's metrics, in em: its size, its advance, its left bearing
// and how far its foot hangs under the baseline.
private const val MARK_SIZE = 0.863f
private const val MARK_ADVANCE = 0.601f
private const val MARK_BEARING = -0.140f
private const val MARK_DROP = 0.282f

@Suppress("MagicNumber")
internal fun entryStillFull(): WalkStill =
    walkStill(ENTRY_WALK_FULL, width = 1000f, height = 769.2f, dotScale = 1.479f)

@Suppress("MagicNumber")
internal fun entryStillQuiet(): WalkStill =
    walkStill(ENTRY_WALK_QUIET, width = 1000f, height = 338.5f, dotScale = 1.183f, pick = false)

private fun field(x: Float, y: Float, r: Float, alt: Boolean = false) = WalkFieldDot(WalkDot(x, y, r), alt)

/** The full head's still, drawn over a 390 by 300 wash. */
@Suppress("MagicNumber")
internal val ENTRY_WALK_FULL = WalkSteps(
    pick = WalkDot(697.4f, 384.6f, 22.5f),
    near = listOf(
        WalkStep(WalkDot(502.6f, 307.7f, 11.3f), bend = -0.22f, wig = 0.1f),
        WalkStep(WalkDot(835.9f, 205.1f, 12.1f), bend = 0.2f, wig = -0.12f),
        WalkStep(WalkDot(902.6f, 502.6f, 10.4f), bend = -0.18f, wig = 0.16f),
        WalkStep(WalkDot(605.1f, 548.7f, 9.5f), bend = 0.24f, wig = -0.06f),
    ),
    second = listOf(
        WalkStep(WalkDot(323.1f, 430.8f, 8.7f), bend = 0.22f, wig = -0.1f, from = 0),
        WalkStep(WalkDot(928.2f, 56.4f, 8.7f), bend = -0.2f, wig = 0.12f, from = 1),
        WalkStep(WalkDot(605.1f, 112.8f, 6.9f), bend = 0.18f, wig = -0.14f, from = 1),
        WalkStep(WalkDot(389.7f, 569.2f, 7.8f), bend = -0.14f, wig = 0.08f, from = 3),
    ),
    third = listOf(WalkStep(WalkDot(148.7f, 512.8f, 5.5f), bend = 0.24f, wig = -0.1f, from = 0)),
    field = listOf(
        field(56.4f, 384.6f, 4.2f, alt = true),
        field(235.9f, 579.5f, 3.5f),
        field(76.9f, 605.1f, 4.5f),
        field(451.3f, 71.8f, 4.2f),
        field(759f, 41f, 3.8f, alt = true),
        field(543.6f, 441f, 3.1f, alt = true),
        field(984.6f, 384.6f, 4.5f),
        field(984.6f, 184.6f, 3.8f),
        field(384.6f, 333.3f, 3.1f),
        field(769.2f, 605.1f, 3.5f, alt = true),
        field(307.7f, 46.2f, 3.1f, alt = true),
        field(246.2f, 359f, 2.8f),
    ),
)

/** The quiet head's still, 390 by 132; the pick is the inviter's picture's place. */
@Suppress("MagicNumber")
internal val ENTRY_WALK_QUIET = WalkSteps(
    pick = WalkDot(500f, 225.6f, 69.3f),
    near = listOf(
        WalkStep(WalkDot(246.2f, 164.1f, 10.8f), bend = 0.2f, wig = -0.1f),
        WalkStep(WalkDot(769.2f, 128.2f, 11.9f), bend = -0.2f, wig = 0.12f),
        WalkStep(WalkDot(784.6f, 307.7f, 9.8f), bend = 0.16f, wig = -0.1f),
        WalkStep(WalkDot(282.1f, 312.8f, 9.1f), bend = -0.18f, wig = 0.1f),
    ),
    second = listOf(
        WalkStep(WalkDot(102.6f, 235.9f, 7.8f), bend = -0.2f, wig = 0.1f, from = 0),
        WalkStep(WalkDot(928.2f, 205.1f, 8.2f), bend = 0.18f, wig = -0.12f, from = 1),
    ),
    third = listOf(WalkStep(WalkDot(846.2f, 30.8f, 5.6f), bend = -0.2f, wig = 0.1f, from = 1)),
    field = listOf(
        field(384.6f, 35.9f, 3.9f, alt = true),
        field(630.8f, 35.9f, 4.3f),
        field(912.8f, 323.1f, 4.3f),
        field(76.9f, 328.2f, 4.8f, alt = true),
        field(410.3f, 328.2f, 3.5f),
        field(610.3f, 328.2f, 3.5f, alt = true),
        field(51.3f, 112.8f, 3.9f),
    ),
)

@ThemePreviews
@Composable
private fun EntryHeads() {
    Cogra2PreviewTheme {
        PreviewColumn(canvasWidth = true) {
            EntryHeadFull()
            Box(Modifier.padding(horizontal = Layout.ScreenGutter)) { EntryHeadQuiet() }
        }
    }
}
