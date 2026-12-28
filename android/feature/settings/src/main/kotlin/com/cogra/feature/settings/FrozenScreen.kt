// THE TWO FROZEN SCREENS (AccountFrozen.md, AccountFrozenHold.md): what the
// holder of a frozen account sees, in place of the whole shell. One layout: the
// line, the key step where there is one, `Sign out`. The legal hold's screen is
// the same one with no key step, and says nothing that would tell the two apart.
//
// `Sign out` is where they part. Under an ordinary freeze it is Settings' own
// row, dialogs and all; under a legal hold it ends the session and clears
// nothing ([FrozenViewModel]).

package com.cogra.feature.settings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.CograSnackbarHost
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.KeyGate
import com.cogra.core.designsystem.LocalSnackbarHostState
import com.cogra.core.designsystem.NameInText
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.rememberKeyGate
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.domain.freeze.AccountFreeze

/** The screens' one registered root (`nodes.json` "AccountFrozen", "AccountFrozenHold"). */
private val FrozenPage = DataNode("frozen")

/** The step inside the sign-out dialog holds its key apart from the screen's: closing one forgets only its own. */
private const val DIALOG_KEY_HOLDER = "frozen.dialog"

@Composable
fun FrozenRoute(
    viewModel: FrozenViewModel = hiltViewModel(),
    settings: SettingsViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(state.freeze) {
        // A hold that lands over an open sign-out dialog closes it for good.
        if (state.freeze == AccountFreeze.HOLD) settings.closeSignOutAsks()
    }
    when (state.freeze) {
        AccountFreeze.ORDINARY -> OrdinaryFrozenRoute(settings)
        AccountFreeze.HOLD -> FrozenScreen(signingOut = state.signingOut, onLeave = viewModel::onSignOutHeld)
        null -> Unit
    }
}

@Composable
private fun OrdinaryFrozenRoute(
    settings: SettingsViewModel,
    keyHolder: KeyExportViewModel = hiltViewModel(),
    dialogKeyHolder: KeyExportViewModel = hiltViewModel(key = DIALOG_KEY_HOLDER),
) {
    val state by settings.state.collectAsStateWithLifecycle()
    val dialogKey by dialogKeyHolder.state.collectAsStateWithLifecycle()
    // The read `Sign out` decides its dialog from, as Settings takes it.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { settings.refresh() }
    val leaveFocus = remember { FocusRequester() }
    LaunchedEffect(settings.events) {
        settings.events.collect { event ->
            if (event == SettingsEvent.FocusSignOut) runCatching { leaveFocus.requestFocus() }
        }
    }
    FrozenScreen(
        signingOut = state.signingOut,
        onLeave = settings::onSignOut,
        leaveFocus = leaveFocus,
        keyStep = { FrozenKeyStep(keyHolder) },
    )
    // No other screen may stand here, so the recovery answer opens none.
    SignOutDialogs(
        state = state,
        actions = settingsActions(settings, SettingsDoors()),
        keyNotGiven = dialogKey.stand == KeyStepStand.NOT_GIVEN,
    ) {
        KeyStepRoute(SignOutDialogExport, dialogKeyHolder)
    }
}

/** The frozen screen's key step: the holder's key, or in its place the line that this phone holds none. */
@Composable
internal fun FrozenKeyStep(holder: KeyExportViewModel, keyGate: KeyGate = rememberKeyGate()) {
    KeyStepRoute(
        node = FrozenPage / "export",
        viewModel = holder,
        modifier = Modifier.padding(top = 32.dp),
        keyGate = keyGate,
        absent = { FrozenKeyAbsent() },
    )
}

/**
 * AccountFrozen.md:49, :53: a resting fact and no failed read, so it is quiet, in
 * the key step's lead voice, and announced politely when it comes to stand.
 */
@Composable
internal fun FrozenKeyAbsent() {
    Text(
        text = stringResource(R.string.frozen_key_absent),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .padding(top = 32.dp)
            .semantics { liveRegion = LiveRegionMode.Polite }
            .dataNode((FrozenPage / "keyAbsent").keyed("no-key-phone")),
    )
}

/**
 * The frozen line, [keyStep] under it, `Sign out`. The key step is a place that
 * gives nothing back, so `Sign out` acts as it reads whether or not the key was
 * unlocked or copied.
 */
@Composable
internal fun FrozenScreen(
    signingOut: Boolean,
    onLeave: () -> Unit,
    leaveFocus: FocusRequester = remember { FocusRequester() },
    keyStep: @Composable () -> Unit = {},
) {
    val snackbar = remember { SnackbarHostState() }
    val late = rememberParticiple(signingOut)
    Scaffold(
        modifier = Modifier.dataNodeSurface(),
        snackbarHost = { CograSnackbarHost(snackbar, testTag = "frozen_snackbar") },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 32.dp),
        ) {
            // The address is one unit with its full stop: it never stands on two lines.
            NameInText(
                text = stringResource(R.string.frozen_line, CONTACT_ADDRESS),
                modifier = Modifier.dataNode(FrozenPage / "line"),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurface,
                names = listOf(CONTACT_ADDRESS),
            )
            // The step's `Copied` is answered here: the shell and its snackbar do not stand.
            CompositionLocalProvider(LocalSnackbarHostState provides snackbar, content = keyStep)
            CograButton(
                text = stringResource(
                    if (late) R.string.settings_leaving_signing_out else R.string.settings_leaving_leave,
                ),
                onClick = onLeave,
                modifier = Modifier
                    .padding(top = 32.dp)
                    .fillMaxWidth()
                    .focusRequester(leaveFocus)
                    .dataNode(FrozenPage / "leave"),
            )
        }
    }
}
