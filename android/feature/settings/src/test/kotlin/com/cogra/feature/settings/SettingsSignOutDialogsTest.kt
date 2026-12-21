// The two sign-out asks as drawn: `Sign out without a backup?` with its three
// answers, its keep-locked faults and the pressed answer's wait
// (SignOutConfirm.md:11, :25, :27, :29, :31), and `Sign out and clear this
// app?` (SignOutClear.md:3, :9, :11, :17). Nodes and words only.

package com.cogra.feature.settings

import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.domain.identity.LockFault
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SettingsSignOutDialogsTest {

    @get:Rule
    val compose = createComposeRule()

    private fun render(state: SettingsUiState, actions: SettingsActions = SettingsActions()) {
        compose.setContent {
            SettingsScreen(state = state, versionName = "0.1.0", actions = actions, doors = SettingsDoors())
        }
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    /** A button's node, its label merged into it (a Material button merges its descendants). */
    private fun answer(tag: String) = compose.onNodeWithTag(tag)

    private fun absent(tag: String) =
        assertThat(compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes()).isEmpty()

    private fun asking(
        fault: LockFault? = null,
        signingOut: Boolean = false,
        pressed: SignOutAnswer? = null,
    ) = SettingsUiState(
        account = account(keyBackupCreatedAt = null),
        now = NOW,
        signOutConfirmOpen = true,
        lockFault = fault,
        signingOut = signingOut,
        signOutPressed = pressed,
    )

    /** The answers in reading order: they wrap in an end-aligned row, so row first, then left to right. */
    private fun answerOrder(vararg tags: String): List<String> =
        tags.sortedWith(
            compareBy(
                { node(it).fetchSemanticsNode().boundsInRoot.top },
                { node(it).fetchSemanticsNode().boundsInRoot.left },
            ),
        )

    // ---------------------------------------------------------- SignOutConfirm

    /** SignOutConfirm.md:11 — three answers: the code filled and leading, then lock and erase. */
    @Test
    fun theThreeAnswersStandInTheBoardsOrder() {
        render(asking())

        answer("settings.dialog.recovery").assertTextEquals("Make a recovery code")
        answer("settings.dialog.lock").assertTextEquals("Sign out, keep them locked")
        answer("settings.dialog.erase").assertTextEquals("Erase them and sign out")
        val tags = listOf("settings.dialog.recovery", "settings.dialog.lock", "settings.dialog.erase")
        assertThat(answerOrder(tags[2], tags[0], tags[1])).containsExactlyElementsIn(tags).inOrder()
        absent("settings.dialog.line")
    }

    /** SignOutConfirm.md:19 — the lock answer reaches its act. */
    @Test
    fun theLockAnswerReachesItsAct() {
        var locked = 0
        render(asking(), SettingsActions(onSignOutKeepLocked = { locked++ }))

        node("settings.dialog.lock").performClick()

        assertThat(locked).isEqualTo(1)
    }

    /** SignOutConfirm.md:27 — no answer: the line, the dialog keyed `failed`, the lock answer reads Retry. */
    @Test
    fun noAnswerStandsItsLineAndRetry() {
        render(asking(LockFault.NO_ANSWER))

        node("settings.dialog:failed").assertExists()
        node("settings.dialog.line").assertTextEquals("That didn't send. Try again.")
        answer("settings.dialog.lock").assertTextEquals("Retry")
    }

    /** SignOutConfirm.md:29 — a refusal: its own line, keyed `refused`, Retry. */
    @Test
    fun aRefusalStandsItsLineAndRetry() {
        render(asking(LockFault.REFUSED))

        node("settings.dialog:refused").assertExists()
        node("settings.dialog.line").assertTextEquals("That didn't go through. Try again.")
        answer("settings.dialog.lock").assertTextEquals("Retry")
    }

    /** SignOutConfirm.md:31 — the limit: its line, keyed `limited`, the answer keeps its word. */
    @Test
    fun theLimitKeepsTheAnswersWord() {
        render(asking(LockFault.LIMITED))

        node("settings.dialog:limited").assertExists()
        node("settings.dialog.line").assertTextEquals("Limit reached for now. Try again in a little while.")
        answer("settings.dialog.lock").assertTextEquals("Sign out, keep them locked")
    }

    /** SignOutConfirm.md:25 — past 200ms only the pressed answer reads `Signing out…`, keyed `signing`. */
    @Test
    fun onlyThePressedAnswerReadsSigningOut() {
        compose.mainClock.autoAdvance = false
        render(asking(signingOut = true, pressed = SignOutAnswer.LOCK))
        compose.mainClock.advanceTimeByFrame()
        answer("settings.dialog.lock").assertTextEquals("Sign out, keep them locked")

        compose.mainClock.advanceTimeBy(LATE_MS)

        node("settings.dialog:signing").assertExists()
        answer("settings.dialog.lock").assertTextEquals("Signing out…")
        answer("settings.dialog.erase").assertTextEquals("Erase them and sign out")
    }

    /** SignOutConfirm.md:25 — the erase pressed: it alone waits. */
    @Test
    fun thePressedEraseAloneReadsSigningOut() {
        compose.mainClock.autoAdvance = false
        render(asking(signingOut = true, pressed = SignOutAnswer.ERASE))
        compose.mainClock.advanceTimeByFrame()

        compose.mainClock.advanceTimeBy(LATE_MS)

        answer("settings.dialog.erase").assertTextEquals("Signing out…")
        answer("settings.dialog.lock").assertTextEquals("Sign out, keep them locked")
    }

    /** While an answer waits, no answer takes a second press. */
    @Test
    fun aWaitingDialogTakesNoPress() {
        var locked = 0
        render(
            asking(signingOut = true, pressed = SignOutAnswer.LOCK),
            SettingsActions(onSignOutKeepLocked = { locked++ }),
        )

        node("settings.dialog.lock").performClick()

        assertThat(locked).isEqualTo(0)
    }

    // ------------------------------------------------------------ SignOutClear

    private fun clearing(signingOut: Boolean = false) =
        SettingsUiState(account = account(), now = NOW, signOutClearOpen = true, signingOut = signingOut)

    /** SignOutClear.md:3, :9, :13 — the android words, focus on the title. */
    @Test
    fun theClearReadsItsAndroidWords() {
        render(clearing())

        node("settings.dialog.title").assertTextEquals("Sign out and clear this app?")
        compose.onNode(
            hasText(
                "Your key, your draft, any opinions you kept pending and what you've seen are cleared from this " +
                    "app. To act with this account here again you'll need your recovery code.",
            ) and hasAnyAncestor(hasTestTag("settings.dialog.body")),
            useUnmergedTree = true,
        ).assertExists()
        node("settings.dialog.title").assertIsFocused()
    }

    /** SignOutClear.md:11 — `Cancel` quiet on the left, `Sign out` filled on the right. */
    @Test
    fun theClearsAnswersStandCancelThenSignOut() {
        render(clearing())

        answer("settings.dialog.cancel").assertTextEquals("Cancel")
        answer("settings.dialog.leave").assertTextEquals("Sign out")
        assertThat(answerOrder("settings.dialog.leave", "settings.dialog.cancel"))
            .containsExactly("settings.dialog.cancel", "settings.dialog.leave").inOrder()
    }

    /** SignOutClear.md:15, :19 — each answer reaches its act. */
    @Test
    fun theClearsAnswersReachTheirActs() {
        var left = 0
        var dismissed = 0
        render(clearing(), SettingsActions(onSignOutClear = { left++ }, onDismissSignOutClear = { dismissed++ }))

        node("settings.dialog.cancel").performClick()
        node("settings.dialog.leave").performClick()

        assertThat(dismissed).isEqualTo(1)
        assertThat(left).isEqualTo(1)
    }

    /** SignOutClear.md:17 — while `Sign out` waits, neither answer takes a press. */
    @Test
    fun aWaitingClearTakesNoPress() {
        var left = 0
        var dismissed = 0
        render(
            clearing(signingOut = true),
            SettingsActions(onSignOutClear = { left++ }, onDismissSignOutClear = { dismissed++ }),
        )

        node("settings.dialog.leave").performClick()
        node("settings.dialog.cancel").performClick()

        assertThat(left).isEqualTo(0)
        assertThat(dismissed).isEqualTo(0)
    }

    /** SignOutClear.md:17 — past 200ms `Sign out` reads `Signing out…`, the dialog keyed `signing`. */
    @Test
    fun theClearsSignOutReadsSigningOutPast200ms() {
        compose.mainClock.autoAdvance = false
        render(clearing(signingOut = true))
        compose.mainClock.advanceTimeByFrame()
        answer("settings.dialog.leave").assertTextEquals("Sign out")

        compose.mainClock.advanceTimeBy(LATE_MS)

        node("settings.dialog:signing").assertExists()
        answer("settings.dialog.leave").assertTextEquals("Signing out…")
    }

    private companion object {
        const val LATE_MS = 250L
    }
}
