package com.cogra.core.designsystem

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.TopAppBarScrollBehavior
import androidx.compose.material3.rememberTopAppBarState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * The screen's collapsing top (design.md §6): the bar (and any banner
 * riding [showTop]) leaves with the flow scrolling down, and returns
 * only after about a third of a screen of accumulated upward scroll —
 * a short correction toward a post's top summons nothing. Any downward
 * scroll resets the tally.
 *
 * Reaching the top reveals regardless of the tally: upward scroll the
 * list could not consume means it sits at its boundary, and a reader
 * at the top always gets the header.
 *
 * M3's `enterAlways` re-enters on the first upward pixel, so the gate
 * holds the bar's `canScroll` closed until the tally crosses the
 * threshold; hiding stays fully stock. The gate observes and never
 * consumes — the reader's scroll reaches the list untouched.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Stable
class CollapsingTop internal constructor(
    val scrollBehavior: TopAppBarScrollBehavior,
    internal val gate: NestedScrollConnection,
    private val showTopState: State<Boolean>,
) {
    /** Whether a banner riding the top region is visible. */
    val showTop: Boolean get() = showTopState.value
}

/**
 * Wires a [CollapsingTop] onto the screen's scroll chain. The gate
 * sits outside the bar's own connection: `enterAlways` consumes every
 * vertical delta while the bar moves, so an inner observer would go
 * blind exactly when the direction matters.
 */
@OptIn(ExperimentalMaterial3Api::class)
fun Modifier.collapsingTop(top: CollapsingTop): Modifier =
    nestedScroll(top.gate).nestedScroll(top.scrollBehavior.nestedScrollConnection)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun rememberCollapsingTop(): CollapsingTop {
    val threshold = LocalWindowInfo.current.containerSize.height / REVEAL_FRACTION
    // THE TOP STAYS AS THE READER LEFT IT (Reel.md:243, "the state the reader
    // left exactly"): the bar's own offset is saveable (`rememberTopAppBarState`),
    // so the banner and the gate it rides save beside it — a surface coming
    // back off the back stack keeps its collapsed top, never a banner over a
    // hidden bar (developer.android.com/develop/ui/compose/state-saving).
    val showTop = rememberSaveable { mutableStateOf(true) }
    val barMayMove = rememberSaveable { mutableStateOf(true) }
    val gate = remember(threshold) {
        object : NestedScrollConnection {
            var upRun = 0f
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                val dy = available.y
                if (dy < -SCROLL_JITTER) {
                    upRun = 0f
                    barMayMove.value = true
                    showTop.value = false
                } else if (dy > SCROLL_JITTER) {
                    upRun += dy
                    if (upRun >= threshold) {
                        barMayMove.value = true
                        showTop.value = true
                    } else if (!showTop.value) {
                        barMayMove.value = false
                    }
                }
                return Offset.Zero
            }

            override fun onPostScroll(
                consumed: Offset,
                available: Offset,
                source: NestedScrollSource,
            ): Offset {
                // Unconsumed upward scroll: the list is at its top.
                if (available.y > SCROLL_JITTER) {
                    barMayMove.value = true
                    showTop.value = true
                }
                return Offset.Zero
            }
        }
    }
    // The default state's limit is -Float.MAX_VALUE until a TopAppBar
    // measures itself and overwrites it; a screen with no bar would
    // otherwise have enterAlways consume every upward delta. A zero
    // limit clamps the offset to [0, 0] so such a screen's list scrolls.
    val scrollBehavior = TopAppBarDefaults.enterAlwaysScrollBehavior(
        state = rememberTopAppBarState(initialHeightOffsetLimit = 0f),
        canScroll = { barMayMove.value },
    )
    return remember(scrollBehavior, gate) { CollapsingTop(scrollBehavior, gate, showTop) }
}

/**
 * The banner strip under the top app bar: hosts whatever card rides
 * the collapsing top. Painted `surface` across the full width like the
 * bar above it, so the collapsing region reads as one opaque plane
 * (design.md §6), with a small painted gap below the card separating
 * its rounded corners from whatever the plane cuts (the web region's
 * `pb-2`). Enter and exit are vertical only — the region leaves and
 * returns through the top, never from a side.
 */
@Composable
fun CollapsingTopBanner(
    top: CollapsingTop,
    horizontalPadding: Dp = BannerInset,
    content: @Composable () -> Unit,
) {
    AnimatedVisibility(
        visible = top.showTop,
        enter = expandVertically(expandFrom = Alignment.Top) + fadeIn(),
        exit = shrinkVertically(shrinkTowards = Alignment.Top) + fadeOut(),
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .background(MaterialTheme.colorScheme.surface)
                .padding(start = horizontalPadding, end = horizontalPadding),
        ) {
            // The 8dp under the banners is theirs: with none standing, the
            // region takes no room and the list meets the band (`FeedList`).
            BottomSeamed(content)
        }
    }
}

/**
 * A full-bleed band riding the collapsing top — the deletion band
 * (`DeletionBand.prompt.md`), which draws its own fill edge to edge and so
 * takes neither the banner strip's side inset nor its gap. It leaves and
 * returns with the bar, the same way the banner strip does; a [content]
 * that draws nothing takes no room.
 *
 * A [still] band stands whole whatever the scroll — the same element, so a
 * surface whose top collapses in one state only (Explore's search top,
 * ExploreSearch.md:5) never remounts its content, and the field the first
 * keystroke landed in keeps its focus (Explore.md:9).
 */
@Composable
fun CollapsingTopBand(top: CollapsingTop, still: Boolean = false, content: @Composable () -> Unit) {
    AnimatedVisibility(
        visible = still || top.showTop,
        enter = expandVertically(expandFrom = Alignment.Top) + fadeIn(),
        exit = shrinkVertically(shrinkTowards = Alignment.Top) + fadeOut(),
    ) {
        content()
    }
}

/** Reveal after this fraction of the window height, scrolled upward. */
private const val REVEAL_FRACTION = 3f

/** Deltas below this are touch jitter, not a direction. */
private const val SCROLL_JITTER = 4f

/** [content] with an 8dp seam under it — none when it draws nothing. */
@Composable
private fun BottomSeamed(content: @Composable () -> Unit) {
    Layout(content = content) { measurables, constraints ->
        val placeables = measurables.map { it.measure(constraints.copy(minHeight = 0)) }
        val drawn = placeables.sumOf { it.height }
        val seam = if (drawn > 0) BANNER_SEAM.roundToPx() else 0
        layout(constraints.maxWidth, drawn + seam) {
            var y = 0
            placeables.forEach {
                it.place(0, y)
                y += it.height
            }
        }
    }
}

private val BANNER_SEAM = 8.dp

/** The banner strip's side inset, for a full-width band riding it to escape ([CollapsingTopBanner]). */
val BannerInset = 16.dp
