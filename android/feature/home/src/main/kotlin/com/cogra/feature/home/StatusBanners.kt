// The account-status banners — the application cards, the husk/restore
// card, and parked handshakes — shell-scoped:
// they ride above whichever tab is active until resolved (design.md §6;
// auth.md "Application": an applicant lands in the same shell as a
// member, the application riding along as cards, never a wall).

package com.cogra.feature.home

import android.content.ClipData
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.ErrorLine
import com.cogra.core.designsystem.RowLine
import com.cogra.core.designsystem.RowLineState
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograMark
import com.cogra.core.designsystem.v2.atom.taskRing
import com.cogra.core.designsystem.v2.atom.taskRingColors
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.ErrorCode
import com.cogra.domain.signing.AttachFault
import com.cogra.domain.signing.RegistrationProgress
import kotlinx.coroutines.launch

@Composable
fun StatusBannersRoute(
    actorRestoredResult: Boolean,
    onActorRestoredResultConsumed: () -> Unit,
    onStartKeyCeremony: () -> Unit,
    snackbarHostState: SnackbarHostState,
    /** The screen the banners ride: the application card says it in that screen's words. */
    surface: ApplicationSurface = ApplicationSurface.FEED,
    /** The security notice's `Change password`: the credential screen (FeedSecurityNotice.md). */
    onChangePassword: () -> Unit = {},
    viewModel: HomeViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    LaunchedEffect(actorRestoredResult) {
        if (actorRestoredResult) {
            onActorRestoredResultConsumed()
            viewModel.onActorRestored()
        }
    }
    StatusBannerOneShots(
        state = state,
        snackbarHostState = snackbarHostState,
        onActorRestoredShown = viewModel::onActorRestoredShown,
        onApprovedShown = viewModel::onApprovedShown,
        onWelcomeShown = viewModel::onWelcomeShown,
        onResentShown = viewModel::onResentShown,
        onAskLinkCopiedShown = viewModel::onAskLinkCopiedShown,
    )
    StatusBanners(
        state = state,
        onResendEmailChange = viewModel::onResendEmailChange,
        onResend = viewModel::onResend,
        onResumePending = viewModel::onResumePending,
        onStartKeyCeremony = onStartKeyCeremony,
        onRetryAttach = viewModel::onRetryAttach,
        application = ApplicationCardActions(
            surface = surface,
            askUrl = viewModel::askUrl,
            onCopy = { url ->
                scope.launch {
                    clipboard.setClipEntry(ClipEntry(ClipData.newPlainText(url, url)))
                    viewModel.onAskLinkCopied()
                }
            },
            onPutAway = viewModel::onPutCardAway,
        ),
        securityNotice = { SecurityNoticeCardRoute(onChangePassword = onChangePassword) },
    )
}

/** What the application card needs from its host. */
data class ApplicationCardActions(
    val surface: ApplicationSurface = ApplicationSurface.FEED,
    val askUrl: (String) -> String = { "https://cogra.social/vouch/$it" },
    val onCopy: (String) -> Unit = {},
    val onPutAway: () -> Unit = {},
)

/**
 * The one-shot confirmations — restored, approved, landed, token
 * re-sent — fired once per event on the shell's snackbar
 * host. Every one of them confirms a completed action, and
 * `design/readme.md` §3 rules that such a confirmation is a snackbar:
 * "The snackbar is the confirmation; a line of the layout turned green
 * is not one." A line in the stack would also have no way to leave —
 * the banner stack has no dismissal, so it stood until the app died.
 *
 * Consumed only after the snackbar is done: clearing first would flip
 * the LaunchedEffect key and cancel the showing coroutine.
 */
