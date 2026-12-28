// The key-export surface (auth.md "Key export"): the phone shows the
// secrets it holds, each in a portable encoding, so the holder can act
// as their address without CoGra. Purely local — no API call, and
// the seed never crosses the wire. The window is FLAG_SECURE, so the
// key stays out of screenshots and the recents thumbnail.

package com.cogra.feature.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.CograSnackbarHost
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.KeyGate
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.rememberKeyGate
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.core.designsystem.v2.atom.QuietNote
import com.cogra.domain.identity.ExportedSecret
import com.cogra.domain.identity.SecretKind

/** The page's registered root (`nodes.json` "YourKey", prefix `yourKey`). */
private val Page = DataNode("yourKey")

@Composable
fun KeyExportRoute(
    onBack: () -> Unit,
    /** Whether the phone's own unlock passed for this opening; asked once, and spent by the asking. */
    takeUnlock: () -> Boolean,
    onRestoreKey: () -> Unit,
    /** The deletion band under the header, while a confirmed deletion runs its grace. */
    deletionBand: @Composable () -> Unit = {},
    viewModel: KeyExportViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(viewModel) { viewModel.onPageOpened(takeUnlock()) }
    KeyExportScreen(
        state = state,
        onReveal = viewModel::onReveal,
        onBack = onBack,
        absence = if (state.absent) rememberKeyAbsence() else null,
        onRestoreKey = onRestoreKey,
        deletionBand = deletionBand,
    )
}

/**
 * The paragraph, then the key in its card over the quiet note. A page the
 * system brought back has no unlock behind it: `Show my key` asks for one.
 * Without the key the notice leads instead, and no card is drawn.
 */
@Composable
fun KeyExportScreen(
    state: KeyExportUiState,
    onReveal: () -> Unit,
    onBack: () -> Unit,
    keyGate: KeyGate = rememberKeyGate(),
    /** Where an absent key stands; the notice waits for it. */
    absence: KeyAbsence? = null,
    onRestoreKey: () -> Unit = {},
    deletionBand: @Composable () -> Unit = {},
) {
    SecureWindow()
    val snackbar = remember { SnackbarHostState() }
    // A CEREMONY PINS ITS TOP (design/readme.md "Browse collapses, task pins",
    // backlog item 98): the way back never leaves mid-task.
    Scaffold(
        modifier = Modifier.dataNodeSurface(),
        topBar = {
            Column {
                PageHeader(
                    title = stringResource(R.string.key_export_title),
                    onBack = onBack,
                    backContentDescription = stringResource(R.string.back_to_settings),
                    node = Page / "header",
                )
                // Directly under the pinned header (FeedDeleting.md:5).
                deletionBand()
            }
        },
        snackbarHost = { CograSnackbarHost(snackbar, testTag = "key_export_snackbar") },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            if (state.absent && absence != null) KeyAbsentNotice(absence, onRestoreKey, Page / "notice")
            Text(
                text = stringResource(if (state.absent) R.string.key_absent_body else R.string.key_export_body),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.dataNode(Page / "body"),
            )
            KeyExportStand(state, onReveal, keyGate, snackbar)
        }
    }
}

/** What stands under the paragraph: the key and the note, a line, or the button that asks for the unlock. */
@Composable
private fun KeyExportStand(
    state: KeyExportUiState,
    onReveal: () -> Unit,
    keyGate: KeyGate,
    snackbar: SnackbarHostState,
) {
    val gate = rememberKeyGateRunner(keyGate)
    val revealSubtitle = stringResource(R.string.key_gate_export)
    KeyGateWarning(gate)
    when {
        state.secrets.isNotEmpty() -> {
            state.secrets.forEach { secret -> SecretCard(secret, snackbar) }
            QuietNote(stringResource(R.string.key_export_note), Modifier.dataNode(Page / "note"))
        }
        state.stand == KeyStepStand.NOT_GIVEN -> KeyNotGiven(Page / "fault")
        state.refused -> Button(
            onClick = { gate.run(revealSubtitle, onReveal) },
            modifier = Modifier.testTag("key_export_reveal"),
        ) {
            Text(stringResource(R.string.key_export_reveal))
        }
    }
}

/** One secret under its name, in its two encodings ([KeyEncodings]). */
@Composable
private fun SecretCard(secret: ExportedSecret, snackbar: SnackbarHostState) {
    val node = Page / "exportCard"
    val name = when (secret.kind) {
        SecretKind.ACTOR_KEY -> R.string.key_export_actor_key
    }
    Card(modifier = Modifier.fillMaxWidth().dataNode(node)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = stringResource(name),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.semantics { heading() }.dataNode(node / "title"),
            )
            KeyEncodings(secret, node, snackbar)
        }
    }
}
