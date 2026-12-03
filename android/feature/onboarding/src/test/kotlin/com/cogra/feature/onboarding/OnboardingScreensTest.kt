package com.cogra.feature.onboarding

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

private const val CEREMONY_CODE = "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE"

@RunWith(RobolectricTestRunner::class)
class OnboardingScreensTest {

    // A real activity, because the code screen's trap is asserted against
    // the back dispatcher the system would actually hand the gesture to.
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun theCeremonyShowsTheCodeExactlyWhenCreated() {
        showCeremonyCode()
        compose.onNodeWithTag("recovery_code").assertExists()
        compose.onNodeWithTag("backup_accept").assertDoesNotExist()
    }

    @Test
    fun theCeremonyCodeIsDismissedOnlyByTypingItBack() {
        var saved = false
        showCeremonyCode(onCodeSaved = { saved = true })

        compose.onNodeWithTag("recovery_code_saved").assertIsNotEnabled()
        compose.onNodeWithTag("recovery_code_typed_back").performTextInput(CEREMONY_CODE)
        compose.onNodeWithTag("recovery_code_saved").performClick()

        assertThat(saved).isTrue()
    }

    @Test
    fun decliningSurfacesTheConsequenceDialog() {
        compose.setContent {
            KeyCeremonyScreen(
                state = KeyCeremonyUiState(confirmingDecline = true),
                onAcceptBackup = {},
                onCodeSaved = {},
                onDeclineBackup = {},
                onCancelDecline = {},
                onConfirmDecline = {},
            )
        }
        compose.onNodeWithTag("backup_decline_consequence").assertExists()
        compose.onNodeWithTag("backup_decline_confirm").assertExists()
    }

    @Test
    fun theCodeScreensTrapClosesTheBandsDoorToo() {
        compose.setContent {
            KeyCeremonyScreen(
                state = KeyCeremonyUiState(recoveryCode = CEREMONY_CODE),
                onAcceptBackup = {},
                onCodeSaved = {},
                onDeclineBackup = {},
                onCancelDecline = {},
                onConfirmDecline = {},
                onBack = {},
            )
        }

        // The code is shown once and never stored, so a way out that is
        // not the typed-back confirmation takes the actor with it — and
        // the band's arrow is the same door the gesture is.
        compose.onNodeWithTag("key_ceremony_header_back").assertDoesNotExist()
    }

    @Test
    fun aFailedAttachRendersItsError() {
        compose.setContent {
            KeyCeremonyScreen(
                state = KeyCeremonyUiState(attachError = AttachError.NETWORK),
                onAcceptBackup = {},
                onCodeSaved = {},
                onDeclineBackup = {},
                onCancelDecline = {},
                onConfirmDecline = {},
            )
        }
        compose.onNodeWithTag("ceremony_attach_error").assertExists()
        compose.onNodeWithTag("backup_accept").assertExists()
    }

    @Test
    fun aKeyBoundElsewhereRendersItsOwnError() {
        compose.setContent {
            KeyCeremonyScreen(
                state = KeyCeremonyUiState(attachError = AttachError.KEY_IN_USE),
                onAcceptBackup = {},
                onCodeSaved = {},
                onDeclineBackup = {},
                onCancelDecline = {},
                onConfirmDecline = {},
            )
        }
        compose.onNodeWithTag("ceremony_key_in_use").assertExists()
        compose.onNodeWithTag("ceremony_attach_error").assertDoesNotExist()
    }

    @Test
    fun theCodeOnScreenRefusesTheSystemBackGesture() {
        showCeremony(KeyCeremonyUiState(recoveryCode = CEREMONY_CODE))

        // A code shown once and never stored cannot survive a back gesture,
        // so the screen holds an enabled callback that answers with nothing.
        assertThat(compose.activity.onBackPressedDispatcher.hasEnabledCallbacks()).isTrue()
    }

    /** RecoveryCode.md:13 — Back is answered with the snackbar, never swallowed silently; the screen stays. */
    @Test
    fun backOnTheCodeAnswersWithTheSnackbarAndTheScreenStays() {
        var left = false
        compose.setContent {
            KeyCeremonyScreen(
                state = KeyCeremonyUiState(recoveryCode = CEREMONY_CODE),
                onAcceptBackup = {},
                onCodeSaved = {},
                onDeclineBackup = {},
                onCancelDecline = {},
                onConfirmDecline = {},
                onBack = { left = true },
            )
        }
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        compose.onNodeWithText("Type the code back to finish").assertExists()
        compose.onNodeWithTag("recovery_code").assertExists()
        assertThat(left).isFalse()
    }

    /** RecoveryCode.md:39 — no answer: the line stands above the button, which stays the retry. */
    @Test
    fun aPressWithoutAnswerShowsTheRetryLine() {
        showCeremony(KeyCeremonyUiState(recoveryCode = CEREMONY_CODE, notSent = true))
        compose.onNodeWithTag("recovery_code_not_sent").assertTextEquals("That didn't send. Try again.")
        compose.onNodeWithTag("recovery_code").assertExists()
    }

    /** RecoveryCode.md:41 — the server refused: its own line above the button. */
    @Test
    fun aRefusedPressShowsTheNotThroughLine() {
        showCeremony(KeyCeremonyUiState(recoveryCode = CEREMONY_CODE, notThrough = true))
        compose.onNodeWithTag("recovery_code_not_through").assertTextEquals("That didn't go through. Try again.")
        compose.onNodeWithTag("recovery_code_not_sent").assertDoesNotExist()
    }

    /** RecoveryCode.md:31 — while the press runs a second press is refused, and the button never dims. */
    @Test
    fun aRunningPressRefusesASecondWithoutDimming() {
        var presses = 0
        compose.setContent {
            KeyCeremonyScreen(
                state = KeyCeremonyUiState(recoveryCode = CEREMONY_CODE, confirming = true),
                onAcceptBackup = {},
                onCodeSaved = { presses += 1 },
                onDeclineBackup = {},
                onCancelDecline = {},
                onConfirmDecline = {},
            )
        }
        compose.onNodeWithTag("recovery_code_typed_back").performTextInput(CEREMONY_CODE)
        compose.onNodeWithTag("recovery_code_saved").assertIsEnabled().performClick()
        assertThat(presses).isEqualTo(0)
    }

    @Test
    fun theBackupOfferBeforeTheCodeIsNotATrap() {
        showCeremony(KeyCeremonyUiState())

        assertThat(compose.activity.onBackPressedDispatcher.hasEnabledCallbacks()).isFalse()
    }

    private fun showCeremonyCode(onCodeSaved: () -> Unit = {}) {
        compose.setContent {
            KeyCeremonyScreen(
                state = KeyCeremonyUiState(recoveryCode = CEREMONY_CODE),
                onAcceptBackup = {},
                onCodeSaved = onCodeSaved,
                onDeclineBackup = {},
                onCancelDecline = {},
                onConfirmDecline = {},
            )
        }
    }

    private fun showCeremony(state: KeyCeremonyUiState) {
        compose.setContent {
            KeyCeremonyScreen(
                state = state,
                onAcceptBackup = {},
                onCodeSaved = {},
                onDeclineBackup = {},
                onCancelDecline = {},
                onConfirmDecline = {},
            )
        }
        compose.waitForIdle()
    }
}