@Composable
fun StatusBannerOneShots(
    state: HomeUiState,
    snackbarHostState: SnackbarHostState,
    onActorRestoredShown: () -> Unit,
    onApprovedShown: () -> Unit,
    onWelcomeShown: () -> Unit,
    onResentShown: () -> Unit,
    onAskLinkCopiedShown: () -> Unit = {},
) {
    val restoredMessage = stringResource(R.string.home_actor_restored)
    LaunchedEffect(state.actorRestored) {
        if (state.actorRestored) {
            snackbarHostState.showSnackbar(restoredMessage)
            onActorRestoredShown()
        }
    }
    val approvedMessage = stringResource(R.string.home_approved)
    LaunchedEffect(state.approved) {
        if (state.approved) {
            snackbarHostState.showSnackbar(approvedMessage)
            onApprovedShown()
        }
    }
    val welcomeMessage = stringResource(R.string.home_welcome)
    LaunchedEffect(state.welcome) {
        if (state.welcome) {
            snackbarHostState.showSnackbar(welcomeMessage)
            onWelcomeShown()
        }
    }
    val resentMessage = stringResource(R.string.home_verify_resent)
    LaunchedEffect(state.resent) {
        if (state.resent) {
            snackbarHostState.showSnackbar(resentMessage)
            onResentShown()
        }
    }
    val copiedMessage = stringResource(R.string.application_link_copied)
    LaunchedEffect(state.askLinkCopied) {
        if (state.askLinkCopied) {
            snackbarHostState.showSnackbar(copiedMessage)
            onAskLinkCopiedShown()
        }
    }
}

/**
 * The key-restore banner alone, for the screen's collapsing top: a
 * must-act card that follows the reader — away scrolling down, back
 * on any upward scroll — instead of living only at the top of the
 * list (design.md §6). It shows whenever the account's actor key is
 * attached but absent on this device: the member husk, and the
 * applicant whose key lives elsewhere.
 */
@Composable
fun KeyRestoreBannerRoute(
    onRestoreActor: () -> Unit,
    viewModel: HomeViewModel = hiltViewModel(),
    /** The card's data-node where its board registers it (`feed.keyCard`). */
    node: DataNode? = null,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    KeyRestoreBanner(state, onRestoreActor, node)
}

@Composable
fun KeyRestoreBanner(state: HomeUiState, onRestoreActor: () -> Unit, node: DataNode? = null) {
    if (state.loading || !state.keyElsewhere) return
    RestoreCard(onRestoreActor, node)
}

/**
 * The banner stack. Ambient by design: nothing but the security notice
 * renders while the account state loads, and a settled member with
 * nothing pending contributes no UI at all.
 */
@Composable
fun StatusBanners(
    state: HomeUiState,
    onResendEmailChange: (String) -> Unit,
    onResend: () -> Unit,
    onResumePending: () -> Unit,
    onStartKeyCeremony: () -> Unit,
    application: ApplicationCardActions = ApplicationCardActions(),
    /** `Retry` on the key that did not attach (ApplicantFeed.md:39). */
    onRetryAttach: () -> Unit = {},
    /**
     * The security notice, the stack's first row ON THE FEED: the top of the
     * column, above an applicant's cards too (FeedSecurityNotice.md:3, :5). It
     * owes nothing to the account state, so it stands while that loads. The own
     * profile never composes it (seam 513 item 24): no profile board draws it,
     * and the pending notice stays kept until the feed's `Got it`.
     */
    securityNotice: @Composable () -> Unit = {},
) {
    val layout = StackLayout.of(application.surface)
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(layout.gap),
    ) {
        if (application.surface == ApplicationSurface.FEED) securityNotice()
        if (state.loading) return@Column
        if (state.applicant) {
            ApplicantStatus(
                state = state,
                onResendEmailChange = onResendEmailChange,
                onResend = onResend,
                onStartKeyCeremony = onStartKeyCeremony,
                onRetryAttach = onRetryAttach,
                application = application,
                inset = layout.lineInset,
            )
        } else {
            // The member husk warning rides the screen's collapsing top
            // (KeyRestoreBannerRoute), not this stack — it must follow
            // the reader.
            // The vouch card is the feed's own first card (`VouchCardRoute`),
            // never this stack — which the own profile carries too.
            if (state.pendingHandshakes > 0) {
                Card(modifier = Modifier.padding(horizontal = layout.lineInset).fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            stringResource(R.string.home_pending, state.pendingHandshakes),
                            modifier = Modifier.testTag("home_pending"),
                        )
                        OutlinedButton(
                            onClick = onResumePending,
                            modifier = Modifier.testTag("home_resume"),
                        ) {
                            Text(stringResource(R.string.home_resume))
                        }
                    }
                }
            }
        }
    }
}

