package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.LocalMinimumInteractiveComponentSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.token.Space
import kotlinx.coroutines.delay

/**
 * How long a commit may go unanswered before its label swaps to the
 * present participle (copy-voice *Commits that wait*; seam 044 K4.3):
 * never within it, so a fast answer never flickers. The ladder's `Loading…`
 * stands after the same wait (design/readme.md "Loading").
 */
const val PARTICIPLE_DELAY_MS = 200L

/**
 * True once [inFlight] has stood for [PARTICIPLE_DELAY_MS] — the one
 * clock every "…ing" swap on these surfaces reads, so none of them shows
 * a spinner and none swaps early.
 */
@Composable
fun rememberParticiple(inFlight: Boolean): Boolean = rememberWaitedPast(inFlight, PARTICIPLE_DELAY_MS)

/**
 * How long a signing may go unanswered before the seal says the network is
 * slow (SealSigningSlow.md: `Still signing — the network is slow right
 * now.`). Counted from the press, never from the label swap.
 */
const val SLOW_SIGNING_MS = 5_000L

/** True once [active] has stood for [millis] — the 200ms swap's and the 5s slow line's one clock. */
@Composable
fun rememberWaitedPast(active: Boolean, millis: Long): Boolean {
    var past by remember { mutableStateOf(false) }
    LaunchedEffect(active) {
        past = false
        if (active) {
            delay(millis)
            past = true
        }
    }
    return active && past
}

/**
 * A COMMIT WAITING ON ITS FIELDS (`_shared.jsx` `WaitingCommit`, readme §4
 * *Interaction states*): while [waiting], the commit stands where it always
 * stands, disabled at the 38%, with one quiet line right above it saying
 * what it waits for. The first character in the last empty field wakes it
 * and the line goes. A form whose board draws no line passes a null
 * [reason] (`ChangePassword.md`: disabled "with no line above it").
 *
 * A form's own fault — no answer, a spent rate limit, a change that ran out —
 * stands in the same column above the commit ([fault], `SignInError`'s
 * slot: `bodyMedium` in the failure voice, announced), the fields keeping
 * what was typed and the commit being the retry.
 *
 * Where the board keeps the page free of that line, [spokenReason] says it to a
 * screen reader alone, as the waiting button's state (`SignIn.md`,
 * `InviteEntry.md`: "no line above it and its spoken description reads…").
 *
 * While [inFlight] the commit refuses a second press and never dims; past
 * [PARTICIPLE_DELAY_MS] its label reads [inFlightLabel].
 */
@Composable
fun WaitingCommit(
    label: String,
    reason: String?,
    waiting: Boolean,
    onCommit: () -> Unit,
    modifier: Modifier = Modifier,
    inFlight: Boolean = false,
    inFlightLabel: String = label,
    fault: String? = null,
    faultTestTag: String? = null,
    node: DataNode? = null,
    /** The commit's emphasis: outlined where another control on the surface is the filled one. */
    kind: ButtonKind = ButtonKind.Filled,
    /** What the commit waits for, spoken and never drawn; the caller passes a null [reason] with it. */
    spokenReason: String? = null,
) {
    val participle = rememberParticiple(inFlight)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .dataNode(node),
        verticalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        if (waiting && reason != null) {
            Text(
                text = reason,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .dataNode(node?.div("reason")),
            )
        }
        if (fault != null) {
            Text(
                text = fault,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics { liveRegion = LiveRegionMode.Polite }
                    .then(if (faultTestTag != null) Modifier.testTag(faultTestTag) else Modifier),
            )
        }
        // THE DRAWN 40dp STAYS THE LAYOUT'S (`cg-hit`, readme §10): Material's
        // button reserves its 48dp minimum IN LAYOUT through
        // `minimumInteractiveComponentSize`, which stood every surface carrying
        // this commit 8dp taller than its board. `LocalMinimumInteractiveComponentSize`
        // unspecified is Material's documented switch for that reservation; the
        // 48dp TARGET is still kept, by Compose's own pointer input, which
        // answers a touch within `ViewConfiguration.minimumTouchTargetSize` of a
        // smaller control (the touch bounds the tests assert).
        CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides Dp.Unspecified) {
            CograButton(
                text = if (participle) inFlightLabel else label,
                onClick = { if (!inFlight) onCommit() },
                kind = kind,
                enabled = !waiting,
                modifier = Modifier
                    .fillMaxWidth()
                    .dataNode(node?.div("action"))
                    .then(
                        if (waiting && spokenReason != null) {
                            Modifier.semantics { stateDescription = spokenReason }
                        } else {
                            Modifier
                        },
                    ),
            )
        }
    }
}
