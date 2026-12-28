package com.cogra.feature.content.wizard

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.NoticeLine
import com.cogra.core.designsystem.v2.atom.NoticePanel
import com.cogra.core.designsystem.v2.atom.SEAL_BUG_FACT
import com.cogra.core.designsystem.v2.atom.SEAL_BUG_TITLE
import com.cogra.core.designsystem.v2.atom.SEAL_REPORT
import com.cogra.core.designsystem.v2.atom.SEAL_TRY_AGAIN

/**
 * `SealFaultBug` — `This shouldn't have happened`, in the commit's place:
 * the system telling on itself (`_shared.jsx` `ComposeSealBody`'s `bug`,
 * `ReplySealBugFoot`). The tertiary `NoticePanel` with its fact and `Try
 * again` filled in `inverse`, then `Report a problem` and the discard as text
 * buttons under it (SealFaultBug.md:3, :5, :7).
 *
 * ONE NOTICE FOR EVERY SEAL THAT KEEPS A DRAFT TO LOSE: the post's seal, the
 * reply's, the post edit and the comment edit differ only in the discard's
 * noun (SealFaultBug.md:39) — [discardLabel] — which asks first wherever it
 * stands. The seals with nothing to lose read `Not now` instead and draw
 * their own.
 */
@Composable
internal fun SealBugNotice(
    onTryAgain: () -> Unit,
    onReport: () -> Unit,
    discardLabel: String,
    onDiscard: () -> Unit,
    tags: SealBugTags,
) {
    NoticePanel(title = SEAL_BUG_TITLE, testTag = tags.panel) {
        NoticeLine(SEAL_BUG_FACT)
        CograButton(
            text = SEAL_TRY_AGAIN,
            onClick = onTryAgain,
            kind = ButtonKind.Inverse,
            modifier = Modifier.fillMaxWidth(),
            testTag = tags.tryAgain,
        )
    }
    Column(Modifier.fillMaxWidth()) {
        CograButton(
            text = SEAL_REPORT,
            onClick = onReport,
            kind = ButtonKind.Text,
            modifier = Modifier.fillMaxWidth(),
            testTag = tags.report,
        )
        CograButton(
            text = discardLabel,
            onClick = onDiscard,
            kind = ButtonKind.Text,
            modifier = Modifier.fillMaxWidth(),
            testTag = tags.discard,
        )
    }
}
