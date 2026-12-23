// The frozen account's screen: no tab owns it and nothing stands beneath it, so
// system Back leaves the app, as from any root.

package com.cogra.app.navigation

import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.snapshotFlow
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import com.cogra.feature.settings.FrozenRoute

/** The two frozen screens (AccountFrozen.md, AccountFrozenHold.md), one destination: the freeze's kind says which. */
internal fun NavGraphBuilder.frozenAccount() {
    composable<Frozen> { FrozenRoute() }
}

/**
 * While the account is frozen nothing of the shell answers: what its snackbar
 * was asked to say goes unsaid, and is not said when the freeze ends either.
 */
@Composable
internal fun SilenceWhileFrozen(frozen: Boolean, snackbar: SnackbarHostState) {
    LaunchedEffect(frozen, snackbar) {
        if (frozen) snapshotFlow { snackbar.currentSnackbarData }.collect { it?.dismiss() }
    }
}
