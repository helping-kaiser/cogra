// A press of the profile edit's seal whose approval never left this device
// (NetworkError.md:11, :27, :93-:97): it did not work, so its line says so, the edit
// is free to change and Close keeps nothing. Where the approval may have left, the
// may-or-may-not line and its lock stand as they did.

package com.cogra.feature.profile

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.profile.Setting
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileEditOfflinePressTest : ProfileEditHarness() {

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private val ProfileEditViewModel.faultName get() = state.value.fault?.name

    /** Nothing this device asks is answered: the first step of the signing fails, and so does every read. */
    private fun unreachable(cause: Exception = IOException("no answer")) {
        writes.submitOutcome = Outcome.Failed(cause)
        writes.readsUnanswered = true
    }

    private fun reachableAgain() {
        writes.submitOutcome = null
        writes.readsUnanswered = false
        noNetwork = false
    }

    /** Save's preparation passed; the commit is pressed once nothing is answered any more. */
    private fun pressedUnreachable(vm: ProfileEditViewModel = viewModel()): ProfileEditViewModel {
        settle()
        vm.onBioChange("Hello")
        unreachable()
        vm.save()
        settle()
        return vm
    }

    private fun ProfileEditViewModel.retry() {
        seal.onSign()
        settle()
    }

    @Test
    fun aPressThatNeverLeftReadsDidntSendAndLocksNothing() = runTest(dispatcher) {
        val vm = pressedUnreachable()
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
        assertThat(writes.approves).isEmpty()
        // Back steps to the edit, whose fields stand as typed and take a change.
        assertThat(vm.seal.onBack()).isTrue()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.bio).isEqualTo("Hello")
    }

    @Test
    fun retryAfterItSignsOnceAndPreparesNothing() = runTest(dispatcher) {
        val vm = pressedUnreachable()
        assertThat(vm.state.value.locked).isFalse()
        reachableAgain()
        vm.retry()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(writes.approves).containsExactly("w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun aRetryThatNeverLeavesEitherKeepsTheLineAndTheFreedom() = runTest(dispatcher) {
        val vm = pressedUnreachable()
        vm.retry()
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
        assertThat(writes.approves).isEmpty()
    }

    @Test
    fun theEditChangedAfterItIsPreparedAndSignedAsItReadsNow() = runTest(dispatcher) {
        val vm = pressedUnreachable()
        vm.seal.onBack()
        vm.onBioChange("Hello again")
        reachableAgain()
        vm.save()
        settle()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.bio).isEqualTo(Setting("Hello again"))
        assertThat(profiles.prepareCalls).isEqualTo(2)
        // Only the change as it reads now was ever approved.
        assertThat(writes.approves).containsExactly("w2")
    }

    @Test
    fun closeAfterItLeavesNoRow() = runTest(dispatcher) {
        val store = ViewModelStore()
        val vm = pressedUnreachable(storedViewModel(store))
        vm.seal.onLeave()
        store.clear()
        settle()
        assertThat(entriesOf()).isEmpty()
        assertThat(profileChangeCard()).isNull()
    }

    /** A server's fault on the first step is an answer: its own words, and nothing locked either. */
    @Test
    fun aFaultBeforeTheApprovalLeftReadsDidntGoThroughAndLocksNothing() = runTest(dispatcher) {
        val vm = viewModel()
        settle()
        vm.onBioChange("Hello")
        unreachable(ServerFaultException(listOf("boom")))
        vm.save()
        settle()
        assertThat(vm.faultName).isEqualTo("NotThrough")
        assertThat(vm.state.value.locked).isFalse()
    }

    /** Pressed, its first step still out; [meanwhile] happens before that step fails. */
    private fun failedAfter(meanwhile: (ProfileEditViewModel) -> Unit): ProfileEditViewModel {
        val gate = CompletableDeferred<Unit>().also { writes.submitGate = it }
        val vm = pressedUnreachable()
        meanwhile(vm)
        settle()
        gate.complete(Unit)
        settle()
        return vm
    }

    private suspend fun theRowReadsDidntSign() {
        val row = rowsOf().single()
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
        val vm = failedAfter { switchTo(null) }
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
    }

    @Test
    fun closedAndSignedOutMeanwhileItsRowReadsThatItDidntSign() = runTest(dispatcher) {
        failedAfter {
            it.seal.onLeave()
            settle()
            switchTo(null)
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
        vm.retry()
        assertThat(vm.faultName).isEqualTo("NoNetwork")
        reachableAgain()
        vm.retry()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(writes.approves).containsExactly("w1")
        assertThat(entriesOf()).isEmpty()
    }

    /** Offline at Save already: the seal opens over the same line, nothing staged. */
    @Test
    fun aSaveWithNoNetworkOpensTheSealOnTheOfflineLine() = runTest(dispatcher) {
        noNetwork = true
        profiles.prepareOutcome = Outcome.Failed(IOException("no answer"))
        val vm = viewModel()
        settle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        settle()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.faultName).isEqualTo("NoNetwork")
        assertThat(vm.state.value.locked).isFalse()
    }

    // -- Where the approval may have left, nothing changes (NetworkError.md:97) --

    @Test
    fun anApprovalThatMayHaveLeftStaysLockedUnderItsOwnLine() = runTest(dispatcher) {
        noNetwork = true
        writes.readsUnanswered = true
        writes.approval = ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED)
        val vm = viewModel()
        settle()
        vm.onBioChange("Hello")
        vm.save()
        settle()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.locked).isTrue()
        // A Retry that itself never leaves knows nothing new of the first approval.
        vm.retry()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        vm.seal.onLeave()
        settle()
        assertThat(rowsOf().map { it.state }).containsExactly(DidntSignState.NO_WORD_BACK)
    }

    @Test
    fun theOfflineLineNeverStandsOverAnApprovalThatLeft() = runTest(dispatcher) {
        noNetwork = true
        writes.approval = ScriptedApproval.lost(WriteState.AWAITING_APPROVAL)
        val vm = viewModel()
        settle()
        vm.onBioChange("Hello")
        vm.save()
        settle()
        assertThat(vm.faultName).isEqualTo("Offline")
    }

    /** Another pass of this app may have approved the write meanwhile: what the server says is believed. */
    @Test
    fun aReadThatAnswersOtherwiseIsBelieved() = runTest(dispatcher) {
        val readings = mapOf(WriteState.APPROVAL_UNCONFIRMED to "NoWordBack", WriteState.RELAYING to null)
        for ((state, line) in readings) {
            val vm = viewModel()
            settle()
            vm.onBioChange("Hello $state")
            vm.onSubmit()
            settle()
            writes.submitOutcome = Outcome.Failed(IOException("no answer"))
            writes.readAnswers += Outcome.Success(stagedAs(state, "w${profiles.prepareCalls}"))
            vm.retry()
            assertWithMessage("read as $state").that(vm.faultName).isEqualTo(line)
            assertWithMessage("read as $state").that(vm.state.value.saved).isEqualTo(line == null)
        }
    }

    private suspend fun stagedAs(state: WriteState, id: String): StagedWriteView =
        checkNotNull((writes.stagedWrite(id) as Outcome.Success).value).copy(state = state)
}
