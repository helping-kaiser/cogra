package com.cogra.feature.content.wizard

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.SEAL_NOT_THROUGH_LINE
import com.cogra.core.designsystem.v2.atom.SEAL_OFFLINE_LINE
import com.cogra.core.designsystem.v2.atom.SEAL_VERIFY_EMAIL_LINE
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.feature.content.R

/**
 * A signing that did not go through, in the commit's place: the line of what
 * answered over an outlined Retry (NetworkError.md:5, :37), and under it the
 * [wayBack] a seal keeps; an edit has none (EditCompose.md:77).
 */
@Composable
internal fun SealFaultFoot(
    line: String,
    onRetry: () -> Unit,
    lineTag: String,
    retryTag: String,
    retryEnabled: Boolean = true,
    wayBack: @Composable ColumnScope.() -> Unit = {},
) {
    Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.x2)) {
        Text(
            text = line,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier
                .testTag(lineTag)
                .semantics { liveRegion = LiveRegionMode.Assertive },
        )
        CograButton(
            text = "Retry",
            onClick = onRetry,
            enabled = retryEnabled,
            kind = ButtonKind.Outlined,
            modifier = Modifier.fillMaxWidth(),
            testTag = retryTag,
        )
        wayBack()
    }
}

/** An edit's fault line and Retry on its [node], keyed by which way it went (EditCompose.md:77, :79, :85). */
@Composable
internal fun EditFaultFoot(fault: SealFault, onRetry: () -> Unit, retryEnabled: Boolean, node: DataNode) {
    val (line, key) = when (fault) {
        SealFault.NoWordBack -> stringResource(R.string.content_didnt_sign_no_word_back) to "noWordBack"
        SealFault.NotThrough -> SEAL_NOT_THROUGH_LINE to "refused"
        SealFault.UnverifiedEmail -> SEAL_VERIFY_EMAIL_LINE to "refused"
        else -> SEAL_OFFLINE_LINE to "unsent"
    }
    SealFaultFoot(
        line = line,
        onRetry = onRetry,
        lineTag = node.keyed(key).tag,
        retryTag = (node / "retry").tag,
        retryEnabled = retryEnabled,
    )
}
