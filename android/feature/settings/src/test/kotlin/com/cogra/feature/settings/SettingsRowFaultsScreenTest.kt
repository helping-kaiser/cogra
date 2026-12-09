// The row-level faults on the Settings page (Settings.md:57, :111, :113;
// `Settings.jsx` `session` and `unveil` `failed`): the line and its Retry
// last on the row, never the snackbar.

package com.cogra.feature.settings

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.flow.MutableSharedFlow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SettingsRowFaultsScreenTest {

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

    /** A part inside the keyed session row [key]. */
    private fun sessionPart(key: Int, part: String) = compose.onNode(
        hasTestTag("settings.sessions.session.$part") and
            hasAnyAncestor(hasTestTag("settings.sessions.session:$key")),
        useUnmergedTree = true,
    )

    private fun top(tag: String): Float = node(tag).fetchSemanticsNode().positionInRoot.y

    /** Settings.md:57 — the failed write: the switch back, the line and Retry on the row. */
    @Test
    fun `a_failed_unveil_reads_its_line_with_retry_and_the_row_stands_inert`() {
        var flips = 0
        var retries = 0
        render(
            state = SettingsUiState(account = account(), actorKeyHere = true, now = NOW, unveilFailed = true),
            actions = SettingsActions(onAlwaysUnveil = { flips++ }, onRetryUnveil = { retries++ }),
        )
        node("settings.sensitive.unveil").performScrollTo()
        compose.onNode(
            hasText("That didn't go through.") and hasAnyAncestor(hasTestTag("settings_unveil_failed")),
            useUnmergedTree = true,
        ).assertExists()
        // The row is no switch while the line stands: its one act is Retry.
        node("settings.sensitive.unveil").assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.ToggleableState))
        node("settings.sensitive.unveil.switch").assertExists()
        node("settings_unveil_failed_retry").assertTextEquals("Retry").performClick()
        assertThat(retries).isEqualTo(1)
        assertThat(flips).isEqualTo(0)
    }

    /** Settings.md:111, :113 — the failed revoke: the row stays, its line and Retry under the age. */
    @Test
    fun `a_failed_revoke_keeps_the_row_with_its_line_and_retry`() {
        var revoked: String? = null
        render(
            state = SettingsUiState(account = account(), actorKeyHere = true, now = NOW, revokeFailed = setOf("s2")),
            actions = SettingsActions(onRevokeSession = { revoked = it }),
        )
        sessionPart(2, "status").assertTextEquals("Last used 2d")
        compose.onNode(
            hasText("That didn't go through.") and hasAnyAncestor(hasTestTag("settings.sessions.session:2")),
            useUnmergedTree = true,
        ).assertExists()
        // Revoke gives way to the line's Retry; the other rows keep theirs.
        sessionPart(2, "revoke").assertDoesNotExist()
        sessionPart(3, "revoke").assertTextEquals("Revoke")
        // Under the age, last on the row.
        assertThat(top("settings_session_s2_failed"))
            .isGreaterThan(sessionPart(2, "status").fetchSemanticsNode().positionInRoot.y)
        node("settings_session_s2_failed_retry").performScrollTo().assertTextEquals("Retry").performClick()
        assertThat(revoked).isEqualTo("s2")
    }
}
