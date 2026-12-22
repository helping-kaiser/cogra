package com.cogra.feature.profile

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * AN EMPTIED DISPLAY NAME (ProfileEdit.md; jakob 2026-12-22): Save answers it with
 * the field's own sentence, spaces alone counting as empty, and signs nothing; the
 * next edit of the field takes the sentence away. The field carries no corner, a
 * display name being required, while Bio and Website each read Optional.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class ProfileEditEmptyNameTest : ProfileEditHarness() {

    @get:Rule
    val compose = createComposeRule()

    private fun emptied(name: String): ProfileEditViewModel {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onDisplayNameChange(name)
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        return vm
    }

    @Test
    fun saveOverAnEmptyNameOrSpacesAloneSignsNothingAndNeverDims() = runTest(dispatcher) {
        listOf("", "   ").forEach { name ->
            val s = emptied(name).state.value
            assertThat(s.emptyName).isTrue()
            assertThat(s.stage).isEqualTo(ProfileEditStage.Form)
            assertThat(s.canSubmit).isTrue()
        }
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(writes.submits).isEmpty()
    }

    @Test
    fun theNextEditOfTheFieldTakesTheSentenceAwayAndNoOtherFieldDoes() = runTest(dispatcher) {
        val vm = emptied("")
        vm.onBioChange("Hello")
        assertThat(vm.state.value.emptyName).isTrue()
        vm.onDisplayNameChange("J")
        assertThat(vm.state.value.emptyName).isFalse()
    }

    private fun render(state: ProfileEditUiState) = compose.setContent {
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

    @Test
    fun theSentenceStandsUnderTheFieldInItsErrorStateAndSaveAnswers() {
        render(emptied("").state.value)
        compose.onNodeWithText(SENTENCE).assertExists()
        compose.onNodeWithTag("profileEdit.name.input")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Error, SENTENCE))
        compose.onNodeWithTag("profileEdit.save").performScrollTo().assertIsEnabled()
    }

    @Test
    fun theDisplayNameCarriesNoCornerWhileBioAndWebsiteReadOptional() {
        render(ProfileEditUiState(loading = false, displayName = "Sol"))
        compose.onNodeWithTag("profileEdit.name.corner").assertDoesNotExist()
        compose.onNodeWithTag("profileEdit.name.input").assertContentDescriptionEquals("Display name")
        compose.onNodeWithTag("profileEdit.bio.corner").assertTextEquals("Optional")
        compose.onNodeWithTag("profileEdit.website.corner").assertTextEquals("Optional")
    }

    private companion object {
        const val SENTENCE = "A display name can't be empty."
    }
}
