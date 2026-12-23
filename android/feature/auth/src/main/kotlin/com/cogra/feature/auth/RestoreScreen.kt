// Restore (`_shared.jsx` `RestoreBody`, `Restore.md`): the recovery code
// opens the account's backup on this device. The board registers no
// data-node, so the tags here are the screen's own.

package com.cogra.feature.auth

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.R as DesignR
import com.cogra.core.designsystem.RecoveryCodeKeyboardOptions
import com.cogra.core.designsystem.v2.atom.CograTextField
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.core.designsystem.v2.atom.WaitingCommit
import com.cogra.domain.identity.HoldAnswer
import com.cogra.domain.identity.RestoreResult

@Composable
fun RestoreRoute(
    onRestored: () -> Unit,
    onBack: () -> Unit,
    viewModel: RestoreViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(state.restored) {
        if (state.restored) onRestored()
    }
    RestoreScreen(
        state = state,
        onCodeChange = viewModel::onCodeChange,
        onForgetOnSignOutChange = viewModel::onForgetOnSignOutChange,
        onSubmit = viewModel::onSubmit,
        onBack = onBack,
    )
}

@Composable
fun RestoreScreen(
    state: RestoreUiState,
    onCodeChange: (String) -> Unit,
    onForgetOnSignOutChange: (Boolean) -> Unit,
    onSubmit: () -> Unit,
    onBack: () -> Unit = {},
) {
    // Restore.md:49 — the ways out refuse a press, undimmed, while the restore waits.
    BackHandler(enabled = state.held) {}
    Scaffold(
        topBar = { PageHeader(onBack = { if (!state.held) onBack() }, testTag = "restore_header") },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 32.dp),
        ) {
            Text(
                text = stringResource(R.string.restore_title),
                style = MaterialTheme.typography.headlineSmall,
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics { heading() },
            )
            Spacer(Modifier.height(32.dp))
            CodeField(state, onCodeChange, onSubmit)
            Spacer(Modifier.height(16.dp))
            ForgetOnSignOutRow(
                checked = state.forgetOnSignOut,
                onCheckedChange = onForgetOnSignOutChange,
                testTag = "restore_dont_remember",
            )
            Spacer(Modifier.height(16.dp))
            RestoreCommit(state, onSubmit)
            Text(
                text = stringResource(R.string.restore_note),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 24.dp),
            )
        }
    }
}

/** The code's field, wearing the two lines that are about the code itself (Restore.md:27-31). */
@Composable
private fun CodeField(state: RestoreUiState, onCodeChange: (String) -> Unit, onSubmit: () -> Unit) {
    val line = when (state.result) {
        is RestoreResult.MalformedCode -> R.string.restore_malformed
        RestoreResult.WrongCode -> R.string.restore_wrong_code
        else -> null
    }
    CograTextField(
        value = state.code,
        onValueChange = onCodeChange,
        label = stringResource(R.string.restore_code),
        placeholder = stringResource(R.string.restore_code_shape),
        error = line?.let { stringResource(it) },
        monospace = true,
        keyboardOptions = RecoveryCodeKeyboardOptions.copy(imeAction = ImeAction.Go),
        keyboardActions = KeyboardActions(onGo = { onSubmit() }),
        testTag = "restore_code",
    )
}

/** The commit, its own lines above it, itself the retry (Restore.md:33-37). */
@Composable
private fun RestoreCommit(state: RestoreUiState, onSubmit: () -> Unit) {
    val line = when (val result = state.result) {
        RestoreResult.NoBackup -> R.string.restore_no_backup
        is RestoreResult.Failed -> result.line()
        else -> state.lockFault?.line()
    }
    WaitingCommit(
        label = stringResource(R.string.restore_submit),
        // Restore.md:55 — no line above the button: what it waits for is spoken alone.
        reason = null,
        spokenReason = stringResource(R.string.restore_waiting),
        waiting = state.code.isEmpty(),
        onCommit = onSubmit,
        inFlight = state.held,
        inFlightLabel = stringResource(R.string.restore_in_flight),
        fault = line?.let { stringResource(it) },
        faultTestTag = "restore_fault",
        node = DataNode("restore_submit"),
    )
}

/** Why no device lock is held, on the lines the page already has. */
private fun HoldAnswer.Reason.line(): Int = when (this) {
    // Restore.md:37.
    HoldAnswer.Reason.LIMITED -> DesignR.string.limit_reached_for_now
    // Restore.md:35.
    HoldAnswer.Reason.REFUSED -> R.string.restore_not_through
    // Restore.md:33's words. No rule words a lock without an answer: with the owner (design seam 831).
    HoldAnswer.Reason.NO_ANSWER -> R.string.restore_no_answer
}

/**
 * A server that answered without a backup to read reaches the restore as an
 * `IllegalStateException` (`ActorRestorer.restore`); any other cause is a call
 * that got no answer.
 */
private fun RestoreResult.Failed.line(): Int =
    if (cause is IllegalStateException) R.string.restore_not_through else R.string.restore_no_answer

