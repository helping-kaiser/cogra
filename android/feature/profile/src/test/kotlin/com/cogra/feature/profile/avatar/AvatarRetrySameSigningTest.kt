// The picture's seal pressed again after a fault: "WHEN press Retry -> the same
// signing is asked again" (SealSigning.md:31, NetworkError.md:47). A second
// prepare beside a first whose signing may be out would stage a second change,
// so the prepares are counted.

package com.cogra.feature.profile.avatar

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.testing.fakeUpload
import com.cogra.feature.profile.ProfileSealFault
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AvatarRetrySameSigningTest : AvatarFlowHarness() {

    private fun AvatarFlowViewModel.press() {
        seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
    }

    /** Pressed once, the server taking the signing's first leg while its answer is lost. */
    private fun unansweredOnce(): AvatarFlowViewModel {
        submitAnswersLost = 1
        return startedAtSeal().apply {
            press()
            assertThat(state.value.fault).isEqualTo(ProfileSealFault.Offline)
        }
    }

    // SealSigning.md:31.
    @Test
    fun retryAsksTheSameSigningAgainAndPreparesNothing() = runTest(dispatcher) {
        val vm = unansweredOnce()

        vm.press()

        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.avatar).isNotNull()
    }

    // AvatarSeal.md:95: a signing that ran out closes the seal, its card in the feed, never a new one signed.
    @Test
    fun aSigningThatRanOutClosesTheSealOnRetry() = runTest(dispatcher) {
        val vm = unansweredOnce()
        sealer.staged.keys.toList().forEach { id ->
            sealer.staged[id] = sealer.staged.getValue(id).copy(state = WriteState.EXPIRED)
        }

        vm.press()

        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(vm.state.value.expired).isTrue()
        assertThat(vm.state.value.saved).isFalse()
    }

    // SigningAfterClose.md:27: a fresh one only once nothing of the first can land.
    @Test
    fun aSigningTheServerNoLongerHoldsIsPreparedAnewOnRetry() = runTest(dispatcher) {
        submitOutcome = Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "no")))
        val vm = startedAtSeal().apply { press() }
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.NotThrough)
        submitOutcome = null
        sealer.staged.clear()

        vm.press()

        assertThat(profiles.prepareCalls).isEqualTo(2)
        assertThat(vm.state.value.saved).isTrue()
    }

    // Framed anew it is another picture, so another change: the first signing is not asked for it.
    @Test
    fun aNewFramingIsPreparedAsItsOwnChange() = runTest(dispatcher) {
        val vm = unansweredOnce()
        media.outcome = Outcome.Success(fakeUpload("m2"))
        vm.onBack()
        vm.onCropCommitted(CropSpec(targetRatio = 1f, window = CropWindow(0f, 0f, 0.5f, 0.5f)))
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()

        vm.press()

        assertThat(profiles.prepareCalls).isEqualTo(2)
        assertThat(vm.state.value.saved).isTrue()
    }
}
