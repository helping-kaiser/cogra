// `Always unveil sensitive content` ASKS BEFORE IT TURNS ON
// (AlwaysShowConfirm.md; Settings.md:49, :51, :53): the page over its real
// ViewModel, pressed as a reader presses it. Turning on opens `Always show
// sensitive content?` and only `Turn on` saves; turning off and Retry ask
// nothing.

package com.cogra.feature.settings

import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.activity.ComponentDialog
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.Outcome
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.feed.ReaderDefaults
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.SignOut
import com.cogra.domain.report.ReportWords
import com.cogra.domain.settings.SensitiveContentChoice
import com.cogra.domain.settings.UNVEIL_LEVEL
import com.cogra.domain.testing.FakeDeviceData
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeDevicePreferences
import com.cogra.domain.testing.FakeExploreDeviceStore
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryKeptPickStore
import com.cogra.domain.testing.InMemoryReaderDefaultStore
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
class SettingsAlwaysShowAskTest {

    @get:Rule
    val compose = createComposeRule()

    private val settings = ScriptedSettings()
    private val sensitive = SensitiveContentChoice()
    private var inputMode: InputModeManager? = null

    private fun viewModel(): SettingsViewModel {
        val identity = FakeIdentityStore()
        val tokens = FakeTokenStore()
        val device = FakeDevicePreferences()
        val sessions = ScriptedSessions()
        val custody = FakeLockCustodyStore()
        val lock = DeviceLock(custody, tokens, FakeDeviceLockRepository().apply { sessionAccount = "u1" })
        val data = FakeDeviceData(tokens, identity, device)
        return SettingsViewModel(
            settings,
            sessions,
            SignOut(sessions, identity, tokens, data, lock, FakeExploreDeviceStore(), ReportWords(), custody),
            identity,
            device,
            sensitive,
            AccountDeletionState(ScriptedAccountDeletionRepository()),
            lock,
            ReaderDefaults(InMemoryReaderDefaultStore(), tokens),
            InMemoryKeptPickStore(),
            sealedSetOver(custody, tokens, sessions),
        ).also { it.clock = { NOW } }
    }

