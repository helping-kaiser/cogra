package com.cogra.core.designsystem.v2.media

import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.focus.FocusRequester

/**
 * THE ONE DOOR THROUGH EVERY SENSITIVE VEIL (ShowSensitiveConfirm.md: "NEVER
 * anything unveils before an answer"). A veil never lifts itself: its tap asks
 * the gate, and the gate lifts it, or does not. The app shell stands the one
 * gate for every screen, so no host decides who may look.
 */
fun interface VeilGate {
    /**
     * A veil was tapped. [unveil] lifts it; [returnFocus] hands focus back to
     * the control that asked, for a window closed without an answer.
     */
    fun ask(unveil: () -> Unit, returnFocus: () -> Unit)
}

/**
 * The gate the app shell stands. With none (a preview, a screen composed alone
 * in a test) a veil lifts at its tap: nothing there knows who is reading.
 */
val LocalVeilGate = compositionLocalOf<VeilGate?> { null }

/**
 * What a veil's tap does: the gate's question, else the reveal itself. The
 * reveal is taken as it stands AT THE TAP, so a window open while the screen
 * recomposes still answers for the post it was opened on.
 */
@Composable
internal fun rememberVeilTap(onReveal: () -> Unit, asker: FocusRequester): () -> Unit {
    val gate = LocalVeilGate.current
    return remember(gate, onReveal, asker) {
        {
            if (gate == null) {
                onReveal()
            } else {
                gate.ask(unveil = onReveal, returnFocus = { runCatching { asker.requestFocus() } })
            }
        }
    }
}

/**
 * WHERE THE SHELL SAYS THAT `Always show` DID NOT GO THROUGH. The shell's own
 * snackbar host stands under a sheet's window and is not drawn over the
 * stream, so a surface with a host of its own offers it ([VeilFaultsSpeakOn])
 * and the topmost one speaks.
 */
@Stable
class VeilFaultVoices {
    private val offered = mutableStateListOf<SnackbarHostState>()

    /** The host raised last, which is the one on top; null where only the shell's own stands. */
    val top: SnackbarHostState? get() = offered.lastOrNull()

    internal fun offer(host: SnackbarHostState) {
        offered += host
    }

    internal fun withdraw(host: SnackbarHostState) {
        offered -= host
    }
}

val LocalVeilFaultVoices = staticCompositionLocalOf<VeilFaultVoices?> { null }

/** Offers [host] to the gate for as long as this surface stands. */
@Composable
fun VeilFaultsSpeakOn(host: SnackbarHostState) {
    val voices = LocalVeilFaultVoices.current ?: return
    DisposableEffect(voices, host) {
        voices.offer(host)
        onDispose { voices.withdraw(host) }
    }
}
