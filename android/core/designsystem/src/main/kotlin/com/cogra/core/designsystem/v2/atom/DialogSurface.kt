package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.FlowRowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.BasicAlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LocalMinimumInteractiveComponentSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.compose.ui.window.SecureFlagPolicy
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.NameInText
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.ThemePreviews

/** `--dialog-max-width` (20rem): one width for every dialog (`core/JoinPrompt.jsx`). */
val DialogMaxWidth = 320.dp

/** `--dialog-inset` (`--space-8`): the gap a dialog keeps from the screen's edge, wider than the page gutter. */
val DialogInset = Space.x8

/** `--scrim-dialog`: the scrim at 50%. */
private const val DIALOG_SCRIM_ALPHA = 0.5f

/**
 * THE HOUSE DIALOG SHELL — the master `DialogSurface` (`core/JoinPrompt.jsx`;
 * readme §11, *Dialogs*): one width, one anatomy, so the dialogs cannot drift
 * into two sizes, two alignments and two body colours.
 *
 * - WIDTH `min(100vw − 2 × --dialog-inset, --dialog-max-width)`: the platform's
 *   own dialog width is switched off (`usePlatformDefaultWidth = false`) so the
 *   inset and the cap are the only two rules, 320 on a phone and the screen
 *   less 32 a side below 384.
 * - `surfaceContainerHigh` (`--surface-dialog`) at the extra-large rung (28),
 *   padding 24, over a 50% scrim (`--scrim-dialog`).
 * - THE ANATOMY IS SLOTTED: the title in `headline-small`; the body's
 *   paragraphs in `body-medium` on `onSurfaceVariant`, 16 apart and 16 under
 *   the title; then [extra] — a fault line stands there, above the pair
 *   (SeveranceConfirm's placement); the actions end-aligned, 8 apart, 24 under
 *   the body, wrapping where they must, or one per row ([stacked]).
 *
 * THE SCRIM AND BACK TAKE THE SAFE ANSWER: [onScrimPress] is that answer —
 * cancel, keep, close — never the act. A caller whose act is in flight ignores
 * it there, locked and never dimmed.
 *
 * Built on Material's [BasicAlertDialog], its documented hook for a dialog
 * whose content is laid out by the caller
 * (developer.android.com/develop/ui/compose/components/dialog).
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun DialogSurface(
    title: String,
    paragraphs: List<String>,
    onScrimPress: () -> Unit,
    actions: @Composable FlowRowScope.() -> Unit,
    modifier: Modifier = Modifier,
    extra: (@Composable ColumnScope.() -> Unit)? = null,
    testTag: String? = null,
    /** The dialog's registered node, where its board registers one; it names its parts `title` and `body`. */
    node: DataNode? = null,
    /**
     * Where the dialog lands its opening focus on its title (EraseConfirm.md,
     * SignOutConfirm.md, ChangeHandleConfirm.md: "focus lands on the title"):
     * the title then reads as the heading it is and takes focus.
     */
    titleFocus: FocusRequester? = null,
    /**
     * Where the dialog's body scrolls alone once its text is taller than the
     * screen, the title and the actions standing fixed (HelpDialog.md: "the
     * dialog's body scrolls while its title and Close stay fixed").
     */
    scrollBody: Boolean = false,
    /** How one paragraph is drawn; the house default keeps a name in it whole. */
    paragraph: @Composable (String) -> Unit = { DialogParagraph(it) },
    /**
     * A part that is not words, between the body and [extra] (JoinPrompt.jsx's
     * `step`): the key step of `Sign out without a backup?`. A dialog that
     * carries one keeps the inset above and below too and scrolls whole
     * inside it, so every answer stays within reach.
     */
    step: (@Composable () -> Unit)? = null,
    /**
     * Keeps the dialog's window out of screenshots and the recents thumbnail.
     * The dialog is a window of its own, so it says so itself
     * (`SecureFlagPolicy`) and does not rest on its host's flag.
     */
    secure: Boolean = false,
    /**
     * THREE ANSWERS STAND ONE PER ROW, end-aligned, in their order (JoinPrompt.jsx's
     * `stacked`; ShowSensitiveConfirm.md: "as every dialog with three answers
     * stands them"). Two keep the row and its wrap.
     */
    stacked: Boolean = false,
    /** A last line under the actions (JoinPrompt.jsx's `foot`): the guest's ask carries the legal doors there. */
    foot: (@Composable () -> Unit)? = null,
) {
    BasicAlertDialog(
        onDismissRequest = onScrimPress,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            securePolicy = if (secure) SecureFlagPolicy.SecureOn else SecureFlagPolicy.Inherit,
        ),
        modifier = Modifier.padding(horizontal = DialogInset, vertical = if (step != null) DialogInset else 0.dp),
    ) {
        DialogScrim()
        Surface(
            shape = MaterialTheme.shapes.extraLarge,
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
            contentColor = MaterialTheme.colorScheme.onSurface,
            modifier = modifier
                .widthIn(max = DialogMaxWidth)
                .fillMaxWidth()
                // The dialog is named by its title (`aria-label = title`).
                .semantics { paneTitle = title }
                .then(if (node == null && testTag != null) Modifier.testTag(testTag) else Modifier)
                .dataNode(node),
        ) {
            Column(modifier = wholeScroll(step != null).padding(Space.x6)) {
                DialogTitle(title, titleFocus, node)
                DialogParts(paragraphs, paragraph, node?.div("body"), bodyScroll(scrollBody), step, extra)
                DialogActions(stacked, actions)
                foot?.invoke()
            }
        }
    }
}

