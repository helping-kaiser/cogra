package com.cogra.feature.settings

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.core.designsystem.KeyGateResult
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The `Your key` row against Settings.md:75-85: what is asked before the key's page opens. */
@RunWith(RobolectricTestRunner::class)
class SettingsKeyRowTest {

    @get:Rule
    val compose = createComposeRule()

    private val opened = mutableListOf<Boolean>()

    /** The row pressed under [answer]; how often the unlock was asked. */
    private fun press(answer: KeyGateResult, keyHere: Boolean = true): Int {
        val gate = FakeKeyGate(answer)
        compose.setContent {
            SettingsScreen(
                state = SettingsUiState(account = account(), actorKeyHere = keyHere, now = NOW),
                versionName = "0.1.0",
                actions = SettingsActions(),
                doors = SettingsDoors(onExportKey = { opened += it }),
                keyGate = gate,
            )
        }
        compose.onNodeWithTag("settings.backup.key").performScrollTo().performClick()
        compose.waitForIdle()
        return gate.asked
    }

    /** Settings.md:75. */
    @Test
    fun yourKeyOpensOnceThePhonesOwnUnlockPasses() {
        assertThat(press(KeyGateResult.Granted)).isEqualTo(1)
        assertThat(opened).containsExactly(true)
    }

    /** Settings.md:77 (YourKey.md:5). */
    @Test
    fun aCancelledUnlockLeavesSettingsAsItWas() {
        assertThat(press(KeyGateResult.Denied)).isEqualTo(1)
        assertThat(opened).isEmpty()
        compose.onNodeWithTag("key_gate_no_lock").assertDoesNotExist()
    }

    /** Settings.md:79: a phone with no lock is warned over Settings, before anything opens. */
    @Test
    fun aPhoneWithNoLockIsWarnedBeforeYourKeyOpens() {
        press(KeyGateResult.Unavailable)
        assertThat(opened).isEmpty()
        compose.onNodeWithTag("key_gate_no_lock").assertExists()
    }

    /** Settings.md:85: "NEVER an unlock is asked for". */
    @Test
    fun withTheKeyElsewhereYourKeyOpensUnasked() {
        assertThat(press(KeyGateResult.Granted, keyHere = false)).isEqualTo(0)
        assertThat(opened).containsExactly(false)
    }
}
