// What the profile edit's Retry over no word back may believe of the server's reads
// (NetworkError.md:15-:21): the owner's alone, and the last that answered. The server
// answers a staged write's read with null to anyone but its owner, a guest included.

package com.cogra.feature.profile

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileEditRetryReadsTest : ProfileEditHarness() {

    @Before
    fun readsAreTheOwners() {
        writes.askedAsOwner = { session.tokens.value?.accountId == TEST_PROFILE_ID }
    }

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private fun pressed(ending: ScriptedApproval = ScriptedApproval.Unheard): ProfileEditViewModel {
        val vm = viewModel()
        writes.approval = ending
        settle()
        vm.onBioChange("Hello")
        vm.save()
        settle()
        return vm
    }

    private fun ProfileEditViewModel.retry() {
        seal.onSign()
        settle()
    }

    private val ProfileEditViewModel.faultName get() = state.value.fault?.name

    /** The owner's `Your profile change didn't land`, whoever is active. */
    private suspend fun ownersCards() = didntSignStore.cardsOf(TEST_PROFILE_ID)

    /** The line stands on the locked seal, no card is raised, and Close keeps the change. */
    private suspend fun theLineStandsAndCloseKeepsTheRow(vm: ProfileEditViewModel) {
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.expired).isFalse()
        vm.seal.onLeave()
        settle()
        theRowIsKeptAndNoCardStands()
    }

    private suspend fun theRowIsKeptAndNoCardStands() {
        assertThat(ownersCards()).isEmpty()
        val row = entriesOf().single().row
        assertThat(rowsOf()).containsExactly(row)
        assertThat(row.state).isEqualTo(DidntSignState.NO_WORD_BACK)
        assertThat((row.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    /** Retry pressed over no word back; its approval hangs, and [meanwhile] happens before that answer is lost. */
    private fun retriedWhile(closed: Boolean, meanwhile: () -> Unit): ProfileEditViewModel {
        val vm = pressed()
        writes.approval = ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED)
        val gate = CompletableDeferred<Unit>().also { writes.approveGate = it }
        vm.retry()
        if (closed) vm.seal.onLeave()
        settle()
        meanwhile()
        gate.complete(Unit)
        settle()
        return vm
    }

    // -- A: no session, or another account, is never "the change is gone" --

    @Test
    fun aSignOutDuringTheRetryKeepsTheLineAndTheRow() = runTest(dispatcher) {
        theLineStandsAndCloseKeepsTheRow(retriedWhile(closed = false) { switchTo(null) })
    }

    @Test
    fun aSignOutDuringAClosedRetryKeepsTheRowAndRaisesNoCard() = runTest(dispatcher) {
        retriedWhile(closed = true) { switchTo(null) }
        theRowIsKeptAndNoCardStands()
    }

    @Test
    fun anotherAccountArrivingDuringTheRetryKeepsTheLineAndTheRow() = runTest(dispatcher) {
        theLineStandsAndCloseKeepsTheRow(retriedWhile(closed = false) { switchTo("account-b") })
        assertThat(rowsOf("account-b")).isEmpty()
    }

    @Test
    fun anotherAccountArrivingDuringAClosedRetryKeepsTheRow() = runTest(dispatcher) {
        retriedWhile(closed = true) { switchTo("account-b") }
        theRowIsKeptAndNoCardStands()
        assertThat(rowsOf("account-b")).isEmpty()
        assertThat(didntSignStore.cardsOf("account-b")).isEmpty()
    }

    /** The access token ran out and its refresh is refused: the session is gone inside the Retry's own read. */
    @Test
    fun aSessionTheRefreshFindsEndedKeepsTheLineAndTheRow() = runTest(dispatcher) {
        val vm = pressed()
        writes.readAnswers += Outcome.Refused(listOf(UserError(ErrorCode.UNAUTHENTICATED, "ended")))
        writes.onRead = { switchTo(null) }
        vm.retry()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    /** The first read itself goes out as a guest's: the null it gets ends nothing. */
    @Test
    fun aReadAnsweredToAGuestIsNotTheChangeGone() = runTest(dispatcher) {
        val vm = pressed()
        writes.onRead = { switchTo(null) }
        vm.retry()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    @Test
    fun aSignOutDuringTheReadWithTheKeyGoneKeepsTheLineAndTheRow() = runTest(dispatcher) {
        val vm = pressed()
        identity.seed = null
        writes.onRead = { switchTo(null) }
        vm.retry()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    /** A session that ends takes the key with it: over a signing already sent that is no key notice. */
    @Test
    fun aSessionEndedWithItsKeyInsideAnOrdinaryRetryIsNoWordBack() = runTest(dispatcher) {
        val vm = pressed(ScriptedApproval.lost(WriteState.AWAITING_APPROVAL))
        assertThat(vm.faultName).isEqualTo("Offline")
        writes.onRead = {
            switchTo(null)
            identity.seed = null
        }
        writes.readAnswers += Outcome.Success(sealer.staged.values.single())
        vm.retry()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    /** Closed on its first press, nothing approved at the first read; the second is a guest's. */
    @Test
    fun aClosedFirstPressAskedAfterAsAGuestKeepsItsRow() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        writes.submitOutcome = Outcome.Failed(IOException("the answer was lost"))
        val vm = pressed()
        vm.seal.onLeave()
        settle()
        writes.onRead = { if (it == 2) switchTo(null) }
        writes.submitGate?.complete(Unit)
        settle()
        assertThat(writes.reads).hasSize(2)
        theRowIsKeptAndNoCardStands()
    }

    /** The owner's own null is believed: the change was collected unlanded. */
    @Test
    fun aNullReadToTheOwnerIsTheChangeGone() = runTest(dispatcher) {
        val vm = pressed()
        writes.readAnswers += listOf(Outcome.Success(null), Outcome.Success(null))
        vm.retry()
        assertThat(vm.state.value.expired).isTrue()
        assertThat(ownersCards()).hasSize(1)
        assertThat(rowsOf()).isEmpty()
    }

    // -- B: a refusal over a write that may be out is read before it is worded --

    @Test
    fun aRefusalOverALateUnconfirmedApprovalIsReadBeforeItIsWorded() = runTest(dispatcher) {
        val vm = pressed(ScriptedApproval.lost(WriteState.AWAITING_APPROVAL))
        assertThat(vm.faultName).isEqualTo("Offline")
        // That approval arrives after all, and the host does not answer the server.
        writes.serverSays(WriteState.APPROVAL_UNCONFIRMED)
        writes.approval = ScriptedApproval.refused(ErrorCode.RATE_LIMITED)
        vm.retry()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    /** With no answer ever lost, a refusal is the server's word and is not read after. */
    @Test
    fun aRefusalWithNoAnswerLostBeforeItIsNotReadAfter() = runTest(dispatcher) {
        val vm = pressed(ScriptedApproval.refused(ErrorCode.RATE_LIMITED))
        assertThat(vm.faultName).isEqualTo("Bug")
        assertThat(writes.reads).isEmpty()
    }

    // -- C: a first read lost, a second that says not taken: the same signing, in the same press --

    @Test
    fun aLostFirstReadThenNotTakenAsksTheSameSigningInTheSamePress() = runTest(dispatcher) {
        val vm = pressed()
        writes.serverSays(WriteState.AWAITING_APPROVAL)
        writes.approval = null
        writes.readAnswers += Outcome.Failed(IOException("the answer was lost"))
        vm.retry()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(writes.approves).containsExactly("w1", "w1").inOrder()
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    /** Once more, never on and on: a line that stays down reads its line. */
    @Test
    fun theSameSigningIsAskedOnceMoreAndNoFurther() = runTest(dispatcher) {
        val vm = pressed()
        writes.serverSays(WriteState.AWAITING_APPROVAL)
        writes.approval = ScriptedApproval.lost(WriteState.AWAITING_APPROVAL)
        vm.retry()
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(writes.approves).containsExactly("w1", "w1", "w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    // -- D: the cells the independent read found untested --

    @Test
    fun aReSentApprovalRefusedWhileUnconfirmedKeepsTheLine() = runTest(dispatcher) {
        val vm = pressed()
        writes.approval = ScriptedApproval.refused(ErrorCode.RATE_LIMITED)
        vm.retry()
        assertThat(writes.approves).hasSize(2)
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    @Test
    fun aRefusedReSendWithNothingApprovedFreesTheSeal() = runTest(dispatcher) {
        val vm = pressed()
        writes.serverSays(WriteState.AWAITING_APPROVAL)
        writes.approval = ScriptedApproval.refused(ErrorCode.FORBIDDEN)
        vm.retry()
        assertThat(vm.faultName).isEqualTo("NotThrough")
        assertThat(vm.state.value.locked).isFalse()
    }

    /** The first press read as not sent; its approval arrived late. */
    @Test
    fun aLateUnconfirmedApprovalIsNoWordBack() = runTest(dispatcher) {
        val vm = pressed(ScriptedApproval.lost(WriteState.AWAITING_APPROVAL))
        assertThat(vm.faultName).isEqualTo("Offline")
        writes.serverSays(WriteState.APPROVAL_UNCONFIRMED)
        writes.approval = ScriptedApproval.Unheard
        vm.retry()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    private fun faulted(holds: WriteState) =
        ScriptedApproval(holds, Outcome.Failed(ServerFaultException(listOf("boom"))))

    @Test
    fun aServerFaultOnTheApprovalIsReadBeforeItIsWorded() = runTest(dispatcher) {
        val readings = mapOf(
            WriteState.APPROVAL_UNCONFIRMED to "NoWordBack",
            WriteState.AWAITING_APPROVAL to "NotThrough",
            WriteState.RELAYING to null,
        )
        for ((held, line) in readings) {
            sealer.staged.clear()
            val vm = pressed(faulted(held))
            assertWithMessage("held as $held").that(vm.faultName).isEqualTo(line)
            assertWithMessage("held as $held").that(vm.state.value.saved).isEqualTo(line == null)
        }
    }

    @Test
    fun aServerFaultOnTheReadsKeepsTheLine() = runTest(dispatcher) {
        val vm = pressed()
        repeat(2) { writes.readAnswers += Outcome.Failed(ServerFaultException(listOf("boom"))) }
        vm.retry()
        assertThat(writes.approves).hasSize(1)
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    /** The key goes between the press's check and the signer's: the server is asked all the same. */
    private fun keyGoneInsideTheRetry(state: WriteState): ProfileEditViewModel {
        val vm = pressed()
        writes.serverSays(state)
        writes.onRead = { identity.seed = null }
        vm.retry()
        assertThat(writes.approves).hasSize(1)
        return vm
    }

    @Test
    fun aKeyThatGoesInsideTheRetryKeepsTheLine() = runTest(dispatcher) {
        theLineStandsAndCloseKeepsTheRow(keyGoneInsideTheRetry(WriteState.APPROVAL_UNCONFIRMED))
    }

    @Test
    fun aKeyThatGoesInsideTheRetryWithNothingApprovedIsTheKeyNotice() = runTest(dispatcher) {
        assertThat(keyGoneInsideTheRetry(WriteState.AWAITING_APPROVAL).faultName).isEqualTo("KeyAbsent")
    }
}
