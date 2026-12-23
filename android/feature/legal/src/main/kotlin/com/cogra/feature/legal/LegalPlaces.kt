package com.cogra.feature.legal

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.focusable
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onPlaced
import kotlin.math.roundToInt

/**
 * Where the headings of the text stand, and the reader's way to one. A jump
 * moves the page and nothing else: no Back undoes it (Terms.md:75).
 */
@Stable
internal class LegalPlaces {
    private class Jump(val anchor: Int)

    private val headings = mutableMapOf<Int, LayoutCoordinates>()
    private var text: LayoutCoordinates? = null
    private val focus = FocusRequester()

    /** The same heading asked for again is a new jump: the reader has scrolled since. */
    private var asked by mutableStateOf<Jump?>(null)

    fun goTo(anchor: Int) {
        asked = Jump(anchor)
    }

    /** Worn by the scrolled column itself. */
    fun text(): Modifier = Modifier.onPlaced { text = it }

    /** Worn by a heading. The one jumped to takes the focus, so a screen reader reads on from there. */
    fun heading(anchor: Int): Modifier {
        val placed = Modifier.onPlaced { headings[anchor] = it }
        return if (asked?.anchor == anchor) placed.focusRequester(focus).focusable() else placed
    }

    @Composable
    fun Jumps(scroll: ScrollState) {
        val jump = asked ?: return
        LaunchedEffect(jump) {
            val from = text?.takeIf { it.isAttached }
            val heading = headings[jump.anchor]?.takeIf { it.isAttached }
            if (from == null || heading == null) return@LaunchedEffect
            scroll.animateScrollTo(from.localPositionOf(heading, Offset.Zero).y.roundToInt())
            focus.requestFocus()
        }
    }
}
