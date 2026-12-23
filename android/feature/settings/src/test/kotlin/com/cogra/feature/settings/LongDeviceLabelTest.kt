// A DEVICE'S LABEL IS ONE LINE, CUT WITH "…" (design/readme.md §13; jakob
// 2026-12-21, long-text audit, Q2 and Z1-1): a session's row in Settings and
// Report a problem's `Running on`. The node still speaks the whole label.
// Measured under NATIVE graphics, the only mode whose text metrics carry a
// width claim.

package com.cogra.feature.settings

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import com.cogra.domain.SessionInfo
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.flow.MutableSharedFlow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w360dp-h800dp")
class LongDeviceLabelTest {

    @get:Rule
    val compose = createComposeRule()

    private fun assertOneLineCut(node: SemanticsNodeInteraction) {
        val results = mutableListOf<TextLayoutResult>()
        node.fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action?.invoke(results)
        assertThat(results.single().lineCount).isEqualTo(1)
        assertThat(results.single().isLineEllipsized(0)).isTrue()
        node.assertTextEquals(DEVICE)
    }

    @Test
    fun aSessionsLongDeviceLabelIsOneLineCutAndSpokenWhole() {
        val session = SessionInfo("s1", DEVICE, NOW.minusSeconds(86_400), null, false)
        compose.setContent {
            SettingsScreen(
                state = SettingsUiState(account = account(sessions = listOf(session)), now = NOW),
                versionName = "0.1.0",
                actions = SettingsActions(),
                doors = SettingsDoors(),
                events = MutableSharedFlow(),
            )
        }
        val label = compose.onNode(
            hasText(DEVICE) and hasAnyAncestor(hasTestTag("settings.sessions")),
            useUnmergedTree = true,
        )
        assertOneLineCut(label)
    }

    @Test
    fun theReportsRunningOnIsOneLineCutBesideItsWholeLabel() {
        compose.setContent {
            ReportProblemScreen(
                state = ReportProblemUiState(words = "", version = "0.1.2", time = "01.10.2026, 14:32"),
                runningOn = DEVICE,
                onWords = {},
                onSend = {},
                onBack = {},
            )
        }
        val value = compose.onNodeWithTag("reportProblem.facts.runningOn.value", useUnmergedTree = true)
        assertOneLineCut(value)
        val label = compose.onNodeWithTag("reportProblem.facts.runningOn.label", useUnmergedTree = true)
        assertThat(value.getUnclippedBoundsInRoot().left).isAtLeast(label.getUnclippedBoundsInRoot().right)
        assertThat(value.getUnclippedBoundsInRoot().right).isAtMost(360.dp)
    }

    private companion object {
        val DEVICE = "Maximiliana's " + "pocket".repeat(12) + " phone with the cracked corner"
    }
}
