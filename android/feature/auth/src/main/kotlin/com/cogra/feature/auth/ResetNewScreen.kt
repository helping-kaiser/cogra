// ResetNew (design/designs/canonical/ResetNew.dc.html, behavior/ResetNew.md;
// copy-voice "Reset your password"): the reset mail's link lands here and
// the new password is set, asked for twice (seam 275-1).

package com.cogra.feature.auth

import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.withResumed
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.ErrorLine
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograPasswordField
import com.cogra.core.designsystem.v2.atom.LegalDoorsFoot
import com.cogra.core.designsystem.v2.atom.LoadingState
import com.cogra.core.designsystem.v2.atom.QuietNote
import com.cogra.core.designsystem.v2.atom.WaitingCommit
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.domain.ErrorCode
import com.cogra.domain.MAX_PASSWORD_LENGTH
import com.cogra.domain.MIN_PASSWORD_LENGTH
import com.cogra.domain.Outcome
import com.cogra.domain.has
import com.cogra.domain.repo.AccountRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** ResetNew's registered prefix (`nodes.json` `ResetNew` → `reset`). */
private val RESET = DataNode("reset")

/** The page before the form stands, while the link's check is out or did not answer with the link. */
const val RESET_CHECKING_TAG = "reset_checking"

/** Why the link's check did not answer with the link (`ResetNew.jsx`'s `link` chip); [key] is the chip's value. */
enum class ResetLinkFault(internal val key: String, @param:StringRes internal val line: Int) {
    /** No answer, or an answered fault: a read's two answers read alike (ResetNew.md:9-11). */
    UNCHECKED("fault", R.string.reset_new_unchecked),

    /** Refused by its rate limit (ResetNew.md:13). */
    LIMITED("limited", R.string.reset_new_rate_limited),
}

data class ResetNewUiState(
    val password: String = "",
    val confirm: String = "",
    /** New password's local length line: from a press it re-checks as the text changes. */
    @StringRes val passwordLine: Int? = null,
    /** The breach line the server answered: it stands until the next press (ResetNew.md:51). */
    @StringRes val breachLine: Int? = null,
    /** Repeat password's mismatch line: re-checks as either password changes, goes once they match. */
    @StringRes val confirmLine: Int? = null,
    /** The form's own fault above the commit; the fields keep what was typed. */
    @StringRes val fault: Int? = null,
    val inFlight: Boolean = false,
    /** The new password is taken: SignIn opens. */
    val done: Boolean = false,
    /** The link was spent or ran out — on its check, or while the form stood open. */
    val expired: Boolean = false,
    /** The link's read-only check found it live: the form may stand. */
    val checked: Boolean = false,
    /** The check did not answer with the link: this stands in the form's place, over Retry. */
    val linkFault: ResetLinkFault? = null,
) {
    /** ResetNew.md:67 — Set the new password waits while either field is empty. */
    val waiting: Boolean get() = password.isEmpty() || confirm.isEmpty()

    val newPasswordLine: Int? get() = breachLine ?: passwordLine
}

/** Counted in Unicode scalar values, the unit every ruled length is stated in. */
@StringRes
private fun lengthLine(password: String): Int? {
    val length = password.codePointCount(0, password.length)
    return when {
        length < MIN_PASSWORD_LENGTH -> R.string.reset_new_short
        length > MAX_PASSWORD_LENGTH -> R.string.reset_new_long
        else -> null
    }
}

@StringRes
private fun differLine(password: String, confirm: String): Int? =
    if (password == confirm) null else R.string.reset_new_differ

/**
 * The new-password step of the reset (auth.md "Password reset" step 3).
 *
 * THE FIELDS ANSWER ON THE PRESS, as on Join: typing never marks a field
 * before the next press; a press checks both fields on their own, and only a
 * well-formed, matching pair goes out. A local line once raised re-checks as
 * the text changes; the breach line the server answered stands until the
 * next press.
 *
 * THE LINK IS READ BEFORE THE FORM STANDS (ResetNew.md:5-15, auth.md
 * "Password reset" step 3): [start] asks `passwordResetLinkCheck` once, and
 * only a live link opens the form. A spent one opens ResetExpired without the
 * form ever showing; a check that did not answer with the link says so in the
 * form's place, and only [onRetry] asks again.
 */
