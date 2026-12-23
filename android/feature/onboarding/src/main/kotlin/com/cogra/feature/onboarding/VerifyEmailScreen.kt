// THE VERIFICATION LINK'S LANDING IN THE APP (design/designs/canonical/screens/
// VerifiedApp.jsx and VerifyExpired.jsx; behavior/VerifiedApp.md and
// VerifyExpired.md; design/readme.md "Android's verification landing is
// links-only"). The mail's `/verify?token=` link opens here where App Links
// hand it to the app (jakob 2026-12-17): the link is the proof, so the screen
// carries no field for its secret, no header and no back arrow.
//
// ONE TOKEN OUTCOME COVERS THREE REALITIES — a used link, an expired token and
// an expiry-reaped account all ride VERIFICATION_TOKEN_INVALID (schema
// `verifyEmail` doc) — so VerifyExpired answers all of them in the landing's
// place, never saying which. The web's twin is `web/src/app/verify/verify-view.tsx`.

package com.cogra.feature.onboarding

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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LocalMinimumInteractiveComponentSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.ErrorLine
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograMark
import com.cogra.core.designsystem.v2.atom.CograTextField
import com.cogra.core.designsystem.v2.atom.LegalDoorsAlone
import com.cogra.core.designsystem.v2.atom.LegalDoorsFoot
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ReaderStanding
import com.cogra.domain.repo.OnboardingRepository
import com.cogra.domain.settings.SettingsRepository
import com.cogra.domain.signing.RegistrationFlow
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The verification family's registration — VerifiedApp and VerifyExpired (`nodes.json`, prefix `verify`). */
private val VERIFY = DataNode("verify")

/** The bare page while the link's check is out — undrawn, so no node is registered for it. */
const val VERIFY_CHECKING_TAG = "verify_checking"

/** VerifyExpired's Email field, opened in place for a reader with no session (undrawn as a node). */
const val VERIFY_EMAIL_TAG = "verify_email"

/** VerifyExpired's status line under the pair (undrawn as a node). */
const val VERIFY_RESENT_TAG = "verify_resent"

/** VerifyExpired's fault line above Resend the link (undrawn as a node). */
const val VERIFY_RESEND_FAULT_TAG = "verify_resend_fault"

/** What the link's check answered — the screen it decides. */
sealed interface VerifyCheck {
    /** The check is out: the page stands bare. */
    data object Checking : VerifyCheck

    /** VerifiedApp: the email is verified, the link being the proof. */
    data object Verified : VerifyCheck

    /** VerifiedApp's `link` = `limited`: the check refused by its rate limit (VerifiedApp.md:27). */
    data object Limited : VerifyCheck

    /** VerifiedApp's `link` = `fault`: the check got no answer (VerifiedApp.md:29). */
    data object NoAnswer : VerifyCheck

    /** VerifyExpired: used, replaced, past its time, or no token at all (VerifyExpired.md:3). */
    data object Expired : VerifyCheck
}

/** What VerifyExpired's resend has said, under the pair (VerifyExpired.md:35-37). */
sealed interface ResendStatus {
    /** Signed in: the account's own address, named. */
    data class ToAddress(val address: String) : ResendStatus

    /** Signed out: the typed address, never said to have an account. */
    data object ToAnyone : ResendStatus
}

data class VerifyEmailUiState(
    val check: VerifyCheck = VerifyCheck.Checking,
    /** Signed out, the first press of Resend the link opened the Email field (VerifyExpired.md:21). */
    val emailFieldOpen: Boolean = false,
    val email: String = "",
    /** Resend the link is out: a second press is refused (VerifyExpired.md:15). */
    val resending: Boolean = false,
    /** The status line, standing only after a press (VerifyExpired.md:39). */
    val resent: ResendStatus? = null,
    /** The resend's own fault above Resend the link (VerifyExpired.md:25-27). */
    @StringRes val resendFault: Int? = null,
)

/**
 * The link's check and VerifyExpired's resend.
 *
 * THE LINK IS CHECKED ONCE PER ASK: [start] sends the token the first time
 * the landing stands, and only `Retry` sends it again (VerifiedApp.md:31) —
 * a verification token is consumed by its first use.
 *
 * A VERIFICATION THAT LANDED IS FRESH EVERYWHERE AT ONCE (jakob 2026-12-17:
 * "shows correctly that the verification has been done without refreshing"):
 * the applicant's poll/sign loop is poked into an immediate pass, so the feed's
 * verify card and every surface reading the application answer from the
 * server's new state, not from a pass due in half a minute. Only an applicant
 * is poked — the loop is onboarding-only (android.md "The actor key"); a
 * standing not read yet is read by the feed's own entry, which starts the loop.
 */
