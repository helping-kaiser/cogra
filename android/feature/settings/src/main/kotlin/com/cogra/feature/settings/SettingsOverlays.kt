// What opens over the settings page: the two sign-out asks (`SignOutConfirm`,
// `SignOutClear`), the erase (`EraseConfirm`), the ask before sensitive content
// always shows (`AlwaysShowConfirm`) and the default license sheet
// (`SettingsLicense`). All register under the page's own `settings` prefix.

package com.cogra.feature.settings

import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.ErrorLine
import com.cogra.core.designsystem.LocalSnackbarHostState
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograSheetHost
import com.cogra.core.designsystem.v2.atom.CograSheetSurface
import com.cogra.core.designsystem.v2.atom.DialogSurface
import com.cogra.core.designsystem.v2.atom.Hairline
import com.cogra.core.designsystem.v2.atom.HelpDialog
import com.cogra.core.designsystem.v2.atom.HelpDot
import com.cogra.core.designsystem.v2.atom.QuietNote
import com.cogra.core.designsystem.v2.atom.SheetTitle
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.core.designsystem.v2.compose.AttributionTiers
import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.core.designsystem.v2.compose.LicenseAxis
import com.cogra.core.designsystem.v2.compose.LicenseAxisLabel
import com.cogra.core.designsystem.v2.compose.ProvenanceTiers
import com.cogra.core.designsystem.v2.compose.licenseSummary
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.LicenseChoice
import com.cogra.domain.identity.LockFault

private val Dialog = DataNode("settings") / "dialog"
private val LicenseSheet = DataNode("settings") / "licenseSheet"

/** Where the key step stands in `Sign out without a backup?`, on every surface that raises it. */
internal val SignOutDialogExport = Dialog / "export"

/**
 * The two sign-out asks over whichever surface signs out: Settings' row and the
 * frozen screen, which runs its sign-out as the row does (AccountFrozen.md).
 * [keyNotGiven]: the step's fault stands, which the first ask's words answer.
 */
@Composable
internal fun SignOutDialogs(
    state: SettingsUiState,
    actions: SettingsActions,
    keyNotGiven: Boolean = false,
    keyStep: @Composable () -> Unit,
) {
    if (state.signOutConfirmOpen) {
        SignOutConfirm(
            onMakeRecoveryCode = actions.onMakeRecoveryCode,
            onLock = actions.onSignOutKeepLocked,
            onErase = actions.onEraseAndSignOut,
            onDismiss = actions.onDismissSignOutConfirm,
            signingOut = state.signingOut,
            pressed = state.signOutPressed,
            fault = state.lockFault,
            keyNotGiven = keyNotGiven,
            keyStep = keyStep,
        )
    }
    if (state.signOutClearOpen) {
        SignOutClear(
            onLeave = actions.onSignOutClear,
            onDismiss = actions.onDismissSignOutClear,
            signingOut = state.signingOut,
        )
    }
}

/**
 * `SignOutConfirm` — asked only when the don't-remember switch is on and
 * this phone holds the only copy of an unbacked key. Focus lands on the
 * title and stays inside (the dialog window traps it); the scrim and
 * system Back close it, still signed in (SignOutConfirm.md:13, :33, :35).
 *
 * THREE ANSWERS, the board's order (`:11`): `Make a recovery code` filled
 * and leading, then `Sign out, keep them locked` and `Erase them and sign
 * out`, both quiet.
 *
 * THE PRESSED ANSWER WAITS IN ITS OWN PLACE (`:25`; jakob 2026-12-04,
 * question 12): while [signingOut], the dialog holds — the scrim, Back and
 * every answer wait — and past 200ms the [pressed] answer alone reads
 * `Signing out…`, the Settings row's word for the same act, never a
 * spinner; the dialog then wears the `signing` key.
 *
 * A KEEP-LOCKED FAULT STANDS IN THE DIALOG (`:27`, `:29`, `:31`): its line
 * in the master's `line` slot between the body and the answers, the dialog
 * keyed `failed`, `refused` or `limited`; on no answer or a refusal the
 * lock answer reads `Retry`, on the limit it keeps its word.
 *
 * THE KEY STANDS ABOVE THE ANSWERS: [keyStep] is a place between the body and
 * the answers and gives nothing back, so each answer acts as it reads whether
 * or not the key was unlocked or copied. The window is secure for the key.
 *
 * WHERE THE STEP SAYS THE KEY IS NOT GIVEN ([keyNotGiven]), the body stands
 * without its first sentence, which speaks of the copy held here (`:69`).
 */