@HiltViewModel
class ResetNewViewModel @Inject constructor(
    private val account: AccountRepository,
) : ViewModel() {

    private val _state = MutableStateFlow(ResetNewUiState())
    val state = _state.asStateFlow()

    private var started = false

    fun start(token: String) {
        if (started) return
        started = true
        check(token)
    }

    /** `Retry` on the check's fault: the same link is checked again (ResetNew.md:15). */
    fun onRetry(token: String) {
        if (_state.value.linkFault == null) return
        _state.update { it.copy(linkFault = null) }
        check(token)
    }

    private fun check(token: String) {
        viewModelScope.launch {
            val outcome = account.passwordResetLinkCheck(token)
            _state.update {
                when {
                    outcome is Outcome.Success -> it.copy(checked = outcome.value, expired = !outcome.value)
                    outcome is Outcome.Refused && outcome.has(ErrorCode.RATE_LIMITED) ->
                        it.copy(linkFault = ResetLinkFault.LIMITED)
                    else -> it.copy(linkFault = ResetLinkFault.UNCHECKED)
                }
            }
        }
    }

    fun onPasswordChange(value: String) = _state.update {
        it.copy(
            password = value,
            passwordLine = it.passwordLine?.let { _ -> lengthLine(value) },
            confirmLine = it.confirmLine?.let { _ -> differLine(value, it.confirm) },
        )
    }

    fun onConfirmChange(value: String) = _state.update {
        it.copy(confirm = value, confirmLine = it.confirmLine?.let { _ -> differLine(it.password, value) })
    }

    fun onSubmit(token: String) {
        val current = _state.value
        if (current.inFlight || current.waiting) return
        val length = lengthLine(current.password)
        val differ = differLine(current.password, current.confirm)
        _state.update { it.copy(passwordLine = length, confirmLine = differ, breachLine = null, fault = null) }
        // ResetNew.md:39 — a mismatch NEVER changes the password.
        if (length != null || differ != null) return
        _state.update { it.copy(inFlight = true) }
        viewModelScope.launch {
            val outcome = account.confirmPasswordReset(token, current.password)
            _state.update { state ->
                val settled = state.copy(inFlight = false)
                when (outcome) {
                    is Outcome.Success -> settled.copy(done = true)
                    is Outcome.Failed -> settled.copy(fault = R.string.reset_new_no_answer)
                    is Outcome.Refused -> when (outcome.errors.first().code) {
                        ErrorCode.RESET_TOKEN_INVALID -> settled.copy(expired = true)
                        ErrorCode.WEAK_PASSWORD -> settled.copy(breachLine = R.string.reset_new_breached)
                        ErrorCode.RATE_LIMITED -> settled.copy(fault = R.string.reset_new_rate_limited)
                        else -> settled.copy(fault = R.string.reset_new_not_through)
                    }
                }
            }
        }
    }
}

@Composable
fun ResetNewRoute(
    token: String,
    /** The new password is taken: SignIn opens (ResetNew.md:35). */
    onSignIn: () -> Unit,
    /** The link was spent or ran out: on its check (ResetNew.md:59) or while the form stood open (:57). */
    onExpired: () -> Unit,
    /** System Back: the platform leaves to wherever the link was opened from (ResetNew.md:63). */
    onLeave: () -> Unit,
    viewModel: ResetNewViewModel = hiltViewModel(),
) {
    LaunchedEffect(token) { viewModel.start(token) }
    val state by viewModel.state.collectAsStateWithLifecycle()
    // An answer that lands while a legal page stands over this one waits for the reader's return.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(state.done, lifecycle) { if (state.done) lifecycle.withResumed { onSignIn() } }
    LaunchedEffect(state.expired, lifecycle) { if (state.expired) lifecycle.withResumed { onExpired() } }
    BackHandler(onBack = onLeave)
    if (!state.checked || state.expired) {
        ResetLinkCheckScreen(
            fault = state.linkFault,
            waiting = !state.expired && state.linkFault == null,
            onRetry = { viewModel.onRetry(token) },
        )
        return
    }
    ResetNewScreen(
        state = state,
        onPasswordChange = viewModel::onPasswordChange,
        onConfirmChange = viewModel::onConfirmChange,
        onSubmit = { viewModel.onSubmit(token) },
    )
}

/**
 * What stands before the form (ResetNew.md:5-15): nothing for the check's
 * first 200ms, then `Loading…` at the column's head; a check that did not
 * answer with the link reads its [fault] over an outlined `Retry`. The legal
 * doors end the page in every one of them (:75).
 */
