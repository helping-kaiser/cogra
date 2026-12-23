package com.cogra.core.designsystem.v2.media

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotFocused
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Every tap on a veil asks the one gate, and only the gate lifts it (ShowSensitiveConfirm.md:3). */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class VeilGateTest {

    @get:Rule
    val compose = createComposeRule()

    private class Asked(val unveil: () -> Unit, val returnFocus: () -> Unit)

    private val asked = mutableListOf<Asked>()
    private val gate = VeilGate { unveil, returnFocus -> asked += Asked(unveil, returnFocus) }
    private val lifted = mutableListOf<String>()
    private var inputMode: InputModeManager? = null

    /** What the veils cover, by name; a test may put another post in the same slot. */
    private var post by mutableStateOf("p1")

    private fun show(gate: VeilGate?) {
        compose.setContent {
            inputMode = LocalInputModeManager.current
            Cogra2PreviewTheme {
                CompositionLocalProvider(LocalVeilGate provides gate) {
                    val name = post
                    Column {
                        SensitiveVeil(veiled = true, onReveal = { lifted += name }, testTag = "body") {
                            Box(Modifier.size(300.dp))
                        }
                        SensitiveVeilCompact(veiled = true, onReveal = { lifted += name }, testTag = "comment") {}
                    }
                }
            }
        }
    }

    @Test
    fun theButtonTheWashAndTheCommentsBlockAllAsk() {
        show(gate)
        compose.onNodeWithTag("body_reveal").performClick()
        compose.onNodeWithTag("body").performTouchInput { click(Offset(CORNER, CORNER)) }
        compose.onNodeWithTag("comment").performClick()
        compose.waitForIdle()

        assertThat(asked).hasSize(3)
        assertThat(lifted).isEmpty()
        asked.first().unveil()
        assertThat(lifted).containsExactly("p1")
    }

    /** The question is about the post it was asked on, whatever the slot shows by the time it is answered. */
    @Test
    fun anAnswerLiftsThePostItWasAskedOn() {
        show(gate)
        compose.onNodeWithTag("body_reveal").performClick()
        compose.runOnIdle { post = "p2" }
        compose.waitForIdle()

        asked.single().unveil()

        assertThat(lifted).containsExactly("p1")
    }

    /** "focus returns to the veil that opened it", for a keyboard: a touch leaves no control focused. */
    @Test
    fun focusReturnsToTheVeilThatAsked() {
        show(gate)
        compose.runOnIdle { inputMode?.requestInputMode(InputMode.Keyboard) }
        compose.onNodeWithTag("body_reveal").performClick()
        compose.onNodeWithTag("comment").performClick()

        compose.runOnIdle { inputMode?.requestInputMode(InputMode.Keyboard) }
        compose.runOnIdle { asked[0].returnFocus() }
        compose.onNodeWithTag("body_reveal").assertIsFocused()
        compose.runOnIdle { asked[1].returnFocus() }
        compose.onNodeWithTag("comment").assertIsFocused()
        compose.onNodeWithTag("body_reveal").assertIsNotFocused()
    }

    /** A preview, or a screen composed alone: nothing there knows who is reading. */
    @Test
    fun withNoGateAVeilLiftsAtItsTap() {
        show(gate = null)
        compose.onNodeWithTag("body_reveal").performClick()
        compose.onNodeWithTag("comment").performClick()
        compose.waitForIdle()
        assertThat(lifted).hasSize(2)
    }

    @Test
    fun theTopmostSurfaceSpeaksAndGivesTheVoiceBack() {
        val voices = VeilFaultVoices()
        val page = SnackbarHostState()
        val sheet = SnackbarHostState()
        var sheetUp by mutableStateOf(false)
        compose.setContent {
            CompositionLocalProvider(LocalVeilFaultVoices provides voices) {
                VeilFaultsSpeakOn(page)
                if (sheetUp) VeilFaultsSpeakOn(sheet)
            }
        }
        compose.runOnIdle { assertThat(voices.top).isSameInstanceAs(page) }
        compose.runOnIdle { sheetUp = true }
        compose.runOnIdle { assertThat(voices.top).isSameInstanceAs(sheet) }
        compose.runOnIdle { sheetUp = false }
        compose.runOnIdle { assertThat(voices.top).isSameInstanceAs(page) }
    }

    private companion object {
        /** Inside the wash's corner, far from the centred button. */
        const val CORNER = 12f
    }
}
