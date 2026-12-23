// JOIN (design/designs/canonical/screens/Join.jsx, JoinErrors.jsx;
// behavior/Join.md, JoinErrors.md): the application form under its
// inviter's face, reached once the invite link checks out.

package com.cogra.feature.onboarding

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.NameInText
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograDateFields
import com.cogra.core.designsystem.v2.atom.CograPasswordField
import com.cogra.core.designsystem.v2.atom.CograRowButton
import com.cogra.core.designsystem.v2.atom.CograTextField
import com.cogra.core.designsystem.v2.atom.DatePart
import com.cogra.core.designsystem.v2.atom.EntryHeadQuiet
import com.cogra.core.designsystem.v2.atom.EntryQuietPick
import com.cogra.core.designsystem.v2.atom.HelpDot
import com.cogra.core.designsystem.v2.atom.LegalDoorsFoot
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.core.designsystem.v2.atom.WaitingCommit
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.core.designsystem.v2.media.CograAvatar
import com.cogra.domain.BirthDate
import com.cogra.domain.InviterView
import kotlin.math.roundToInt
import com.cogra.core.designsystem.R as DesignR

/** Join's registered prefix (`nodes.json` `join`, round 28). */
val JOIN = DataNode("join")

@Composable
fun JoinRoute(
    inviteId: String,
    inviter: InviterView,
    onBack: () -> Unit,
    onAbout: () -> Unit,
    onTerms: () -> Unit,
    onPrivacy: () -> Unit,
    onSignIn: () -> Unit,
    /** The registration found the link spent: the door's unusable reading takes over. */
    onSpent: () -> Unit,
    /** The account is made: the applicant days begin. */
    onCreated: () -> Unit,
    viewModel: JoinViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(state.spent) { if (state.spent) onSpent() }
    LaunchedEffect(state.created) { if (state.created) onCreated() }
    JoinScreen(
        state = state,
        inviter = inviter,
        onHandleChange = viewModel::onHandleChange,
        onEmailChange = viewModel::onEmailChange,
        onPasswordChange = viewModel::onPasswordChange,
        onConfirmChange = viewModel::onConfirmChange,
        onBirthDateChange = viewModel::onBirthDateChange,
        onSubmit = { viewModel.onSubmit(inviteId) },
        onBack = onBack,
        onAbout = onAbout,
        onTerms = onTerms,
        onPrivacy = onPrivacy,
        onSignIn = {
            viewModel.onLeave()
            onSignIn()
        },
    )
}

@Composable
fun JoinScreen(
    state: JoinUiState,
    inviter: InviterView,
    onHandleChange: (String) -> Unit,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onSubmit: () -> Unit,
    onConfirmChange: (String) -> Unit = {},
    onBirthDateChange: (BirthDate) -> Unit = {},
    onBack: () -> Unit = {},
    onAbout: () -> Unit = {},
    onTerms: () -> Unit = {},
    onPrivacy: () -> Unit = {},
    onSignIn: () -> Unit = {},
) {
    // Join.md:51, :55: every way out refuses a press, never dimmed, from 200ms
    // after the press of Create account until its answer comes.
    val held = rememberParticiple(state.inFlight)
    BackHandler(enabled = held) {}
    val unlessHeld: (() -> Unit) -> () -> Unit = { action -> { if (!held) action() } }
    Scaffold(
        modifier = Modifier.dataNodeSurface(),
        topBar = {
            PageHeader(
                onBack = unlessHeld(onBack),
                // Join.md:23 — the screen's one explanation, named for where it goes.
                action = {
                    HelpDot(
                        onHelp = unlessHeld(onAbout),
                        contentDescription = stringResource(R.string.join_help),
                        testTag = (JOIN / "header" / "help").tag,
                    )
                },
                node = JOIN / "header",
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 32.dp),
        ) {
            Inviter(inviter)
            Spacer(Modifier.height(32.dp))
            val edits = FieldEdits(onHandleChange, onEmailChange, onPasswordChange, onConfirmChange, onBirthDateChange)
            Fields(state, edits, onSubmit)
            Spacer(Modifier.height(24.dp))
            Actions(state, onSubmit, unlessHeld(onSignIn), unlessHeld(onTerms), unlessHeld(onPrivacy))
            LegalDoorsFoot(JOIN / "legal", everyReader = true, held = held)
        }
    }
}

