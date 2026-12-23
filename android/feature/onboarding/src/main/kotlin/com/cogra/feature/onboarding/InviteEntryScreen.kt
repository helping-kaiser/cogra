// THE INVITE DOOR (design/designs/canonical/screens/InviteEntry.jsx and
// JoinInvalid.jsx; behavior/InviteEntry.md, JoinInvalid.md): paste an
// invite link to start an application.
//
// ONE DOOR, TWO HEADS. A link read and refused as unusable brings the same
// field and the same ways out back under JoinInvalid's heading and
// paragraph, so a different link can be pasted right there.

package com.cogra.feature.onboarding

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.atom.CograTextField
import com.cogra.core.designsystem.v2.atom.EntrancePage
import com.cogra.core.designsystem.v2.atom.EntranceWayOut
import com.cogra.core.designsystem.v2.atom.LegalDoorsFoot
import com.cogra.core.designsystem.v2.atom.WaitingCommit
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.domain.InviterView

/**
 * The door's registered prefix (`nodes.json`), which its unusable reading
 * (`JoinInvalid`) wears too.
 */
val INVITE_ENTRY = DataNode("inviteEntry")

@Composable
fun InviteEntryRoute(
    /** A link opened from outside the app, its id already extracted. */
    arrivalInviteId: String?,
    /** The form found its link spent: the door opens in its unusable reading. */
    openedInvalid: Boolean,
    onJoin: (inviteId: String, inviter: InviterView) -> Unit,
    onDeadArrival: () -> Unit,
    onSignIn: () -> Unit,
    onBrowseFeed: () -> Unit,
    onBack: () -> Unit,
    viewModel: InviteEntryViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(arrivalInviteId) {
        arrivalInviteId?.let(viewModel::onArrival)
    }
    LaunchedEffect(state.exit) {
        when (val exit = state.exit) {
            is InviteEntryExit.Join -> onJoin(exit.inviteId, exit.inviter)
            InviteEntryExit.DeadArrival -> onDeadArrival()
            null -> return@LaunchedEffect
        }
        viewModel.onExitConsumed()
    }
    InviteEntryScreen(
        state = state.copy(invalid = state.invalid || openedInvalid),
        onInputChange = viewModel::onInputChange,
        onContinue = viewModel::onContinue,
        onSignIn = onSignIn,
        onBrowseFeed = onBrowseFeed,
        onBack = onBack,
    )
}

@Composable
fun InviteEntryScreen(
    state: InviteEntryUiState,
    onInputChange: (String) -> Unit,
    onContinue: () -> Unit,
    onSignIn: () -> Unit,
    onBrowseFeed: () -> Unit,
    onBack: () -> Unit = {},
) {
    // InviteEntry.md:33, JoinInvalid.md:39 — every way out refuses a press,
    // undimmed, from 200ms after the press of Continue until its answer.
    val held = rememberParticiple(state.inFlight)
    val unlessHeld: (() -> Unit) -> () -> Unit = { leave -> { if (!held) leave() } }
    // System Back opens what the arrow links to, never the history
    // (InviteEntry.md:41, JoinInvalid.md:43).
    BackHandler(onBack = unlessHeld(onBack))
    EntrancePage(
        node = INVITE_ENTRY,
        onBack = unlessHeld(onBack),
        title = stringResource(if (state.invalid) R.string.invite_invalid_title else R.string.invite_title),
        lead = stringResource(if (state.invalid) R.string.invite_invalid_lead else R.string.invite_lead),
    ) {
        Spacer(Modifier.height(32.dp))
        CograTextField(
            value = state.input,
            onValueChange = onInputChange,
            label = stringResource(R.string.invite_input),
            error = if (state.notALink) stringResource(R.string.invite_not_a_link) else null,
            // The `url` kind (TextField.prompt.md): the URL keyboard, no caps
            // or correction; the last field's return key submits.
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.None,
                autoCorrectEnabled = false,
                keyboardType = KeyboardType.Uri,
                imeAction = ImeAction.Go,
            ),
            keyboardActions = KeyboardActions(onGo = { if (!state.waiting) onContinue() }),
            node = INVITE_ENTRY / "link",
        )
        Spacer(Modifier.height(24.dp))
        WaitingCommit(
            label = stringResource(R.string.invite_continue),
            reason = null,
            spokenReason = stringResource(R.string.invite_waiting),
            waiting = state.waiting,
            onCommit = onContinue,
            inFlight = state.inFlight,
            inFlightLabel = stringResource(R.string.invite_continuing),
            fault = when {
                state.noAnswer -> stringResource(R.string.entry_no_answer)
                state.notThrough -> stringResource(R.string.entry_not_through)
                else -> null
            },
            faultTestTag = (INVITE_ENTRY / "fault").tag,
            node = INVITE_ENTRY / "commit",
        )
        Spacer(Modifier.height(24.dp))
        EntranceWayOut(
            text = stringResource(R.string.entry_sign_in),
            onClick = unlessHeld(onSignIn),
            testTag = (INVITE_ENTRY / "signInDoor").tag,
        )
        EntranceWayOut(
            text = stringResource(R.string.invite_browse),
            onClick = unlessHeld(onBrowseFeed),
            testTag = (INVITE_ENTRY / "browse").tag,
        )
        LegalDoorsFoot(INVITE_ENTRY / "legal", everyReader = true, held = held)
    }
}
