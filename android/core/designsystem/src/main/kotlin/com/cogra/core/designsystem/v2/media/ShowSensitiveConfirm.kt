package com.cogra.core.designsystem.v2.media

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.res.stringResource
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.R
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.DialogSurface
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.ThemePreviews

private val Dialog = DataNode("feed.dialog")

/**
 * A MEMBER'S QUESTION BEFORE A VEIL LIFTS (ShowSensitiveConfirm.jsx, .md): the
 * title and three answers, one per row, `Show` the filled one. The same window
 * over every veil, in the app's theme. The scrim and Back answer Cancel, and
 * focus lands on the title.
 */
@Composable
fun ShowSensitiveConfirm(onCancel: () -> Unit, onShow: () -> Unit, onAlwaysShow: () -> Unit) {
    val titleFocus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { titleFocus.requestFocus() } }
    DialogSurface(
        title = stringResource(R.string.show_sensitive_title),
        paragraphs = emptyList(),
        onScrimPress = onCancel,
        node = Dialog,
        titleFocus = titleFocus,
        stacked = true,
        actions = {
            CograButton(
                text = stringResource(R.string.show_sensitive_cancel),
                onClick = onCancel,
                kind = ButtonKind.Text,
                testTag = Dialog.div("cancel").tag,
            )
            CograButton(
                text = stringResource(R.string.show_sensitive_show),
                onClick = onShow,
                testTag = Dialog.div("show").tag,
            )
            CograButton(
                text = stringResource(R.string.show_sensitive_always),
                onClick = onAlwaysShow,
                kind = ButtonKind.Text,
                testTag = Dialog.div("always").tag,
            )
        },
    )
}

@ThemePreviews
@Composable
private fun ShowSensitiveConfirmPreview() {
    Cogra2PreviewTheme { ShowSensitiveConfirm(onCancel = {}, onShow = {}, onAlwaysShow = {}) }
}
