// A press of the picture's seal whose approval never left this device
// (NetworkError.md:11, :27, :93-:97): it did not work, so its line says so, the
// framing is free and Close keeps nothing. Where the approval may have left, the
// may-or-may-not line and its lock stand as they did.

package com.cogra.feature.profile.avatar

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.fakeUpload
import com.cogra.feature.profile.ScriptedApproval
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class AvatarOfflinePressTest : AvatarFlowHarness() {

    @Before
    fun theServerHoldsWhatItPrepared() {
        servesUnsubmitted = true
    }

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private val AvatarFlowViewModel.faultName get() = state.value.fault?.name

    /** Nothing this device asks is answered: the first step of the signing fails, and so does every read. */
    private fun unreachable(cause: Exception = IOException("no answer")) {
        submitOutcome = Outcome.Failed(cause)
        readsUnanswered = true
    }

    private fun reachableAgain() {
        submitOutcome = null
        readsUnanswered = false
        noNetwork = false
    }

    private fun AvatarFlowViewModel.press() {
        seal.onSign()
        settle()
    }

    /** The picture up and its change prepared; the connection goes before the first step of its signing. */
    private fun pressedUnreachable(vm: AvatarFlowViewModel = viewModel()): AvatarFlowViewModel {
        unreachable()
        return startedAtSeal(vm = vm).apply { press() }
    }

    private suspend fun entries() = didntSignStore.entries(TEST_PROFILE_ID)

    @Test
    fun aPressThatNeverLeftReadsDidntSendAndLocksNothing() = runTest(dispatcher) {
        val vm = pressedUnreachable()
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
        assertThat(approves).isEmpty()
        assertThat(vm.onBack()).isTrue()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Crop)
    }

    @Test
    fun retryAfterItSignsOnceAndPreparesNothing() = runTest(dispatcher) {
        val vm = pressedUnreachable()
        assertThat(vm.state.value.locked).isFalse()
        reachableAgain()
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.avatar).isNotNull()
        assertThat(approves).containsExactly("w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun aRetryThatNeverLeavesEitherKeepsTheLineAndTheFreedom() = runTest(dispatcher) {
        val vm = pressedUnreachable()
        vm.press()
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
        assertThat(approves).isEmpty()
    }

    @Test
    fun aNewFramingAfterItIsPreparedAndSignedAsItsOwnChange() = runTest(dispatcher) {
        val vm = pressedUnreachable()
        reachableAgain()
        media.outcome = Outcome.Success(fakeUpload("m2"))
        vm.onBack()
        vm.onCropCommitted(CropSpec(targetRatio = 1f, window = CropWindow(0f, 0f, 0.5f, 0.5f)))
        vm.onNext()
        settle()
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(profiles.prepareCalls).isEqualTo(2)
        // Only the picture as it is framed now was ever approved.
        assertThat(approves).containsExactly("w2")
    }

    @Test
    fun closeAfterItLeavesNoRow() = runTest(dispatcher) {
        val store = ViewModelStore()
        val vm = pressedUnreachable(stored(store))
        vm.seal.onLeave()
        store.clear()
        settle()
        assertThat(entries()).isEmpty()
        assertThat(didntSignStore.cardsOf(TEST_PROFILE_ID)).isEmpty()
    }

    /** A server's fault on the first step is an answer: its own words, and nothing locked either. */
    @Test
    fun aFaultBeforeTheApprovalLeftReadsDidntGoThroughAndLocksNothing() = runTest(dispatcher) {
        unreachable(ServerFaultException(listOf("boom")))
        val vm = startedAtSeal().apply { press() }
        assertThat(vm.faultName).isEqualTo("NotThrough")
        assertThat(vm.state.value.locked).isFalse()
    }

    /** Pressed, its first step still out; [meanwhile] happens before that step fails. */
    private fun failedAfter(meanwhile: (AvatarFlowViewModel) -> Unit): AvatarFlowViewModel {
        val gate = CompletableDeferred<Unit>().also { writesGate = it }
        val vm = pressedUnreachable()
        meanwhile(vm)
        settle()
        gate.complete(Unit)
        settle()
        return vm
    }

    private suspend fun theRowReadsDidntSign() {
        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.state).isEqualTo(DidntSignState.FAILED)
        assertThat((row.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
    }

    @Test
    fun closedWhileItSignedItsRowReadsThatItDidntSign() = runTest(dispatcher) {
        failedAfter { it.seal.onLeave() }
        theRowReadsDidntSign()
    }

    /** What this device knows of its own approval does not hang on whose answers it may believe. */
    @Test
    fun aSignOutMeanwhileMakesItNoLessKnown() = runTest(dispatcher) {
        val vm = failedAfter { session.tokens.value = null }
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
    }

    @Test
    fun closedAndSignedOutMeanwhileItsRowReadsThatItDidntSign() = runTest(dispatcher) {
        failedAfter {
            it.seal.onLeave()
            settle()
            session.tokens.value = null
        }
        theRowReadsDidntSign()
    }

    // -- The device knows it has no network (NetworkError.md:93) --

    @Test
    fun aDeviceWithNoNetworkSaysItIsOfflineAndLocksNothing() = runTest(dispatcher) {
        noNetwork = true
        val vm = pressedUnreachable()
        assertThat(vm.faultName).isEqualTo("NoNetwork")
        assertThat(vm.state.value.locked).isFalse()
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoNetwork")
        reachableAgain()
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(approves).containsExactly("w1")
        assertThat(entries()).isEmpty()
    }

    /** Offline before the press: its first read of the profile fails, so nothing is even prepared. */
    @Test
    fun aPressWithNoNetworkBeforeAnythingIsPreparedSaysSoToo() = runTest(dispatcher) {
        val vm = startedAtSeal()
        noNetwork = true
        profiles.mine = Outcome.Failed(IOException("no answer"))
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoNetwork")
        assertThat(vm.state.value.locked).isFalse()
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /** The Retry's own first read fails over a signing that never left: still the offline line. */
    @Test
    fun aRetryStoppedAtTheProfilesReadStillSaysOffline() = runTest(dispatcher) {
        noNetwork = true
        val vm = pressedUnreachable()
        profiles.mine = Outcome.Failed(IOException("no answer"))
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoNetwork")
    }

    // -- Where the approval may have left, nothing changes (NetworkError.md:97) --

    @Test
    fun anApprovalThatMayHaveLeftStaysLockedUnderItsOwnLine() = runTest(dispatcher) {
        noNetwork = true
        readsUnanswered = true
        approval = ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED)
        val vm = startedAtSeal().apply { press() }
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.locked).isTrue()
        // A Retry that itself never leaves knows nothing new of the first approval.
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        vm.seal.onLeave()
        settle()
        assertThat(rows.rows(TEST_PROFILE_ID).map { it.state }).containsExactly(DidntSignState.NO_WORD_BACK)
    }

    /** The first approval left and was read as not taken; a Retry that stops early may not say nothing left. */
    @Test
    fun theOfflineLineNeverStandsOverAnApprovalThatLeft() = runTest(dispatcher) {
        noNetwork = true
        approval = ScriptedApproval.lost(WriteState.AWAITING_APPROVAL)
        val vm = startedAtSeal().apply { press() }
        assertThat(vm.faultName).isEqualTo("Offline")
        profiles.mine = Outcome.Failed(IOException("no answer"))
        vm.press()
        assertThat(vm.faultName).isEqualTo("Offline")
    }
}
