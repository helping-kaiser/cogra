// What the picture's seal, left free, keeps (NetworkError.md:87): a picture the server
// holds signed, or whose approval may have left, stays signable, so the same picture's
// next press can finish it and its row can sign it. Only what the server is known to
// hold unsigned is let go, and never under a press.

package com.cogra.feature.profile.avatar

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.RetryAnswer
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.fakeUpload
import com.cogra.feature.profile.HeldCustody
import com.cogra.feature.profile.HeldSession
import com.cogra.feature.profile.ProfileChangeFeeder
import com.cogra.feature.profile.ProfileChanges
import com.cogra.feature.profile.ScriptedApproval
import com.cogra.feature.profile.inFlight
import com.cogra.feature.profile.retried
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class AvatarKeptAttemptTest : AvatarFlowHarness() {

    private val store = ViewModelStore()
    private val held = HeldSession(session)
    private val custody = HeldCustody(identity)
    private val heldChanges = ProfileChanges(held, TestScope(dispatcher), rows)

    @Before
    fun theServerHoldsWhatItPrepared() {
        servesUnsubmitted = true
    }

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private val AvatarFlowViewModel.faultName get() = state.value.fault?.name

    private fun flow(): AvatarFlowViewModel = ViewModelProvider(
        store,
        object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T = AvatarFlowViewModel(
                profiles,
                media,
                processor,
                WriteSigner(writes, identity),
                signedProfile,
                custody,
                heldChanges,
                writes,
                { noNetwork },
                TestScope(dispatcher),
            ) as T
        },
    )[AvatarFlowViewModel::class.java]

    private fun AvatarFlowViewModel.press() {
        seal.onSign()
        settle()
    }

    private fun pressed(): AvatarFlowViewModel = startedAtSeal(vm = flow()).apply { press() }

    private fun AvatarFlowViewModel.back() {
        assertThat(onBack()).isTrue()
        settle()
    }

    private fun AvatarFlowViewModel.next() {
        onNext()
        settle()
    }

    /** The server took the pre-signature, its answer lost; no approval was sent, so the seal is free. */
    private fun heldSignedByTheServer(): AvatarFlowViewModel {
        submitAnswersLost = 1
        return pressed().also {
            assertThat(it.state.value.locked).isFalse()
            assertThat(approves).isEmpty()
            assertThat(identity.handshakes).containsKey("w1")
            profiles.prepareOutcome = inFlight()
        }
    }

    /** No submit reaches the server: it still awaits the pre-signature, and the seal is free. */
    private fun neverSubmitted(): AvatarFlowViewModel {
        submitOutcome = Outcome.Failed(IOException("no answer"))
        return pressed().also {
            assertThat(it.state.value.locked).isFalse()
            assertThat(identity.handshakes).containsKey("w1")
        }
    }

    // -- What the server holds signed is kept, and only the same picture finishes it --

    @Test
    fun theSamePicturePressedAgainFinishesTheChangeTheServerHoldsSigned() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
        vm.next()
        assertThat(approves).isEmpty()
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(approves).containsExactly("w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun anotherPictureNeverSignsTheChangeTheServerHoldsSigned() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        vm.back()
        media.outcome = Outcome.Success(fakeUpload("m2"))
        vm.onCropCommitted(CropSpec(targetRatio = 1f, window = CropWindow(0f, 0f, 0.5f, 0.5f)))
        vm.next()
        assertThat(vm.state.value.mediaId).isEqualTo("m2")
        vm.press()
        assertThat(vm.state.value.saved).isFalse()
        assertThat(approves).isEmpty()
    }

    /** The approval's answer lost, read as not taken; left, pressed again, and then no read answers: it locks. */
    @Test
    fun theRowOfAChangeThatLocksAfterItWasLeftFreeCanSignIt() = runTest(dispatcher) {
        approval = ScriptedApproval.lost(WriteState.AWAITING_APPROVAL)
        val vm = pressed()
        assertThat(vm.state.value.locked).isFalse()
        vm.back()
        vm.next()
        approval = null
        readsUnanswered = true
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        vm.seal.onLeave()
        settle()
        readsUnanswered = false
        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.state).isEqualTo(DidntSignState.NO_WORD_BACK)
        val signer = WriteSigner(writes, identity)
        val feeder =
            ProfileChangeFeeder(profiles, media, signer, signedProfile, identity, held, rows, heldChanges, writes)
        assertThat(feeder.retried(row, TEST_PROFILE_ID, signer)).isEqualTo(RetryAnswer.TAKEN)
        assertThat(approves).containsExactly("w1", "w1")
    }

    // -- What the read at the leave decides --

    @Test
    fun aWriteStillAwaitingItsPreSignatureIsLetGo() = runTest(dispatcher) {
        neverSubmitted().back()
        assertThat(identity.handshakes).isEmpty()
    }

    @Test
    fun aReadLostAtTheLeaveKeeps() = runTest(dispatcher) {
        val vm = neverSubmitted()
        readsUnanswered = true
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
    }

    @Test
    fun aStateThisBuildDoesNotKnowKeeps() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        serverSays(WriteState.UNKNOWN)
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
    }

    @Test
    fun aWriteRunOutIsLetGo() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        serverSays(WriteState.EXPIRED)
        vm.back()
        assertThat(identity.handshakes).isEmpty()
    }

    /** Null is answered to whoever the server does not see as the owner, a session it ended included: doubt. */
    @Test
    fun anAnsweredNullKeeps() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        readAnswers += Outcome.Success(null)
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
    }

    /** The state is the owner's, but by the time it came another account's custody is the active one. */
    @Test
    fun aStateAnsweredAsTheAccountChangesKeeps() = runTest(dispatcher) {
        val vm = neverSubmitted()
        onRead = { switchedAccount() }
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
    }

    /** The server answers another account's read with null, which says nothing of the write. */
    @Test
    fun anAccountChangedDuringTheReadKeeps() = runTest(dispatcher) {
        val vm = neverSubmitted()
        askedAsOwner = { session.tokens.value?.accountId == TEST_PROFILE_ID }
        onRead = { switchedAccount() }
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
    }

    /** Read as unsigned, but before the material goes the same picture is pressed again: the press has it. */
    @Test
    fun aClearingThatComesLateTakesNothingFromANewerPress() = runTest(dispatcher) {
        val vm = neverSubmitted()
        val late = held.holdOne(after = 1)
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
        vm.next()
        submitOutcome = null
        submitAnswersLost = 1
        vm.press()
        assertThat(vm.state.value.locked).isFalse()
        late.complete(Unit)
        settle()
        assertThat(identity.handshakes).containsKey("w1")
    }

    /** The clearing began and has not ended: the same picture pressed now waits it out, and loses nothing to it. */
    @Test
    fun aPressDuringTheClearingKeepsWhatItStores() = runTest(dispatcher) {
        val vm = neverSubmitted()
        val removal = custody.holdOneRemoval()
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
        vm.next()
        submitOutcome = null
        submitAnswersLost = 1
        vm.press()
        removal.complete(Unit)
        settle()
        assertThat(vm.state.value.locked).isFalse()
        assertThat(identity.handshakes.keys).containsExactly("w2")
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(approves).containsExactly("w2")
    }

    // -- The answer itself leads back to the crop --

    @Test
    fun aRefusalWhileTheLastChangeSettlesLetsGo() = runTest(dispatcher) {
        submitOutcome = Outcome.Refused(
            listOf(UserError(ErrorCode.BAD_INPUT, "no", listOf("input")), UserError(ErrorCode.INTERNAL, "no")),
        )
        val vm = pressed()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Crop)
        assertThat(identity.handshakes).isEmpty()
    }

    // -- From the press until its answer nothing is let go --

    @Test
    fun aSealLeftRightAfterThePressLetsGoOfNothingAndTheChangeGoesOn() = runTest(dispatcher) {
        val vm = neverSubmitted()
        val taken = held.holdOne()
        vm.press()
        assertThat(vm.state.value.signing).isTrue()
        vm.seal.onLeave()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
        // The press goes on, and once the flow is gone what fails is its row's.
        val submit = CompletableDeferred<Unit>().also { writesGate = it }
        taken.complete(Unit)
        settle()
        store.clear()
        submit.complete(Unit)
        settle()
        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat((row.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        assertThat(identity.handshakes).containsKey("w1")
    }

    /** The flow is gone before the press began: it never signs, so what the seal staged is let go. */
    @Test
    fun aSealClearedBeforeThePressBeganLetsGo() = runTest(dispatcher) {
        val vm = neverSubmitted()
        val taken = held.holdOne()
        vm.press()
        store.clear()
        settle()
        taken.complete(Unit)
        settle()
        assertThat(identity.handshakes).isEmpty()
        assertThat(didntSignStore.entries(TEST_PROFILE_ID)).isEmpty()
    }

    // -- A press after a closed change failed is a change of its own --

    @Test
    fun aPressAfterAClosedChangeFailedIsItsOwnRow() = runTest(dispatcher) {
        submitOutcome = Outcome.Failed(IOException("no answer"))
        val first = CompletableDeferred<Unit>().also { writesGate = it }
        val vm = pressed()
        vm.seal.onLeave()
        settle()
        first.complete(Unit)
        settle()
        assertThat(rows.rows(TEST_PROFILE_ID)).hasSize(1)
        assertThat(vm.state.value.locked).isFalse()
        val second = CompletableDeferred<Unit>().also { writesGate = it }
        vm.press()
        store.clear()
        second.complete(Unit)
        settle()
        assertThat(rows.rows(TEST_PROFILE_ID)).hasSize(1)
        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat((row.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        assertThat(identity.handshakes).containsKey("w1")
    }
}