@HiltViewModel
class VerifyEmailViewModel @Inject constructor(
    private val onboarding: OnboardingRepository,
    private val settings: SettingsRepository,
    private val registration: RegistrationFlow,
    private val standing: ReaderStanding,
) : ViewModel() {

    private val _state = MutableStateFlow(VerifyEmailUiState())
    val state = _state.asStateFlow()

    private var token: String? = null
    private var started = false

    fun start(token: String?) {
        if (started) return
        started = true
        this.token = token
        if (token == null) {
            _state.update { it.copy(check = VerifyCheck.Expired) }
            return
        }
        check(token)
    }

    /** `Retry` on the link check's fault: the same link is checked again (VerifiedApp.md:31). */
    fun onRetry() {
        val token = token ?: return
        if (_state.value.check == VerifyCheck.Checking) return
        check(token)
    }

    private fun check(token: String) {
        _state.update { it.copy(check = VerifyCheck.Checking) }
        viewModelScope.launch {
            val answer = when (val outcome = onboarding.verifyEmail(token)) {
                is Outcome.Success -> VerifyCheck.Verified
                is Outcome.Failed -> VerifyCheck.NoAnswer
                is Outcome.Refused -> refusal(outcome)
            }
            if (answer == VerifyCheck.Verified && standing.applicant) registration.ensureAdvancing()
            _state.update { it.copy(check = answer) }
        }
    }

    /**
     * What a refused check says of the link. The rate limit and a server
     * fault say nothing of it, so neither is VerifyExpired, which answers a
     * link used, replaced or past its time (VerifyExpired.md:3): the token may
     * still be good, and `Retry` checks it again.
     */
    private fun refusal(outcome: Outcome.Refused): VerifyCheck {
        val codes = outcome.errors.map { it.code }
        return when {
            ErrorCode.RATE_LIMITED in codes -> VerifyCheck.Limited
            ErrorCode.INTERNAL in codes || ErrorCode.UNKNOWN in codes -> VerifyCheck.NoAnswer
            else -> VerifyCheck.Expired
        }
    }

    fun onEmailChange(value: String) = _state.update { it.copy(email = value) }

    /**
     * VerifyExpired's `Resend the link` (VerifyExpired.md:15-37): signed in, to
     * the account's own address; signed out, the first press opens the Email
     * field and sends nothing, the next sends to what was typed. Either answer
     * is said the same whether or not an account still waits (:41).
     */
    fun onResend(signedIn: Boolean) {
        val current = _state.value
        if (current.resending) return
        if (!signedIn && !current.emailFieldOpen) {
            _state.update { it.copy(emailFieldOpen = true) }
            return
        }
        if (!signedIn && current.email.isBlank()) return
        _state.update { it.copy(resending = true, resendFault = null) }
        viewModelScope.launch {
            val address = if (signedIn) ownAddress() else current.email.trim()
            if (address == null) {
                _state.update { it.copy(resending = false, resendFault = R.string.verify_not_sent) }
                return@launch
            }
            val outcome = onboarding.resendVerificationEmail(address)
            _state.update {
                when (outcome) {
                    is Outcome.Success -> it.copy(
                        resending = false,
                        resent = if (signedIn) ResendStatus.ToAddress(address) else ResendStatus.ToAnyone,
                    )
                    is Outcome.Failed -> it.copy(resending = false, resendFault = R.string.verify_not_sent)
                    is Outcome.Refused -> it.copy(resending = false, resendFault = resendRefusal(outcome))
                }
            }
        }
    }

    /**
     * The line a refused resend reads: the mail limit's own sentence, the
     * one every mail limit reads (ApplicantEmail.md; design's reading, seam
     * 702), and the server fault's line for any other refusal. The limit's
     * line rides the server's answer alone, so it says nothing of whether a
     * typed address has an account.
     */
    @StringRes
    private fun resendRefusal(outcome: Outcome.Refused): Int =
        if (outcome.errors.any { it.code == ErrorCode.RATE_LIMITED }) {
            R.string.verify_mail_limit
        } else {
            R.string.verify_not_through
        }

    /** The signed-in account's own address, read when the press needs it. */
    private suspend fun ownAddress(): String? =
        (settings.settingsAccount() as? Outcome.Success)?.value?.email?.takeIf { it.isNotBlank() }
}

