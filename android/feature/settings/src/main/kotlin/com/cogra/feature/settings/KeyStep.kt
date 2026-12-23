// THE KEY STEP (`KeyStep`, `_shared.jsx`): the key shown before an act that
// could leave it behind. One step on `Sign out without a backup?`, on the
// deletion request and on the grace page, and its two encodings are Your
// key's own blocks.
//
// IT TELLS ITS HOST NOTHING: a host hands over a place and gets no answer
// back, so none of its acts can come to wait on the unlock or on a copy
// (SignOutConfirm.md, DeleteAccount.md, DeleteAccountPending.md: "the key
// step never holds ...").

package com.cogra.feature.settings

import android.os.Build
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.withResumed
import com.cogra.core.designsystem.CograSnackbarHost
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.KeyGate
import com.cogra.core.designsystem.KeyGateResult
import com.cogra.core.designsystem.LocalSnackbarHostState
import com.cogra.core.designsystem.SensitiveClipboard
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.rememberKeyGate
import com.cogra.core.designsystem.sensitiveClip
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.InlineAction
import com.cogra.core.designsystem.v2.atom.InlineSize
import com.cogra.core.designsystem.v2.atom.WaitingCommit
import com.cogra.domain.identity.ExportedSecret
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * The step on a host's surface, opened with it and closed with it. [node] is
 * the host's registered `export`; [unkept] draws `This device won't keep it.`
 * [saysNotGiven] is off on the frozen screen alone: no rule gives it a line
 * for a kept key that is not given, so it draws no step there.
 */
@Composable
internal fun KeyStepRoute(
    node: DataNode,
    viewModel: KeyExportViewModel,
    modifier: Modifier = Modifier,
    unkept: Boolean = false,
    saysNotGiven: Boolean = true,
    keyGate: KeyGate = rememberKeyGate(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    DisposableEffect(viewModel) {
        viewModel.onStepOpened()
        onDispose { viewModel.onStepClosed() }
    }
    if (state.stand == KeyStepStand.NOT_GIVEN && !saysNotGiven) return
    KeyStep(
        state = state,
        onReveal = viewModel::onReveal,
        onUnlockRefused = viewModel::onUnlockRefused,
        node = node,
        keyGate = keyGate,
        modifier = modifier,
        unkept = unkept,
    )
}

/**
 * The lead, then the key in its two encodings once the phone's own unlock
 * passes; after a cancelled unlock `Show my key` in the key's place,
 * outlined, so the host's own filled answer stays the one filled button.
 */
@Composable
internal fun KeyStep(
    state: KeyExportUiState,
    onReveal: () -> Unit,
    onUnlockRefused: () -> Unit,
    node: DataNode,
    keyGate: KeyGate,
    modifier: Modifier = Modifier,
    unkept: Boolean = false,
) {
    val stand = state.stand
    if (stand == KeyStepStand.NONE) return
    SecureWindow()
    AskUnlockOnOpening(stand == KeyStepStand.ASKING, keyGate, onReveal, onUnlockRefused)
    val hosted = LocalSnackbarHostState.current
    val snackbar = hosted ?: remember { SnackbarHostState() }
    Box(modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.fillMaxWidth().dataNode(node),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            StepLine(stringResource(R.string.key_step_lead), node / "lead")
            if (unkept) StepLine(stringResource(R.string.key_step_unkept), node / "unkept")
            when (stand) {
                KeyStepStand.SHOWN -> state.secrets.forEach { KeyEncodings(it, node, snackbar) }
                KeyStepStand.REFUSED -> ShowMyKey(keyGate, onReveal, node / "show")
                KeyStepStand.NOT_GIVEN -> KeyNotGiven("key_step_no_key")
                KeyStepStand.ASKING, KeyStepStand.NONE -> Unit
            }
        }
        // A dialog has no snackbar host of its own: the answer stands over the
        // step's foot there, clear of the dialog's answers.
        if (hosted == null) {
            CograSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter), testTag = "key_step_snackbar")
        }
    }
}

/**
 * A key this device keeps and whose read fails, as the step opens or behind
 * the unlock: one line in the failure voice, the same on Your key and in the
 * step (DeleteAccount.md:75, DeleteAccountPending.md:39,
 * SignOutConfirm.md:67). No board registers it.
 */
@Composable
internal fun KeyNotGiven(tag: String) {
    Text(
        text = stringResource(R.string.key_export_no_actor),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.error,
        modifier = Modifier
            .semantics { liveRegion = LiveRegionMode.Polite }
            .testTag(tag),
    )
}

/** A line of the step: `body-medium` in the secondary ink. */
@Composable
private fun StepLine(text: String, node: DataNode) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.dataNode(node),
    )
}

/**
 * The unlock the opening asks, once the screen is the reader's: a prompt
 * asked of an activity that is not resumed is dropped without an answer. A
 * phone with no lock to ask is not warned over the host's own answers here;
 * `Show my key` stands, and its press warns.
 */
@Composable
private fun AskUnlockOnOpening(
    asking: Boolean,
    gate: KeyGate,
    onReveal: () -> Unit,
    onRefused: () -> Unit,
) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val title = stringResource(R.string.key_gate_title)
    val subtitle = stringResource(R.string.key_gate_export)
    val reveal by rememberUpdatedState(onReveal)
    val refuse by rememberUpdatedState(onRefused)
    LaunchedEffect(asking, gate) {
        if (!asking) return@LaunchedEffect
        lifecycle.withResumed { }
        if (gate.confirm(title, subtitle) == KeyGateResult.Granted) reveal() else refuse()
    }
}

/** `Show my key`: the phone's own unlock asked again, as Your key's button asks it. */
@Composable
private fun ShowMyKey(keyGate: KeyGate, onReveal: () -> Unit, node: DataNode) {
    val gate = rememberKeyGateRunner(keyGate)
    val subtitle = stringResource(R.string.key_gate_export)
    KeyGateWarning(gate)
    WaitingCommit(
        label = stringResource(R.string.key_export_reveal),
        reason = null,
        waiting = false,
        onCommit = { gate.run(subtitle, onReveal) },
        kind = ButtonKind.Outlined,
        node = node,
    )
}

/**
 * The key in its two encodings, each named exactly and each with its own
 * copy: an export nobody can feed to another tool is not an export
 * (design.md §7 keeps implementation vocabulary out of copy elsewhere;
 * here the format IS the content).
 */
@Composable
internal fun KeyEncodings(secret: ExportedSecret, node: DataNode, snackbar: SnackbarHostState) {
    val copy = rememberKeyCopy(snackbar)
    KeyBlock(
        label = stringResource(R.string.key_export_pem),
        copyLabel = stringResource(R.string.key_export_copy_pem),
        value = secret.pem,
        onCopy = copy,
        node = node / "pem",
    )
    KeyBlock(
        label = stringResource(R.string.key_export_hex),
        copyLabel = stringResource(R.string.key_export_copy_hex),
        value = secret.hex,
        onCopy = copy,
        node = node / "hex",
    )
}

@Composable
private fun KeyBlock(label: String, copyLabel: String, value: String, onCopy: (String) -> Unit, node: DataNode) {
    val clipboard = LocalClipboard.current
    Column(modifier = Modifier.dataNode(node), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f).dataNode(node / "label"),
            )
            InlineAction(
                text = stringResource(R.string.key_export_copy),
                onClick = { onCopy(value) },
                size = InlineSize.Large,
                contentDescription = copyLabel,
                node = node / "copy",
            )
        }
        // Selectable, so the key can leave by hand; a clip taken that way is
        // flagged sensitive like the copy's own.
        CompositionLocalProvider(LocalClipboard provides remember(clipboard) { SensitiveClipboard(clipboard) }) {
            SelectionContainer {
                Text(
                    text = value,
                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, MaterialTheme.colorScheme.outline, MaterialTheme.shapes.extraSmall)
                        .padding(12.dp)
                        .dataNode(node / "value"),
                )
            }
        }
    }
}

/**
 * A copy of the key: flagged sensitive, answered `Copied` below Android 13
 * and by the system's own confirmation from there on (YourKey.md). A copy
 * the platform refuses says nothing; the key stays on screen.
 */
@Composable
private fun rememberKeyCopy(snackbar: SnackbarHostState): (String) -> Unit {
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val copied = stringResource(R.string.key_export_copied)
    return { value ->
        scope.launch {
            val landed = runCatching { clipboard.setClipEntry(sensitiveClip(value)) }
                .onFailure { if (it is CancellationException) throw it }
                .isSuccess
            if (landed && Build.VERSION.SDK_INT <= Build.VERSION_CODES.S_V2) {
                snackbar.currentSnackbarData?.dismiss()
                snackbar.showSnackbar(copied)
            }
        }
    }
}
