// The surface's transient-confirmation host, as an ambient.
//
// android/CLAUDE.md: a completed action confirms through a Snackbar on
// the Scaffold's own `SnackbarHostState`. Most components get that state
// as a parameter, and should. The stance control cannot: it is a leaf
// inside a post card inside a feed, dropped in through a slot, and
// threading a host through every intermediate composable would put a
// snackbar in the API of components that have nothing to do with one —
// which is the case Compose documents a CompositionLocal for.
//
// The default is null rather than a spare host, because a host nobody
// renders would swallow confirmations silently. A surface that shows
// stance controls provides its Scaffold's host; a preview or a test that
// does not simply gets no snackbar.

package com.cogra.core.designsystem

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Error
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarData
import androidx.compose.material3.SnackbarDefaults
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarVisuals
import androidx.compose.material3.Surface
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.atom.InlineAction
import com.cogra.core.designsystem.v2.atom.InlineSize

val LocalSnackbarHostState = compositionLocalOf<SnackbarHostState?> { null }

/**
 * `--error-on-snackbar` (`inverseError`): the error colour legible on a
 * snackbar's inverse ground. Material's scheme has no such role, so the theme
 * hands it beside the scheme, the dark theme's inside a dark scope.
 */
val LocalErrorOnSnackbar = staticCompositionLocalOf { Color.Unspecified }

/**
 * The app's snackbar host.
 *
 * `design/readme.md` §4: "Elevation is **tonal** … There are no drop shadows
 * in the product — a snackbar lifts off the page with `inverseSurface`, not a
 * shadow." Material's [Snackbar] already wears `inverseSurface`, the
 * extra-small corner and `bodyMedium` — but it also wears a 6dp *shadow* it
 * reads from its own tokens, and it exposes no elevation parameter. So the
 * drawing is a [Surface] of our own with `shadowElevation = 0.dp`, in the
 * content slot [SnackbarHost] provides for exactly this. Every colour, shape
 * and metric is still Material's or the master's; the shadow is the only
 * thing that changes.
 */
@Composable
fun CograSnackbarHost(
    hostState: SnackbarHostState,
    modifier: Modifier = Modifier,
    testTag: String? = null,
) {
    SnackbarHost(hostState, modifier) { data ->
        if ((data.visuals as? NodeSnackbarVisuals)?.error == true) {
            SwipedAway(data) { CograSnackbar(data, testTag) }
        } else {
            CograSnackbar(data, testTag)
        }
    }
}

/**
 * A snackbar a registered screen raises: its words, its one action, and the
 * node it wears (`feed.snackbar`, `postDetail.snackbar`) — the surface wears
 * the node, the words its `message` and the action its `action`, wherever
 * the host that draws it happens to live.
 *
 * The short duration, action or not, for a confirmation: the master clears itself after
 * 4000ms either way (`design/components/core/Snackbar.jsx`), and an `Undo`
 * that stood until dismissed would be a dialog nobody asked for. A failure
 * says so in its [error] form.
 */
data class NodeSnackbarVisuals(
    override val message: String,
    val node: DataNode?,
    override val actionLabel: String? = null,
    /**
     * The node a read-side comfort was made on, when a comfort raised this:
     * its revert clears the snackbar, which must not stand announcing what
     * did not happen (Saved.md, SG-9).
     */
    val cause: String? = null,
    /**
     * THE ERROR FORM (Snackbar.jsx, `tone="error"`): the `error` glyph before
     * the words in the inverse ground's own error colour. With an action it has
     * no timer and stays until it is answered or swiped away; alone it leaves
     * after Material's long duration, the 10000ms the master keeps.
     */
    val error: Boolean = false,
) : SnackbarVisuals {
    override val withDismissAction: Boolean get() = false
    override val duration: SnackbarDuration
        get() = when {
            !error -> SnackbarDuration.Short
            actionLabel != null -> SnackbarDuration.Indefinite
            else -> SnackbarDuration.Long
        }
}

