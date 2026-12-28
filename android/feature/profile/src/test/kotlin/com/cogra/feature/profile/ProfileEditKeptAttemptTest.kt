// What the profile edit's seal, left free, keeps (NetworkError.md:87): a change the
// server holds signed, or whose approval may have left, stays signable, so a new Save of
// the same edit can finish it and its row can sign it. Only what the server is known to
// hold unsigned is let go, and never under a press.

package com.cogra.feature.profile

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
import com.cogra.domain.profile.Setting
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileEditKeptAttemptTest : ProfileEditHarness() {

    private val store = ViewModelStore()
    private val held = HeldSession(session)
    private val custody = HeldCustody(identity)
    private val heldChanges = ProfileChanges(held, TestScope(dispatcher), rows)

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private val ProfileEditViewModel.faultName get() = state.value.fault?.name

    private fun edit(): ProfileEditViewModel = ViewModelProvider(
        store,
        object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T = ProfileEditViewModel(
                profiles,
                media,
                processor,
                WriteSigner(writes, identity),
                signedProfile,
                heldChanges,
                custody,
                writes,
                { noNetwork },
                TestScope(dispatcher),
            ) as T
        },
    )[ProfileEditViewModel::class.java]

    private fun pressed(): ProfileEditViewModel = edit().apply {
        settle()
        onBioChange("Hello")
        save()
        settle()
    }

    private fun ProfileEditViewModel.press() {
        seal.onSign()
        settle()
    }

    private fun ProfileEditViewModel.saveAgain() {
        onSubmit()
        settle()
    }

    private fun ProfileEditViewModel.back() {
        assertThat(seal.onBack()).isTrue()
        settle()
    }

    /** The server took the pre-signature, its answer lost; no approval was sent, so the seal is free. */
    private fun heldSignedByTheServer(): ProfileEditViewModel {
        writes.submitAnswersLost = 1
        return pressed().also {
            assertThat(it.state.value.locked).isFalse()
            assertThat(writes.approves).isEmpty()
            assertThat(identity.handshakes).containsKey("w1")
            profiles.prepareOutcome = inFlight()
        }
    }

    /** No submit reaches the server: it still awaits the pre-signature, and the seal is free. */
    private fun neverSubmitted(): ProfileEditViewModel {
        writes.submitOutcome = Outcome.Failed(IOException("no answer"))
        return pressed().also {
            assertThat(it.state.value.locked).isFalse()
            assertThat(identity.handshakes).containsKey("w1")
        }
    }

    private fun theServerRefusesASecondWhileTheFirstSettles() {
        profiles.standings += List(4) { Outcome.Success(false) }
    }

    // -- What the server holds signed is kept, and only the same edit finishes it --

    @Test
    fun theSameEditSavedAgainFinishesTheChangeTheServerHoldsSigned() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
        vm.saveAgain()
        // Nothing is signed before the seal's own commit.
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.faultName).isNull()
        assertThat(writes.approves).isEmpty()
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
        assertThat(writes.approves).containsExactly("w1")
    }

    @Test
    fun anotherEditNeverSignsTheChangeTheServerHoldsSigned() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        vm.back()
        theServerRefusesASecondWhileTheFirstSettles()
        vm.onBioChange("Hello again")
        vm.saveAgain()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        vm.press()
        assertThat(writes.approves).isEmpty()
        // Put back as it was, it is the same edit again.
        vm.onBioChange("Hello")
        vm.saveAgain()
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(writes.approves).containsExactly("w1")
    }

    /** Save itself got no answer, so the seal's own press prepares, and meets the first change there. */
    @Test
    fun aSaveWithNoAnswerFinishesItAtThePress() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        vm.back()
        profiles.prepareOutcome = Outcome.Failed(IOException("no answer"))
        vm.saveAgain()
        assertThat(vm.faultName).isEqualTo("Offline")
        profiles.prepareOutcome = inFlight()
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(writes.approves).containsExactly("w1")
    }

    /** Taken meanwhile, it is settling: the edit holds as it always does, and nothing is asked again. */
    @Test
    fun aChangeTakenMeanwhileHoldsTheEditUnderTheSettlingLine() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        vm.back()
        writes.serverSays(WriteState.RELAYING)
        theServerRefusesASecondWhileTheFirstSettles()
        vm.onSubmit()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.settling).isTrue()
        settle()
    }

    /** The approval's answer lost, read as not taken; left, saved again, and then no read answers: it locks. */
    @Test
    fun theRowOfAChangeThatLocksAfterItWasLeftFreeCanSignIt() = runTest(dispatcher) {
        writes.approval = ScriptedApproval.lost(WriteState.AWAITING_APPROVAL)
        val vm = pressed()
        assertThat(vm.state.value.locked).isFalse()
        profiles.prepareOutcome = inFlight()
        vm.back()
        vm.saveAgain()
        writes.approval = null
        writes.readsUnanswered = true
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        vm.seal.onLeave()
        settle()
        writes.readsUnanswered = false
        val row = rowsOf().single()
        assertThat(row.state).isEqualTo(DidntSignState.NO_WORD_BACK)
        val signer = WriteSigner(writes, identity)
        val feeder =
            ProfileChangeFeeder(profiles, media, signer, signedProfile, identity, held, rows, heldChanges, writes)
        assertThat(feeder.retried(row, TEST_PROFILE_ID, signer)).isEqualTo(RetryAnswer.TAKEN)
        assertThat(writes.approves).containsExactly("w1", "w1")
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
        writes.readsUnanswered = true
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
    }

    @Test
    fun aStateThisBuildDoesNotKnowKeeps() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        writes.serverSays(WriteState.UNKNOWN)
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
    }

    @Test
    fun aWriteRunOutIsLetGo() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        writes.serverSays(WriteState.EXPIRED)
        vm.back()
        assertThat(identity.handshakes).isEmpty()
    }

    /** Null is answered to whoever the server does not see as the owner, a session it ended included: doubt. */
    @Test
    fun anAnsweredNullKeeps() = runTest(dispatcher) {
        val vm = heldSignedByTheServer()
        writes.readAnswers += Outcome.Success(null)
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
    }

    /** The state is the owner's, but by the time it came another account's custody is the active one. */
    @Test
    fun aStateAnsweredAsTheAccountChangesKeeps() = runTest(dispatcher) {
        val vm = neverSubmitted()
        writes.onRead = { switchTo("account-b") }
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
    }

    /** The server answers another account's read with null, which says nothing of the write. */
    @Test
    fun anAccountChangedDuringTheReadKeeps() = runTest(dispatcher) {
        val vm = neverSubmitted()
        writes.askedAsOwner = { session.tokens.value?.accountId == TEST_PROFILE_ID }
        writes.onRead = { switchTo("account-b") }
        vm.back()
        assertThat(identity.handshakes).containsKey("w1")
    }

    /** Read as unsigned, but before the material goes the same seal is pressed again: the press has it. */
    @Test
    fun aClearingThatComesLateTakesNothingFromANewerPress() = runTest(dispatcher) {
        val vm = neverSubmitted()
        val late = held.holdOne(after = 1)
        vm.seal.onLeave()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
        writes.submitOutcome = null
        writes.submitAnswersLost = 1
        vm.press()
        assertThat(vm.state.value.locked).isFalse()
        late.complete(Unit)
        settle()
        assertThat(identity.handshakes).containsKey("w1")
    }

    /** The clearing began and has not ended: a press on the same writes waits it out, and loses nothing to it. */
    @Test
    fun aPressDuringTheClearingKeepsWhatItStores() = runTest(dispatcher) {
        val vm = neverSubmitted()
        val removal = custody.holdOneRemoval()
        vm.seal.onLeave()
        settle()
        assertThat(identity.handshakes).containsKey("w1")
        writes.submitOutcome = null
        writes.submitAnswersLost = 1
        vm.press()
        removal.complete(Unit)
        settle()
        assertThat(vm.state.value.locked).isFalse()
        assertThat(identity.handshakes).containsKey("w1")
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(writes.approves).containsExactly("w1")
    }

    // -- The answer itself leads back to the form --

    @Test
    fun aReservedNameAnsweredToTheSigningLetsGo() = runTest(dispatcher) {
        writes.submitOutcome =
            Outcome.Refused(listOf(UserError(ErrorCode.DISPLAY_NAME_RESERVED, "no", listOf("displayName"))))
        val vm = pressed()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.nameReserved).isTrue()
        assertThat(identity.handshakes).isEmpty()
    }

    @Test
    fun aRefusalWhileTheLastChangeSettlesLetsGo() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Refused(
            listOf(UserError(ErrorCode.BAD_INPUT, "no", listOf("input")), UserError(ErrorCode.INTERNAL, "no")),
        )
        val vm = edit()
        settle()
        vm.onBioChange("Hello")
        vm.saveAgain()
        profiles.standings += Outcome.Success(false)
        vm.press()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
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
        // The press goes on, and once the edit is gone what fails is its row's.
        val submit = CompletableDeferred<Unit>().also { writes.submitGate = it }
        taken.complete(Unit)
        settle()
        store.clear()
        submit.complete(Unit)
        settle()
        assertThat((rowsOf().single().retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        assertThat(identity.handshakes).containsKey("w1")
    }

    /** The edit is gone before the press began: it never signs, so what the seal staged is let go. */
    @Test
    fun aSealClearedBeforeThePressBeganLetsGo() = runTest(dispatcher) {
        val vm = neverSubmitted()
        val taken = held.holdOne()
        vm.press()
        store.clear()
        settle()
        taken.complete(Unit)
        settle()
        assertThat(writes.submits).containsExactly("w1")
        assertThat(identity.handshakes).isEmpty()
        assertThat(entriesOf()).isEmpty()
    }

    // -- A press after a closed change failed is a change of its own --

    @Test
    fun aPressAfterAClosedChangeFailedIsItsOwnRow() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Failed(IOException("no answer"))
        val first = CompletableDeferred<Unit>().also { writes.submitGate = it }
        val vm = pressed()
        vm.seal.onLeave()
        settle()
        first.complete(Unit)
        settle()
        assertThat(rowsOf()).hasSize(1)
        assertThat(vm.state.value.locked).isFalse()
        val second = CompletableDeferred<Unit>().also { writes.submitGate = it }
        vm.press()
        store.clear()
        second.complete(Unit)
        settle()
        assertThat(rowsOf()).hasSize(1)
        assertThat((rowsOf().single().retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        assertThat(identity.handshakes).containsKey("w1")
    }
}