@Composable
fun VerifyEmailRoute(
    /** The link's token; null for a bare `/verify`, which reads as a dead link. */
    token: String?,
    signedIn: Boolean,
    /** `Go to the feed`: where app-open lands for the session (VerifiedApp.md:9-11, :19). */
    onGoToFeed: () -> Unit,
    /** `Sign in`, the way on with no session (VerifiedApp.md:15, VerifyExpired.md:31). */
    onSignIn: () -> Unit,
    /** System Back: the platform leaves to wherever the mail link was opened from (VerifiedApp.md:23). */
    onLeave: () -> Unit,
    viewModel: VerifyEmailViewModel = hiltViewModel(),
) {
    LaunchedEffect(token) { viewModel.start(token) }
    val state by viewModel.state.collectAsStateWithLifecycle()
    // From 200ms after a press of Resend the link until its answer, the
    // screen's ways out refuse a press, unchanged in face (VerifyExpired.md:47).
    val held = rememberParticiple(state.resending)
    val onward = { if (!held) (if (signedIn) onGoToFeed else onSignIn)() }
    BackHandler { if (!held) onLeave() }
    when (state.check) {
        VerifyCheck.Checking -> Scaffold(
            modifier = Modifier.dataNodeSurface().testTag(VERIFY_CHECKING_TAG),
        ) { padding -> LegalDoorsAlone(VERIFY / "legal", Modifier.padding(padding)) }
        VerifyCheck.Verified -> VerifiedAppScreen(signedIn = signedIn, onOnward = onward)
        VerifyCheck.Limited, VerifyCheck.NoAnswer -> VerifyCheckFaultScreen(
            limited = state.check == VerifyCheck.Limited,
            onRetry = viewModel::onRetry,
        )
        VerifyCheck.Expired -> VerifyExpiredScreen(
            state = state,
            signedIn = signedIn,
            resendingSlow = held,
            onEmailChange = viewModel::onEmailChange,
            onResend = { viewModel.onResend(signedIn) },
            onOnward = onward,
        )
    }
}

/**
 * VerifiedApp: the mark, the heading and the way on, centred, the one way on
 * a text button (VerifiedApp.md:5-7); no header, no back arrow; the page
 * scrolls when its content outgrows the screen (:21).
 */
@Composable
fun VerifiedAppScreen(signedIn: Boolean, onOnward: () -> Unit) {
    Scaffold(modifier = Modifier.dataNodeSurface()) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Space.x6),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Spacer(Modifier.weight(1f))
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                CograMark(modifier = Modifier.dataNode(VERIFY / "mark"), size = 56.dp)
                Text(
                    text = stringResource(R.string.verify_title),
                    style = MaterialTheme.typography.headlineSmall,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .padding(top = Space.x6)
                        .semantics { heading() }
                        .dataNode(VERIFY / "title"),
                )
                Spacer(Modifier.height(Space.x6))
                CograButton(
                    text = stringResource(if (signedIn) R.string.verify_go_to_feed else R.string.verify_sign_in),
                    onClick = onOnward,
                    kind = ButtonKind.Text,
                    modifier = Modifier.dataNode(VERIFY / "onward"),
                )
            }
            LegalDoorsFoot(VERIFY / "legal", Modifier.padding(bottom = Space.x8), top = 0.dp)
        }
    }
}

/**
 * The link's check that did not answer with the link (VerifiedApp.md:27-31;
 * VerifiedApp.jsx `FAULT`, `ResetNew`'s link-check shape): the line over an
 * outlined `Retry` sized to its word, leading the column — no mark, no
 * heading, the email not verified. Each value is its own `verify.fault`
 * copy keyed by the board's `link` chip.
 */
@Composable
fun VerifyCheckFaultScreen(limited: Boolean, onRetry: () -> Unit) {
    val fault = (VERIFY / "fault").keyed(if (limited) "limited" else "fault")
    Scaffold(modifier = Modifier.dataNodeSurface()) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Space.x6, vertical = Space.x8),
        ) {
            Column(
                verticalArrangement = Arrangement.spacedBy(Space.x3),
                modifier = Modifier.fillMaxWidth().dataNode(fault),
            ) {
                ErrorLine(
                    text = if (limited) R.string.verify_limited else R.string.verify_unchecked,
                    testTag = "verify_fault_line",
                )
                CograButton(
                    text = stringResource(R.string.verify_retry),
                    onClick = onRetry,
                    kind = ButtonKind.Outlined,
                    size = ButtonSize.Compact,
                    testTag = (VERIFY / "fault" / "retry").tag,
                )
            }
            LegalDoorsFoot(VERIFY / "legal")
        }
    }
}

