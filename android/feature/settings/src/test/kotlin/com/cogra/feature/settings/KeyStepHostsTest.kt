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
import java.io.IOException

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

    private fun grace() = compose.setContent {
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
        grace()
        actsWhateverTheStepDoes("deleteAccount.export", "deleteAccount.cancel")
        node("deleteAccount.header.back").performClick()
        assertThat(acts.toSet()).containsExactly("cancel", "back")
        assertThat(top("deleteAccount.cancel")).isGreaterThan(top("deleteAccount.export"))
    }

    // ------------------------------------- the locked key, by its drawn parts

    /** `gate` = `cancelled` (`DeleteAccount.jsx`, `DeleteAccountPending.jsx`), and none of the browser's `code`. */
    private fun standsLocked(commit: String) {
        gate.answer(KeyGateResult.Denied)
        compose.waitForIdle()
        node("deleteAccount.export.lead").assertTextEquals("Your key is yours to keep. Copy it before you go.")
        node("deleteAccount.export.show").assertExists()
        compose.onNodeWithTag("deleteAccount.export.show.action").assertTextEquals("Show my key")
        listOf("pem", "hex", "sealed", "current").forEach { node("deleteAccount.export.$it").assertDoesNotExist() }
        assertThat(top("deleteAccount.export.show")).isGreaterThan(top("deleteAccount.export.lead"))
        assertThat(top(commit)).isGreaterThan(top("deleteAccount.export.show"))

        press("deleteAccount.export.show.action")
        compose.waitForIdle()
        assertThat(gate.asked).isEqualTo(2)
        node("deleteAccount.export.pem").assertDoesNotExist()
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()
        node("deleteAccount.export.pem.value").assertExists()
        node("deleteAccount.export.hex.value").assertExists()
        node("deleteAccount.export.show").assertDoesNotExist()
        assertThat(acts).isEmpty()
    }

    /** DeleteAccount.md:65, :67. */
    @Test
    fun theMembersRequestStandsLockedAfterACancelledUnlock() {
        request(DeleteAccountUiState(case = DeleteAccountCase.MEMBER))
        standsLocked("deleteAccount.commit:member")
    }

    /** DeleteAccount.md:63, :65: the unkept line holds its place over the locked key. */
    @Test
    fun theApplicantsRequestStandsLockedUnderItsUnkeptLine() {
        request(DeleteAccountUiState(case = DeleteAccountCase.APPLICANT, forgets = true))
        gate.answer(KeyGateResult.Denied)
        compose.waitForIdle()
        assertThat(top("deleteAccount.export.unkept")).isGreaterThan(top("deleteAccount.export.lead"))
        assertThat(top("deleteAccount.export.show")).isGreaterThan(top("deleteAccount.export.unkept"))
    }

    /** DeleteAccountPending.md:31, :33. */
    @Test
    fun theGracePageStandsLockedAfterACancelledUnlock() {
        grace()
        standsLocked("deleteAccount.cancel")
    }

    // ------------------------------------------ a key that cannot be read

    /** M12: "draws nothing AND NEVER ... waits on it", and no unlock is asked for nothing. */
    private fun drawsNothingUnread(step: String, vararg tags: String) {
        compose.waitForIdle()
        node(step).assertDoesNotExist()
        assertThat(gate.asked).isEqualTo(0)
        tags.forEach(::press)
        assertThat(acts).hasSize(tags.size)
    }

    private fun unreadable() {
        device.reading = { throw IOException("disk") }
    }

    /** SignOutConfirm.md:65. */
    @Test
    fun theSignOutDrawsNoStepWhereTheStoreCannotBeRead() {
        unreadable()
        signOut()
        drawsNothingUnread(
            "settings.dialog.export",
            "settings.dialog.recovery",
            "settings.dialog.lock",
            "settings.dialog.erase",
        )
    }

    /** DeleteAccount.md:73. */
    @Test
    fun theRequestDrawsNoStepWhereTheStoreCannotBeRead() {
        unreadable()
        request(DeleteAccountUiState(case = DeleteAccountCase.MEMBER))
        drawsNothingUnread("deleteAccount.export", "deleteAccount.commit:member")
    }

    /** DeleteAccountPending.md:37. */
    @Test
    fun theGracePageDrawsNoStepWhereTheStoreCannotBeRead() {
        unreadable()
        grace()
        drawsNothingUnread("deleteAccount.export", "deleteAccount.cancel")
    }

    /** M12: the key was here when the step opened and is not given after the unlock: Your key's own line. */
    private fun saysTheKeyIsNotGiven(step: String, vararg tags: String) {
        compose.waitForIdle()
        device.reading = { null }
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()

        node("$step.lead").assertExists()
        node("key_step_no_key").assertTextEquals(NO_KEY)
        assertThat(top("key_step_no_key")).isGreaterThan(top("$step.lead"))
        listOf("pem", "hex", "show").forEach { node("$step.$it").assertDoesNotExist() }
        tags.forEach(::press)
        assertThat(acts).hasSize(tags.size)
    }

    /** SignOutConfirm.md:67. */
    @Test
    fun theSignOutSaysYourKeysLineWhereTheKeptKeyIsNotGiven() {
        signOut()
        saysTheKeyIsNotGiven(
            "settings.dialog.export",
            "settings.dialog.recovery",
            "settings.dialog.lock",
            "settings.dialog.erase",
        )
    }

    /** DeleteAccount.md:75. */
    @Test
    fun theRequestSaysYourKeysLineWhereTheKeptKeyIsNotGiven() {
        request(DeleteAccountUiState(case = DeleteAccountCase.MEMBER))
        saysTheKeyIsNotGiven("deleteAccount.export", "deleteAccount.commit:member")
    }

    /** DeleteAccountPending.md:39. */
    @Test
    fun theGracePageSaysYourKeysLineWhereTheKeptKeyIsNotGiven() {
        grace()
        saysTheKeyIsNotGiven("deleteAccount.export", "deleteAccount.cancel")
    }

    /** M12, stored and already unreadable: the same line as the step opens, and no unlock asked for it. */
    private fun saysItFromTheFirst(step: String, vararg tags: String) {
        compose.waitForIdle()
        assertThat(gate.asked).isEqualTo(0)
        node("$step.lead").assertTextEquals("Your key is yours to keep. Copy it before you go.")
        node("key_step_no_key").assertTextEquals(NO_KEY)
        assertThat(top("key_step_no_key")).isGreaterThan(top("$step.lead"))
        listOf("pem", "hex", "show").forEach { node("$step.$it").assertDoesNotExist() }
        tags.forEach(::press)
        assertThat(acts).hasSize(tags.size)
    }

    private fun willNotOpen() {
        device.reading = { null }
    }

    /** SignOutConfirm.md:67. */
    @Test
    fun theSignOutSaysYourKeysLineWhereTheKeptKeyWillNotOpen() {
        willNotOpen()
        signOut()
        saysItFromTheFirst(
            "settings.dialog.export",
            "settings.dialog.recovery",
            "settings.dialog.lock",
            "settings.dialog.erase",
        )
    }

    /** DeleteAccount.md:75. */
    @Test
    fun theRequestSaysYourKeysLineWhereTheKeptKeyWillNotOpen() {
        willNotOpen()
        request(DeleteAccountUiState(case = DeleteAccountCase.MEMBER))
        saysItFromTheFirst("deleteAccount.export", "deleteAccount.commit:member")
    }

    /** DeleteAccountPending.md:39. */
    @Test
    fun theGracePageSaysYourKeysLineWhereTheKeptKeyWillNotOpen() {
        willNotOpen()
        grace()
        saysItFromTheFirst("deleteAccount.export", "deleteAccount.cancel")
    }

    /** A read that breaks says nothing of the key being gone, for it may be here: `Show my key` stays the retry. */
    @Test
    fun aBrokenReadNeverSaysTheKeyIsGone() {
        signOut()
        compose.waitForIdle()
        unreadable()
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()

        node("key_step_no_key").assertDoesNotExist()
        device.reading = { it }
        press("settings.dialog.export.show.action")
        gate.answer(KeyGateResult.Granted)
        compose.waitForIdle()
        node("settings.dialog.export.pem.value").assertExists()
    }

    private companion object {
        const val NO_KEY = "This phone doesn't hold your key. Restore it first from the home screen."

        /** Asked, cancelled, shown. */
        const val ROUNDS = 3
        const val ANSWERS = 3
    }
}
