// Your key with the key elsewhere (YourKeyAbsent.jsx, YourKeyAbsent.md): the
// notice that leads the page, and the one fact it needs beside the key's
// absence, whether the account has a backup to restore from.

package com.cogra.feature.settings

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.HelpDialog
import com.cogra.core.designsystem.v2.atom.NoticeLine
import com.cogra.core.designsystem.v2.atom.NoticePanel
import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.domain.Outcome
import com.cogra.domain.settings.SettingsRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject
import com.cogra.core.designsystem.R as DesignR

/**
 * Whether the account has no backup, by the account's own answer alone: a
 * read that is out or failed says nothing of it. Apart from
 * [KeyExportViewModel], so the holder of a shown key asks no server.
 */
@HiltViewModel
class KeyAbsentViewModel @Inject constructor(private val settings: SettingsRepository) : ViewModel() {

    private val _noBackup = MutableStateFlow(false)
    val noBackup = _noBackup.asStateFlow()

    fun onAbsent() {
        viewModelScope.launch {
            val account = (settings.settingsAccount() as? Outcome.Success)?.value ?: return@launch
            _noBackup.value = account.keyBackupCreatedAt == null
        }
    }
}

/** [KeyAbsentViewModel]'s answer, asked for each time the notice comes to stand. */
@Composable
internal fun rememberNoBackup(viewModel: KeyAbsentViewModel = hiltViewModel()): Boolean {
    LaunchedEffect(viewModel) { viewModel.onAbsent() }
    val noBackup by viewModel.noBackup.collectAsStateWithLifecycle()
    return noBackup
}

/** The notice: the way to restore, or why there is none yet. */
@Composable
internal fun KeyAbsentNotice(noBackup: Boolean, onRestoreKey: () -> Unit, node: DataNode) {
    var help by remember { mutableStateOf(false) }
    NoticePanel(
        title = stringResource(R.string.key_absent_title),
        helpLabel = HelpTopic.Key.title,
        onHelp = { help = true },
        node = node,
        shape = MaterialTheme.shapes.large,
    ) {
        if (noBackup) {
            NoticeLine(stringResource(DesignR.string.stance_key_absent_no_backup), Modifier.testTag("key_absent_no_backup"))
        } else {
            CograButton(
                text = stringResource(R.string.key_absent_restore),
                onClick = onRestoreKey,
                kind = ButtonKind.Inverse,
                modifier = Modifier.fillMaxWidth().dataNode(node / "restore"),
            )
        }
    }
    if (help) {
        HelpDialog(
            title = HelpTopic.Key.title,
            paragraphs = HelpTopic.Key.paragraphs,
            onClose = { help = false },
            testTag = "key_absent_help_dialog",
        )
    }
}