/**
 * VerifyExpired (VerifyExpired.md): no header, no back arrow, no mark; the
 * heading and the paragraph, then `Resend the link` outlined over the plain
 * way on, following the words (:5-9); the Email field opens in place above
 * the pair (:21); the resend's fault stands above Resend the link (:25-27)
 * and its status line under the pair (:35-39).
 */
@Composable
fun VerifyExpiredScreen(
    state: VerifyEmailUiState,
    signedIn: Boolean,
    /** Past 200ms unanswered: Resend the link reads `Resending the link…` (VerifyExpired.md:17). */
    resendingSlow: Boolean,
    onEmailChange: (String) -> Unit,
    onResend: () -> Unit,
    onOnward: () -> Unit,
) {
    Scaffold(modifier = Modifier.dataNodeSurface()) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Space.x6, vertical = Space.x8),
        ) {
            Text(
                text = stringResource(R.string.verify_expired_title),
                style = MaterialTheme.typography.headlineSmall,
                // The board's `<h1>` is a block: its node spans the column.
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics { heading() }
                    .dataNode(VERIFY / "title"),
            )
            Text(
                text = stringResource(R.string.verify_expired_body),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = Space.x2)
                    .dataNode(VERIFY / "body"),
            )
            if (!signedIn && state.emailFieldOpen) {
                Spacer(Modifier.height(Space.x6))
                CograTextField(
                    value = state.email,
                    onValueChange = onEmailChange,
                    label = stringResource(R.string.verify_email),
                    keyboardOptions = KeyboardOptions(
                        capitalization = KeyboardCapitalization.None,
                        autoCorrectEnabled = false,
                        keyboardType = KeyboardType.Email,
                        imeAction = ImeAction.Go,
                    ),
                    contentType = ContentType.EmailAddress,
                    testTag = VERIFY_EMAIL_TAG,
                )
            }
            Spacer(Modifier.height(Space.x6))
            ResendPair(state, signedIn, resendingSlow, onResend, onOnward)
            state.resent?.let { ResentLine(it) }
            LegalDoorsFoot(VERIFY / "legal", held = resendingSlow)
        }
    }
}

/** The status line under the pair, answering a press of Resend the link (VerifyExpired.md:35-39). */
@Composable
private fun ResentLine(resent: ResendStatus) {
    Text(
        text = when (resent) {
            is ResendStatus.ToAddress -> stringResource(R.string.verify_resent_to, resent.address)
            ResendStatus.ToAnyone -> stringResource(R.string.verify_resent_anyone)
        },
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = Space.x4)
            .semantics { liveRegion = LiveRegionMode.Polite }
            .testTag(VERIFY_RESENT_TAG),
    )
}

/** `NetworkError`'s pair: the outlined act that might fix it over the plain way on, 8dp apart. */
@Composable
private fun ResendPair(
    state: VerifyEmailUiState,
    signedIn: Boolean,
    resendingSlow: Boolean,
    onResend: () -> Unit,
    onOnward: () -> Unit,
) {
    // THE DRAWN 40dp PAIR STAYS THE LAYOUT'S (`cg-hit`, readme §10), as
    // ResetExpired's pair keeps it; the 48dp target stays Compose's pointer input's.
    CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides Dp.Unspecified) {
        Column(verticalArrangement = Arrangement.spacedBy(Space.x2)) {
            state.resendFault?.let { ErrorLine(text = it, testTag = VERIFY_RESEND_FAULT_TAG) }
            CograButton(
                text = stringResource(if (resendingSlow) R.string.verify_resending else R.string.verify_resend),
                // Refuses a second press while out, and never dims (VerifyExpired.md:15).
                onClick = { if (!state.resending) onResend() },
                kind = ButtonKind.Outlined,
                modifier = Modifier
                    .fillMaxWidth()
                    .dataNode(VERIFY / "resend"),
            )
            CograButton(
                text = stringResource(if (signedIn) R.string.verify_go_to_feed else R.string.verify_sign_in),
                onClick = onOnward,
                kind = ButtonKind.Text,
                modifier = Modifier
                    .fillMaxWidth()
                    .dataNode(VERIFY / "onward"),
            )
        }
    }
}
