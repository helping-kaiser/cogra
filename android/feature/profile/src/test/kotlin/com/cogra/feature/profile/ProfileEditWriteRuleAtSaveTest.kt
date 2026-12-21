package com.cogra.feature.profile

import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.core.designsystem.v2.compose.HelpTopic
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The write rule's refusal at Save's preparation, as the board's `refused`
 * draws it (ProfileEdit.md:55-61; `ProfileEdit.jsx`): `You can't sign right
 * now.` on Save in the quiet voice, announced politely as a status, its "?"
 * opening `Why signing waits`, and Save dimmed; never Retry.
 */
@RunWith(RobolectricTestRunner::class)
class ProfileEditWriteRuleAtSaveTest {

    @get:Rule
    val compose = createComposeRule()

    private fun render(state: ProfileEditUiState) {
        compose.setContent {
            ProfileEditScreen(
                state = state,
                actions = ProfileEditFormActions(
                    onDisplayNameChange = {},
                    onBioChange = {},
                    onWebsiteChange = {},
                    onPickAvatar = {},
                    onClearAvatar = {},
                    onSubmit = {},
                    onRetry = {},
                    onBack = {},
                ),
            )
        }
    }

    private val refused = ProfileEditUiState(
        loading = false,
        displayName = "Sol",
        staged = setOf(ProfileField.Bio),
        writeRuleRefused = true,
    )

    @Test
    fun theLineStandsOnADimmedSaveAsAPoliteStatus() {
        render(refused)
        compose.onNodeWithTag("profileEdit.refused.line").performScrollTo()
            .assertTextEquals("Signing limit reached for now.")
        compose.onNodeWithTag("profileEdit.refused")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.LiveRegion, LiveRegionMode.Polite))
        compose.onNodeWithTag("profile_edit_save").performScrollTo().assertIsNotEnabled()
        compose.onNodeWithText("Retry").assertDoesNotExist()
        // The staged change's line is not `Nothing to sign yet`.
        compose.onNodeWithTag("profileEdit.acts.line").assertDoesNotExist()
    }

    @Test
    fun itsQuestionMarkOpensWhySigningWaitsWithTheNoDraftReading() {
        render(refused)
        compose.onNodeWithTag("profileEdit.refused.help").performScrollTo()
            .assertContentDescriptionEquals(HelpTopic.WhySigningWaits.title)
            .performClick()
        compose.onNodeWithTag("profile_edit_write_rule_dialog").assertExists()
        compose.onNodeWithText("Nothing was signed or spent. Try again in a little while.").assertExists()
    }

    @Test
    fun withoutTheRefusalNoLineStands() {
        render(refused.copy(writeRuleRefused = false))
        compose.onNodeWithTag("profileEdit.refused").assertDoesNotExist()
    }
}
