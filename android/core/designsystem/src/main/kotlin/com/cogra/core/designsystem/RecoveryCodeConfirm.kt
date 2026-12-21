// A recovery code shown for keeping, and the gate in front of
// dismissing it (auth.md "Key recovery"). The code is displayed exactly
// once and never persisted, so "I've written it down" is earned rather
// than clicked: the reader types the code back, or pastes the one they
// copied. Nothing checks that anything left the screen otherwise, and
// on a client that wiped its seed a missed code is an unrecoverable
// actor.
//
// The code renders bare, without a surface of its own — like the web
// component it mirrors, it expects to sit inside a Card, and a box on a
// filled card is a second surface saying the same thing twice.
//
// The typed-back text is pure view state, so it lives here rather than
// in a ViewModel; the rule for reading it belongs to the domain, which
// is why [matches] and [diverged] both arrive as parameters.

package com.cogra.core.designsystem

import android.content.ClipData
import android.content.ClipDescription
import android.os.Build
import android.os.PersistableBundle
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import kotlinx.coroutines.launch

/**
 * Renders [code] with its [explainer] and the confirmation that
 * dismisses it, calling [onConfirmed] once the reader has answered with
 * the code itself. [matches] decides what counts as that code;
 * [diverged] decides when a still-incomplete answer has already gone
 * wrong.
 *
 * While [confirming], `I've written it down` refuses a second press
 * without dimming (RecoveryCode.md:31); [notSent] stands the line `That
 * didn't send. Try again.` above it, and the button stays, the retry (:39);
 * [notThrough] does the same with `That didn't go through. Try again.` for
 * a server that answered with a refusal (:41); [limited], the not-a-retry
 * `Limit reached for now. Try again in a little while.` for a refusal by the
 * rate limit (:67; RecoveryCodeMismatch.md:49; jakob 2026-12-16, point 28).
 *
 * Test tags: `recovery_code`, `recovery_code_copy`,
 * `recovery_code_copied`, `recovery_code_typed_back`,
 * `recovery_code_not_sent`, `recovery_code_not_through`, `recovery_code_limited`,
 * `recovery_code_saved`.
 */
@Composable
fun RecoveryCodeConfirm(
    code: String,
    explainer: String,
    matches: (String) -> Boolean,
    diverged: (String) -> Boolean,
    onConfirmed: () -> Unit,
    modifier: Modifier = Modifier,
    confirming: Boolean = false,
    notSent: Boolean = false,
    notThrough: Boolean = false,
    limited: Boolean = false,
) {
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    // Plain `remember`: a saveable copy would write the typed secret into
    // the saved-state bundle, which the system can persist across process death.
    var typedBack by remember { mutableStateOf("") }
    var copied by rememberSaveable { mutableStateOf(false) }

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            text = code,
            // `RecoveryCode.jsx`: body-large whole in the platform monospace,
            // its one named override the wider tracking (0.05em).
            style = MaterialTheme.typography.bodyLarge.copy(
                fontFamily = FontFamily.Monospace,
                letterSpacing = CODE_TRACKING,
            ),
            modifier = Modifier.testTag("recovery_code"),
        )
        Text(
            text = explainer,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TextButton(
                onClick = {
                    scope.launch {
                        clipboard.setClipEntry(sensitiveClip(code))
                        copied = true
                    }
                },
                modifier = Modifier.testTag("recovery_code_copy"),
            ) {
                Text(stringResource(R.string.recovery_code_copy))
            }
            // Android 13 and up confirms the copy itself; a second
            // message on top of it is the anti-pattern the platform's
            // copy/paste guidance calls out.
            if (copied && Build.VERSION.SDK_INT <= Build.VERSION_CODES.S_V2) {
                Text(
                    text = stringResource(R.string.recovery_code_copied),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.testTag("recovery_code_copied"),
                )
            }
        }
        ConfirmField(
            typedBack = typedBack,
            onTypedBackChange = { typedBack = it },
            // A diverged prefix is answered where it was typed: a
            // disabled button with no reason reads as a broken screen,
            // and this is the one screen a reader cannot come back to
            // for the code. The line fires on divergence, not on every
            // non-match — a correct-so-far partial is still on its way
            // to being right (design/components/forms/RecoveryCode.jsx).
            diverged = diverged(typedBack),
        )
        PressLine(notSent, notThrough, limited)
        Button(
            onClick = { if (!confirming) onConfirmed() },
            enabled = matches(typedBack),
            modifier = Modifier
                .fillMaxWidth()
                .testTag("recovery_code_saved"),
        ) {
            Text(stringResource(R.string.recovery_code_saved))
        }
    }
}

