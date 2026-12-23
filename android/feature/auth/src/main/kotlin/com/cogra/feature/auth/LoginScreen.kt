// SIGN IN (design/designs/canonical/screens/SignIn.jsx; behavior/SignIn.md):
// the signed-out entry, wearing the wash.

package com.cogra.feature.auth

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.CograPasswordField
import com.cogra.core.designsystem.v2.atom.CograTextField
import com.cogra.core.designsystem.v2.atom.EntrancePage
import com.cogra.core.designsystem.v2.atom.EntranceWayOut
import com.cogra.core.designsystem.v2.atom.LegalDoorsFoot
import com.cogra.core.designsystem.v2.atom.WaitingCommit
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.ErrorCode

/** Sign-in's registered prefix (`nodes.json` `signIn`). */
private val SIGN_IN = DataNode("signIn")

@Composable
fun LoginRoute(
    onForgotPassword: () -> Unit,
    onJoin: () -> Unit,
    onBrowse: () -> Unit,
    /** The sign-in is taken and its session stored. */
    onSignedIn: () -> Unit,
    onBack: (() -> Unit)? = null,
    viewModel: LoginViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(state.signedIn) { if (state.signedIn) onSignedIn() }
    LoginScreen(
        onBack = onBack,
        state = state,
        onEmailChange = viewModel::onEmailChange,
        onPasswordChange = viewModel::onPasswordChange,
        onForgetOnSignOutChange = viewModel::onForgetOnSignOutChange,
        onSubmit = viewModel::onSubmit,
        onForgotPassword = onForgotPassword,
        onJoin = onJoin,
        onBrowse = onBrowse,
    )
}

@Composable
fun LoginScreen(
    state: LoginUiState,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onForgetOnSignOutChange: (Boolean) -> Unit,
    onSubmit: () -> Unit,
    onForgotPassword: () -> Unit,
    onJoin: () -> Unit,
    onBrowse: () -> Unit,
    /**
     * Null draws no arrow: sign-in is the signed-out root, and a root has
     * nothing behind it (SignIn.md:97). The board's arrow is for the visitor
     * who reached it from somewhere.
     */
    onBack: (() -> Unit)? = null,
) {
    // SignIn.md:83 — every way out refuses a press, undimmed, from 200ms after
    // the press of Sign in until its answer. System Back is one where the
    // arrow is; from the first screen it leaves the app, which nothing holds.
    val held = rememberParticiple(state.inProgress)
    val unlessHeld: (() -> Unit) -> () -> Unit = { leave -> { if (!held) leave() } }
    BackHandler(enabled = held && onBack != null) {}
    EntrancePage(
        node = SIGN_IN,
        title = stringResource(R.string.login_title),
        onBack = onBack?.let(unlessHeld),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = Space.x8),
            verticalArrangement = Arrangement.spacedBy(Space.x4),
        ) {
            Credentials(state, onEmailChange, onPasswordChange, onSubmit)
            ForgetOnSignOutRow(
                checked = state.forgetOnSignOut,
                onCheckedChange = onForgetOnSignOutChange,
                testTag = (SIGN_IN / "forget").tag,
            )
            Fault(state)
            WaitingCommit(
                label = stringResource(R.string.login_submit),
                reason = null,
                spokenReason = stringResource(R.string.login_waiting),
                waiting = state.waiting,
                onCommit = onSubmit,
                inFlight = state.inProgress,
                inFlightLabel = stringResource(R.string.login_in_flight),
                node = SIGN_IN / "commit",
            )
        }
        Column(
            Modifier
                .fillMaxWidth()
                .padding(top = Space.x6),
        ) {
            EntranceWayOut(stringResource(R.string.login_forgot), unlessHeld(onForgotPassword), "login_forgot")
            EntranceWayOut(stringResource(R.string.login_join), unlessHeld(onJoin), (SIGN_IN / "invite").tag)
            EntranceWayOut(stringResource(R.string.login_browse), unlessHeld(onBrowse), "login_browse")
        }
        LegalDoorsFoot(SIGN_IN / "legal", everyReader = true, held = held)
    }
}

@Composable
private fun Credentials(
    state: LoginUiState,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onSubmit: () -> Unit,
) {
    // The `email` kind on a credential form: the email keyboard, and the
    // address is the account's username to autofill.
    CograTextField(
        value = state.email,
        onValueChange = onEmailChange,
        label = stringResource(R.string.login_email),
        keyboardOptions = KeyboardOptions(
            capitalization = KeyboardCapitalization.None,
            autoCorrectEnabled = false,
            keyboardType = KeyboardType.Email,
            imeAction = ImeAction.Next,
        ),
        contentType = ContentType.Username,
        testTag = "login_email",
    )
    CograPasswordField(
        value = state.password,
        onValueChange = onPasswordChange,
        label = stringResource(R.string.login_password),
        onImeAction = { if (state.canSubmit) onSubmit() },
        node = SIGN_IN / "password",
    )
}

/** The one line above Sign in, which stays, the retry (SignIn.md:69-77). */
@Composable
private fun Fault(state: LoginUiState) {
    val line = when {
        state.error != null -> state.error.loginMessage()
        // Also the device lock's leg, which keeps the session for this retry.
        state.transportFailed -> R.string.login_no_answer
        else -> return
    }
    Text(
        text = stringResource(line),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.error,
        modifier = Modifier
            .fillMaxWidth()
            .semantics { liveRegion = LiveRegionMode.Polite }
            .dataNode(SIGN_IN / "fault"),
    )
}

private fun ErrorCode.loginMessage(): Int = when (this) {
    ErrorCode.INVALID_CREDENTIALS -> R.string.login_invalid_credentials
    ErrorCode.RATE_LIMITED -> R.string.error_rate_limited
    else -> R.string.login_not_through
}