/**
 * The application riding along in the shell (auth.md "Application"): an
 * applicant already browses; these cards are the only trace of the flow
 * — the actionable proofs (email, key), then a dismissible waiting
 * hint, then the landing status — never a wall.
 */
@Composable
private fun ApplicantStatus(
    state: HomeUiState,
    onResendEmailChange: (String) -> Unit,
    onResend: () -> Unit,
    onStartKeyCeremony: () -> Unit,
    application: ApplicationCardActions,
    onRetryAttach: () -> Unit,
    inset: Dp,
) {
    when (val progress = state.progress) {
        null -> Line(inset) { ApplicantChecking() }
        is RegistrationProgress.AwaitingApproval -> {
            if (!progress.emailVerified) {
                VerifyCard(state, onResendEmailChange, onResend, feedNode(application.surface, "verifyCard"))
            }
            when {
                // The two proofs are independent — both cards can show.
                !progress.keyAttached && !progress.keyOnDevice -> CeremonyCard(
                    onStartKeyCeremony = onStartKeyCeremony,
                    approver = state.application?.application?.approver?.handle,
                    node = feedNode(application.surface, "keyCard"),
                )
                // The applicant's own key, here, did not reach the
                // application (ApplicantFeed.md:37): attach it again,
                // never a fresh key, never "another account".
                !progress.keyAttached && progress.attachFault == AttachFault.FAILED ->
                    AttachKeyCard(onRetryAttach, application.surface)
                // A key sits on the device but the attach was refused —
                // it belongs to another account (ACTOR_KEY_IN_USE). No
                // board draws this card yet, so it keeps the gutter.
                !progress.keyAttached && progress.keyOnDevice -> Line(inset) { KeyElsewhereCard(onStartKeyCeremony) }
                // keyAttached && !keyOnDevice: the restore ask rides the
                // screen's collapsing top (KeyRestoreBanner), not this
                // stack.
                progress.keyAttached && progress.keyOnDevice -> Unit
            }
            // THE APPLICATION CARD (ApplicantWaiting, ApplicantRejected): waiting
            // once every owed step is done, closed whatever they are.
            ApplicationCardSlot(
                state = state,
                stepsDone = progress.keyAttached && progress.keyOnDevice && progress.emailVerified,
                actions = application,
            )
        }
        // THE LANDING CARD (ApplicantLanding.jsx:47; ApplicantLanding.md:5-11):
        // `TaskCard` on the feed card's own ground, its title alone with the
        // key here, no control and no way to put it away.
        RegistrationProgress.AwaitingLanding ->
            TaskCard(
                title = stringResource(R.string.home_landing_title),
                body = null,
                node = feedNode(application.surface, "application"),
                notice = false,
                fallbackTag = "home_landing",
            )
        // The restore ask rides the screen's collapsing top.
        RegistrationProgress.AwaitingSigningKey -> Unit
        RegistrationProgress.Member -> Line(inset) {
            // Momentary: the refresh re-reads the member shape.
            Text(
                text = stringResource(R.string.home_welcome),
                modifier = Modifier.testTag("home_landed"),
            )
        }
        is RegistrationProgress.RejectedByDevice -> Line(inset) {
            ErrorLine(R.string.home_application_rejected, testTag = "home_application_rejected")
        }
        is RegistrationProgress.Refused -> Line(inset) {
            ErrorLine(R.string.error_generic, testTag = "home_application_refused")
        }
        is RegistrationProgress.Failed -> Line(inset) {
            ErrorLine(R.string.error_transport, testTag = "home_application_offline")
        }
    }
}

/**
 * Where the stack's rows stand on their host. ON THE FEED the drawn task
 * cards are cards of the list (`ApplicantFeed.jsx:64-114` inside `FeedList`,
 * `_shared.jsx:531-537`; seam 464): full width, 8dp apart, and every row that
 * is not one of them keeps the list's 16dp gutter. ELSEWHERE (the own
 * profile) the host pads the whole stack, its rows 16dp apart.
 */
private data class StackLayout(val gap: Dp, val lineInset: Dp) {
    companion object {
        fun of(surface: ApplicationSurface): StackLayout = when (surface) {
            ApplicationSurface.FEED -> StackLayout(gap = Space.x2, lineInset = Space.x4)
            ApplicationSurface.PROFILE -> StackLayout(gap = 16.dp, lineInset = 0.dp)
        }
    }
}

