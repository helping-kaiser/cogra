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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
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
import com.cogra.core.designsystem.rememberKeyGate
import com.cogra.core.designsystem.surfaceTopAppBarColors
import com.cogra.domain.identity.ExportedSecret
import com.cogra.domain.identity.SecretKind

@Composable
fun KeyExportRoute(
    onBack: () -> Unit,
    /** The deletion band under the header, while a confirmed deletion runs its grace. */
    deletionBand: @Composable () -> Unit = {},
    viewModel: KeyExportViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    KeyExportScreen(state = state, onReveal = viewModel::onReveal, onBack = onBack, deletionBand = deletionBand)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun KeyExportScreen(
    state: KeyExportUiState,
    onReveal: () -> Unit,
    onBack: () -> Unit,
    keyGate: KeyGate = rememberKeyGate(),
    deletionBand: @Composable () -> Unit = {},
) {
    SecureWindow()
    val gate = rememberKeyGateRunner(keyGate)
    val revealSubtitle = stringResource(R.string.key_gate_export)
    val snackbar = remember { SnackbarHostState() }
    KeyGateWarning(gate)
    // A CEREMONY PINS ITS TOP (design/readme.md "Browse collapses, task pins",
    // backlog item 98): the way back never leaves mid-task.
    Scaffold(
        topBar = { KeyExportTopBar(onBack, deletionBand) },
        snackbarHost = { CograSnackbarHost(snackbar, testTag = "key_export_snackbar") },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(stringResource(R.string.key_export_body))
            when {
                state.secrets.isNotEmpty() ->
                    state.secrets.forEach { secret -> SecretCard(secret, snackbar) }
                state.revealed -> Text(
                    text = stringResource(R.string.key_export_no_actor),
                    modifier = Modifier.testTag("key_export_no_actor"),
                )
                else -> Button(
                    onClick = { gate.run(revealSubtitle, onReveal) },
                    modifier = Modifier.testTag("key_export_reveal"),
                ) {
                    Text(stringResource(R.string.key_export_reveal))
                }
            }
        }
    }
}

/** The page's pinned header, with the deletion band directly under it (`FeedDeleting.md:5`). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun KeyExportTopBar(onBack: () -> Unit, deletionBand: @Composable () -> Unit) {
    Column {
        TopAppBar(
            colors = surfaceTopAppBarColors(),
            title = {
                Text(
                    text = stringResource(R.string.key_export_title),
                    modifier = Modifier.semantics { heading() },
                )
            },
            navigationIcon = {
                IconButton(
                    onClick = onBack,
                    modifier = Modifier.testTag("key_export_back"),
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = stringResource(R.string.back),
                    )
                }
            },
        )
        deletionBand()
    }
}

/** One secret under its name, in its two encodings ([KeyEncodings]). */
@Composable
private fun SecretCard(secret: ExportedSecret, snackbar: SnackbarHostState) {
    val node = DataNode("yourKey") / "exportCard"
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
