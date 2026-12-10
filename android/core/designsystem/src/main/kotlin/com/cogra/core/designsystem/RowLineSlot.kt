// THE CARD'S ONE ROW-LINE SLOT (round 83: F3, point 2, H1, H5; RowSigning.md:25,
// :37; `PostCard`'s and `CommentCard`'s `rowLine` slot with `StanceControl`'s
// `lineBelow`): a card's row line stands inside the card under its action row,
// 4dp below it, so the action row keeps one height in every state and the face
// stays level with the other actions. A kept pick's marker stands in the same
// slot, first; a row line of another act stands under it.

package com.cogra.core.designsystem

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import com.cogra.core.designsystem.v2.token.Space

/**
 * The slot a card keeps under its action row. The stance control inside the
 * row hands it what it would have drawn under its face — the kept pick's
 * marker and the hold's row line ([publish]) — and the card draws them with a
 * line of its own ([RowLineSlotLines]). One slot per card: the control finds
 * it through [LocalRowLineSlot], which the card provides around its row only.
 */
@Stable
class RowLineSlot {
    internal var marker: (@Composable () -> Unit)? by mutableStateOf(null)
        private set
    internal var stanceLine: (@Composable () -> Unit)? by mutableStateOf(null)
        private set

    /** What the control has to say under its face now; null where it says nothing. */
    internal fun publish(marker: (@Composable () -> Unit)?, line: (@Composable () -> Unit)?) {
        this.marker = marker
        stanceLine = line
    }

    /** The control left the card: nothing of it stays in the slot. */
    internal fun clear() = publish(null, null)
}

/**
 * The card's slot, where a stance control inside an action row hands its lines;
 * null outside a card that keeps one, where the control draws them under its
 * face as before (a page's own row, a sheet's stance).
 */
val LocalRowLineSlot = staticCompositionLocalOf<RowLineSlot?> { null }

/** A card's slot, kept across recompositions. */
@Composable
fun rememberRowLineSlot(): RowLineSlot = remember { RowLineSlot() }

/** The card's action row, with [slot] handed to the stance control inside it. */
@Composable
fun ProvideRowLineSlot(slot: RowLineSlot, row: @Composable () -> Unit) {
    CompositionLocalProvider(LocalRowLineSlot provides slot, content = row)
}

/**
 * THE SLOT ITSELF, under the action row: the kept pick's marker first, then
 * every line of a different act, one under the other, 4dp apart — the
 * stance's line (a hold that did not sign) and under it the card's own
 * [hostLine] (a comfort that did not go through, a removal closed on). One
 * never replaces the other (RowSigning.md, the `failure` chip's `two-acts`;
 * NetworkError.md, jakob 2026-12-08). Nothing to say takes no room.
 * [modifier] is the card's inset; the 4dp under the row is the slot's own.
 */
@Composable
fun RowLineSlotLines(
    slot: RowLineSlot,
    modifier: Modifier = Modifier,
    hostLine: (@Composable () -> Unit)? = null,
) {
    val marker = slot.marker
    val stanceLine = slot.stanceLine
    if (marker == null && stanceLine == null && hostLine == null) return
    Column(modifier.padding(top = Space.x1), verticalArrangement = Arrangement.spacedBy(Space.x1)) {
        marker?.invoke()
        stanceLine?.invoke()
        hostLine?.invoke()
    }
}

/**
 * The control's side: hands [marker] and [line] to [slot] after every
 * composition, and takes them back when the control leaves.
 */
@Composable
internal fun PublishToSlot(
    slot: RowLineSlot,
    marker: (@Composable () -> Unit)?,
    line: (@Composable () -> Unit)?,
) {
    SideEffect { slot.publish(marker, line) }
    DisposableEffect(slot) { onDispose { slot.clear() } }
}
