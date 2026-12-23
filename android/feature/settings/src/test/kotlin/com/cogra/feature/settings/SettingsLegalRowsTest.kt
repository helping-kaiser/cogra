package com.cogra.feature.settings

import androidx.compose.ui.test.assertTextEquals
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

/** Settings.md:145,147,239: the About group's three legal rows, each a door to its own page. */
@RunWith(RobolectricTestRunner::class)
class SettingsLegalRowsTest {

    @get:Rule
    val compose = createComposeRule()

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    @Test
    fun theLegalRowsOpenTheirPages() {
        val opened = mutableListOf<String>()
        compose.setContent {
            SettingsScreen(
                state = SettingsUiState(account = account(), now = NOW),
                versionName = "0.1.0",
                actions = SettingsActions(),
                doors = SettingsDoors(
                    onOpenPrivacy = { opened += "privacy" },
                    onOpenTerms = { opened += "terms" },
                    onOpenImprint = { opened += "imprint" },
                ),
                events = MutableSharedFlow(),
            )
        }
        node("settings.about.privacy.label").assertTextEquals("Privacy Policy")
        node("settings.about.terms.label").assertTextEquals("Terms")
        node("settings.about.imprint.label").assertTextEquals("Imprint")
        node("settings.about.imprint.chevron").assertExists()
        node("settings.about.privacy").performScrollTo().performClick()
        node("settings.about.terms").performScrollTo().performClick()
        node("settings.about.imprint").performScrollTo().performClick()
        assertThat(opened).containsExactly("privacy", "terms", "imprint").inOrder()
    }
}
