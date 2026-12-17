// A STANCE CONTROL WHOSE HOST SAYS ITS FAULTS (Reel.md:195, :203; the stream's
// rail, round 88): over a clip no line stands beside the face, so the control
// hands what it would have drawn under it — a hold that did not sign, the write
// rule's refusal — to the host, which says it in its own snackbar. Every other
// host provides nothing and the control draws its lines as before.

package com.cogra.core.designsystem

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState

/** What the control would have said under its face. */
@Immutable
sealed interface StanceFault {
    /** The hold's signing did not go through: `That didn't sign.`, with its Retry (Reel.md:195, :197). */
    class DidntSign(val retry: () -> Unit) : StanceFault

    /** The write rule refused the signing: `Signing limit reached for now.`, no Retry (Reel.md:203). */
    data object WriteRule : StanceFault
}

/** The host that says the control's faults; null draws them under the face. */
val LocalStanceFaults = compositionLocalOf<((StanceFault) -> Unit)?> { null }

/**
 * Reports a fault once as it arises, while the pad is closed — the pad says its
 * own faults in place (PadFault, PadWriteRule.md) — and never the wait: the
 * closed ring around the face is the hold's wait (seam 355).
 */
@Composable
internal fun ReportStanceFaults(state: StanceControlState, onRetry: () -> Unit, faults: (StanceFault) -> Unit) {
    val retry by rememberUpdatedState(onRetry)
    val say by rememberUpdatedState(faults)
    val closed = state.pad == StancePadMode.CLOSED
    val writeRule = closed && state.writeRule
    val didntSign = closed && state.failed && !state.busy && !state.writeRule
    LaunchedEffect(writeRule, didntSign) {
        when {
            writeRule -> say(StanceFault.WriteRule)
            didntSign -> say(StanceFault.DidntSign { retry() })
        }
    }
}
