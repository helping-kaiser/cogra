// The picture's seal answered by a refusal of the whole change, or by a server
// fault, which is an answer too (AvatarSeal.md:49, NetworkError.md:5): `That
// didn't go through. Try again.`, whichever read or prepare was answered.

package com.cogra.feature.profile.avatar

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.feature.profile.ProfileSealFault
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AvatarAnsweredRefusalTest : AvatarFlowHarness() {

    private val fault = Outcome.Failed(ServerFaultException(listOf("boom")))

    private fun signedFault(): ProfileSealFault? {
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.saved).isFalse()
        return vm.state.value.fault
    }

    @Test
    fun aPrepareAnsweredByAFaultReadsAsNotThrough() = runTest(dispatcher) {
        profiles.prepareOutcome = fault
        assertThat(signedFault()).isEqualTo(ProfileSealFault.NotThrough)
    }

    @Test
    fun aPrepareRefusedAsAWholeReadsAsNotThrough() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "no")))
        assertThat(signedFault()).isEqualTo(ProfileSealFault.NotThrough)
    }

    // NetworkError.md:43.
    @Test
    fun aPrepareRefusedForAnUnverifiedMailReadsAsItsOwnLine() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.EMAIL_NOT_VERIFIED, "no")))
        assertThat(signedFault()).isEqualTo(ProfileSealFault.UnverifiedEmail)
    }

    // The seal reads the profile afresh before it prepares: that read's answer counts alike.
    @Test
    fun theProfilesReadAnsweredByAFaultReadsAsNotThrough() = runTest(dispatcher) {
        profiles.mine = fault
        assertThat(signedFault()).isEqualTo(ProfileSealFault.NotThrough)
    }
}