/** A row of the stack that is not a drawn task card: it keeps [inset] at each side. */
@Composable
private fun Line(inset: Dp, content: @Composable () -> Unit) {
    Box(Modifier.padding(horizontal = inset)) { content() }
}

/** The board registers the applicant's cards on the feed; elsewhere they stand unnamed. */
private fun feedNode(surface: ApplicationSurface, card: String): DataNode? =
    if (surface == ApplicationSurface.FEED) DataNode("feed") / card else null

/**
 * THE KEY PROOF, NOT YET MADE (`ApplicantFeed.jsx` `keyCard` = `create`,
 * `wording` = app; ApplicantFeed.md:13-17, :49): the notice task card titled
 * `Create your key`, its body naming the member whose approval is in play, and
 * `Create my key` filled in `inverse` opening the ceremony (auth.md step 3).
 * Before that member is read the card stands its title alone — never a
 * placeholder name (no board draws that moment).
 */
@Composable
private fun CeremonyCard(onStartKeyCeremony: () -> Unit, approver: String?, node: DataNode?) {
    TaskCard(
        title = stringResource(R.string.home_create_key_title),
        body = approver?.let { stringResource(R.string.home_create_key_body, "@$it") },
        node = node,
    ) {
        // The board names the button (`create`); the tag the nav graph drives stays on it.
        Box(Modifier.dataNode(node?.div("create"))) {
            CograButton(
                text = stringResource(R.string.home_create_key_button),
                onClick = onStartKeyCeremony,
                kind = ButtonKind.Inverse,
                testTag = "home_create_key",
            )
        }
    }
}

/**
 * THE KEY IN THIS APP THAT DID NOT ATTACH (`ApplicantFeed.jsx` `keyCard` =
 * `attach`, round 66; ApplicantFeed.md:19-21, 37-39): the notice task card
 * titled `Attach your key`, its body the app's wording, and the house line
 * `That didn't go through.` with `Retry` (`SigningPending row`) in `Create my
 * key`'s place. Retry pokes the applicant poll into a pass at once, whose
 * repair attach sends the SAME key again — the one attach the app has, under
 * its one gate — and the card leaves with the pass that reads it attached.
 */
@Composable
private fun AttachKeyCard(onRetry: () -> Unit, surface: ApplicationSurface) {
    val node = feedNode(surface, "keyCard")
    TaskCard(
        title = stringResource(R.string.home_attach_key_title),
        body = stringResource(R.string.home_attach_key_body),
        node = node,
    ) {
        // A block at the card's width, as the board's line stands in it.
        Box(Modifier.fillMaxWidth().dataNode(node?.div("attachFault")?.keyed("attach"))) {
            RowLine(state = RowLineState.DidntGoThrough(onRetry = onRetry), testTag = "home_attach_fault")
        }
    }
}

/**
 * The device's key backs another account, so this account needs its own
 * — the ceremony's fresh mint replaces the stored key (the other
 * account's stays restorable with its recovery code).
 */
@Composable
private fun KeyElsewhereCard(onStartKeyCeremony: () -> Unit) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = stringResource(R.string.home_key_elsewhere_title),
                style = MaterialTheme.typography.titleMedium,
            )
            Text(
                text = stringResource(R.string.home_key_elsewhere_body),
                modifier = Modifier.testTag("home_key_elsewhere"),
            )
            Button(
                onClick = onStartKeyCeremony,
                modifier = Modifier.testTag("home_fresh_key"),
            ) {
                Text(stringResource(R.string.home_key_elsewhere_button))
            }
        }
    }
}

/**
 * The actor key lives elsewhere — restore brings it to this device
 * (KeyElsewhere): the notice [TaskCard], `Restore the key` filled in
 * `inverse` at the small rung.
 */
@Composable
private fun RestoreCard(onRestoreActor: () -> Unit, node: DataNode?) {
    TaskCard(
        title = stringResource(R.string.home_husk_title),
        body = stringResource(R.string.home_husk_body),
        node = node,
    ) {
        CograButton(
            text = stringResource(R.string.home_husk_restore),
            onClick = onRestoreActor,
            kind = ButtonKind.Inverse,
            size = ButtonSize.Compact,
            testTag = node?.div("restore")?.tag ?: "home_restore",
        )
    }
}