@Composable
internal fun SignOutConfirm(
    onMakeRecoveryCode: () -> Unit,
    onLock: () -> Unit,
    onErase: () -> Unit,
    onDismiss: () -> Unit,
    signingOut: Boolean = false,
    pressed: SignOutAnswer? = null,
    fault: LockFault? = null,
    keyNotGiven: Boolean = false,
    keyStep: @Composable () -> Unit = {},
) {
    val titleFocus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { titleFocus.requestFocus() } }
    val late = rememberParticiple(signingOut)
    val held = { answer: () -> Unit -> { if (!signingOut) answer() } }
    val key = when {
        late -> SIGNING
        fault != null -> fault.key
        else -> null
    }
    val lockWord = lockWordOf(late, pressed, fault)
    val eraseWord = if (late && pressed == SignOutAnswer.ERASE) {
        R.string.settings_leaving_signing_out
    } else {
        R.string.sign_out_confirm_erase
    }
    // The house dialog (`DialogSurface`): 320 wide, border-box, the title the
    // whole headline-small role.
    DialogSurface(
        title = stringResource(R.string.sign_out_confirm_title),
        paragraphs = listOf(stringResource(bodyOf(keyNotGiven))),
        onScrimPress = held(onDismiss),
        node = if (key != null) Dialog.keyed(key) else Dialog,
        titleFocus = titleFocus,
        // The page's snackbar stands under the scrim: the step answers its own copies.
        step = { CompositionLocalProvider(LocalSnackbarHostState provides null, content = keyStep) },
        secure = true,
        extra = {
            // No line while the pressed answer waits (the `signing` chip draws none).
            if (fault != null && !late) ErrorLine(fault.line, (Dialog / "line").tag)
        },
        actions = {
            CograButton(
                text = stringResource(R.string.sign_out_confirm_recovery),
                onClick = held(onMakeRecoveryCode),
                modifier = Modifier.dataNode(Dialog / "recovery"),
            )
            CograButton(
                text = stringResource(lockWord),
                onClick = held(onLock),
                kind = ButtonKind.Text,
                modifier = Modifier.dataNode(Dialog / "lock"),
            )
            CograButton(
                text = stringResource(eraseWord),
                onClick = held(onErase),
                kind = ButtonKind.Text,
                modifier = Modifier.dataNode(Dialog / "erase"),
            )
        },
    )
}

/** The body, its first sentence gone where the step says the key is not given (SignOutConfirm.md:69). */
private fun bodyOf(keyNotGiven: Boolean): Int =
    if (keyNotGiven) R.string.sign_out_confirm_body_not_given else R.string.sign_out_confirm_body

/**
 * The lock answer's word: `Signing out…` while it waits (SignOutConfirm.md:25), `Retry` after no
 * answer or a refusal (`:27`, `:29`), its own word otherwise and on the limit (`:31`).
 */
private fun lockWordOf(late: Boolean, pressed: SignOutAnswer?, fault: LockFault?): Int = when {
    late && pressed == SignOutAnswer.LOCK -> R.string.settings_leaving_signing_out
    fault == LockFault.NO_ANSWER || fault == LockFault.REFUSED -> R.string.retry
    else -> R.string.sign_out_confirm_lock
}

/** The dialog's chip key for a keep-locked fault (nodes.json `SignOutConfirm`, the answer chip). */
private val LockFault.key: String
    get() = when (this) {
        LockFault.NO_ANSWER -> "failed"
        LockFault.REFUSED -> "refused"
        LockFault.LIMITED -> "limited"
    }

/** The fault's line (SignOutConfirm.md:27, :29, :31). */
private val LockFault.line: Int
    get() = when (this) {
        LockFault.NO_ANSWER -> R.string.sign_out_confirm_line_failed
        LockFault.REFUSED -> R.string.sign_out_confirm_line_refused
        LockFault.LIMITED -> R.string.sign_out_confirm_line_limited
    }

/**
 * `SignOutClear` — `Sign out and clear this app?`, raised at every sign-out
 * with the don't-remember switch on while this phone holds a backed key
 * (SignOutClear.md:3, :5; Settings.md:191). Nothing is cleared before an
 * answer. `Cancel` quiet on the left, `Sign out` filled on the right
 * (`:11`); focus lands on the title and stays inside (`:13`). `Sign out`
 * ends the session and clears this app whatever the server answers (`:15`),
 * and past 200ms reads `Signing out…` in its own place, the dialog keyed
 * `signing` (`:17`). Cancel, the scrim and Back close it, still signed in,
 * nothing cleared (`:19`-`:23`).
 */
