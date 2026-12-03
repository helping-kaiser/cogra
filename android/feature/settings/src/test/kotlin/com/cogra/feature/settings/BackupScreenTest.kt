package com.cogra.feature.settings

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.cogra.core.designsystem.KeyGateResult
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

private const val NEW_CODE = "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE"

/** The Settings code screen against RecoveryCode.md — a real activity, so Back reaches the dispatcher. */
@RunWith(RobolectricTestRunner::class)
class BackupScreenTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun render(state: BackupUiState, onBack: () -> Unit = {}, onSaved: () -> Unit = {}) {
        compose.setContent {
            BackupScreen(
                state = state,
                onBack = onBack,
                onCreateBackup = {},
                onBackupCodeSaved = onSaved,
                onExportKey = {},
                onFaultShown = {},
                keyGate = FakeKeyGate(KeyGateResult.Granted),
            )
        }
        compose.waitForIdle()
    }

    /** Road 5 (facts-63 A9): RecoveryCode.md:13 — Back is answered with the snackbar and the screen stays. */
    @Test
    fun backOnTheCodeAnswersWithTheSnackbarAndTheScreenStays() {
        var left = false
        render(BackupUiState(actorPresent = true, newBackupCode = NEW_CODE), onBack = { left = true })
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
        compose.onNodeWithText("Type the code back to finish").assertExists()
        compose.onNodeWithTag("recovery_code").assertExists()
        assertThat(left).isFalse()
    }

    /** RecoveryCode.md:9 — while the code shows, the header keeps its band and offers no way out. */
    @Test
    fun theHeaderOffersNoWayOutWhileTheCodeShows() {
        render(BackupUiState(actorPresent = true, newBackupCode = NEW_CODE))
        compose.onNodeWithTag("settings_backup_header_back").assertDoesNotExist()
    }

    /** SettingsBackup.md:37 — before a code is made, the back arrow returns to Settings. */
    @Test
    fun theOfferKeepsItsBackArrow() {
        var left = false
        render(BackupUiState(actorPresent = true), onBack = { left = true })
        compose.onNodeWithTag("settings_backup_header_back").performClick()
        assertThat(left).isTrue()
    }

    /** RecoveryCode.md:39 — no answer: the line stands above the button, which stays the retry. */
    @Test
    fun aPressWithoutAnswerShowsTheRetryLine() {
        var presses = 0
        render(BackupUiState(actorPresent = true, newBackupCode = NEW_CODE, notSent = true), onSaved = { presses += 1 })
        compose.onNodeWithTag("recovery_code_not_sent").assertTextEquals("That didn't send. Try again.")
        compose.onNodeWithTag("recovery_code_typed_back").performTextInput(NEW_CODE)
        compose.onNodeWithTag("recovery_code_saved").performClick()
        assertThat(presses).isEqualTo(1)
    }

    /** RecoveryCode.md:41 — the server refused: its own line above the button. */
    @Test
    fun aRefusedPressShowsTheNotThroughLine() {
        render(BackupUiState(actorPresent = true, newBackupCode = NEW_CODE, notThrough = true))
        compose.onNodeWithTag("recovery_code_not_through").assertTextEquals("That didn't go through. Try again.")
        compose.onNodeWithTag("recovery_code_not_sent").assertDoesNotExist()
    }

    /** RecoveryCode.md:31 — while the press runs a second is refused, undimmed. */
    @Test
    fun aRunningPressRefusesASecondWithoutDimming() {
        var presses = 0
        render(
            BackupUiState(actorPresent = true, newBackupCode = NEW_CODE, confirming = true),
            onSaved = { presses += 1 },
        )
        compose.onNodeWithTag("recovery_code_typed_back").performTextInput(NEW_CODE)
        compose.onNodeWithTag("recovery_code_saved").assertIsEnabled().performClick()
        assertThat(presses).isEqualTo(0)
    }
}
