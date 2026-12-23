package com.cogra.feature.settings

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.cogra.core.designsystem.KeyGateResult
import com.cogra.domain.dateLine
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

    /** YourKey.md:3, :5: the way to the key asks the unlock here, and a cancelled one leaves this page. */
    @Test
    fun theWayToTheKeyOpensOnlyOnceTheUnlockPasses() {
        var opened = 0
        var gate by mutableStateOf(FakeKeyGate(KeyGateResult.Denied))
        compose.setContent {
            BackupScreen(
                state = BackupUiState(actorPresent = true, loaded = true),
                onBack = {},
                onCreateBackup = {},
                onBackupCodeSaved = {},
                onExportKey = { opened++ },
                onFaultShown = {},
                keyGate = gate,
            )
        }
        compose.onNodeWithTag("settings_export_key").performClick()
        compose.waitForIdle()
        assertThat(gate.asked).isEqualTo(1)
        assertThat(opened).isEqualTo(0)

        gate = FakeKeyGate(KeyGateResult.Granted)
        compose.waitForIdle()
        compose.onNodeWithTag("settings_export_key").performClick()
        compose.waitForIdle()
        assertThat(opened).isEqualTo(1)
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

    /** RecoveryCode.md:67 — the rate limit: the not-a-retry line, never the not-through one. */
    @Test
    fun aRateLimitedPressShowsTheLimitLine() {
        render(BackupUiState(actorPresent = true, newBackupCode = NEW_CODE, limited = true))
        compose.onNodeWithTag("recovery_code_limited")
            .assertTextEquals("Limit reached for now. Try again in a little while.")
        compose.onNodeWithTag("recovery_code_not_through").assertDoesNotExist()
        compose.onNodeWithTag("recovery_code_saved").assertExists()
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

    private val made = java.time.Instant.parse("2026-08-12T09:00:00Z")

    private fun renderReplace(
        state: BackupUiState = BackupUiState(actorPresent = true, backupMadeAt = made),
        onBack: () -> Unit = {},
        onCreate: () -> Unit = {},
        gate: FakeKeyGate = FakeKeyGate(KeyGateResult.Granted),
    ) {
        compose.setContent {
            BackupScreen(
                state = state,
                onBack = onBack,
                onCreateBackup = onCreate,
                onBackupCodeSaved = {},
                onExportKey = {},
                onFaultShown = {},
                keyGate = gate,
            )
        }
        compose.waitForIdle()
    }

    /**
     * SettingsBackup.md:3, :9 — the replace screen's Android layout, the board's
     * words: the old code keeps working until the new one is confirmed, said
     * before the act; no code field, no lost-code line, no other door.
     */
    @Test
    fun theReplaceScreenSaysTheOldCodeKeepsWorkingBeforeTheAct() {
        renderReplace()
        compose.onNodeWithTag("settingsBackup.title").assertTextEquals("A new recovery code")
        compose.onNodeWithTag("settingsBackup.body")
            .assertTextEquals("A new code replaces the old backup. Your current code was made on ${dateLine(made)}.")
        compose.onNodeWithTag("settingsBackup.note").assertTextEquals(
            "The new code is shown once and never stored. Have somewhere to write it down before you go on " +
                "\u2014 the old code keeps working until the new one is confirmed.",
        )
        compose.onNodeWithTag("settingsBackup.commit.action").assertIsEnabled()
        compose.onNodeWithText("Create a new recovery code").assertExists()
        compose.onNodeWithTag("settingsBackup.current").assertDoesNotExist()
        compose.onNodeWithTag("settingsBackup.lostNote").assertDoesNotExist()
        compose.onNodeWithTag("settings_export_key").assertDoesNotExist()
    }

    /** SettingsBackup.md:5, :37 — the back arrow stays and returns to settings. */
    @Test
    fun theReplaceScreenKeepsItsBackArrow() {
        var left = false
        renderReplace(onBack = { left = true })
        compose.onNodeWithTag("settingsBackup.header.back").performClick()
        assertThat(left).isTrue()
    }

    /** SettingsBackup.md:21 — the press asks the phone's own unlock before a code is made. */
    @Test
    fun theCreatePressAsksTheUnlockFirst() {
        var created = 0
        val gate = FakeKeyGate(KeyGateResult.Granted)
        renderReplace(onCreate = { created += 1 }, gate = gate)
        compose.onNodeWithTag("settingsBackup.commit.action").performClick()
        compose.waitForIdle()
        assertThat(gate.asked).isEqualTo(1)
        assertThat(created).isEqualTo(1)
    }

    /** SettingsBackup.md:23 — a cancelled unlock leaves the screen as it was, no code made. */
    @Test
    fun aCancelledUnlockMakesNoCode() {
        var created = 0
        renderReplace(onCreate = { created += 1 }, gate = FakeKeyGate(KeyGateResult.Denied))
        compose.onNodeWithTag("settingsBackup.commit.action").performClick()
        compose.waitForIdle()
        assertThat(created).isEqualTo(0)
        compose.onNodeWithTag("settingsBackup.title").assertExists()
    }

    /** SettingsBackup.md:27, :39 — past 200ms the commit reads its participle and the ways out hold, undimmed. */
    @Test
    fun aSlowReplaceHoldsTheWaysOutAndSaysCreating() {
        var left = false
        compose.mainClock.autoAdvance = false
        renderReplace(
            state = BackupUiState(actorPresent = true, backupMadeAt = made, busy = true),
            onBack = { left = true },
        )
        compose.mainClock.advanceTimeBy(250)
        compose.onNodeWithTag("settingsBackup.commit.action").assertTextEquals("Creating a new recovery code…")
        compose.onNodeWithTag("settingsBackup.header.back").assertIsEnabled().performClick()
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.mainClock.advanceTimeBy(50)
        assertThat(left).isFalse()
        compose.onNodeWithTag("settingsBackup.title").assertExists()
    }

    /** With no code made yet the replace screen never opens (SettingsBackupNone.md:1). */
    @Test
    fun noCodeMadeIsNotTheReplaceScreen() {
        renderReplace(state = BackupUiState(actorPresent = true, backupMadeAt = null))
        compose.onNodeWithTag("settingsBackup.title").assertDoesNotExist()
        compose.onNodeWithTag("settings_backup_create").assertExists()
    }
}
