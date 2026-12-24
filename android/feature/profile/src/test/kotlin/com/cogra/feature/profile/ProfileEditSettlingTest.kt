package com.cogra.feature.profile

import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.feature.profile.avatar.SETTLING_POLL_MS
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException

/**
 * ONE CHANGE IN FLIGHT (ProfileEdit.md:101-107, ProfileEditSeal.md:91,
 * Profile.md:133): the edit opening over an unlanded change holds Save under
 * `Your last change is still settling.`, which goes once the change lands; a
 * refusal at `input` read against an unlanded profile holds the edit the same
 * way — at Save, at a plain commit and at a gated press — never the bug notice;
 * on a LANDED profile it reads as today, the bug notice.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class ProfileEditSettlingTest : ProfileEditHarness() {

    @get:Rule
    val compose = createComposeRule()

    private val atInput = listOf(UserError(ErrorCode.BAD_INPUT, "one update in flight", listOf("input")))

    // -- refusalOf (granted: one branch, the field exactly `input`) --

    @Test
    fun refusalOfReadsBadInputAtInputAsRefusedAtInputAndNothingElse() {
        assertThat(refusalOf(atInput)).isEqualTo(ProfileChangeOutcome.RefusedAtInput)
        assertThat(refusalOf(listOf(UserError(ErrorCode.BAD_INPUT, "x", listOf("input", "bio")))))
            .isEqualTo(ProfileChangeOutcome.Bug)
        // Naming no field, it refuses the whole act (ProfileEditSeal.md:59).
        assertThat(refusalOf(listOf(UserError(ErrorCode.BAD_INPUT, "x"))))
            .isEqualTo(ProfileChangeOutcome.NotThrough)
        assertThat(refusalOf(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "x", listOf("input")))))
            .isEqualTo(ProfileChangeOutcome.WriteRule)
    }

    // -- The edit opening over an unlanded change (:101, :105) --

    @Test
    fun theEditOpeningOverAnUnlandedChangeHoldsSaveUntilItLands() = runTest(dispatcher) {
        profiles.standings += Outcome.Success(false)
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()
        vm.onBioChange("Hello")
        assertThat(vm.state.value.settling).isTrue()
        assertThat(vm.state.value.canSubmit).isFalse()
        vm.onSubmit()
        dispatcher.scheduler.runCurrent()
        assertThat(profiles.prepareCalls).isEqualTo(0)

        dispatcher.scheduler.advanceTimeBy(SETTLING_POLL_MS + 1)

        assertThat(vm.state.value.settling).isFalse()
        assertThat(vm.state.value.canSubmit).isTrue()
    }

    // -- A refusal at `input` --

    @Test
    fun anInFlightRefusalAtSaveHoldsTheEditNeverTheBugNotice() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(atInput)
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()
        vm.onBioChange("Hello")
        profiles.standings += Outcome.Success(false)
        profiles.standings += Outcome.Success(false)

        vm.onSubmit()
        dispatcher.scheduler.runCurrent()

        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.settling).isTrue()
        assertThat(vm.state.value.fault).isNull()
    }

    @Test
    fun aRefusalAtInputOnALandedProfileStillReadsAsTodayTheBugNotice() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(atInput)
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")

        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Bug)
        assertThat(vm.state.value.settling).isFalse()
    }

    @Test
    fun aRefusalAtInputWhoseReadGetsNoAnswerIsTheNoAnswerReading() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(atInput)
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        profiles.standings += Outcome.Failed(IOException("offline"))

        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)
    }

    @Test
    fun anInFlightRefusalAtAPlainCommitGoesBackToTheEditSettling() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        writes.submitOutcome = Outcome.Refused(atInput)
        profiles.standings += Outcome.Success(false)
        profiles.standings += Outcome.Success(false)

        vm.seal.onSign()
        dispatcher.scheduler.runCurrent()

        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.settling).isTrue()
        assertThat(vm.state.value.fault).isNull()
    }

    /** The press's refusal at `input` is read too: on a LANDED profile it is the bug notice on the seal, as today. */
    @Test
    fun aRefusalAtInputAtACommitOnALandedProfileIsTheBugNoticeAsToday() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        writes.submitOutcome = Outcome.Refused(atInput)

        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Bug)
        assertThat(vm.state.value.settling).isFalse()
    }

    @Test
    fun anInFlightRefusalAtAGatedPressGoesBackToTheEditSettling() = runTest(dispatcher) {
        val upload = CompletableDeferred<Unit>()
        media.gate = upload
        profiles.prepareOutcome = Outcome.Refused(atInput)
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.runCurrent()
        vm.onSubmit()
        dispatcher.scheduler.runCurrent()
        vm.seal.onSign()
        profiles.standings += Outcome.Success(false)
        profiles.standings += Outcome.Success(false)
        upload.complete(Unit)
        dispatcher.scheduler.runCurrent()

        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.settling).isTrue()
        assertThat(vm.state.value.fault).isNull()
    }

    // -- The line as drawn (`profileEdit.settling`) --

    @Test
    fun profileEditMd101TheSettlingLineStandsOnAnInertSave() {
        compose.setContent {
            ProfileEditScreen(
                state = ProfileEditUiState(
                    loading = false,
                    displayName = "Sol",
                    staged = setOf(ProfileField.Bio),
                    settling = true,
                ),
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
        compose.onNodeWithTag("profileEdit.settling.line").performScrollTo()
            .assertTextEquals("Your last change is still settling.")
        compose.onNodeWithTag("profileEdit.acts.line").assertDoesNotExist()
        compose.onNodeWithTag("profileEdit.save").performScrollTo().assertIsNotEnabled()
    }
}
