// The Sessions group on Settings.

package com.cogra.feature.settings

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performScrollTo
import kotlinx.coroutines.flow.MutableSharedFlow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SettingsSessionsGroupTest {

    @get:Rule
    val compose = createComposeRule()

    @Test
    fun `the_sessions_group_carries_no_footnote`() {
        compose.setContent {
            SettingsScreen(
                state = SettingsUiState(account = account(), now = NOW),
                versionName = "0.1.0",
                actions = SettingsActions(),
                doors = SettingsDoors(),
                events = MutableSharedFlow(),
            )
        }
        compose.onNodeWithTag("settings.sessions", useUnmergedTree = true).performScrollTo()
        compose.onAllNodesWithTag("settings.sessions.footnote", useUnmergedTree = true).assertCountEquals(0)
    }
}