@Composable
internal fun SignOutClear(onLeave: () -> Unit, onDismiss: () -> Unit, signingOut: Boolean = false) {
    val titleFocus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { titleFocus.requestFocus() } }
    val late = rememberParticiple(signingOut)
    val held = { answer: () -> Unit -> { if (!signingOut) answer() } }
    DialogSurface(
        title = stringResource(R.string.sign_out_clear_title),
        paragraphs = listOf(stringResource(R.string.sign_out_clear_body)),
        onScrimPress = held(onDismiss),
        node = if (late) Dialog.keyed(SIGNING) else Dialog,
        titleFocus = titleFocus,
        actions = {
            CograButton(
                text = stringResource(R.string.sign_out_clear_cancel),
                onClick = held(onDismiss),
                kind = ButtonKind.Text,
                modifier = Modifier.dataNode(Dialog / "cancel"),
            )
            CograButton(
                text = stringResource(
                    if (late) R.string.settings_leaving_signing_out else R.string.sign_out_clear_leave,
                ),
                onClick = held(onLeave),
                modifier = Modifier.dataNode(Dialog / "leave"),
            )
        },
    )
}

/** The dialog's key while its pressed answer waits (nodes.json `SignOutConfirm`, the answer chip). */
private const val SIGNING = "signing"

/**
 * `EraseConfirm` — the think-twice dialog in front of the wipe; the Clearing
 * data row raises it and nothing is erased before an answer
 * (EraseConfirm.md:3). Drawn once per backup state, because the safe answer
 * differs: with no recovery code `Make a recovery code` leads, filled, and
 * the erase is the quiet answer (`:11`); with one made, the destructive
 * dialog's own shape — the erase quiet on the left, `Cancel` filled on the
 * right (`:13`). The erase never takes the error colour (`:15`). Focus lands
 * on the title and stays inside; the scrim and system Back close it, still
 * signed in, nothing erased (`:25`, `:27`). Each answer wears its chip's key.
 */
@Composable
internal fun EraseConfirm(
    backupMade: Boolean,
    onMakeRecoveryCode: () -> Unit,
    onErase: () -> Unit,
    onDismiss: () -> Unit,
) {
    val titleFocus = remember { FocusRequester() }
    val chip = if (backupMade) "made" else "none"
    LaunchedEffect(Unit) { runCatching { titleFocus.requestFocus() } }
    DialogSurface(
        title = stringResource(R.string.erase_confirm_title),
        paragraphs = listOf(
            stringResource(if (backupMade) R.string.erase_confirm_body_made else R.string.erase_confirm_body_none),
        ),
        onScrimPress = onDismiss,
        node = Dialog,
        titleFocus = titleFocus,
        actions = {
            if (backupMade) {
                EraseAnswer(chip, onErase)
                CograButton(
                    text = stringResource(R.string.erase_confirm_cancel),
                    onClick = onDismiss,
                    modifier = Modifier.dataNode((Dialog / "cancel").keyed(chip)),
                )
            } else {
                CograButton(
                    text = stringResource(R.string.sign_out_confirm_recovery),
                    onClick = onMakeRecoveryCode,
                    modifier = Modifier.dataNode((Dialog / "recovery").keyed(chip)),
                )
                EraseAnswer(chip, onErase)
            }
        },
    )
}

/** The erase answer, quiet and never in the error colour, keyed by the backup chip (EraseConfirm.md:11, :13, :15). */
@Composable
private fun EraseAnswer(chip: String, onErase: () -> Unit) {
    CograButton(
        text = stringResource(R.string.erase_confirm_erase),
        onClick = onErase,
        kind = ButtonKind.Text,
        modifier = Modifier.dataNode((Dialog / "erase").keyed(chip)),
    )
}

/**
 * `AlwaysShowConfirm` — `Always show sensitive content?`, raised when the
 * switch is off and tapped; nothing turns on before an answer
 * (AlwaysShowConfirm.md:3). The title and two answers, no body: `Cancel`
 * quiet on the left, `Turn on` filled on the right (`:5`). Focus lands on the
 * title and stays inside (`:9`); the scrim and Back answer Cancel (`:17`).
 */