/**
 * The code screen's Back while the code shows: answered, never swallowed
 * silently — the snackbar `Type the code back to finish`, and the screen
 * stays (RecoveryCode.md:11, :13). Call it only while the code is shown.
 */
@Composable
fun RecoveryCodeBackRefusal(snackbar: SnackbarHostState) {
    val scope = rememberCoroutineScope()
    val words = stringResource(R.string.recovery_code_back_refused)
    BackHandler { scope.launch { snackbar.showSnackbar(words) } }
}

/** The code's wider tracking (`RecoveryCode.jsx` `letterSpacing: 0.05em`). */
private val CODE_TRACKING = 0.05.em

/**
 * The keyboard a recovery code is typed on: the password variation keeps
 * the IME from learning the secret into its dictionary or suggesting over
 * it, and autocorrect is off for the same reason. The text itself stays
 * visible — the reader is checking it against what they wrote down.
 */
val RecoveryCodeKeyboardOptions = KeyboardOptions(
    keyboardType = KeyboardType.Password,
    autoCorrectEnabled = false,
)

/**
 * The field the code is typed back into, wearing the divergence as its
 * own supporting line — Material's arrangement, which also puts the
 * message inside the field's accessible name rather than beside it.
 */
@Composable
private fun ConfirmField(
    typedBack: String,
    onTypedBackChange: (String) -> Unit,
    diverged: Boolean,
) {
    OutlinedTextField(
        value = typedBack,
        onValueChange = onTypedBackChange,
        label = { Text(stringResource(R.string.recovery_code_type_back)) },
        singleLine = true,
        isError = diverged,
        keyboardOptions = RecoveryCodeKeyboardOptions,
        supportingText = if (diverged) {
            {
                Text(
                    text = stringResource(R.string.recovery_code_mismatch),
                    modifier = Modifier.testTag("recovery_code_mismatch"),
                )
            }
        } else {
            null
        },
        modifier = Modifier
            .fillMaxWidth()
            .testTag("recovery_code_typed_back"),
    )
}

/**
 * The clip carrying a recovery code. `EXTRA_IS_SENSITIVE` is what makes
 * Android 13+ mask the content in its paste preview instead of
 * rendering the secret in a floating bubble; the platform asks every
 * app to set it regardless of the API level it targets. The label stays
 * empty — it is the one part of a clip the preview still shows.
 */
private fun sensitiveClip(code: String): ClipEntry {
    val clip = ClipData.newPlainText("", code)
    clip.description.extras = PersistableBundle().apply {
        putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
    }
    return ClipEntry(clip)
}

/** The line above `I've written it down` for how its press ended (RecoveryCode.md:39, :41, :67). */
@Composable
private fun PressLine(notSent: Boolean, notThrough: Boolean, limited: Boolean) {
    if (notSent) ErrorLine(R.string.recovery_code_not_sent, testTag = "recovery_code_not_sent")
    if (notThrough) ErrorLine(R.string.recovery_code_not_through, testTag = "recovery_code_not_through")
    if (limited) ErrorLine(R.string.limit_reached_for_now, testTag = "recovery_code_limited")
}
