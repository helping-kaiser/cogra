// Your key with the key elsewhere (YourKeyAbsent.jsx, YourKeyAbsent.md): the
// notice that leads the page.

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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.HelpDialog
import com.cogra.core.designsystem.v2.atom.NoticeLine
import com.cogra.core.designsystem.v2.atom.NoticePanel
import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.core.designsystem.R as DesignR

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
            NoticeLine(
                text = stringResource(DesignR.string.stance_key_absent_no_backup),
                modifier = Modifier.testTag("key_absent_no_backup"),
            )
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
