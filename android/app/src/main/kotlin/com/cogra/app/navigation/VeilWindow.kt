// The shell's one gate before every sensitive veil (ShowSensitiveConfirm.md;
// GuestGate.md): a member meets the window, a guest the join ask, and nobody
// is answered while the session is still resolving.

package com.cogra.app.navigation

import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.NodeSnackbarVisuals
import com.cogra.core.designsystem.v2.media.CoverKind
import com.cogra.core.designsystem.v2.media.CoversSurface
import com.cogra.core.designsystem.v2.media.LocalAlwaysUnveil
import com.cogra.core.designsystem.v2.media.ShowSensitiveConfirm
import com.cogra.core.designsystem.v2.media.VeilFaultVoices
import com.cogra.core.designsystem.v2.media.VeilGate
import com.cogra.core.designsystem.R as DesignR

/** The window over one screen, for one account; what it was asked is held only while it stands. */
@Stable
internal class VeilWindow(private val signedIn: Boolean?, private val onJoin: () -> Unit) : VeilGate {

    /** One veil's question. */
    class Ask(val unveil: () -> Unit, val returnFocus: () -> Unit)

    var asked by mutableStateOf<Ask?>(null)
        private set

    override fun ask(unveil: () -> Unit, returnFocus: () -> Unit) {
        when (signedIn) {
            true -> asked = Ask(unveil, returnFocus)

            false -> onJoin()

            // The session is still being read: neither answer is known yet.
            null -> Unit
        }
    }

    /** Takes the question off the screen, and hands it back to be answered once. */
    fun close(): Ask? = asked.also { asked = null }
}

/**
 * The window as it stands over [screen] for [account]. It is kept under
 * everything it may not outlive: another screen, another account, a session
 * that ended or a switch turned on elsewhere starts it anew, with nothing
 * asked. Never saved: a transient never comes back (design/readme.md §13).
 */
@Composable
internal fun rememberVeilWindow(
    signedIn: Boolean?,
    account: String?,
    screen: String?,
    onJoin: () -> Unit,
): VeilWindow {
    val always = LocalAlwaysUnveil.current
    return remember(signedIn, account, screen, always) { VeilWindow(signedIn, onJoin) }
}

/** Draws the window while something is asked, and stops the clips beneath it. */
@Composable
internal fun VeilWindowHost(window: VeilWindow, onAlwaysShow: () -> Unit) {
    CoversSurface(open = window.asked != null, kind = CoverKind.Suspend)
    if (window.asked == null) return
    ShowSensitiveConfirm(
        onCancel = { window.close()?.returnFocus?.invoke() },
        onShow = { window.close()?.unveil?.invoke() },
        onAlwaysShow = {
            window.close()?.let { ask ->
                ask.unveil()
                onAlwaysShow()
            }
        },
    )
}

/**
 * Says a switch that did not turn on, with its Retry, on the topmost surface's
 * own host ([VeilFaultVoices]) or the shell's; it follows when that surface
 * goes, so the failure is never left behind a closed sheet.
 */
@Composable
internal fun VeilFailureLine(model: VeilGateViewModel, voices: VeilFaultVoices, shell: SnackbarHostState) {
    val failure by model.failure.collectAsStateWithLifecycle()
    val host = voices.top ?: shell
    val line = NodeSnackbarVisuals(
        message = stringResource(DesignR.string.row_line_didnt_go_through),
        node = DataNode("feed.snackbar"),
        actionLabel = stringResource(DesignR.string.row_line_retry),
        error = true,
    )
    LaunchedEffect(failure, host) {
        if (failure == null) return@LaunchedEffect
        when (host.showSnackbar(line)) {
            SnackbarResult.ActionPerformed -> model.onAlwaysShow()
            SnackbarResult.Dismissed -> model.onFailureDismissed()
        }
    }
}
