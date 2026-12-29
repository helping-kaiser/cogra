// The two frozen screens as drawn and as they act (AccountFrozen.md,
// AccountFrozenHold.md): the one line and no title, the key step where the law
// has it, `Sign out` live whatever the step does, and nothing else.

package com.cogra.feature.settings

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.KeyGateResult
import com.cogra.core.designsystem.NameUnits
import com.cogra.core.designsystem.v2.atom.PARTICIPLE_DELAY_MS
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.IOException

private const val LINE = "This account is frozen. Write to contact@cogra.me."
private const val ROUNDS = 3
private const val NO_KEY = "frozen.keyAbsent:no-key-phone"

@RunWith(RobolectricTestRunner::class)
class FrozenScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val device = KeyStepDevice()
    private val gate = HeldKeyGate()
    private var left = 0

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun top(tag: String) = node(tag).fetchSemanticsNode().positionInRoot.y

    private fun none(tag: String) =
        assertThat(compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes()).isEmpty()

    @Composable
    private fun Step(holder: KeyExportViewModel = device.holder) = FrozenKeyStep(holder, keyGate = gate)

    private fun ordinary() = compose.setContent {
        FrozenScreen(signingOut = false, onLeave = { left++ }, keyStep = { Step() })
    }

    private fun held(signingOut: Boolean = false) = compose.setContent {
        FrozenScreen(signingOut = signingOut, onLeave = { left++ })
    }

    /** No node whose tag starts with [path]: neither it nor a part of it. */
    private fun noneUnder(path: String) = assertThat(
        compose.onAllNodes(SemanticsMatcher("any") { true }, useUnmergedTree = true)
            .fetchSemanticsNodes()
            .mapNotNull { it.config.getOrNull(SemanticsProperties.TestTag) }
            .filter { it.startsWith(path) },
    ).isEmpty()

    private fun lineStandsAlone() {
        node("frozen.line").assertTextEquals(LINE)
        // No title, no field, nothing that names another act.
        assertThat(compose.onAllNodes(isHeading(), useUnmergedTree = true).fetchSemanticsNodes()).isEmpty()
        assertThat(compose.onAllNodes(hasSetTextAction()).fetchSemanticsNodes()).isEmpty()
        assertThat(compose.onAllNodes(isDialog()).fetchSemanticsNodes()).isEmpty()
    }

    @Test
    fun `the ordinary screen is the line, the key and Sign out, in that order`() {
        ordinary()
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()

        lineStandsAlone()
        node("frozen.export.lead").assertTextEquals("Your key is yours to keep. Copy it before you go.")
        node("frozen.export.pem.value").assertExists()
        node("frozen.export.hex.value").assertExists()
        none("frozen.export.unkept")
        noneUnder("frozen.keyAbsent")
        compose.onNodeWithTag("frozen.leave").assertTextEquals("Sign out")
        assertThat(top("frozen.export")).isGreaterThan(top("frozen.line"))
        assertThat(top("frozen.leave")).isGreaterThan(top("frozen.export.hex.value"))
    }

    @Test
    fun `the hold's screen is the line and Sign out and speaks of no key`() {
        held()
        lineStandsAlone()
        compose.onNodeWithTag("frozen.leave").assertTextEquals("Sign out")
        val nodes = compose.onAllNodes(hasTestTag("frozen.export"), useUnmergedTree = true)
        assertThat(nodes.fetchSemanticsNodes()).isEmpty()
        compose.onNodeWithTag("frozen.leave").performClick()
        assertThat(left).isEqualTo(1)
    }

    /** The address moves whole to the next line and carries its full stop. */
    @Test
    fun `the address is one unit with its full stop at any width`() {
        compose.setContent {
            Box(Modifier.width(220.dp)) {
                FrozenScreen(signingOut = false, onLeave = {})
            }
        }
        val line = node("frozen.line").fetchSemanticsNode()
        assertThat(line.config[NameUnits]).containsExactly("contact@cogra.me.")
        node("frozen.line").assertTextEquals(LINE)
    }

    /** "the key step never holds Sign out": while the unlock is asked, cancelled, and beside the shown key. */
    @Test
    fun `Sign out acts whatever the key step does`() {
        ordinary()
        fun press() = compose.onNodeWithTag("frozen.leave").performScrollTo().assertIsEnabled().performClick()

        compose.waitForIdle()
        assertThat(gate.asked).isEqualTo(1)
        none("frozen.export.pem")
        press()
        gate.answer(KeyGateResult.Denied)
        compose.waitForIdle()
        none("frozen.export.pem")
        compose.onNodeWithTag("frozen.export.show.action").assertTextEquals("Show my key")
        press()
        compose.onNodeWithTag("frozen.export.show.action").performScrollTo().performClick()
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()
        node("frozen.export.pem.value").assertExists()
        press()
        assertThat(left).isEqualTo(ROUNDS)
    }

    /** "GIVEN this device holds the key": none here, or one still sealed, draws no step and asks no unlock. */
    @Test
    fun `without the key here no step stands`() {
        val empty = KeyStepDevice(holdsKey = false)
        compose.setContent {
            FrozenScreen(signingOut = false, onLeave = { left++ }, keyStep = { Step(empty.holder) })
        }
        compose.waitForIdle()
        none("frozen.export")
        assertThat(gate.asked).isEqualTo(0)
        compose.onNodeWithTag("frozen.leave").performClick()
        assertThat(left).isEqualTo(1)
    }

    /** AccountFrozen.md:49, :51, :53: the line in the step's place, a polite status, `Sign out` the one control. */
    @Test
    fun `a phone that holds no key says so in the step's place`() {
        val empty = KeyStepDevice(holdsKey = false)
        compose.setContent {
            FrozenScreen(signingOut = false, onLeave = { left++ }, keyStep = { Step(empty.holder) })
        }
        compose.waitForIdle()

        lineStandsAlone()
        node(NO_KEY)
            .assertTextEquals("This phone doesn't hold your key.")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.LiveRegion, LiveRegionMode.Polite))
        noneUnder("frozen.export")
        val gap = node(NO_KEY).getUnclippedBoundsInRoot().top - node("frozen.line").getUnclippedBoundsInRoot().bottom
        assertThat(gap.value).isWithin(1f).of(32f)
        assertThat(top("frozen.leave")).isGreaterThan(top(NO_KEY))
        assertThat(compose.onAllNodes(hasClickAction()).fetchSemanticsNodes()).hasSize(1)
        assertThat(gate.asked).isEqualTo(0)
        compose.onNodeWithTag("frozen.leave").assertTextEquals("Sign out").performClick()
        assertThat(left).isEqualTo(1)
    }

    /** AccountFrozen.md:47: Your key's own line under the lead, and `Sign out` waits on nothing of it. */
    private fun saysTheKeyIsNotGiven() {
        node("frozen.export.lead").assertTextEquals("Your key is yours to keep. Copy it before you go.")
        node("frozen.export.fault")
            .assertTextEquals("This phone doesn't hold your key. Restore it first from the home screen.")
        assertThat(top("frozen.export.fault")).isGreaterThan(top("frozen.export.lead"))
        assertThat(top("frozen.leave")).isGreaterThan(top("frozen.export.fault"))
        listOf("pem", "hex", "show").forEach { none("frozen.export.$it") }
        noneUnder("frozen.keyAbsent")
        compose.onNodeWithTag("frozen.leave").performScrollTo().assertIsEnabled().performClick()
        assertThat(left).isEqualTo(1)
    }

    @Test
    fun `a kept key that is not given behind the unlock reads the fault under the lead`() {
        ordinary()
        compose.waitForIdle()
        device.reading = { null }
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()
        saysTheKeyIsNotGiven()
    }

    @Test
    fun `a kept key that will not open reads the fault and asks no unlock`() {
        device.reading = { null }
        ordinary()
        compose.waitForIdle()
        saysTheKeyIsNotGiven()
        assertThat(gate.asked).isEqualTo(0)
    }

    /** AccountFrozen.md:45 on the phone: a store that cannot be read says nothing of a key. */
    @Test
    fun `a store that cannot be read draws no step`() {
        device.reading = { throw IOException("disk") }
        ordinary()
        compose.waitForIdle()
        noneUnder("frozen.export")
        noneUnder("frozen.keyAbsent")
        assertThat(gate.asked).isEqualTo(0)
        compose.onNodeWithTag("frozen.leave").performClick()
        assertThat(left).isEqualTo(1)
    }

    @Test
    fun `the sign-out reads Signing out in its place after 200ms`() {
        compose.mainClock.autoAdvance = false
        held(signingOut = true)
        compose.mainClock.advanceTimeByFrame()
        compose.onNodeWithTag("frozen.leave").assertTextEquals("Sign out")
        compose.mainClock.advanceTimeBy(PARTICIPLE_DELAY_MS + 50)
        compose.onNodeWithTag("frozen.leave").assertTextEquals("Signing out…")
    }

    /** The dialogs are Settings' own, over the frozen screen, and Cancel's focus comes back to Sign out. */
    @Test
    fun `the sign-out's dialogs stand over the frozen screen as Settings raises them`() {
        val picked = mutableListOf<String>()
        compose.setContent {
            FrozenScreen(signingOut = false, onLeave = {})
            SignOutDialogs(
                state = SettingsUiState(
                    account = account(keyBackupCreatedAt = null),
                    now = NOW,
                    signOutConfirmOpen = true,
                ),
                actions = SettingsActions(onEraseAndSignOut = { picked += "erase" }),
            ) { KeyStepRoute(SignOutDialogExport, device.holder, keyGate = gate) }
        }
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()
        compose.onNode(
            hasTestTag("settings.dialog.export.pem.value") and hasAnyAncestor(hasTestTag("settings.dialog")),
            useUnmergedTree = true,
        ).assertExists()
        compose.onNodeWithTag("settings.dialog.erase").performScrollTo().performClick()
        assertThat(picked).containsExactly("erase")
    }

    @Test
    fun `focus can return to Sign out`() {
        val focus = FocusRequester()
        compose.setContent { FrozenScreen(signingOut = false, onLeave = {}, leaveFocus = focus) }
        compose.runOnIdle { focus.requestFocus() }
        compose.onNodeWithTag("frozen.leave").assertIsFocused()
    }
}
