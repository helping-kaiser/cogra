// REPORT, CONFIRMED BEFORE IT GOES (design/designs/canonical/screens/
// ReportConfirm.jsx; ruling 75). What a menu's tail row opens: one sheet
// naming the thing and the pair Report / Cancel. A press that does not go
// out keeps the sheet up with its fault line above the pair.
//
// A SHEET, NOT A THINK-TWICE DIALOG. Reporting destroys nothing, so it takes
// the sheet's grammar: the menu closes and this rises in its place, the
// scrim, the swipe and Back drop it with nothing sent, `Report` is the filled
// commit and `Cancel` the quiet way out — the inverse of `RemoveConfirm`'s
// pair, because a removal destroys and a report does not.
//
// IT NEVER CONNECTS TO REPORT-A-PROBLEM: reporting content must not read as
// reporting the app, so nothing here names or opens it.

package com.cogra.feature.content

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.ErrorLine
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.media.CoverKind
import com.cogra.core.designsystem.v2.media.CoversSurface
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.faultAsAnswer
import com.cogra.domain.report.ReportRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import com.cogra.core.designsystem.R as DesignR

/**
 * Why a press did not go out (ReportConfirm.md:11-15; `_shared.jsx`
 * `REPORT_FAULT_LINES`): no answer, refused or gone, or the day's reports
 * spent. The first two turn the commit into `Retry`; a spent day keeps
 * `Report`, since asking again at once meets the same answer.
 */
enum class ReportFault(@StringRes internal val line: Int, internal val retries: Boolean) {
    Failed(R.string.content_report_not_sent, retries = true),
    Refused(R.string.content_report_not_through, retries = true),
    Limited(DesignR.string.limit_reached_for_now, retries = false),
    ;

    companion object {
        /** The fault an answer reads as, or null when the report went out. */
        fun of(outcome: Outcome<*>): ReportFault? = when (val told = outcome.faultAsAnswer()) {
            is Outcome.Success -> null
            is Outcome.Failed -> Failed
            is Outcome.Refused -> if (told.errors.any { it.code == ErrorCode.RATE_LIMITED }) Limited else Refused
        }
    }
}

/** The commit's word after this fault: `Retry` where asking again may answer, else `Report`. */
@StringRes
private fun ReportFault?.commitWord(): Int =
    if (this?.retries == true) R.string.content_report_retry else R.string.content_report_report

/** How a report came out, for the thing it named: [fault] null means it went out. */
data class ReportOutcome(val target: String, val fault: ReportFault?)

data class ReportUiState(
    /** The report in flight, if any: the commit stands down so one tap sends one mail. */
    val sending: String? = null,
    /** The answer not yet acted on — the UI consumes it (UI events as state). */
    val outcome: ReportOutcome? = null,
)

/**
 * THE COMMIT SENDS THE MAIL (ruling 75). The send runs in this view model's
 * scope rather than the sheet's, so a report the reader asked for is not
 * cancelled by the sheet that asked going away.
 */
@HiltViewModel
class ReportViewModel @Inject constructor(
    private val reports: ReportRepository,
) : ViewModel() {

    private val _state = MutableStateFlow(ReportUiState())
    val state = _state.asStateFlow()

    fun send(target: String) {
        if (_state.value.sending != null) return
        _state.update { it.copy(sending = target) }
        viewModelScope.launch {
            val fault = ReportFault.of(reports.sendReport(target))
            _state.update { ReportUiState(sending = null, outcome = ReportOutcome(target, fault)) }
        }
    }

    /** The UI acted on [ReportUiState.outcome]. */
    fun outcomeConsumed() = _state.update { it.copy(outcome = null) }
}

/** What kind of thing a report names — its confirm's title (`Report this post?`, `Report this comment?`). */
enum class ReportKind(@StringRes internal val title: Int) {
    Post(R.string.content_report_title_post),
    Comment(R.string.content_report_title_comment),
}

/** One report asked for: the node it names and what kind of thing that is. */
data class ReportAsk(val target: String, val kind: ReportKind)

/** What a screen raises when its menu's Report row is tapped, for one thing. */
typealias ReportSheetSlot = @Composable (ask: ReportAsk, onDismiss: () -> Unit, notify: (String) -> Unit) -> Unit

/**
 * THE REPORT ROW'S DOOR, as a screen's slot: a signed-out reader is asked to
 * join over the read and no confirm rises (ReportConfirm.md:21) —
 * [onRequireAccount] non-null means signed out — and anyone else gets the
 * confirm, wearing [node] where its host's board registers one.
 */
