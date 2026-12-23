// THE KEY STEP HOLDS NOTHING BACK: each host acts as it reads with the step
// untouched while the unlock is still asked, after a cancelled unlock and with
// the key shown and not copied (SignOutConfirm.md, DeleteAccount.md,
// DeleteAccountPending.md: "whether or not the key was copied"). The hosts
// are drawn with the real step over a scripted unlock.

package com.cogra.feature.settings

import android.view.WindowManager
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.KeyGateResult
import com.cogra.domain.deletion.AccountDeletion
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.shadows.ShadowDialog

@RunWith(RobolectricTestRunner::class)
class KeyStepHostsTest {

    @get:Rule
    val compose = createComposeRule()

    private val device = KeyStepDevice()
    private val gate = HeldKeyGate()
    private val acts = mutableListOf<String>()

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun top(tag: String) = node(tag).fetchSemanticsNode().positionInRoot.y

    private fun press(tag: String) = compose.onNodeWithTag(tag).performScrollTo().performClick()

    @Composable
    private fun Step(path: DataNode, unkept: Boolean = false) =
        KeyStepRoute(path, device.holder, unkept = unkept, keyGate = gate)

    /** Presses every one of [tags] while the unlock is asked, after it was cancelled, and beside the shown key. */
    private fun actsWhateverTheStepDoes(step: String, vararg tags: String) {
        compose.waitForIdle()
        assertThat(gate.asked).isEqualTo(1)
        node("$step.lead").assertExists()
        node("$step.pem").assertDoesNotExist()
        tags.forEach(::press)
        assertThat(acts).hasSize(tags.size)

        gate.answer(KeyGateResult.Denied)
        compose.waitForIdle()
        compose.onNodeWithTag("$step.show.action").assertTextEquals("Show my key")
        tags.forEach(::press)
        assertThat(acts).hasSize(2 * tags.size)

        press("$step.show.action")
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()
        node("$step.pem.value").assertExists()
        tags.forEach(::press)
        assertThat(acts).hasSize(ROUNDS * tags.size)
    }

    // ------------------------------------------------------- the sign-out

    private fun signOut() = compose.setContent {
        SettingsScreen(
            state = SettingsUiState(account = account(keyBackupCreatedAt = null), now = NOW, signOutConfirmOpen = true),
            versionName = "0.1.0",
            actions = SettingsActions(
                onMakeRecoveryCode = { acts += "recovery" },
                onSignOutKeepLocked = { acts += "lock" },
                onEraseAndSignOut = { acts += "erase" },
            ),
            doors = SettingsDoors(),
            keyStep = { Step(DataNode("settings.dialog.export")) },
        )
    }

    @Test
    fun eachAnswerOfTheSignOutActsWhateverTheStepDoes() {
        signOut()
        actsWhateverTheStepDoes(
            "settings.dialog.export",
            "settings.dialog.recovery",
            "settings.dialog.lock",
            "settings.dialog.erase",
        )
        assertThat(acts.take(ANSWERS)).containsExactly("recovery", "lock", "erase").inOrder()
    }

    /** "stands between the dialog's body and its three answers", and is no part of the body. */
    @Test
    fun theStepStandsBetweenTheDialogsBodyAndItsAnswers() {
        signOut()
        compose.waitForIdle()

        assertThat(top("settings.dialog.export")).isGreaterThan(top("settings.dialog.body"))
        assertThat(top("settings.dialog.recovery")).isGreaterThan(top("settings.dialog.export"))
        compose.onNode(
            hasTestTag("settings.dialog.export") and hasAnyAncestor(hasTestTag("settings.dialog.body")),
            useUnmergedTree = true,
        ).assertDoesNotExist()
    }

    /** The dialog is a window of its own and keeps the key out of screenshots itself. */
    @Test
    fun theDialogsOwnWindowIsSecure() {
        signOut()
        compose.waitForIdle()

        val flags = requireNotNull(ShadowDialog.getLatestDialog().window).attributes.flags
        assertThat(flags and WindowManager.LayoutParams.FLAG_SECURE).isNotEqualTo(0)
    }

    /** "the copy lands ... AND the dialog stays up AND the reader is still signed in". */
    @Test
    fun aCopyInTheDialogAnswersNothingOfIt() {
        signOut()
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()

        node("settings.dialog.export.pem.copy").performScrollTo().performClick()
        node("settings.dialog.export.hex.copy").performScrollTo().performClick()
        compose.waitForIdle()

        node("settings.dialog").assertExists()
        assertThat(acts).isEmpty()
    }

    // ------------------------------------------------------- the deletion

    private fun request(state: DeleteAccountUiState) = compose.setContent {
        DeleteAccountScreen(
            state = state,
            onBack = { acts += "back" },
            onToggleSweep = {},
            onSend = { acts += "send" },
            onDeleteNow = { acts += "delete" },
            keyStep = { unkept -> Step(DataNode("deleteAccount.export"), unkept) },
        )
    }

    @Test
    fun theConfirmationLinkIsSentWhateverTheStepDoes() {
        request(DeleteAccountUiState(case = DeleteAccountCase.MEMBER, forgets = true))
        actsWhateverTheStepDoes("deleteAccount.export", "deleteAccount.commit:member")
        assertThat(acts.toSet()).containsExactly("send")
        // Only the immediate path leaves no copy here.
        node("deleteAccount.export.unkept").assertDoesNotExist()
        assertThat(top("deleteAccount.export")).isGreaterThan(top("deleteAccount.sweepHint"))
        assertThat(top("deleteAccount.commit:member")).isGreaterThan(top("deleteAccount.export"))
    }

    @Test
    fun theImmediateDeletionActsWhateverTheStepDoes() {
        request(DeleteAccountUiState(case = DeleteAccountCase.APPLICANT, forgets = true))
        actsWhateverTheStepDoes("deleteAccount.export", "deleteAccount.commit:applicant")
        assertThat(acts.toSet()).containsExactly("delete")
        node("deleteAccount.export.unkept").assertTextEquals("This device won't keep it.")
    }

    @Test
    fun aDeviceThatRemembersTheAccountDrawsNoUnkeptLine() {
        request(DeleteAccountUiState(case = DeleteAccountCase.APPLICANT))
        compose.waitForIdle()
        node("deleteAccount.export.lead").assertExists()
        node("deleteAccount.export.unkept").assertDoesNotExist()
    }

    @Test
    fun noStepStandsBeforeThePathIsRead() {
        request(DeleteAccountUiState())
        compose.waitForIdle()
        node("deleteAccount.export").assertDoesNotExist()
        assertThat(gate.asked).isEqualTo(0)
    }

    // ---------------------------------------------------------- the grace

    @Test
    fun theGracePagesCancelActsWhateverTheStepDoes() {
        compose.setContent {
            DeleteAccountPendingScreen(
                DeleteAccountPendingUiState(
                    deletion = AccountDeletion(NOW.plusSeconds(6 * 86_400), includesContent = false),
                    now = NOW,
                ),
                onBack = { acts += "back" },
                onCancel = { acts += "cancel" },
                keyStep = { Step(DataNode("deleteAccount.export")) },
            )
        }
        actsWhateverTheStepDoes("deleteAccount.export", "deleteAccount.cancel")
        node("deleteAccount.header.back").performClick()
        assertThat(acts.toSet()).containsExactly("cancel", "back")
        assertThat(top("deleteAccount.cancel")).isGreaterThan(top("deleteAccount.export"))
    }

    private companion object {
        /** Asked, cancelled, shown. */
        const val ROUNDS = 3
        const val ANSWERS = 3
    }
}
