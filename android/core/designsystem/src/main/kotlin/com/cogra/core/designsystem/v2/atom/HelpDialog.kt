package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.cogra.core.designsystem.LocalShowExactValues
import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.core.designsystem.v2.compose.exactSpans
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.ThemePreviews

/**
 * The house explanation, behind a screen's one `?` (`HelpDialog` board).
 *
 * **At most one per screen** (design/readme.md §13): compose keeps captions
 * to one short line and the full explanation lives here — a plain dialog
 * with a title, at most two short paragraphs, and Close. Nothing else; a
 * help dialog that grows controls stops being help.
 *
 * It is a dialog rather than a sheet because it explains the screen behind
 * it rather than continuing it — the reader comes straight back.
 *
 * THE BOARD DRAWS IT ON `DialogSurface` (HelpDialog.jsx), so it stands on
 * [DialogSurface]: the 320 clamp, the body in the secondary ink, Close 24
 * under it. Its own two rules ride on top (HelpDialog.md):
 * - the body scrolls alone when its text is taller than the screen;
 * - on open, focus lands on the title (Compose's documented focus API,
 *   developer.android.com/develop/ui/compose/touch-input/focus/change-focus-behavior:
 *   a [FocusRequester] on the focusable heading). The dialog is its own
 *   window, so focus stays inside it until it closes, and the window below
 *   keeps the `?` it had focused, so focus is back there on close.
 */
@Composable
fun HelpDialog(
    title: String,
    paragraphs: List<String>,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    testTag: String? = null,
) {
    val titleFocus = remember { FocusRequester() }
    // `runCatching`: the request is dropped, not thrown, if the window is
    // not attached yet (the house pattern, SettingsOverlays.kt).
    LaunchedEffect(Unit) { runCatching { titleFocus.requestFocus() } }
    val showExact = LocalShowExactValues.current
    DialogSurface(
        title = title,
        paragraphs = paragraphs,
        onScrimPress = onClose,
        modifier = modifier,
        testTag = testTag,
        titleFocus = titleFocus,
        scrollBody = true,
        paragraph = { paragraph ->
            // Every text a `?` shows is selectable (design/readme.md §4, jakob
            // 2026-12-11, b2). A `cg-exact` tail paints in geek mode only; its
            // screen-reader twin says it either way.
            val (painted, spoken) = exactSpans(paragraph, showExact)
            SelectionContainer {
                Text(
                    text = painted,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = if (painted == spoken) {
                        Modifier
                    } else {
                        Modifier.semantics { contentDescription = spoken }
                    },
                )
            }
        },
        actions = {
            CograButton(
                text = "Close",
                onClick = onClose,
                testTag = testTag?.let { "${it}_close" },
                // The drawn pill stands `space-6` under the body, as the board draws it;
                // its 48 target is kept by the pointer input, not by a reservation.
                drawnBox = true,
            )
        },
    )
}

@ThemePreviews
@Composable
private fun HelpDialogPreview() {
    Cogra2PreviewTheme {
        HelpDialog(
            title = HelpTopic.HowSigningWorks.title,
            paragraphs = HelpTopic.HowSigningWorks.paragraphs,
            onClose = {},
        )
    }
}
