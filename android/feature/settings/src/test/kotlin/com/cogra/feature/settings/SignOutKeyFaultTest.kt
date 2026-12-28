// The sign-out ask's words beside the key step's fault (SignOutConfirm.md:69):
// where the step says the kept key is not given, the body no longer claims
// that this app holds the only copy of it.

package com.cogra.feature.settings

import androidx.compose.runtime.getValue
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.KeyGateResult
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
class SignOutKeyFaultTest {

    @get:Rule
    val compose = createComposeRule()

    private val device = KeyStepDevice()
    private val gate = HeldKeyGate()

    private fun signOut() = compose.setContent {
        val key by device.holder.state.collectAsStateWithLifecycle()
        SettingsScreen(
            state = SettingsUiState(account = account(keyBackupCreatedAt = null), now = NOW, signOutConfirmOpen = true),
            versionName = "0.1.0",
            actions = SettingsActions(),
            doors = SettingsDoors(),
            keyNotGiven = key.stand == KeyStepStand.NOT_GIVEN,
            keyStep = { KeyStepRoute(SignOutDialogExport, device.holder, keyGate = gate) },
        )
    }

    private fun bodyReads(words: String) {
        compose.waitForIdle()
        compose.onNode(
            hasText(words) and hasAnyAncestor(hasTestTag("settings.dialog.body")),
            useUnmergedTree = true,
        ).assertExists()
    }

    private fun faultStands() = compose.onNodeWithTag("settings.dialog.export.fault", useUnmergedTree = true)
        .assertTextEquals("This phone doesn't hold your key. Restore it first from the home screen.")

    @Test
    fun aKeptKeyThatWillNotOpenTakesTheFirstSentenceAway() {
        device.reading = { null }
        signOut()
        bodyReads(REST)
        faultStands()
    }

    @Test
    fun aKeyNotGivenBehindTheUnlockTakesTheFirstSentenceAway() {
        signOut()
        bodyReads(FIRST + REST)
        device.reading = { null }
        gate.answer(KeyGateResult.Granted)
        bodyReads(REST)
        faultStands()
    }

    /** SignOutConfirm.md:65: a store that cannot be read says nothing of a key, and the body stands whole. */
    @Test
    fun aStoreThatCannotBeReadLeavesTheBodyWhole() {
        device.reading = { throw IOException("disk") }
        signOut()
        bodyReads(FIRST + REST)
    }

    @Test
    fun theShownKeyLeavesTheBodyWhole() {
        signOut()
        gate.answer(KeyGateResult.Granted)
        bodyReads(FIRST + REST)
    }

    private companion object {
        const val FIRST = "This app holds the only copy of your key. "
        const val REST = "Signing out leaves your key, your draft and any opinions you kept pending here, locked " +
            "until you sign in again. Erase them instead, and no one — including CoGra — can bring them back."
    }
}