fun reportDoor(onRequireAccount: (() -> Unit)?, testTag: String, node: DataNode? = null): ReportSheetSlot =
    { ask, onDismiss, notify ->
        if (onRequireAccount != null) {
            GuestReport(onRequireAccount = onRequireAccount, onDismiss = onDismiss)
        } else {
            ReportSheetRoute(ask = ask, onDismiss = onDismiss, notify = notify, testTag = testTag, node = node)
        }
    }

/** A guest's tap: the join prompt rises in the confirm's place, once. */
@Composable
private fun GuestReport(onRequireAccount: () -> Unit, onDismiss: () -> Unit) {
    LaunchedEffect(Unit) {
        onRequireAccount()
        onDismiss()
    }
}

/**
 * The confirm for one post or comment, over the surface the menu was opened from, with
 * its aftermath on that surface's snackbar through [notify].
 *
 * Gone through: the sheet closes and the snackbar says `Reported.`
 * (ReportConfirm.md:9). Otherwise the sheet stays with its [ReportFault]'s
 * line above the pair, and the snackbar NEVER carries the failure (:11-15).
 * The fault lives as long as this sheet: closed and opened again, it asks
 * afresh, as the board's default `asking` state draws it.
 *
 * [notify] belongs to the host, not to this sheet: a snackbar raised in the
 * sheet's own scope would be cancelled by the sheet closing on success.
 */
@Composable
fun ReportSheetRoute(
    ask: ReportAsk,
    onDismiss: () -> Unit,
    notify: (String) -> Unit,
    testTag: String,
    node: DataNode? = null,
    viewModel: ReportViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val sentLine = stringResource(R.string.content_report_sent)
    var fault by rememberSaveable(ask.target) { mutableStateOf<ReportFault?>(null) }
    LaunchedEffect(state.outcome) {
        val outcome = state.outcome ?: return@LaunchedEffect
        viewModel.outcomeConsumed()
        // An answer about another thing — a report this sheet did not send —
        // is not this sheet's to tell.
        if (outcome.target != ask.target) return@LaunchedEffect
        fault = outcome.fault
        if (outcome.fault == null) {
            notify(sentLine)
            onDismiss()
        }
    }
    ReportConfirmSheet(
        kind = ask.kind,
        fault = fault,
        sending = state.sending != null,
        onReport = { viewModel.send(ask.target) },
        onDismiss = onDismiss,
        testTag = testTag,
        node = node,
    )
}

/**
 * The sheet itself, as `_shared.jsx` `ReportPostSheet` draws it: the heading
 * naming the thing (ReportConfirm.md:5), the [fault]'s line when the last
 * press did not go out, and the pair — nothing more about where a report
 * goes, so no body line and no registered `body` node. It covers the surface
 * beneath, whose stage stops until it drops (Feed.md:31).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ReportConfirmSheet(
    kind: ReportKind,
    sending: Boolean,
    fault: ReportFault? = null,
    onReport: () -> Unit,
    onDismiss: () -> Unit,
    testTag: String,
    node: DataNode? = null,
) {
    CoversSurface(open = true, kind = CoverKind.Suspend)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier.testTag(node?.tag ?: testTag),
        dragHandle = {
            BottomSheetDefaults.DragHandle(modifier = Modifier.dataNode(node?.div("dragHandle")))
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = Space.x6),
        ) {
            Text(
                text = stringResource(kind.title),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier
                    .padding(horizontal = Space.x6)
                    .padding(top = Space.x4, bottom = Space.x2)
                    .testTag(node?.div("title")?.tag ?: "${testTag}_title"),
            )
            // The board draws the fault line unnamed, so the tag is the host's
            // test tag and no registered path moves.
            if (fault != null) {
                ErrorLine(
                    text = fault.line,
                    testTag = "${testTag}_line",
                    modifier = Modifier.padding(horizontal = Space.x6).padding(top = Space.x2),
                )
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = Space.x6)
                    .padding(top = Space.x2),
                horizontalArrangement = Arrangement.spacedBy(Space.x2, Alignment.End),
            ) {
                TextButton(
                    onClick = onDismiss,
                    modifier = Modifier.testTag(node?.div("cancel")?.tag ?: "${testTag}_cancel"),
                ) {
                    Text(stringResource(R.string.content_report_cancel))
                }
                Button(
                    onClick = onReport,
                    enabled = !sending,
                    modifier = Modifier.testTag(node?.div("report")?.tag ?: "${testTag}_report"),
                ) {
                    Text(stringResource(fault.commitWord()))
                }
            }
        }
    }
}
