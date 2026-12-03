// The recovery-code flows Settings' Recovery code row opens.
//
// DRIFT (the YourKey-and-backup-replacement packet): `SettingsBackup`,
// `SettingsBackupNone` and their states are that packet's boards. Until
// it lands, this INTERIM route holds the backup surface the page used to
// carry inline — enable late or replace the code — moved off the page
// unchanged, so the rebuilt page keeps every door it had.

package com.cogra.feature.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.CograSnackbarHost
import com.cogra.core.designsystem.KeyGate
import com.cogra.core.designsystem.RecoveryCodeBackRefusal
import com.cogra.core.designsystem.RecoveryCodeConfirm
import com.cogra.core.designsystem.rememberKeyGate
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.identity.BackupManager
import com.cogra.domain.identity.UnconfirmedBackup
import com.cogra.domain.identity.recoveryCodePrefixDiverged
import com.cogra.domain.identity.recoveryCodeTypedBack
import com.cogra.domain.store.IdentityStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class BackupUiState(
    val actorPresent: Boolean = false,
    val busy: Boolean = false,
    /** A fresh backup code to display exactly once; never persisted. */
    val newBackupCode: String? = null,
    /** `I've written it down` is running; a second press is refused (RecoveryCode.md:31). */
    val confirming: Boolean = false,
    /** The press did not get the new backup onto the server; the code stays (RecoveryCode.md:39). */
    val notSent: Boolean = false,
    /** The server refused the press's upload; the code stays (RecoveryCode.md:41). */
    val notThrough: Boolean = false,
    /** The new backup landed: Settings opens with its snackbar (RecoveryCode.md:35). */
    val backedUp: Boolean = false,
    /** One-shot snackbar fault; consumed after display. */
    val fault: ErrorCode? = null,
    val transportFault: Boolean = false,
)

/**
 * Enable late or replace the code. The new code is made and shown with
 * nothing sent; only its typed-back `I've written it down` uploads it, so
 * a screen left any other way — the app killed, the task swiped away —
 * leaves the old backup and the old code exactly as they were
 * (SettingsBackup.md:35). The code lives only in this ViewModel, never in
 * saved state.
 */
@HiltViewModel
class BackupViewModel @Inject constructor(
    private val backup: BackupManager,
    private val identity: IdentityStore,
) : ViewModel() {
    private val _state = MutableStateFlow(BackupUiState())
    val state = _state.asStateFlow()

    /** The shown code's blob, until the press lands it. */
    private var unconfirmed: UnconfirmedBackup? = null

    init {
        viewModelScope.launch {
            val present = identity.actorSeed() != null
            _state.update { it.copy(actorPresent = present) }
        }
    }

    /** Make the new code and show it; nothing leaves the device yet. */
    fun onCreateBackup() {
        if (_state.value.busy || _state.value.newBackupCode != null) return
        _state.update { it.copy(busy = true, fault = null, transportFault = false) }
        viewModelScope.launch {
            when (val outcome = backup.makeCode()) {
                is Outcome.Success -> {
                    unconfirmed = outcome.value
                    _state.update { it.copy(busy = false, newBackupCode = outcome.value.code) }
                }
                is Outcome.Refused -> _state.update { it.copy(busy = false, fault = outcome.errors.first().code) }
                is Outcome.Failed -> _state.update { it.copy(busy = false, transportFault = true) }
            }
        }
    }

    /** `I've written it down`, the new code typed back: the new backup uploads (RecoveryCode.md:35). */
    fun onBackupCodeSaved() {
        val code = unconfirmed ?: return
        if (_state.value.confirming) return
        _state.update { it.copy(confirming = true, notSent = false, notThrough = false) }
        viewModelScope.launch {
            when (backup.upload(code)) {
                is Outcome.Success -> {
                    unconfirmed = null
                    _state.update { it.copy(confirming = false, backedUp = true) }
                }
                is Outcome.Refused -> _state.update { it.copy(confirming = false, notThrough = true) }
                is Outcome.Failed -> _state.update { it.copy(confirming = false, notSent = true) }
            }
        }
    }

    fun onFaultShown() = _state.update { it.copy(fault = null, transportFault = false) }
}

