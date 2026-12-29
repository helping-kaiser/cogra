// A press under one picture never locks the seal over an attempt made for another, and
// never writes a row for it: that row's Retry would sign the picture the reader replaced
// (NetworkError.md:15, :31). The kept attempt stays signable for its own picture's press.

package com.cogra.feature.profile.avatar

import com.cogra.domain.Outcome
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.fakeUpload
import com.cogra.feature.profile.ScriptedApproval
import com.cogra.feature.profile.keptOf
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class AvatarOtherPictureTest : AvatarFlowHarness() {

    @Before
    fun theServerHoldsWhatItPrepared() {
        servesUnsubmitted = true
    }

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private val AvatarFlowViewModel.faultName get() = state.value.fault?.name

    private fun AvatarFlowViewModel.press() {
        seal.onSign()
        settle()
    }

    /** Back to the crop, framed at [size], and on again: the upload answers [mediaId]. */
    private fun AvatarFlowViewModel.framed(mediaId: String, size: Float) {
        media.outcome = Outcome.Success(fakeUpload(mediaId))
        assertThat(onBack()).isTrue()
        onCropCommitted(CropSpec(targetRatio = 1f, window = CropWindow(0f, 0f, size, size)))
        onNext()
        settle()
        assertThat(state.value.mediaId).isEqualTo(mediaId)
    }

    /** The first picture's approval lost its answer and is read as not taken; another picture is framed since. */
    private fun anotherFramed(): AvatarFlowViewModel {
        approval = ScriptedApproval.lost(WriteState.AWAITING_APPROVAL)
        val vm = startedAtSeal().apply { press() }
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
        approval = null
        vm.framed("m2", size = 0.5f)
        return vm
    }

    private fun aReadIsLost() {
        readAnswers += Outcome.Failed(IOException("the answer was lost"))
    }

    /** The press said it did not send, and left the first picture's attempt exactly as it was. */
    private fun nothingLocksOverTheFirst(vm: AvatarFlowViewModel) {
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(approves).containsExactly("w1")
        assertThat(identity.handshakes).containsKey("w1")
    }

    private suspend fun leftItWritesNoRow(vm: AvatarFlowViewModel) {
        vm.seal.onLeave()
        settle()
        assertThat(didntSignStore.entries(TEST_PROFILE_ID)).isEmpty()
        assertThat(identity.handshakes).containsKey("w1")
    }

    @Test
    fun aLostReadUnderAnotherPictureLocksNothingAndWritesNoRow() = runTest(dispatcher) {
        val vm = anotherFramed()
        aReadIsLost()
        vm.press()
        nothingLocksOverTheFirst(vm)
        // Retry reads again, and prepares nothing beside the attempt either.
        aReadIsLost()
        vm.press()
        nothingLocksOverTheFirst(vm)
        leftItWritesNoRow(vm)
    }

    @Test
    fun theFirstPictureUpAgainFinishesItsOwnChange() = runTest(dispatcher) {
        val vm = anotherFramed()
        aReadIsLost()
        vm.press()
        nothingLocksOverTheFirst(vm)
        vm.framed("m1", size = 1f)
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(approves).containsExactly("w1", "w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun anUnconfirmedApprovalUnderAnotherPictureLocksNothing() = runTest(dispatcher) {
        val vm = anotherFramed()
        serverSays(WriteState.APPROVAL_UNCONFIRMED)
        vm.press()
        nothingLocksOverTheFirst(vm)
        leftItWritesNoRow(vm)
    }

    @Test
    fun aStateThisBuildDoesNotKnowUnderAnotherPictureLocksNothing() = runTest(dispatcher) {
        val vm = anotherFramed()
        serverSays(WriteState.UNKNOWN)
        vm.press()
        nothingLocksOverTheFirst(vm)
        leftItWritesNoRow(vm)
    }

    @Test
    fun aSessionEndedDuringTheReadUnderAnotherPictureLocksNothing() = runTest(dispatcher) {
        val vm = anotherFramed()
        onRead = { session.tokens.value = null }
        aReadIsLost()
        vm.press()
        nothingLocksOverTheFirst(vm)
    }

    /** Closed while its press reads the first attempt: the row is the shown picture's, and never asks the first's. */
    @Test
    fun aSealClosedDuringTheReadWritesTheShownPicturesRow() = runTest(dispatcher) {
        val vm = anotherFramed()
        val read = CompletableDeferred<Unit>().also { writesGate = it }
        vm.press()
        vm.seal.onLeave()
        settle()
        aReadIsLost()
        read.complete(Unit)
        settle()
        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        assertThat(keptOf(row)?.asset?.mediaId).isEqualTo("m2")
        assertThat(identity.handshakes).containsKey("w1")
    }
}
