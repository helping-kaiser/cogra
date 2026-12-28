// A free seal of the picture that is left lets go of what it staged
// (NetworkError.md:87), and no press signs another picture than the one the seal
// shows (:31). A seal that signs, or whose approval may be out, keeps everything for
// its row.

package com.cogra.feature.profile.avatar

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testProfile
import com.cogra.feature.profile.ScriptedApproval
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class AvatarLetGoTest : AvatarFlowHarness() {

    private val store = ViewModelStore()

    @Before
    fun theServerHoldsWhatItPrepared() {
        servesUnsubmitted = true
    }

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private val AvatarFlowViewModel.faultName get() = state.value.fault?.name

    private fun reachableAgain() {
        submitOutcome = null
        readsUnanswered = false
        approval = null
    }

    private fun AvatarFlowViewModel.press() {
        seal.onSign()
        settle()
    }

    private fun pressed(): AvatarFlowViewModel = startedAtSeal(vm = stored(store)).apply { press() }

    /** Pressed with no answer to be had, before any approval: the seal is free, its material on the device. */
    private fun freed(): AvatarFlowViewModel {
        submitOutcome = Outcome.Failed(IOException("no answer"))
        readsUnanswered = true
        return pressed().also {
            assertThat(it.state.value.locked).isFalse()
            assertThat(identity.handshakes).containsKey("w1")
            // The server answers again as the seal is left: it still awaits the pre-signature.
            readsUnanswered = false
        }
    }

    /** What Home's Resume and the approve pad's Retry run: every signing the device still holds. */
    private suspend fun nothingIsLeftToResume() {
        settle()
        assertThat(identity.handshakes).isEmpty()
        val before = approves.toList()
        reachableAgain()
        WriteSigner(writes, identity).resume()
        settle()
        assertThat(approves).isEqualTo(before)
        assertThat(didntSignStore.entries(TEST_PROFILE_ID)).isEmpty()
    }

    @Test
    fun backLetsGoOfWhatTheSealStaged() = runTest(dispatcher) {
        val vm = freed()
        assertThat(vm.onBack()).isTrue()
        nothingIsLeftToResume()
        // The framed picture stays, and a new press prepares and signs it.
        vm.onNext()
        settle()
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(media.calls).isEqualTo(1)
        assertThat(approves).containsExactly("w2")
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
    fun aNewerPickLetsGoOfWhatTheSealStaged() = runTest(dispatcher) {
        freed().onPicked("content://pick/2")
        nothingIsLeftToResume()
    }

    @Test
    fun theBugNoticesNotNowLetsGoOfWhatTheSealStaged() = runTest(dispatcher) {
        submitOutcome = Outcome.Refused(listOf(UserError(ErrorCode.UNKNOWN, "no")))
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("Bug")
        assertThat(identity.handshakes).containsKey("w1")
        vm.seal.onNotNow()
        nothingIsLeftToResume()
    }

    // -- What is never let go --

    @Test
    fun aSealWithNoWordBackKeepsItsMaterialOnEveryWayOut() = runTest(dispatcher) {
        approval = ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED)
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.onBack()).isFalse()
        settle()
        vm.seal.onLeave()
        settle()
        store.clear()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
        assertThat(rows.rows(TEST_PROFILE_ID).map { it.state }).containsExactly(DidntSignState.NO_WORD_BACK)
    }

    /** Closed while it signs, it fails before the flow is cleared: the row's Retry still needs the material. */
    @Test
    fun aSigningClosedOnKeepsItsMaterialForItsRow() = runTest(dispatcher) {
        val gate = CompletableDeferred<Unit>().also { writesGate = it }
        submitOutcome = Outcome.Failed(IOException("no answer"))
        val vm = pressed()
        vm.seal.onLeave()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
        gate.complete(Unit)
        settle()
        store.clear()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat((row.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
    }

    @Test
    fun underAnotherAccountNothingIsLetGo() = runTest(dispatcher) {
        val vm = freed()
        switchedAccount()
        vm.seal.onLeave()
        store.clear()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
    }

    // -- No press signs another picture than the one shown --

    private fun AvatarFlowViewModel.framedAnew() {
        media.outcome = Outcome.Success(fakeUpload("m2"))
        assertThat(onBack()).isTrue()
        onCropCommitted(CropSpec(targetRatio = 1f, window = CropWindow(0f, 0f, 0.5f, 0.5f)))
        onNext()
        settle()
        assertThat(state.value.mediaId).isEqualTo("m2")
    }

    private fun aReadIsLost() {
        readAnswers += Outcome.Failed(IOException("the answer was lost"))
    }

    /** The first picture never left; framed anew, the read before it is retired is lost. */
    private fun framedAnewWithTheReadLost(): AvatarFlowViewModel {
        val vm = freed()
        reachableAgain()
        vm.framedAnew()
        aReadIsLost()
        vm.press()
        return vm
    }

    @Test
    fun aLostReadOverAPictureThatNeverLeftLocksNothingAndRetrySignsTheNewOne() = runTest(dispatcher) {
        val vm = framedAnewWithTheReadLost()
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(approves).containsExactly("w2")
    }

    @Test
    fun closedOverThatLostReadNoRowIsWrittenForTheFirstPicture() = runTest(dispatcher) {
        framedAnewWithTheReadLost().seal.onLeave()
        store.clear()
        nothingIsLeftToResume()
    }

    /** The same picture over a profile changed elsewhere: the attempt is read before it is retired too. */
    private fun changedElsewhereWithARead(lost: Int): AvatarFlowViewModel {
        val vm = freed()
        reachableAgain()
        profiles.mine = Outcome.Success(
            testProfile(id = TEST_PROFILE_ID, handle = "jakob", displayName = "Jakob", bio = "New elsewhere"),
        )
        val already = reads.size
        onRead = { if (it == already + lost) aReadIsLost() }
        vm.press()
        return vm
    }

    @Test
    fun theFirstOrTheSecondReadLostOverAProfileThatMovedLocksNothing() = runTest(dispatcher) {
        val vm = changedElsewhereWithARead(lost = 1)
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
        val already = reads.size
        onRead = { if (it == already + 2) aReadIsLost() }
        vm.press()
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(approves).containsExactly("w2")
    }

    /** Its approval may have left, so the lost read locks the seal; Retry reads and never signs the first picture. */
    @Test
    fun aPictureThatMayHaveLeftIsAskedAfterAndNeverSignedUnderAnother() = runTest(dispatcher) {
        approval = ScriptedApproval.lost(WriteState.AWAITING_APPROVAL)
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("Offline")
        approval = null
        vm.framedAnew()
        aReadIsLost()
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.locked).isTrue()
        aReadIsLost()
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(profiles.prepareCalls).isEqualTo(1)
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(approves).containsExactly("w1", "w2").inOrder()
    }

    /** Back and on again with the same picture, its first approval perhaps out: never the offline line. */
    @Test
    fun aSecondPressOfflineNeverSaysNothingLeft() = runTest(dispatcher) {
        approval = ScriptedApproval.lost(WriteState.AWAITING_APPROVAL)
        val vm = pressed()
        approval = null
        vm.onBack()
        vm.onNext()
        settle()
        noNetwork = true
        profiles.mine = Outcome.Failed(IOException("no answer"))
        vm.press()
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(approves).containsExactly("w1")
    }
}
