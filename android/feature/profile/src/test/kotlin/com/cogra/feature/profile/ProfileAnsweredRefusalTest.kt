// The profile seals answered by a refusal of the whole change
// (ProfileEditSeal.md:59, AvatarSeal.md:49): `That didn't go through. Try
// again.` with Retry, whichever leg answered; the server's fault, which the
// network layer hands over as a failure, is one of those answers. A refusal
// that names a part of the change stays the bug notice (:63, AvatarSeal.md:53).

package com.cogra.feature.profile

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.signing.WriteResult
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileAnsweredRefusalTest : ProfileEditHarness() {

    private val fault = Outcome.Failed(ServerFaultException(listOf("boom")))
    private val wholeAct = listOf(
        ErrorCode.INTERNAL,
        ErrorCode.FORBIDDEN,
        ErrorCode.SIGNATURE_INVALID,
        ErrorCode.BAD_INPUT,
    ).map { listOf(UserError(it, "no")) }

    @Test
    fun aRefusalOfTheWholeChangeIsNotTheBug() {
        for (errors in wholeAct) {
            assertThat(refusalOf(errors)).isEqualTo(ProfileChangeOutcome.NotThrough)
            assertThat(outcomeOfUntaken(listOf(WriteResult.Refused("w0", errors))))
                .isEqualTo(ProfileChangeOutcome.NotThrough)
        }
        val named = listOf(UserError(ErrorCode.BAD_INPUT, "no", listOf("input", "bio")))
        assertThat(refusalOf(named)).isEqualTo(ProfileChangeOutcome.Bug)
        assertThat(outcomeOfUntaken(listOf(WriteResult.Refused("w0", named)))).isEqualTo(ProfileChangeOutcome.Bug)
    }

    // NetworkError.md:43: neither the bug notice nor `That didn't go through.`, whichever leg answered.
    @Test
    fun anUnverifiedMailIsItsOwnReading() {
        val errors = listOf(UserError(ErrorCode.EMAIL_NOT_VERIFIED, "no"))
        assertThat(refusalOf(errors)).isEqualTo(ProfileChangeOutcome.UnverifiedEmail)
        assertThat(outcomeOfUntaken(listOf(WriteResult.Refused("w0", errors))))
            .isEqualTo(ProfileChangeOutcome.UnverifiedEmail)
    }

    // NetworkError.md:43, at Save's preparation: the seal opens on the line, and its Retry signs.
    @Test
    fun aPrepareRefusedForAnUnverifiedMailOpensTheSealOnItsLine() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.EMAIL_NOT_VERIFIED, "no")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.UnverifiedEmail)

        profiles.prepareOutcome = null
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.saved).isTrue()
    }

    @Test
    fun aSigningLegAnsweredByAFaultIsNotAMissingAnswer() {
        val faulted = WriteResult.Failed("w0", ServerFaultException(listOf("boom")))
        assertThat(outcomeOfUntaken(listOf(faulted))).isEqualTo(ProfileChangeOutcome.NotThrough)
    }

    @Test
    fun aPrepareAnsweredByAFaultReadsAsNotThrough() = runTest(dispatcher) {
        profiles.prepareOutcome = fault
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.NotThrough)
        assertThat(vm.state.value.bio).isEqualTo("Hello")
    }

    @Test
    fun aSubmitAnsweredByAFaultReadsAsNotThrough() = runTest(dispatcher) {
        writes.submitOutcome = fault
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.NotThrough)
        assertThat(vm.state.value.saved).isFalse()
    }
}