@Composable
fun BackupRoute(
    onBack: () -> Unit,
    onExportKey: () -> Unit,
    /** The new backup landed: Settings opens and says [notice] (RecoveryCode.md:35). */
    onDone: (notice: String) -> Unit,
    /** The deletion band under the header, while a confirmed deletion runs its grace. */
    deletionBand: @Composable () -> Unit = {},
    viewModel: BackupViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val notice = stringResource(R.string.settings_backup_backed_up)
    LaunchedEffect(state.backedUp) { if (state.backedUp) onDone(notice) }
    BackupScreen(
        state = state,
        onBack = onBack,
        onCreateBackup = viewModel::onCreateBackup,
        onBackupCodeSaved = viewModel::onBackupCodeSaved,
        onExportKey = onExportKey,
        onFaultShown = viewModel::onFaultShown,
        deletionBand = deletionBand,
    )
}

@Composable
fun BackupScreen(
    state: BackupUiState,
    onBack: () -> Unit,
    onCreateBackup: () -> Unit,
    onBackupCodeSaved: () -> Unit,
    onExportKey: () -> Unit,
    onFaultShown: () -> Unit,
    keyGate: KeyGate = rememberKeyGate(),
    deletionBand: @Composable () -> Unit = {},
) {
    val snackbar = remember { SnackbarHostState() }
    val faultText = when {
        state.transportFault -> stringResource(R.string.error_transport)
        state.fault != null -> stringResource(R.string.error_generic)
        else -> null
    }
    LaunchedEffect(faultText) {
        if (faultText != null) {
            snackbar.showSnackbar(faultText)
            onFaultShown()
        }
    }
    // A new code reveals a secret that will replace the old backup, so the
    // phone confirms who is holding it first.
    val gate = rememberKeyGateRunner(keyGate)
    val replaceSubtitle = stringResource(R.string.key_gate_replace)
    KeyGateWarning(gate)
    // While the code shows, the typed-back confirmation is the only way out:
    // the header offers none and Back is answered (RecoveryCode.md:9, :11, :13).
    if (state.newBackupCode != null) RecoveryCodeBackRefusal(snackbar)
    Scaffold(
        topBar = {
            Column {
                PageHeader(
                    title = stringResource(R.string.settings_backup),
                    onBack = onBack.takeIf { state.newBackupCode == null },
                    backContentDescription = stringResource(R.string.back_to_settings),
                    testTag = "settings_backup_header",
                )
                // Directly under the pinned header (FeedDeleting.md:5).
                deletionBand()
            }
        },
        snackbarHost = { CograSnackbarHost(snackbar, testTag = "settings_backup_snackbar") },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            when (val code = state.newBackupCode) {
                null -> BackupOffer(state, onCreate = { gate.run(replaceSubtitle, onCreateBackup) }, onExportKey)
                else -> RecoveryCodeConfirm(
                    code = code,
                    explainer = stringResource(R.string.settings_backup_code_explainer),
                    matches = { recoveryCodeTypedBack(code, it) },
                    diverged = { recoveryCodePrefixDiverged(code, it) },
                    onConfirmed = onBackupCodeSaved,
                    modifier = Modifier.fillMaxWidth(),
                    confirming = state.confirming,
                    notSent = state.notSent,
                    notThrough = state.notThrough,
                )
            }
        }
    }
}

/** Today's offer, unchanged: enable or replace the code, and the way to the key. */
@Composable
private fun BackupOffer(state: BackupUiState, onCreate: () -> Unit, onExportKey: () -> Unit) {
    Text(
        stringResource(if (state.actorPresent) R.string.settings_backup_body else R.string.settings_backup_no_actor),
    )
    Button(
        onClick = onCreate,
        enabled = state.actorPresent && !state.busy,
        modifier = Modifier.testTag("settings_backup_create"),
    ) {
        Text(stringResource(R.string.settings_backup_create))
    }
    if (state.actorPresent) {
        TextButton(
            onClick = onExportKey,
            modifier = Modifier.testTag("settings_export_key"),
        ) {
            Text(stringResource(R.string.key_export_reveal))
        }
    }
}