    /** The page as its route wires it, the account's choice standing at [level]. */
    private fun open(level: Int? = null) {
        settings.read = Outcome.Success(account(contentFilteringSeverityLevel = level))
        val vm = viewModel()
        vm.refresh()
        compose.setContent {
            inputMode = LocalInputModeManager.current
            val state by vm.state.collectAsState()
            SettingsScreen(
                state = state,
                versionName = "0.1.0",
                actions = settingsActions(vm, SettingsDoors()),
                doors = SettingsDoors(),
                events = vm.events,
            )
        }
        compose.waitForIdle()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun tapSwitch() {
        node(SWITCH).performScrollTo().performClick()
        compose.waitForIdle()
    }

    private fun press(answer: String) {
        compose.onNodeWithTag("$DIALOG.$answer").performClick()
        compose.waitForIdle()
    }

    private fun tapOnAndMeetTheWindow() {
        tapSwitch()
        node(DIALOG).assertExists()
    }

    private fun assertNoWindow() = node(DIALOG).assertDoesNotExist()

    /** A keyboard's reader: a touch leaves no control focused. */
    private fun keyboard() = compose.runOnIdle { inputMode?.requestInputMode(InputMode.Keyboard) }

    private fun dialog() = ShadowDialog.getLatestDialog() as ComponentDialog

    private fun back() {
        compose.runOnIdle { dialog().onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
    }

    private fun escape() {
        compose.runOnIdle {
            dialog().dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ESCAPE))
            dialog().dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ESCAPE))
        }
        compose.waitForIdle()
    }

    /** Above the dialog's window, which wraps its content: the scrim, wherever the window stands. */
    private fun tapTheScrim() {
        compose.runOnIdle {
            val now = SystemClock.uptimeMillis()
            listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP).forEach { action ->
                val event = MotionEvent.obtain(now, now, action, 1f, OVER_THE_WINDOW, 0)
                dialog().dispatchTouchEvent(event)
                event.recycle()
            }
        }
        compose.waitForIdle()
    }

    /** AlwaysShowConfirm.md:3, Settings.md:49 — the tap opens the window; the switch waits for the answer. */
    @Test
    fun turningOnAsksAndNothingTurnsOnBeforeAnAnswer() {
        open()
        tapOnAndMeetTheWindow()
        node("$DIALOG.title").assertTextEquals("Always show sensitive content?")
        node("$DIALOG.body").assertDoesNotExist()
        node(SWITCH).assertIsOff()
        assertThat(sensitive.alwaysUnveil.value).isFalse()
        assertThat(settings.unveilSaves).isEmpty()
    }

    /** AlwaysShowConfirm.md:5 — `Cancel` on the left, `Turn on` on the right, in one row. */
    @Test
    fun theAnswersReadCancelThenTurnOn() {
        open()
        tapOnAndMeetTheWindow()
        compose.onNodeWithTag("$DIALOG.cancel").assertTextEquals("Cancel")
        compose.onNodeWithTag("$DIALOG.unveil").assertTextEquals("Turn on")
        val cancel = node("$DIALOG.cancel").fetchSemanticsNode().boundsInRoot
        val unveil = node("$DIALOG.unveil").fetchSemanticsNode().boundsInRoot
        assertThat(cancel.right).isLessThan(unveil.left)
        assertThat(cancel.top).isWithin(1f).of(unveil.top)
    }

    /** AlwaysShowConfirm.md:9 — focus moves to the title. */
    @Test
    fun focusOpensOnTheTitle() {
        open()
        tapOnAndMeetTheWindow()
        node("$DIALOG.title").assertIsFocused()
    }

    /** AlwaysShowConfirm.md:11 — the window closes, the switch turns on for the account, focus back on it. */
    @Test
    fun turnOnClosesTheWindowAndSavesOnce() {
        open()
        tapOnAndMeetTheWindow()
        keyboard()
        press("unveil")
        assertNoWindow()
        node(SWITCH).assertIsOn()
        node(SWITCH).assertIsFocused()
        assertThat(sensitive.alwaysUnveil.value).isTrue()
        assertThat(settings.unveilSaves).containsExactly(true)
    }

    private fun leavesItOff(dismiss: () -> Unit) {
        open()
        tapOnAndMeetTheWindow()
        keyboard()
        dismiss()
        assertNoWindow()
        node(SWITCH).assertIsOff()
        node(SWITCH).assertIsFocused()
        assertThat(sensitive.alwaysUnveil.value).isFalse()
        assertThat(settings.unveilSaves).isEmpty()
        // A window left is no answer: the next tap asks again.
        tapOnAndMeetTheWindow()
        assertThat(settings.unveilSaves).isEmpty()
    }

    /** AlwaysShowConfirm.md:15. */
    @Test
    fun cancelLeavesItOff() = leavesItOff { press("cancel") }

    /** AlwaysShowConfirm.md:17 — system Back. */
    @Test
    fun backLeavesItOff() = leavesItOff(::back)

    /** AlwaysShowConfirm.md:17 — Escape, on a platform whose own dialog tracks the key (Android 16's does). */
    @Test
    @Config(sdk = [36])
    fun escapeLeavesItOff() = leavesItOff(::escape)

    /** AlwaysShowConfirm.md:17 — the scrim. */
    @Test
    fun aTapOnTheScrimLeavesItOff() = leavesItOff(::tapTheScrim)

    /** AlwaysShowConfirm.md:7, Settings.md:51 — off at once, never a window. */
    @Test
    fun turningOffIsOneTap() {
        open(level = UNVEIL_LEVEL)
        node(SWITCH).performScrollTo().assertIsOn()
        tapSwitch()
        assertNoWindow()
        node(SWITCH).assertIsOff()
        assertThat(sensitive.alwaysUnveil.value).isFalse()
        assertThat(settings.unveilSaves).containsExactly(false)
    }

    /** AlwaysShowConfirm.md:13, Settings.md:53 — the row says the failure, and its Retry asks no question. */
    @Test
    fun aFailedTurnOnGoesBackAndRetryOpensNoWindow() {
        settings.saveUnveil = Outcome.Failed(IOException("offline"))
        open()
        tapOnAndMeetTheWindow()
        press("unveil")
        assertNoWindow()
        assertThat(sensitive.alwaysUnveil.value).isFalse()
        node(FAILED).assertExists()
        // The row is inert while its failure stands.
        node(SWITCH).assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.ToggleableState))

        settings.saveUnveil = null
        node("${FAILED}_retry").performClick()
        compose.waitForIdle()
        assertNoWindow()
        node(FAILED).assertDoesNotExist()
        node(SWITCH).assertIsOn()
        assertThat(settings.unveilSaves).containsExactly(true, true).inOrder()
    }

    /** Settings.md:53 — a turn-off that failed: Retry turns it off, asking nothing. */
    @Test
    fun aFailedTurnOffRetriesWithNoWindow() {
        settings.saveUnveil = Outcome.Failed(IOException("offline"))
        open(level = UNVEIL_LEVEL)
        tapSwitch()
        node(FAILED).assertExists()
        assertThat(sensitive.alwaysUnveil.value).isTrue()

        settings.saveUnveil = null
        node("${FAILED}_retry").performClick()
        compose.waitForIdle()
        assertNoWindow()
        node(SWITCH).assertIsOff()
        assertThat(settings.unveilSaves).containsExactly(false, false).inOrder()
    }

    private companion object {
        const val SWITCH = "settings.sensitive.unveil"
        const val DIALOG = "settings.dialog"
        const val FAILED = "settings_unveil_failed"
        const val OVER_THE_WINDOW = -50f
    }
}