/** The commit stack: the fault, the public line, the accept sentence, Create account, Sign in, the notice. */
@Composable
private fun Actions(
    state: JoinUiState,
    onSubmit: () -> Unit,
    onSignIn: () -> Unit,
    onTerms: () -> Unit,
    onPrivacy: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        state.fault?.let { fault ->
            Text(
                text = stringResource(fault.text()),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics { liveRegion = LiveRegionMode.Polite }
                    .dataNode(JOIN / "fault"),
            )
        }
        PublicLine()
        // THE TERMS ARE ACCEPTED BY THE PRESS (Join.md:101-103): the line
        // stands directly above Create account, and no checkbox stands
        // anywhere on the form.
        LegalLine(
            sentence = stringResource(R.string.join_terms),
            door = stringResource(R.string.join_terms_door),
            onOpen = onTerms,
            node = JOIN / "terms",
        )
        WaitingCommit(
            label = stringResource(R.string.join_create),
            reason = null,
            spokenReason = stringResource(R.string.join_waiting),
            waiting = state.waiting,
            onCommit = onSubmit,
            inFlight = state.inFlight,
            inFlightLabel = stringResource(R.string.join_creating),
            node = JOIN / "commit",
        )
        // The board's text button keeps its drawn 40dp in the layout and
        // answers at 48 (`cg-hit`), which the row button does; Material's
        // own button would grow the stack by its touch target instead.
        CograRowButton(
            text = stringResource(R.string.entry_sign_in),
            onClick = onSignIn,
            kind = ButtonKind.Text,
            modifier = Modifier.fillMaxWidth(),
            testTag = (JOIN / "signInDoor").tag,
        )
        // The Privacy Policy is a notice, never part of the acceptance
        // (Join.md:105): its own line at the form's foot.
        LegalLine(
            sentence = stringResource(R.string.join_privacy),
            door = stringResource(R.string.join_privacy_door),
            onOpen = onPrivacy,
            node = JOIN / "privacy",
        )
    }
}

/** `join.public`: always directly above the Terms line, under the failure line when one stands. */
@Composable
private fun PublicLine() {
    Text(
        text = stringResource(R.string.join_public),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(JOIN / "public"),
    )
}

/**
 * The face and the name over the form are the link's inviter's (Join.md:9):
 * their picture, or the monogram where there is none, and the heading naming
 * them by their written name, else their handle with its @ (the monogram keeps
 * the bare letter). The line under it keeps the
 * handle — `@mira's approval brings you in`, as the board writes it.
 *
 * The quiet entry head stands behind the block, its walk growing out of the
 * picture (`EntryHeadQuiet`; jakob 2026-12-21, N7).
 */
@Composable
private fun Inviter(inviter: InviterView) {
    Box(Modifier.fillMaxWidth()) {
        EntryHeadQuiet()
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = EntryQuietPick),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            CograAvatar(name = inviter.name, size = 64.dp, url = inviter.avatarUrl, testTag = (JOIN / "avatar").tag)
            // Join.md:13 — the name wraps as one unit, whole on a line or cut at its end.
            NameInText(
                text = stringResource(R.string.join_heading, inviter.displayName ?: "@${inviter.handle}"),
                names = listOfNotNull(inviter.displayName),
                style = MaterialTheme.typography.headlineSmall.copy(textAlign = TextAlign.Center),
                modifier = Modifier
                    .padding(top = 16.dp)
                    .semantics { heading() }
                    .dataNode(JOIN / "title"),
            )
            NameInText(
                text = stringResource(R.string.join_lead, inviter.handle),
                style = MaterialTheme.typography.bodyMedium.copy(textAlign = TextAlign.Center),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .padding(top = 8.dp)
                    .dataNode(JOIN / "body"),
            )
        }
    }
}

/** What the form's fields hand back as they are typed in. */
private class FieldEdits(
    val handle: (String) -> Unit,
    val email: (String) -> Unit,
    val password: (String) -> Unit,
    val confirm: (String) -> Unit,
    val birthDate: (BirthDate) -> Unit,
)

@Composable
private fun Fields(state: JoinUiState, edits: FieldEdits, onSubmit: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        // The `handle` kind: an ASCII keyboard, no caps or correction, and
        // no autofill on Android (TextField.prompt.md's kinds table).
        CograTextField(
            value = state.handle,
            onValueChange = edits.handle,
            label = stringResource(R.string.join_handle),
            hint = stringResource(R.string.join_handle_hint),
            error = state.handleLine?.let { stringResource(it.text()) },
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.None,
                autoCorrectEnabled = false,
                keyboardType = KeyboardType.Ascii,
                imeAction = ImeAction.Next,
            ),
            node = JOIN / "handle",
        )
        // The `email` kind on a credential form: the email keyboard, and the
        // address is the account's username to autofill.
        CograTextField(
            value = state.email,
            onValueChange = edits.email,
            label = stringResource(R.string.join_email),
            error = state.emailLine?.let { stringResource(it.text()) },
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.None,
                autoCorrectEnabled = false,
                keyboardType = KeyboardType.Email,
                imeAction = ImeAction.Next,
            ),
            contentType = ContentType.Username,
            node = JOIN / "email",
        )
        CograPasswordField(
            value = state.password,
            onValueChange = edits.password,
            label = stringResource(R.string.join_password),
            newPassword = true,
            hint = stringResource(R.string.join_password_hint),
            error = state.passwordLine?.let { stringResource(it.text()) },
            // `PasswordField.jsx`: `next` above its Repeat password.
            imeAction = ImeAction.Next,
            node = JOIN / "password",
        )
        // Join.md:39 — masked like Password, its own reveal, no hint.
        CograPasswordField(
            value = state.confirm,
            onValueChange = edits.confirm,
            label = stringResource(R.string.join_confirm),
            newPassword = true,
            error = state.confirmLine?.let { stringResource(it.text()) },
            imeAction = ImeAction.Next,
            node = JOIN / "confirm",
        )
        DateOfBirth(state, edits.birthDate, onSubmit)
    }
}

