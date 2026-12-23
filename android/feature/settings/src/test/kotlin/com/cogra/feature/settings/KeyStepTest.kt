// The key step itself (`KeyStep`, `_shared.jsx`), by the sentences the three
// boards share: the unlock asked on opening, the key in Your key's two
// encodings once it passes, the outlined `Show my key` after a cancelled one,
// and each copy answering as Your key's do. The key's values are never put
// into an assertion that would print them.

package com.cogra.feature.settings

import android.content.ClipDescription
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.LocalSaveableStateRegistry
import androidx.compose.runtime.saveable.SaveableStateRegistry
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.withKeyDown
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.KeyGateResult
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

@RunWith(RobolectricTestRunner::class)
class KeyStepTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val gate = HeldKeyGate()
    private val clipboard = RecordingClipboard()
    private var open by mutableStateOf(true)
    private var second by mutableStateOf(false)

    private fun render(device: KeyStepDevice, unkept: Boolean = false, clipboard: RecordingClipboard = this.clipboard) {
        compose.setContent {
            CompositionLocalProvider(LocalClipboard provides clipboard) {
                if (open) KeyStepRoute(STEP, device.holder, unkept = unkept, keyGate = gate)
                if (second) SecureWindow()
            }
        }
        compose.waitForIdle()
    }

    private fun shown(device: KeyStepDevice, clipboard: RecordingClipboard = this.clipboard) {
        render(device, clipboard = clipboard)
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun secret(device: KeyStepDevice) = device.holder.state.value.secrets.single()

    private fun secure() =
        compose.activity.window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE != 0

    /** "the phone's own unlock is asked AND ... shows the key once it passes". */
    @Test
    fun theOpeningAsksTheUnlockAndShowsTheKeyOnceItPasses() {
        val device = KeyStepDevice()
        render(device)

        assertThat(gate.asked).isEqualTo(1)
        node("export.lead").assertTextEquals("Your key is yours to keep. Copy it before you go.")
        node("export.pem").assertDoesNotExist()
        node("export.show").assertDoesNotExist()

        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()

        node("export.pem.label").assertTextEquals("PEM (PKCS#8)")
        node("export.hex.label").assertTextEquals("Raw hex — Ed25519 private key")
        assertThat(node("export.pem.value").fetchSemanticsNode().drawnText() == secret(device).pem).isTrue()
        assertThat(node("export.hex.value").fetchSemanticsNode().drawnText() == secret(device).hex).isTrue()
        assertThat(gate.asked).isEqualTo(1)
    }

    /** "stands with ... lead over a Show my key button in the key's place", "is asked again". */
    @Test
    fun aCancelledUnlockLeavesShowMyKeyWhichAsksAgain() {
        val device = KeyStepDevice()
        render(device)
        gate.answer(KeyGateResult.Denied)
        compose.waitForIdle()

        node("export.lead").assertExists()
        node("export.pem").assertDoesNotExist()
        assertThat(device.holder.state.value.secrets.isEmpty()).isTrue()
        compose.onNodeWithTag("export.show.action").assertTextEquals("Show my key").performClick()
        compose.waitForIdle()
        assertThat(gate.asked).isEqualTo(2)

        gate.answer(KeyGateResult.Denied)
        compose.waitForIdle()
        compose.onNodeWithTag("export.show.action").performClick()
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()

        assertThat(gate.asked).isEqualTo(3)
        node("export.pem.value").assertExists()
        node("export.show").assertDoesNotExist()
    }

    /** A phone with no lock raises nothing over the host on opening; the press warns first (NoScreenLock.md). */
    @Test
    fun aPhoneWithNoLockWarnsOnThePressAlone() {
        render(KeyStepDevice())
        gate.answer(KeyGateResult.Unavailable)
        compose.waitForIdle()
        node("key_gate_no_lock").assertDoesNotExist()
        node("export.pem").assertDoesNotExist()

        compose.onNodeWithTag("export.show.action").performClick()
        gate.answer(KeyGateResult.Unavailable)
        compose.waitForIdle()
        node("export.pem").assertDoesNotExist()
        compose.onNodeWithTag("key_gate_continue").performClick()
        compose.waitForIdle()

        node("export.pem.value").assertExists()
    }

    /** "GIVEN this device holds the key": without it no step, no unlock. */
    @Test
    fun aDeviceWithoutTheKeyDrawsNoStepAndAsksNothing() {
        render(KeyStepDevice(holdsKey = false))

        node("export").assertDoesNotExist()
        assertThat(gate.asked).isEqualTo(0)
        assertThat(secure()).isFalse()
    }

    /** "reads This device won't keep it. under ... lead". */
    @Test
    fun theUnkeptLineStandsOnlyWhereTheHostSaysSo() {
        render(KeyStepDevice(), unkept = true)
        node("export.unkept").assertTextEquals("This device won't keep it.")
    }

    @Test
    fun withoutTheHostsWordNoUnkeptLineStands() {
        render(KeyStepDevice())
        node("export.unkept").assertDoesNotExist()
    }

    /** YourKey.md: "the clip is flagged sensitive", each copy its own encoding, each named. */
    @Test
    fun eachCopyTakesItsOwnEncodingFlaggedSensitive() {
        val device = KeyStepDevice()
        shown(device)

        node("export.pem.copy").assertContentDescriptionEquals("Copy the PEM block").performClick()
        compose.waitForIdle()
        assertThat(copied() == secret(device).pem).isTrue()
        assertThat(flagged()).isTrue()

        node("export.hex.copy").assertContentDescriptionEquals("Copy the raw hex").performClick()
        compose.waitForIdle()
        assertThat(copied() == secret(device).hex).isTrue()
        assertThat(flagged()).isTrue()
    }

    /** Text taken by hand out of a block, not by its copy, leaves as a flagged clip too. */
    @OptIn(ExperimentalTestApi::class)
    @Test
    fun aHandCopyOfTheKeyIsFlaggedSensitiveToo() {
        val device = KeyStepDevice()
        shown(device)

        node("export.hex.value").performTouchInput { longClick() }
        compose.waitForIdle()
        node("export.hex.value").performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.C) } }
        compose.waitForIdle()

        assertThat(copied().isNotEmpty() && copied() in secret(device).hex).isTrue()
        assertThat(flagged()).isTrue()
    }

    /** YourKey.md: "the snackbar reads Copied, save on Android 13 and later". */
    @Test
    @Config(sdk = [32])
    fun belowAndroid13TheCopyAnswersCopied() {
        shown(KeyStepDevice())
        node("key_step_snackbar").assertDoesNotExist()

        node("export.hex.copy").performClick()
        compose.waitForIdle()

        node("key_step_snackbar").assertExists()
        compose.onNodeWithTag("export.pem.copy", useUnmergedTree = true).assertExists()
    }

    @Test
    @Config(sdk = [33])
    fun fromAndroid13TheSystemsConfirmationAnswersAlone() {
        shown(KeyStepDevice())

        node("export.hex.copy").performClick()
        compose.waitForIdle()

        assertThat(clipboard.writes).isEqualTo(1)
        node("key_step_snackbar").assertDoesNotExist()
    }

    /** YourKey.md: a refused copy: "nothing is said ... the key staying on screen". */
    @Test
    @Config(sdk = [32])
    fun aRefusedCopySaysNothingAndTheKeyStays() {
        val refusing = RecordingClipboard(refuses = true)
        shown(KeyStepDevice(), clipboard = refusing)

        node("export.pem.copy").performClick()
        compose.waitForIdle()

        assertThat(refusing.writes).isEqualTo(1)
        node("key_step_snackbar").assertDoesNotExist()
        node("export.pem.value").assertExists()
    }

    // --------------------------------------------- the key stays in its step

    @Test
    fun aClosedStepDropsTheKeyAndTheSecureWindow() {
        val device = KeyStepDevice()
        shown(device)
        assertThat(secure()).isTrue()

        open = false
        compose.waitForIdle()

        assertThat(device.holder.state.value == KeyExportUiState()).isTrue()
        assertThat(secure()).isFalse()
    }

    /** One page leaving while the next arrives: the first to go takes no protection with it. */
    @Test
    fun theWindowStaysSecureUntilTheLastHolderGoes() {
        shown(KeyStepDevice())
        second = true
        compose.waitForIdle()

        open = false
        compose.waitForIdle()
        assertThat(secure()).isTrue()

        second = false
        compose.waitForIdle()
        assertThat(secure()).isFalse()
    }

    /** The values are drawn in their two blocks and named nowhere: no tag, description or other property. */
    @Test
    fun theKeyIsNamedNowhereButInItsTwoBlocks() {
        val device = KeyStepDevice()
        shown(device)
        val needles = needles(device)

        val nodes = compose.onAllNodes(!isRoot(), useUnmergedTree = true).fetchSemanticsNodes()

        assertThat(nodes.any { node -> needles.any { it in node.namesOutsideText() } }).isFalse()
        assertThat(nodes.count { node -> needles.any { it in node.drawnText() } }).isEqualTo(2)
    }

    @Test
    fun theKeyIsNeitherSavedNorLogged() {
        val device = KeyStepDevice()
        val saved = SaveableStateRegistry(restoredValues = null) { true }
        ShadowLog.clear()
        compose.setContent {
            CompositionLocalProvider(
                LocalSaveableStateRegistry provides saved,
                LocalClipboard provides clipboard,
            ) { KeyStepRoute(STEP, device.holder, keyGate = gate) }
        }
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()
        node("export.pem.copy").performClick()
        node("export.hex.copy").performClick()
        compose.waitForIdle()
        val needles = needles(device)

        val state = compose.runOnIdle { saved.performSave().toString() }
        assertThat(needles.any { it in state }).isFalse()
        assertThat(ShadowLog.getLogs().any { log -> needles.any { it in log.msg.orEmpty() } }).isFalse()
    }

    private fun needles(device: KeyStepDevice) = secret(device).let { listOf(it.hex, it.pem.lines()[1]) }

    private fun copied() = requireNotNull(clipboard.entry).clipData.getItemAt(0).text.toString()

    private fun flagged() = requireNotNull(clipboard.entry).clipData.description.extras
        ?.getBoolean(ClipDescription.EXTRA_IS_SENSITIVE) == true

    private companion object {
        val STEP = DataNode("export")
    }
}
