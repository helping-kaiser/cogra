// OFFLINE ON SETTINGS' ROW AND BAND (jakob 2026-12-11, choice 3; 2026-12-15:
// Retry takes the pressed control's place): `That didn't go through.` stands
// last on `settings.sessions.elsewhere` and on `settings.deletionBand`, in the
// failure voice, its Retry asking the same act again, never the snackbar
// (Settings.md:113, SettingsDeleting.md:17).

package com.cogra.feature.settings

import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.AccountDeletionPath
import com.cogra.domain.deletion.AccountDeletion
import com.cogra.domain.deletion.DeletionStanding
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.flow.MutableSharedFlow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SettingsOfflineLinesScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private fun render(state: SettingsUiState, actions: SettingsActions) {
        compose.setContent {
            SettingsScreen(
                state = state,
                versionName = "0.1.0",
                actions = actions,
                doors = SettingsDoors(),
                events = MutableSharedFlow(),
            )
        }
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun top(tag: String): Float = node(tag).fetchSemanticsNode().positionInRoot.y

    private fun lineIn(tag: String) = compose.onNode(
        hasText("That didn't go through.") and hasAnyAncestor(hasTestTag(tag)),
        useUnmergedTree = true,
    )

    // SettingsDeleting.md:17: the line last on the band, Retry in the place of Cancel.
    @Test
    fun `a_cancel_with_no_answer_stands_the_line_with_retry_in_cancels_place`() {
        var cancels = 0
        render(
            SettingsUiState(
                account = account(),
                actorKeyHere = true,
                now = NOW,
                deletion = DeletionStanding(
                    AccountDeletionPath.BY_LINK,
                    AccountDeletion(NOW.plusSeconds(6 * 86_400), includesContent = false),
                ),
                cancelDeletionFailed = true,
            ),
            SettingsActions(onCancelDeletion = { cancels++ }),
        )
        node("settings.deletionBand.cancel").assertDoesNotExist()
        lineIn("settings.deletionBand").assertExists()
        assertThat(top("settings.deletionBand.line")).isLessThan(top("settings.deletionBand_fault"))
        node("settings.deletionBand_fault_retry").assertTextEquals("Retry").performClick()
        assertThat(cancels).isEqualTo(1)
    }

    // Settings.md:113: the row's line and Retry in the place of its press.
    @Test
    fun `sign_out_everywhere_else_with_no_answer_stands_its_line_and_retry`() {
        var asks = 0
        render(
            SettingsUiState(account = account(), actorKeyHere = true, now = NOW, revokeOthersFailed = true),
            SettingsActions(onRevokeOthers = { asks++ }),
        )
        node("settings.sessions.elsewhere").performScrollTo().assertHasNoClickAction()
        lineIn("settings_elsewhere_failed").assertExists()
        node("settings_elsewhere_failed_retry").performScrollTo().assertTextEquals("Retry").performClick()
        assertThat(asks).isEqualTo(1)
    }
}