@Composable
internal fun AlwaysShowConfirm(onTurnOn: () -> Unit, onDismiss: () -> Unit) {
    val titleFocus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { titleFocus.requestFocus() } }
    DialogSurface(
        title = stringResource(R.string.always_show_confirm_title),
        paragraphs = emptyList(),
        onScrimPress = onDismiss,
        node = Dialog,
        titleFocus = titleFocus,
        actions = {
            CograButton(
                text = stringResource(R.string.always_show_confirm_cancel),
                onClick = onDismiss,
                kind = ButtonKind.Text,
                modifier = Modifier.dataNode(Dialog / "cancel"),
            )
            CograButton(
                text = stringResource(R.string.always_show_confirm_turn_on),
                onClick = onTurnOn,
                modifier = Modifier.dataNode(Dialog / "unveil"),
            )
        },
    )
}

/**
 * `SettingsLicense` — the account's default license, over the page. The
 * axes and readings are `ComposeLicense`'s ([LicenseAxis]); what differs is
 * the note, which says this sets where every new post STARTS and binds
 * nothing already signed. Taps stage; Done commits; the scrim, a swipe
 * down and system Back discard.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SettingsLicenseSheet(
    staged: LicenseChoice,
    onStage: (LicenseChoice) -> Unit,
    onDone: () -> Unit,
    onDismiss: () -> Unit,
) {
    var help by remember { mutableStateOf(false) }
    val titleFocus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { titleFocus.requestFocus() } }
    CograSheetHost(onDismissRequest = onDismiss) {
        // `SheetTitle` stands 8 over the body (the master's `0 24 8`).
        CograSheetSurface(
            testTag = LicenseSheet.tag,
            handleTestTag = (LicenseSheet / "dragHandle").tag,
            gap = Space.x2,
        ) {
            SheetTitle(
                text = stringResource(R.string.license_sheet_title),
                modifier = Modifier
                    .semantics { heading() }
                    .focusRequester(titleFocus)
                    .focusable()
                    .dataNode(LicenseSheet / "title"),
                trailing = {
                    HelpDot(
                        onHelp = { help = true },
                        contentDescription = stringResource(R.string.license_sheet_help),
                        testTag = (LicenseSheet / "title" / "help").tag,
                    )
                },
            )
            LicenseSheetBody(staged, onStage, onDone)
        }
    }
    if (help) {
        HelpDialog(
            title = HelpTopic.License.title,
            paragraphs = HelpTopic.License.paragraphs,
            onClose = { help = false },
        )
    }
}

/** The note, the two axes — `ComposeLicense`'s own — and the foot reading the staged pair beside Done. */
@Composable
private fun LicenseSheetBody(staged: LicenseChoice, onStage: (LicenseChoice) -> Unit, onDone: () -> Unit) {
    Column {
        LicenseSheetAxes(staged, onStage)
        LicenseSheetFoot(staged, onDone)
    }
}

/**
 * The note and the two axes, 8dp apart (`SettingsLicense.jsx`). The block
 * ends flush, so it pads its last edge to the 16dp that stand between the
 * last content and the foot's hairline on every footed sheet
 * (BottomSheet.jsx:121-131; round 88, H8); the foot adds none.
 */
@Composable
private fun LicenseSheetAxes(staged: LicenseChoice, onStage: (LicenseChoice) -> Unit) {
    Column(
        modifier = Modifier.padding(bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        QuietNote(
            text = stringResource(R.string.license_sheet_note),
            modifier = Modifier.dataNode(LicenseSheet / "note"),
        )
        LicenseAxisLabel(
            text = stringResource(R.string.license_sheet_credit),
            modifier = Modifier.dataNode(LicenseSheet / "creditLabel"),
        )
        LicenseAxis(
            tiers = AttributionTiers,
            chosen = staged.attribution,
            onChoose = { onStage(staged.copy(attribution = it)) },
            node = LicenseSheet / "credit",
        )
        LicenseAxisLabel(
            text = stringResource(R.string.license_sheet_record),
            modifier = Modifier.dataNode(LicenseSheet / "recordLabel"),
        )
        LicenseAxis(
            tiers = ProvenanceTiers,
            chosen = staged.provenance,
            onChoose = { onStage(staged.copy(provenance = it)) },
            node = LicenseSheet / "record",
        )
    }
}

/** The foot: its hairline, then 10dp over the staged pair's summary beside Done. */
@Composable
private fun LicenseSheetFoot(staged: LicenseChoice, onDone: () -> Unit) {
    Column(Modifier.dataNode(LicenseSheet / "foot")) {
        Hairline()
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = licenseSummary(staged.attribution, staged.provenance),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .weight(1f)
                    .dataNode(LicenseSheet / "foot" / "summary"),
            )
            CograButton(
                text = stringResource(R.string.done),
                onClick = onDone,
                modifier = Modifier.dataNode(LicenseSheet / "foot" / "done"),
                drawnBox = true,
            )
        }
    }
}