/**
 * The date of birth, last among the fields (Join.md, B1): three empty typed
 * fields, no preset and no hint, under one label. Its one line stands under
 * all three, and the year's return key submits.
 */
@Composable
private fun DateOfBirth(state: JoinUiState, onChange: (BirthDate) -> Unit, onSubmit: () -> Unit) {
    val born = state.birthDate
    CograDateFields(
        label = stringResource(R.string.join_birth_date),
        parts = listOf(
            DatePart(
                name = "day",
                label = stringResource(R.string.join_birth_day),
                value = born.day,
                onValueChange = { onChange(born.copy(day = it)) },
                contentType = ContentType.BirthDateDay,
                weight = 1f,
                imeAction = ImeAction.Next,
            ),
            DatePart(
                name = "month",
                label = stringResource(R.string.join_birth_month),
                value = born.month,
                onValueChange = { onChange(born.copy(month = it)) },
                contentType = ContentType.BirthDateMonth,
                weight = 1f,
                imeAction = ImeAction.Next,
            ),
            DatePart(
                name = "year",
                label = stringResource(R.string.join_birth_year),
                value = born.year,
                onValueChange = { onChange(born.copy(year = it)) },
                contentType = ContentType.BirthDateYear,
                weight = 2f,
                imeAction = ImeAction.Go,
                onGo = { if (!state.waiting) onSubmit() },
            ),
        ),
        error = state.dateLine?.let { stringResource(it.text()) },
        node = JOIN / "birthDate",
    )
}

/**
 * One of the registration's two legal lines, its [door] a link inside the
 * sentence (the board's `<a>`: `primary`, underlined). The page it opens goes
 * over the form, whose fields stay as typed with the form's own ViewModel, in
 * memory alone (Join.md:107, 109).
 *
 * THE DOOR IS ITS OWN NODE (`join.terms.open`, `join.privacy.open`): Compose
 * gives a text link no node a tag can reach, so the door's words are marked
 * by a box laid over their bounds from the text's own layout — the same
 * bounds the link answers on.
 */
@Composable
private fun LegalLine(sentence: String, door: String, onOpen: () -> Unit, node: DataNode) {
    val doorStyle = TextLinkStyles(
        style = SpanStyle(color = MaterialTheme.colorScheme.primary, textDecoration = TextDecoration.Underline),
    )
    val start = sentence.indexOf(door)
    val text = buildAnnotatedString {
        if (start < 0) {
            append(sentence)
        } else {
            append(sentence.substring(0, start))
            withLink(LinkAnnotation.Clickable(tag = door, styles = doorStyle) { onOpen() }) { append(door) }
            append(sentence.substring(start + door.length))
        }
    }
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    // The line's node holds both its words and its door, as the board's
    // `<p>` holds its `<a>`.
    Box(
        Modifier
            .fillMaxWidth()
            .testTag(node.tag),
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            onTextLayout = { layout = it },
            modifier = Modifier.fillMaxWidth(),
        )
        val bounds = layout?.takeIf { start >= 0 }?.getPathForRange(start, start + door.length)?.getBounds()
        if (bounds != null) {
            val density = LocalDensity.current
            Box(
                Modifier
                    .offset { IntOffset(bounds.left.roundToInt(), bounds.top.roundToInt()) }
                    .size(with(density) { bounds.width.toDp() }, with(density) { bounds.height.toDp() })
                    .dataNode(node / "open"),
            )
        }
    }
}

private fun JoinLine.text(): Int = when (this) {
    JoinLine.HANDLE_SHAPE -> R.string.join_handle_shape
    JoinLine.HANDLE_TAKEN -> R.string.join_handle_taken
    JoinLine.EMAIL_SHAPE -> R.string.join_email_shape
    JoinLine.EMAIL_IN_USE -> R.string.join_email_in_use
    JoinLine.PASSWORD_SHORT -> R.string.join_password_short
    JoinLine.PASSWORD_LONG -> R.string.join_password_long
    JoinLine.PASSWORD_BREACHED -> R.string.join_password_breached
    JoinLine.PASSWORDS_DIFFER -> R.string.join_passwords_differ
    JoinLine.DATE_UNDERAGE -> R.string.join_date_underage
    JoinLine.DATE_NONEXISTENT -> R.string.join_date_nonexistent
}

private fun JoinFault.text(): Int = when (this) {
    JoinFault.NO_ANSWER -> R.string.entry_no_answer
    JoinFault.NOT_THROUGH -> R.string.entry_not_through
    JoinFault.RATE_LIMITED -> DesignR.string.limit_reached_for_now
}