@Composable
private fun ResetLinkCheckScreen(fault: ResetLinkFault?, waiting: Boolean, onRetry: () -> Unit) {
    val late = rememberParticiple(waiting)
    Scaffold(modifier = Modifier.dataNodeSurface().testTag(RESET_CHECKING_TAG)) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 32.dp),
        ) {
            if (fault != null) {
                LinkFault(fault, onRetry)
            } else if (late) {
                LoadingState(testTag = (RESET / "loading").tag)
            }
            LegalDoorsFoot(RESET / "legal", everyReader = true)
        }
    }
}

/** The fault family's one shape (`ResetNew.jsx` `FAULT`): the line over a `Retry` sized to its word. */
@Composable
private fun LinkFault(fault: ResetLinkFault, onRetry: () -> Unit) {
    Column(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.fillMaxWidth().dataNode((RESET / "fault").keyed(fault.key)),
    ) {
        ErrorLine(text = fault.line, testTag = "reset_fault_line")
        CograButton(
            text = stringResource(R.string.reset_new_retry),
            onClick = onRetry,
            kind = ButtonKind.Outlined,
            size = ButtonSize.Compact,
            testTag = (RESET / "fault" / "retry").tag,
        )
    }
}

/** ResetNew.md:17 — no header and no back arrow; the page scrolls (:61). */
@Composable
fun ResetNewScreen(
    state: ResetNewUiState,
    onPasswordChange: (String) -> Unit,
    onConfirmChange: (String) -> Unit,
    onSubmit: () -> Unit,
) {
    // ResetNew.md:77: every way out refuses a press, undimmed, from 200ms after
    // the press of Set the new password until its answer.
    val held = rememberParticiple(state.inFlight)
    BackHandler(enabled = held) {}
    Scaffold(modifier = Modifier.dataNodeSurface()) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 32.dp),
        ) {
            Text(
                text = stringResource(R.string.reset_new_title),
                style = MaterialTheme.typography.headlineSmall,
                // The board's `<h1>` is a block: its node spans the column.
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics { heading() }
                    .dataNode(RESET / "title"),
            )
            Text(
                text = stringResource(R.string.reset_new_body),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .padding(top = 8.dp)
                    .dataNode(RESET / "body"),
            )
            Spacer(Modifier.height(32.dp))
            PasswordPair(state, onPasswordChange, onConfirmChange, onSubmit)
            Spacer(Modifier.height(24.dp))
            WaitingCommit(
                label = stringResource(R.string.reset_new_commit),
                reason = null,
                spokenReason = stringResource(R.string.reset_new_waiting),
                waiting = state.waiting,
                onCommit = onSubmit,
                inFlight = state.inFlight,
                inFlightLabel = stringResource(R.string.reset_new_in_flight),
                fault = state.fault?.let { stringResource(it) },
                faultTestTag = "reset.fault",
                node = RESET / "commit",
            )
            Spacer(Modifier.height(24.dp))
            QuietNote(
                text = stringResource(R.string.reset_new_note),
                modifier = Modifier.dataNode(RESET / "note"),
            )
            LegalDoorsFoot(RESET / "legal", everyReader = true, held = held)
        }
    }
}

/** New password and, under it, Repeat password (ResetNew.md:19-23). */
@Composable
private fun PasswordPair(
    state: ResetNewUiState,
    onPasswordChange: (String) -> Unit,
    onConfirmChange: (String) -> Unit,
    onSubmit: () -> Unit,
) {
    // The board's hidden username names the account; the link check
    // tells this client no address, so none is carried (a design gap
    // reported with the lane).
    CograPasswordField(
        value = state.password,
        onValueChange = onPasswordChange,
        label = stringResource(R.string.reset_new_password_label),
        newPassword = true,
        hint = stringResource(R.string.reset_new_hint),
        error = state.newPasswordLine?.let { stringResource(it) },
        imeAction = ImeAction.Next,
        node = RESET / "password",
    )
    Spacer(Modifier.height(24.dp))
    // ResetNew.md:19, 23 — masked alike, its own reveal, no hint.
    CograPasswordField(
        value = state.confirm,
        onValueChange = onConfirmChange,
        label = stringResource(R.string.reset_new_confirm),
        newPassword = true,
        error = state.confirmLine?.let { stringResource(it) },
        onImeAction = { if (!state.waiting) onSubmit() },
        node = RESET / "confirm",
    )
}
