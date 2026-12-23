// What stands under the Settings page's Theme and People cards, as the board
// draws them (`Settings.jsx`; copy-voice, *Theme* and *The settings group is
// `People`*).

package com.cogra.feature.settings

import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performScrollTo
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SettingsFootnotesTest {

    @get:Rule
    val compose = createComposeRule()

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    @Before
    fun open() = compose.setContent {
        SettingsScreen(
            state = SettingsUiState(account = account(), actorKeyHere = true, now = NOW),
            versionName = "0.1.0",
            actions = SettingsActions(),
            doors = SettingsDoors(),
        )
    }

    /** Auto following the system is a platform convention, so nothing explains it. */
    @Test
    fun theThemeGroupCarriesNoFootnote() {
        node("settings.theme.label").assertTextEquals("Theme")
        node("settings.theme.footnote").assertDoesNotExist()
    }

    /** The second sentence is the hint feed-ranking.md §8.2 asks of hiding. */
    @Test
    fun thePeopleFootnoteSaysOpinionsStillCount() {
        node("settings.people.footnote").performScrollTo().assertTextEquals(
            "Nothing changes for them. Your opinions on them still count in your friends' feeds until you " +
                "walk them back.",
        )
    }
}
