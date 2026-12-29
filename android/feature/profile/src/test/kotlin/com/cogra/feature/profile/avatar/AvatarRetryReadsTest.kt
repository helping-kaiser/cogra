// What the picture's Retry may believe of the server's reads (NetworkError.md:15-:21):
// the owner's alone, and the last that answered. The server answers a staged write's
// read with null to anyone but its owner, a guest included; what may still land is
// never let go on such an answer.

package com.cogra.feature.profile.avatar

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.testProfile
import com.cogra.feature.profile.ScriptedApproval
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class AvatarRetryReadsTest : AvatarFlowHarness() {

    @Before
    fun readsAreTheOwners() {
        askedAsOwner = { session.tokens.value?.accountId == TEST_PROFILE_ID }
    }

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private fun AvatarFlowViewModel.press() {
        seal.onSign()
        settle()
    }

    private fun pressed(ending: ScriptedApproval = ScriptedApproval.Unheard): AvatarFlowViewModel {
        approval = ending
        return startedAtSeal().apply { press() }
    }

    private val AvatarFlowViewModel.faultName get() = state.value.fault?.name

    private fun signedOut() {
        session.tokens.value = null
    }

    private fun changedElsewhere() {
        profiles.mine = Outcome.Success(
            testProfile(id = TEST_PROFILE_ID, handle = "jakob", displayName = "Jakob", bio = "New elsewhere"),
        )
    }

    private suspend fun theLineStandsAndCloseKeepsTheRow(vm: AvatarFlowViewModel) {
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.expired).isFalse()
        vm.seal.onLeave()
        settle()
        theRowIsKeptAndNoCardStands()
    }

    private suspend fun theRowIsKeptAndNoCardStands() {
        assertThat(didntSignStore.cardsOf(TEST_PROFILE_ID)).isEmpty()
        val row = didntSignStore.entries(TEST_PROFILE_ID).single().row
        assertThat(rows.rows(TEST_PROFILE_ID)).containsExactly(row)
        assertThat(row.state).isEqualTo(DidntSignState.NO_WORD_BACK)
        assertThat((row.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    /** Retry pressed over no word back; its approval hangs, and [meanwhile] happens before that answer is lost. */
    private fun retriedWhile(closed: Boolean, meanwhile: () -> Unit): AvatarFlowViewModel {
        val vm = pressed()
        approval = ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED)
        val gate = CompletableDeferred<Unit>().also { approveGate = it }
        vm.press()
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
        theLineStandsAndCloseKeepsTheRow(retriedWhile(closed = false, meanwhile = ::signedOut))
    }

    @Test
    fun aSignOutDuringAClosedRetryKeepsTheRowAndRaisesNoCard() = runTest(dispatcher) {
        retriedWhile(closed = true, meanwhile = ::signedOut)
        theRowIsKeptAndNoCardStands()
    }

    @Test
    fun anotherAccountArrivingDuringTheRetryKeepsTheLineAndTheRow() = runTest(dispatcher) {
        theLineStandsAndCloseKeepsTheRow(retriedWhile(closed = false, meanwhile = ::switchedAccount))
        assertThat(rows.rows("account-b")).isEmpty()
    }

    @Test
    fun aSessionTheRefreshFindsEndedKeepsTheLineAndTheRow() = runTest(dispatcher) {
        val vm = pressed()
        readAnswers += Outcome.Refused(listOf(UserError(ErrorCode.UNAUTHENTICATED, "ended")))
        onRead = { signedOut() }
        vm.press()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    @Test
    fun aSignOutDuringTheReadWithTheKeyGoneKeepsTheLineAndTheRow() = runTest(dispatcher) {
        val vm = pressed()
        identity.seed = null
        onRead = { signedOut() }
        vm.press()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    /** Pressed once, the first leg's answer lost: today's line, the first signing held. One read is spent. */
    private fun unansweredOnce(): AvatarFlowViewModel {
        submitAnswersLost = 1
        return startedAtSeal().apply {
            press()
            assertThat(faultName).isEqualTo("Offline")
            assertThat(reads).hasSize(1)
        }
    }

    /** The profile moved, so the held signing is read before it is let go; the last read is a guest's. */
    @Test
    fun nothingIsLetGoOnAReadAnsweredToAGuest() = runTest(dispatcher) {
        val vm = unansweredOnce()
        changedElsewhere()
        onRead = { if (it == 3) signedOut() }
        vm.press()
        assertThat(reads).hasSize(3)
        assertThat(identity.handshakes).containsKey("w1")
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    /** The held signing is asked again and its approval leaves; the account changes before the answer is lost. */
    @Test
    fun aHeldSigningAnsweredAfterASwitchKeepsTheLineAndTheRow() = runTest(dispatcher) {
        val vm = unansweredOnce()
        approval = ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED)
        val gate = CompletableDeferred<Unit>().also { approveGate = it }
        vm.press()
        switchedAccount()
        gate.complete(Unit)
        settle()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    /** A session that ends takes the key with it: over a signing already sent that is no key notice. */
    @Test
    fun aSessionEndedWithItsKeyInsideAnOrdinaryRetryIsNoWordBack() = runTest(dispatcher) {
        val vm = unansweredOnce()
        onRead = {
            signedOut()
            identity.seed = null
        }
        readAnswers += Outcome.Success(sealer.staged.values.single())
        vm.press()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    // -- B: a refusal over a write that may be out is read before it is worded --

    @Test
    fun aRefusalOverALateUnconfirmedApprovalIsReadBeforeItIsWorded() = runTest(dispatcher) {
        val vm = unansweredOnce()
        serverSays(WriteState.APPROVAL_UNCONFIRMED)
        approval = ScriptedApproval.refused(ErrorCode.RATE_LIMITED)
        vm.press()
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    // -- C: a first read lost, a second that says not taken: the same signing, in the same press --

    @Test
    fun aLostFirstReadThenNotTakenAsksTheSameSigningInTheSamePress() = runTest(dispatcher) {
        val vm = pressed()
        serverSays(WriteState.AWAITING_APPROVAL)
        approval = null
        readAnswers += Outcome.Failed(IOException("the answer was lost"))
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(approves).containsExactly("w1", "w1").inOrder()
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    // -- D: the cells the independent read found untested --

    @Test
    fun aLostFirstReadThenTakenFinishesAsTaken() = runTest(dispatcher) {
        val vm = pressed()
        serverSays(WriteState.RELAYING)
        readAnswers += Outcome.Failed(IOException("the answer was lost"))
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.avatar).isNotNull()
        assertThat(approves).hasSize(1)
    }

    @Test
    fun retryOverAPictureThatRanOutClosesTheSeal() = runTest(dispatcher) {
        val vm = pressed()
        serverSays(WriteState.EXPIRED)
        vm.press()
        assertThat(vm.state.value.expired).isTrue()
        assertThat(didntSignStore.cardsOf(TEST_PROFILE_ID)).hasSize(1)
        assertThat(rows.rows(TEST_PROFILE_ID)).isEmpty()
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun aReSentApprovalRefusedWhileUnconfirmedKeepsTheLine() = runTest(dispatcher) {
        val vm = pressed()
        approval = ScriptedApproval.refused(ErrorCode.FORBIDDEN)
        vm.press()
        assertThat(approves).hasSize(2)
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    @Test
    fun closeWhileTheRetryIsAskedStillWritesOneRow() = runTest(dispatcher) {
        retriedWhile(closed = true) {}
        theRowIsKeptAndNoCardStands()
    }

    @Test
    fun aSilentLegWithNothingApprovedReadsTodaysLineAfterOneRead() = runTest(dispatcher) {
        val vm = pressed(ScriptedApproval.lost(WriteState.AWAITING_APPROVAL))
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
        assertThat(reads).containsExactly("w1")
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
        repeat(2) { readAnswers += Outcome.Failed(ServerFaultException(listOf("boom"))) }
        vm.press()
        assertThat(approves).hasSize(1)
        theLineStandsAndCloseKeepsTheRow(vm)
    }

    private fun keyGoneInsideTheRetry(state: WriteState): AvatarFlowViewModel {
        val vm = pressed()
        serverSays(state)
        onRead = { identity.seed = null }
        vm.press()
        assertThat(approves).hasSize(1)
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
