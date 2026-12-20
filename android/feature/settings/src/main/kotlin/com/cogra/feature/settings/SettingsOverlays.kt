// What opens over the settings page: the sign-out ask (`SignOutConfirm`)
// and the default license sheet (`SettingsLicense`). Both register under
// the page's own `settings` prefix.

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
import com.cogra.domain.LicenseChoice

private val Dialog = DataNode("settings") / "dialog"
private val LicenseSheet = DataNode("settings") / "licenseSheet"

/**
 * `SignOutConfirm` — asked only when the don't-remember switch is on and
 * this phone holds the only copy of an unbacked key. Focus lands on the
 * title and stays inside (the dialog window traps it); the scrim and
 * system Back close it, still signed in.
 *
 * `Sign out, keep them locked` is HELD: it is the sign-out custody
 * packet's slice S (`settings.dialog.lock`), and shipping its label
 * without the lock behind it would promise a seal that does not exist.
 *
 * THE PRESSED ANSWER WAITS IN ITS OWN PLACE (SignOutConfirm.md, jakob
 * 2026-12-04, question 12): while [signingOut], the dialog holds — the
 * scrim, Back and every answer wait — and past 200ms `Erase them and sign
 * out` reads `Signing out…`, the Settings row's word for the same act, never
 * a spinner; the dialog then wears the `signing` key.
 */
@Composable
internal fun SignOutConfirm(
    onMakeRecoveryCode: () -> Unit,
    onErase: () -> Unit,
    onDismiss: () -> Unit,
    signingOut: Boolean = false,
) {
    val titleFocus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { titleFocus.requestFocus() } }
    val late = rememberParticiple(signingOut)
    val held = { answer: () -> Unit -> { if (!signingOut) answer() } }
    // The house dialog (`DialogSurface`): 320 wide, border-box, the title the
    // whole headline-small role.
    DialogSurface(
        title = stringResource(R.string.sign_out_confirm_title),
        paragraphs = listOf(stringResource(R.string.sign_out_confirm_body)),
        onScrimPress = held(onDismiss),
        node = if (late) Dialog.keyed(SIGNING) else Dialog,
        titleFocus = titleFocus,
        // The board's order, which is the reading order: the filled answer
        // leads and the quiet one follows (SignOutConfirm.md :7).
        actions = {
            CograButton(
                text = stringResource(R.string.sign_out_confirm_recovery),
                onClick = held(onMakeRecoveryCode),
                modifier = Modifier.dataNode(Dialog / "recovery"),
            )
            CograButton(
                text = stringResource(
                    if (late) R.string.settings_leaving_signing_out else R.string.sign_out_confirm_erase,
                ),
                onClick = held(onErase),
                kind = ButtonKind.Text,
                modifier = Modifier.dataNode(Dialog / "erase"),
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
        CograSheetSurface(
            testTag = LicenseSheet.tag,
            handleTestTag = (LicenseSheet / "dragHandle").tag,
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
