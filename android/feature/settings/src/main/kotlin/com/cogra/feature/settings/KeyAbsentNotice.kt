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
internal fun rememberKeyAbsence(viewModel: KeyAbsentViewModel = hiltViewModel()): KeyAbsence? {
    LaunchedEffect(viewModel) { viewModel.onAbsent() }
    val absence by viewModel.absence.collectAsStateWithLifecycle()
    return absence
}

/**
 * The notice: the way to restore, or why there is none yet; for an account
 * that can never sign again the standing card's own words, with no "?" and no
 * way to restore (YourKeyAbsent.md:29, :31).
 */
@Composable
internal fun KeyAbsentNotice(absence: KeyAbsence, onRestoreKey: () -> Unit, node: DataNode) {
    if (absence == KeyAbsence.GONE) {
        NoticePanel(
            title = stringResource(R.string.key_gone_title),
            node = node,
            shape = MaterialTheme.shapes.large,
        ) {
            NoticeLine(text = stringResource(R.string.key_gone_body), modifier = Modifier.testTag("key_gone_body"))
        }
        return
    }
    var help by remember { mutableStateOf(false) }
    NoticePanel(
        title = stringResource(R.string.key_absent_title),
        helpLabel = HelpTopic.Key.title,
        onHelp = { help = true },
        node = node,
        shape = MaterialTheme.shapes.large,
    ) {
        if (absence == KeyAbsence.NO_BACKUP) {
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