/**
 * `TaskCard` (`_shared.jsx:622-671`): the task ring around the card's ground,
 * the title beside the mark, the body under it where there is one, then
 * [content]. [notice] puts it on the account-notice register (`tone="notice"`,
 * the olive split): the `tertiaryContainer` ground, and every ink inside the
 * panel's own — the board scopes `--primary`, `--outline`, `--on-surface` and
 * `--on-surface-variant` to `on-tertiary-container` (`_shared.jsx:633-641`), so
 * an outlined button, a field or a retry drawn inside reads in that pair.
 * Without it, the feed card's own ground (a card that only says how things
 * stand). [fallbackTag] names the card where no registered [node] does.
 */
@Composable
internal fun TaskCard(
    title: String,
    body: String?,
    node: DataNode?,
    notice: Boolean = true,
    fallbackTag: String? = null,
    content: @Composable () -> Unit = {},
) {
    val colors = MaterialTheme.colorScheme
    val ink = if (notice) colors.onTertiaryContainer else colors.onSurface
    val scoped = if (notice) {
        colors.copy(primary = ink, outline = ink, onSurface = ink, onSurfaceVariant = ink)
    } else {
        colors
    }
    val named = node ?: fallbackTag?.let { DataNode(it) }
    Column(
        verticalArrangement = Arrangement.spacedBy(Space.x3),
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(named)
            .clip(MaterialTheme.shapes.medium)
            .background(if (notice) colors.tertiaryContainer else colors.surfaceContainerHighest)
            .taskRing(taskRingColors(), MaterialTheme.shapes.medium)
            // The ring's 2dp stands inside the card's own 16 (`--ring-task-width`).
            .padding(Space.x4 + 2.dp),
    ) {
        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.x3)) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = ink,
                modifier = Modifier.weight(1f).dataNode(node?.div("title")),
            )
            CograMark(size = 20.dp, tint = if (notice) ink else colors.primary)
        }
        body?.let {
            Text(
                text = it,
                style = MaterialTheme.typography.bodyMedium,
                color = if (notice) ink else colors.onSurfaceVariant,
                modifier = Modifier.dataNode(node?.div("body")),
            )
        }
        MaterialTheme(colorScheme = scoped) { content() }
    }
}

/**
 * THE EMAIL PROOF (`ApplicantFeed.jsx:65-100`; ApplicantFeed.md:11, :29, :43):
 * the notice task card `Verify your email`, its title alone, the seven-day
 * consequence once as `note`, and `Resend the link` outlined as `resend`. The
 * app holds no address to print (`address`) nor a way to the change
 * (`wrongAddress`), so the typed address keeps the address row's place — no
 * board draws the field. The link the mail carries is opened on the web
 * (`/verify`); the app takes no pasted token (jakob, round-3 answer 7).
 */
@Composable
private fun VerifyCard(
    state: HomeUiState,
    onResendEmailChange: (String) -> Unit,
    onResend: () -> Unit,
    node: DataNode?,
) {
    TaskCard(
        title = stringResource(R.string.home_verify_title),
        body = null,
        node = node,
        fallbackTag = "home_verify",
    ) {
        OutlinedTextField(
            value = state.resendEmail,
            onValueChange = onResendEmailChange,
            label = { Text(stringResource(R.string.home_verify_email)) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("resend_email"),
        )
        Text(
            text = stringResource(R.string.home_verify_note),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.dataNode(node?.div("note")),
        )
        Box(Modifier.dataNode(node?.div("resend"))) {
            CograButton(
                text = stringResource(R.string.home_verify_resend),
                onClick = onResend,
                kind = ButtonKind.Outlined,
                enabled = state.resendEmail.isNotBlank() && !state.resending,
                testTag = "verify_resend",
            )
        }
        // The re-send's confirmation is the shell's snackbar; the refusal
        // stays on the card, where it happened.
        state.resendError?.let {
            ErrorLine(it.resendMessage(), testTag = "resend_error")
        }
    }
}

private fun ErrorCode.resendMessage(): Int = when (this) {
    ErrorCode.RATE_LIMITED -> R.string.error_rate_limited
    else -> R.string.error_generic
}
