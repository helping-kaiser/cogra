// A free seal of the profile edit that is left lets go of what it staged
// (NetworkError.md:87): nothing on the device can sign it any more without a new
// press. A seal that signs, or whose approval may be out, keeps everything for its row.

package com.cogra.feature.profile

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.profile.Setting
import com.cogra.domain.signing.WriteSigner
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileEditLetGoTest : ProfileEditHarness() {

    private val store = ViewModelStore()

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private val ProfileEditViewModel.faultName get() = state.value.fault?.name

    private fun reachableAgain() {
        writes.submitOutcome = null
        writes.readsUnanswered = false
        writes.approval = null
        profiles.prepareOutcome = null
    }

    private fun pressed(): ProfileEditViewModel = storedViewModel(store).apply {
        settle()
        onBioChange("Hello")
        save()
        settle()
    }

    /** Pressed with no answer to be had, before any approval: the seal is free, its material on the device. */
    private fun freed(): ProfileEditViewModel {
        writes.submitOutcome = Outcome.Failed(IOException("no answer"))
        writes.readsUnanswered = true
        return pressed().also {
            assertThat(it.state.value.locked).isFalse()
            assertThat(identity.handshakes).containsKey("w1")
            // The server answers again as the seal is left: it still awaits the pre-signature.
            writes.readsUnanswered = false
        }
    }

    /** What Home's Resume and the approve pad's Retry run: every signing the device still holds. */
    private suspend fun nothingIsLeftToResume() {
        settle()
        assertThat(identity.handshakes).isEmpty()
        val before = writes.approves.toList()
        reachableAgain()
        WriteSigner(writes, identity).resume()
        settle()
        assertThat(writes.approves).isEqualTo(before)
        assertThat(entriesOf()).isEmpty()
    }

    @Test
    fun backLetsGoOfWhatTheSealStaged() = runTest(dispatcher) {
        val vm = freed()
        assertThat(vm.seal.onBack()).isTrue()
        nothingIsLeftToResume()
        // The draft stays, and a new Save prepares and signs it.
        assertThat(vm.state.value.bio).isEqualTo("Hello")
        vm.save()
        settle()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
        assertThat(writes.approves).containsExactly("w2")
    }

    @Test
    fun theXLetsGoOfWhatTheSealStaged() = runTest(dispatcher) {
        freed().seal.onLeave()
        nothingIsLeftToResume()
    }

    @Test
    fun aSealClearedAwayLetsGoOfWhatItStaged() = runTest(dispatcher) {
        freed()
        store.clear()
        nothingIsLeftToResume()
    }

    @Test
    fun theBugNoticesNotNowLetsGoOfWhatTheSealStaged() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Refused(listOf(UserError(ErrorCode.UNKNOWN, "no")))
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("Bug")
        assertThat(identity.handshakes).containsKey("w1")
        vm.seal.onNotNow()
        nothingIsLeftToResume()
    }

    /** Read as not taken, the seal is free; but its approval left once and may still arrive, so it is kept. */
    @Test
    fun aChangeReadAsNotTakenIsKept() = runTest(dispatcher) {
        writes.approval = ScriptedApproval.lost(WriteState.AWAITING_APPROVAL)
        val vm = pressed()
        assertThat(vm.state.value.locked).isFalse()
        assertThat(identity.handshakes).containsKey("w1")
        vm.seal.onLeave()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
    }

    // -- What is never let go --

    @Test
    fun aSealWithNoWordBackKeepsItsMaterialOnEveryWayOut() = runTest(dispatcher) {
        writes.approval = ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED)
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.seal.onBack()).isFalse()
        settle()
        vm.seal.onLeave()
        settle()
        store.clear()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
        assertThat(rowsOf().map { it.state }).containsExactly(DidntSignState.NO_WORD_BACK)
    }

    /** Closed while it signs, it fails before the edit is cleared: the row's Retry still needs the material. */
    @Test
    fun aSigningClosedOnKeepsItsMaterialForItsRow() = runTest(dispatcher) {
        val gate = CompletableDeferred<Unit>().also { writes.submitGate = it }
        writes.submitOutcome = Outcome.Failed(IOException("no answer"))
        val vm = pressed()
        vm.seal.onLeave()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
        gate.complete(Unit)
        settle()
        store.clear()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
        assertThat((rowsOf().single().retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
    }

    /** The material is the account's that staged it: under another one nothing is touched. */
    @Test
    fun underAnotherAccountNothingIsLetGo() = runTest(dispatcher) {
        val vm = freed()
        switchTo("account-b")
        vm.seal.onLeave()
        store.clear()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
    }

    // -- The offline line, once an approval may have left (NetworkError.md:97) --

    private fun savedAgainOfflineAfterAnApproval(change: (ProfileEditViewModel) -> Unit): ProfileEditViewModel {
        writes.approval = ScriptedApproval.lost(WriteState.AWAITING_APPROVAL)
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("Offline")
        vm.seal.onBack()
        change(vm)
        noNetwork = true
        return vm
    }

    @Test
    fun aSecondSaveOfflineNeverSaysNothingLeft() = runTest(dispatcher) {
        val vm = savedAgainOfflineAfterAnApproval {}
        profiles.prepareOutcome = Outcome.Failed(IOException("no answer"))
        vm.onSubmit()
        settle()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.faultName).isEqualTo("Offline")
    }

    /** Changed and saved again it is still this edit, whose first approval may land. */
    @Test
    fun aChangedEditPressedOfflineNeverSaysSoEither() = runTest(dispatcher) {
        val vm = savedAgainOfflineAfterAnApproval { it.onBioChange("Hello again") }
        writes.submitOutcome = Outcome.Failed(IOException("no answer"))
        vm.save()
        settle()
        assertThat(vm.faultName).isEqualTo("Offline")
    }
}
