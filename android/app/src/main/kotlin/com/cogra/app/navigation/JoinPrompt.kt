// THE JOIN-OR-SIGN-IN ASK (`core/JoinPrompt.jsx`; GuestGate.md): what a guest
// meets wherever an act needs an account. It asks, never bounces, over
// whichever screen the reader is on.

package com.cogra.app.navigation

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.withResumed
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import com.cogra.app.R
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.DialogSurface
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoors
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.core.designsystem.v2.token.Space

/** The ask's registered prefix (`nodes.json` `GuestGate`). */
private val GuestGate = DataNode("guestGate")

/**
 * The ask while [state] holds it up, and its return: a legal page opened from
 * its line gives the reader back the screen beneath with the ask over it, by
 * the page's arrow and by system Back alike (GuestGate.md:35).
 */
@Composable
internal fun JoinPromptHost(
    state: ShellState,
    navController: NavController,
    signedIn: Boolean?,
    entry: NavBackStackEntry?,
) {
    LaunchedEffect(state.askOver, signedIn, entry) {
        val over = state.askOver ?: return@LaunchedEffect
        if (signedIn == true) {
            state.askOver = null
        } else if (entry?.id == over) {
            // Resumed once the page has gone, so whatever the screen itself wears stands beneath the ask.
            entry.lifecycle.withResumed {
                state.askOver = null
                state.joinPrompt = true
            }
        }
    }
    if (!state.joinPrompt) return
    JoinPrompt(
        onDismiss = { state.joinPrompt = false },
        onSignIn = {
            state.joinPrompt = false
            navController.navigate(Login)
        },
        onOpenLegal = { page ->
            val over = navController.currentBackStackEntry?.id
            navController.openFromLegalDoors(page)
            // A press the shell did not take leaves the ask as it stands.
            if (navController.currentBackStackEntry?.id != over) {
                state.askOver = over
                state.joinPrompt = false
            }
        },
    )
}

/**
 * `Keep browsing` stands first and `Sign in or join` is the filled answer; the
 * legal doors are the last line under them (GuestGate.md:17, :33).
 */
@Composable
private fun JoinPrompt(onDismiss: () -> Unit, onSignIn: () -> Unit, onOpenLegal: (LegalDoorPage) -> Unit) {
    DialogSurface(
        title = stringResource(R.string.join_prompt_title),
        paragraphs = listOf(stringResource(R.string.join_prompt_body)),
        onScrimPress = onDismiss,
        testTag = "join_prompt",
        actions = {
            CograButton(
                text = stringResource(R.string.join_prompt_dismiss),
                onClick = onDismiss,
                kind = ButtonKind.Text,
                testTag = "join_prompt_dismiss",
            )
            CograButton(
                text = stringResource(R.string.join_prompt_signin),
                onClick = onSignIn,
                testTag = "join_prompt_signin",
            )
        },
        foot = {
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut = true, onOpen = onOpenLegal)) {
                LegalDoors(GuestGate / "legal", Modifier.fillMaxWidth().padding(top = Space.x2))
            }
        },
    )
}