/** The title: a heading taking the opening focus where the dialog asks for it. */
@Composable
private fun DialogTitle(title: String, titleFocus: FocusRequester?, node: DataNode?) {
    // TEXT THAT WRAPS (NamesLong.md; `DialogSurface`, JoinPrompt.jsx): a
    // handle in the title or a paragraph is one unit, whole on its line or
    // end-cut past a full one.
    NameInText(
        text = title,
        style = MaterialTheme.typography.headlineSmall,
        modifier = Modifier
            // A block across the surface, as the master's heading is.
            .fillMaxWidth()
            .then(
                if (titleFocus != null) {
                    Modifier.semantics { heading() }.focusRequester(titleFocus).focusable()
                } else {
                    Modifier
                },
            )
            .dataNode(node?.div("title")),
    )
}

/**
 * What stands between the title and the actions, 16 apart: the paragraphs,
 * then [step] where the dialog carries one, then [extra]. Without a step the
 * extra stands in the body itself.
 */
@Composable
private fun DialogParts(
    paragraphs: List<String>,
    paragraph: @Composable (String) -> Unit,
    body: DataNode?,
    scroll: Modifier,
    step: (@Composable () -> Unit)?,
    extra: (@Composable ColumnScope.() -> Unit)?,
) {
    // A window that is its title and its answers alone (ShowSensitiveConfirm.jsx) has no body.
    if (paragraphs.isEmpty() && step == null && extra == null) return
    Column(
        modifier = Modifier
            .padding(top = Space.x4)
            .then(scroll)
            .then(if (step == null) Modifier.dataNode(body) else Modifier),
        verticalArrangement = Arrangement.spacedBy(Space.x4),
    ) {
        if (step == null) {
            paragraphs.forEach { paragraph(it) }
        } else {
            Column(Modifier.dataNode(body), verticalArrangement = Arrangement.spacedBy(Space.x4)) {
                paragraphs.forEach { paragraph(it) }
            }
            step()
        }
        extra?.invoke(this)
    }
}

/**
 * The actions, end-aligned and 8 apart, 24 under what stands over them,
 * wrapping where they must, or one per row where [stacked].
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DialogActions(stacked: Boolean, actions: @Composable FlowRowScope.() -> Unit) {
    // THE DRAWN BOX IS THE LAYOUT'S (`cg-hit`, design/readme.md §10): the
    // pills stand `space-6` under the body and the padding under them, as
    // the master draws; Material's switch for its 48 reservation, the 48
    // target kept by Compose's pointer input.
    CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides Dp.Unspecified) {
        FlowRow(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = Space.x6),
            horizontalArrangement = Arrangement.spacedBy(Space.x2, Alignment.End),
            verticalArrangement = Arrangement.spacedBy(Space.x2),
            itemVerticalAlignment = Alignment.CenterVertically,
            maxItemsInEachRow = if (stacked) 1 else Int.MAX_VALUE,
            content = actions,
        )
    }
}

/** The whole surface's scroll, for a dialog that carries a step: `overflow-y: auto` in the master. */
@Composable
private fun wholeScroll(on: Boolean): Modifier =
    if (on) Modifier.verticalScroll(rememberScrollState()) else Modifier

/**
 * The body's scroll, where the dialog asks for one: weighted without fill, a
 * body that fits keeps its own height, and a taller one takes what the title
 * and the actions leave and scrolls inside it.
 */
@Composable
private fun ColumnScope.bodyScroll(on: Boolean): Modifier =
    if (on) Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()) else Modifier

/** A body paragraph: `body-medium` in the secondary ink, a name in it kept whole (NamesLong.md). */
@Composable
fun DialogParagraph(text: String, modifier: Modifier = Modifier) {
    NameInText(
        text = text,
        modifier = modifier,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

/**
 * `--scrim-dialog`: the dialog window's own dim, at the token's 50%. The
 * window is the dialog's own ([DialogWindowProvider], Compose's documented
 * handle on it); the platform default dim is the theme's, not the board's.
 */
@Composable
private fun DialogScrim() {
    val window = (LocalView.current.parent as? DialogWindowProvider)?.window ?: return
    SideEffect { window.setDimAmount(DIALOG_SCRIM_ALPHA) }
}

@ThemePreviews
@Composable
private fun DialogSurfacePreview() {
    Cogra2PreviewTheme {
        DialogSurface(
            title = "Remove this post?",
            paragraphs = listOf(
                "The words and pictures leave every reader's view.",
                "This is immediate and permanent.",
            ),
            onScrimPress = {},
            actions = {
                CograButton("Remove", {}, kind = ButtonKind.Text)
                CograButton("Keep it", {})
            },
        )
    }
}
