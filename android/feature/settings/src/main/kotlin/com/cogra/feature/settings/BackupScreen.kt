// The recovery-code flows Settings' Recovery code row opens.
//
// The replace screen — a code exists and the key is here — is the
// `SettingsBackup` board's Android layout (`SettingsBackupBody` with `app`).
// DRIFT (the YourKey-and-backup-replacement packet): `SettingsBackupNone`
// and `SettingsBackupKeyAbsent` are that packet's boards. Until it lands,
// this INTERIM offer holds those two cases — make a first code, or no key
// here — as the page used to carry them inline.

package com.cogra.feature.settings

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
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
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.KeyGate
import com.cogra.core.designsystem.RecoveryCodeBackRefusal
import com.cogra.core.designsystem.RecoveryCodeConfirm
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.rememberKeyGate
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.core.designsystem.v2.atom.TaskPage
import com.cogra.core.designsystem.v2.atom.WaitingCommit
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.dateLine
import com.cogra.domain.faultAsAnswer
import com.cogra.domain.identity.BackupManager
import com.cogra.domain.identity.UnconfirmedBackup
import com.cogra.domain.identity.recoveryCodePrefixDiverged
import com.cogra.domain.identity.recoveryCodeTypedBack
import com.cogra.domain.settings.SettingsRepository
import com.cogra.domain.store.IdentityStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.Instant
import javax.inject.Inject

data class BackupUiState(
    val actorPresent: Boolean = false,
    /** The account read has answered (or failed): until then the body waits ([BackupViewModel] starts it false). */
    val loaded: Boolean = true,
    /** When the account's current recovery code was made; null when none is known. */
    val backupMadeAt: Instant? = null,
    val busy: Boolean = false,
    /** A fresh backup code to display exactly once; never persisted. */
    val newBackupCode: String? = null,
    /** `I've written it down` is running; a second press is refused (RecoveryCode.md:31). */
    val confirming: Boolean = false,
    /** The press did not get the new backup onto the server; the code stays (RecoveryCode.md:39). */
    val notSent: Boolean = false,
    /** The server refused the press's upload; the code stays (RecoveryCode.md:41). */
    val notThrough: Boolean = false,
    /** The rate limit refused it, the hour's replacements spent: the not-a-retry line (RecoveryCode.md:67). */
    val limited: Boolean = false,
    /** The new backup landed: Settings opens with its snackbar (RecoveryCode.md:35). */
    val backedUp: Boolean = false,
    /** One-shot snackbar fault; consumed after display. */
    val fault: ErrorCode? = null,
    val transportFault: Boolean = false,
) {
    /** The replace screen: a code exists to replace, and the key it seals is here. */
    val replacing: Boolean get() = actorPresent && backupMadeAt != null
}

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
    private val settings: SettingsRepository,
) : ViewModel() {
    private val _state = MutableStateFlow(BackupUiState(loaded = false))
    val state = _state.asStateFlow()

    /** The shown code's blob, until the press lands it. */
    private var unconfirmed: UnconfirmedBackup? = null

    init {
        viewModelScope.launch {
            val present = identity.actorSeed() != null
            _state.update { it.copy(actorPresent = present) }
            // The replace screen names the current code's day (SettingsBackup's
            // body); an unread account leaves the interim offer, which claims none.
            val made = (settings.settingsAccount() as? Outcome.Success)?.value?.keyBackupCreatedAt
            _state.update { it.copy(backupMadeAt = made, loaded = true) }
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
        _state.update { it.copy(confirming = true, notSent = false, notThrough = false, limited = false) }
        viewModelScope.launch {
            when (val outcome = backup.upload(code).faultAsAnswer()) {
                is Outcome.Success -> {
                    unconfirmed = null
                    _state.update { it.copy(confirming = false, backedUp = true) }
                }
                // RATE_LIMITED is the hour's replacements spent: the limit line, never
                // `That didn't go through. Try again.` (RecoveryCode.md:67; SettingsBackup.md:47).
                is Outcome.Refused -> _state.update {
                    val limited = outcome.errors.any { e -> e.code == ErrorCode.RATE_LIMITED }
                    it.copy(confirming = false, notThrough = !limited, limited = limited)
                }
                is Outcome.Failed -> _state.update { it.copy(confirming = false, notSent = true) }
            }
        }
    }

    fun onFaultShown() = _state.update { it.copy(fault = null, transportFault = false) }
}

@Composable
fun BackupRoute(
    onBack: () -> Unit,
    /** Opens Your key; the phone's own unlock has passed. */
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
    val exportSubtitle = stringResource(R.string.key_gate_export)
    KeyGateWarning(gate)
    val onCreate = { gate.run(replaceSubtitle, onCreateBackup) }
    // Your key opens once the unlock passes, as from Settings (YourKey.md:3).
    val onShowKey = { gate.run(exportSubtitle, onExportKey) }
    val made = state.backupMadeAt
    if (state.newBackupCode == null && state.replacing && made != null) {
        ReplacePage(made, state.busy, onBack, onCreate, snackbar, deletionBand)
    } else {
        CodeOrOfferPage(state, snackbar, onBack, onCreate, onBackupCodeSaved, onShowKey, deletionBand)
    }
}

/** The code screen once a code shows, and the interim offer (DRIFT above) before. */
@Composable
private fun CodeOrOfferPage(
    state: BackupUiState,
    snackbar: SnackbarHostState,
    onBack: () -> Unit,
    onCreate: () -> Unit,
    onBackupCodeSaved: () -> Unit,
    onExportKey: () -> Unit,
    deletionBand: @Composable () -> Unit,
) {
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
                null -> if (state.loaded) {
                    BackupOffer(state, onCreate, onExportKey)
                }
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
                    limited = state.limited,
                )
            }
        }
    }
}

private val Page = DataNode("settingsBackup")

/**
 * THE REPLACE SCREEN (`SettingsBackup`, Android's layout): the task page's
 * anatomy with no field and no lost-code line (SettingsBackup.md:9) — the
 * phone's own unlock is the proof. The consequence is said before the act:
 * the old code keeps working until the new one is confirmed (:3). Nothing is
 * lost by leaving, so the back arrow stays (:5); from 200ms after the press
 * until its answer the commit reads `Creating a new recovery code…` (:27) and
 * both ways out refuse a press, undimmed (:39).
 */
@Composable
private fun ReplacePage(
    madeAt: Instant,
    busy: Boolean,
    onBack: () -> Unit,
    onCreate: () -> Unit,
    snackbar: SnackbarHostState,
    deletionBand: @Composable () -> Unit,
) {
    val held = rememberParticiple(busy)
    BackHandler(enabled = held) {}
    TaskPage(
        node = Page,
        backLabel = stringResource(R.string.back_to_settings),
        onBack = { if (!held) onBack() },
        title = stringResource(R.string.settings_backup_replace_title),
        lead = stringResource(R.string.settings_backup_replace_body, dateLine(madeAt)),
        snackbar = snackbar,
        deletionBand = deletionBand,
    ) {
        Spacer(Modifier.height(32.dp))
        WaitingCommit(
            label = stringResource(R.string.settings_backup_create),
            reason = null,
            waiting = false,
            onCommit = onCreate,
            inFlight = busy,
            inFlightLabel = stringResource(R.string.settings_backup_replace_creating),
            node = Page / "commit",
        )
        Spacer(Modifier.height(24.dp))
        Text(
            text = stringResource(R.string.settings_backup_replace_note),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier
                .fillMaxWidth()
                .dataNode(Page / "note"),
        )
    }
}

/** The interim offer: a first code, or no key here (DRIFT above), and the way to the key. */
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