/**
 * A snackbar whose drawn words and spoken words differ — the signed-opinion
 * confirmation (`signedLine`, StanceReadout.jsx): it draws `Current opinion
 * 🙂` (the pair behind it only in geek mode) and says `Current opinion:
 * Nice, For or against +0.10, How much reaches you +0.10` in both modes,
 * because an emoji's own name is never the anchor's word.
 */
data class SpokenSnackbarVisuals(
    override val message: String,
    val spoken: String,
) : SnackbarVisuals {
    override val actionLabel: String? get() = null
    override val withDismissAction: Boolean get() = false
    override val duration: SnackbarDuration get() = SnackbarDuration.Short
}

/**
 * What an error bar stands under, since it has no timer: a swipe either way
 * puts it away (Snackbar.jsx: "Either can always be swiped away sooner"), by
 * Material's own swipe to dismiss
 * (developer.android.com/develop/ui/compose/touch-input/user-interactions/swipe-to-dismiss).
 */
@Composable
private fun SwipedAway(data: SnackbarData, bar: @Composable () -> Unit) {
    SwipeToDismissBox(
        state = rememberSwipeToDismissBoxState(),
        backgroundContent = {},
        onDismiss = { data.dismiss() },
    ) {
        bar()
    }
}

/** `Icon name="error" size={20}` before the message, in `--error-on-snackbar`; the words say what it marks. */
@Composable
private fun ErrorGlyph(node: DataNode?) {
    Icon(
        imageVector = Icons.Filled.Error,
        contentDescription = null,
        tint = LocalErrorOnSnackbar.current.takeOrElse { SnackbarDefaults.contentColor },
        modifier = Modifier.size(20.dp).dataNode(node?.div("icon")),
    )
}

@Composable
fun CograSnackbar(data: SnackbarData, testTag: String? = null) {
    val node = (data.visuals as? NodeSnackbarVisuals)?.node
    val spoken = (data.visuals as? SpokenSnackbarVisuals)?.spoken
    val tagged = when {
        node != null -> Modifier.dataNode(node)
        testTag != null -> Modifier.testTag(testTag)
        else -> Modifier
    }
    Surface(
        // The node is the drawn surface; the 12dp is the host's inset around it.
        modifier = Modifier.padding(12.dp).then(tagged),
        shape = SnackbarDefaults.shape,
        color = SnackbarDefaults.color,
        contentColor = SnackbarDefaults.contentColor,
        // The whole point (design/readme.md §4).
        shadowElevation = 0.dp,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            // `gap: var(--space-4)` (Snackbar.jsx).
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            if ((data.visuals as? NodeSnackbarVisuals)?.error == true) ErrorGlyph(node)
            // TEXT THAT WRAPS (NamesLong.md; `Snackbar.jsx`): a handle in the
            // message is one unit that moves whole to the next line.
            NameInText(
                text = data.visuals.message,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier
                    .weight(1f, fill = false)
                    .then(if (spoken != null) Modifier.semantics { contentDescription = spoken } else Modifier)
                    .dataNode(node?.div("message")),
            )
            // A WORD, not a button body, riding the message's line (Snackbar.jsx):
            // its 48dp target is an overlay that adds no height (`cg-hit`). A
            // TextButton's 40dp body, grown to 48 by the interactive minimum,
            // set the row's height and stood the snackbar 72dp tall.
            data.visuals.actionLabel?.let { label ->
                InlineAction(
                    text = label,
                    onClick = { data.performAction() },
                    size = InlineSize.Large,
                    color = SnackbarDefaults.actionContentColor,
                    testTag = node?.div("action")?.tag
                        ?: testTag?.let { "${it}_action" }
                        ?: "snackbar_action",
                )
            }
            if (data.visuals.withDismissAction) {
                IconButton(
                    onClick = { data.dismiss() },
                    modifier = Modifier.testTag(
                        testTag?.let { "${it}_dismiss" } ?: "snackbar_dismiss",
                    ),
                ) {
                    Icon(
                        Icons.Filled.Close,
                        contentDescription = null,
                        tint = SnackbarDefaults.dismissActionContentColor,
                    )
                }
            }
        }
    }
}
