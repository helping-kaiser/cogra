// The profile edit's seal once its approval got no word back (NetworkError.md:11-:23,
// SigningAfterClose.md:43, DidntSign.md:65): the change may still land, so the seal
// stays locked, its Retry asks the server and signs nothing twice, and Close keeps it.

package com.cogra.feature.profile

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.profile.Setting
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileEditNoWordBackTest : ProfileEditHarness() {

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    /** A bio typed, Save's preparation passed, the commit pressed and its approval ended as [ending]. */
    private fun pressed(
        ending: ScriptedApproval = ScriptedApproval.Unheard,
        vm: ProfileEditViewModel = viewModel(),
    ): ProfileEditViewModel {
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

    // -- 1 and 2: the line, and the lock --

    @Test
    fun anUnknownOutcomeOnTheFirstPressIsNoWordBackNeverTheBug() = runTest(dispatcher) {
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.signing).isFalse()
        assertThat(signedProfile.laid.value).isNull()
        assertThat(rowsOf()).isEmpty()
    }

    @Test
    fun noSecondChangeCanBePreparedWhileItStands() = runTest(dispatcher) {
        val vm = pressed()

        vm.seal.onNotNow()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.seal.onBack()).isFalse()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        vm.onSubmit()
        settle()

        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(writes.submits).containsExactly("w1")
    }

    // -- 3: Retry asks the server first, and signs no second act --

    @Test
    fun retryOverAChangeTheServerTookFinishesAsTakenAndSendsNothing() = runTest(dispatcher) {
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        writes.serverSays(WriteState.RELAYING)

        vm.retry()

        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
        assertThat(writes.reads).isNotEmpty()
        assertThat(writes.approves).containsExactly("w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
        // Taken on the open seal: leaving it then writes nothing down.
        vm.seal.onLeave()
        settle()
        assertThat(entriesOf()).isEmpty()
    }

    @Test
    fun retryOverAChangeNotTakenAsksTheSameSigningAgain() = runTest(dispatcher) {
        val vm = pressed()
        writes.serverSays(WriteState.AWAITING_APPROVAL)
        writes.approval = null
        writes.approveGate = CompletableDeferred()

        vm.seal.onSign()
        settle()
        // The line stands while the Retry is asked; the page swaps in the label past 200ms.
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.signing).isTrue()
        writes.approveGate?.complete(Unit)
        settle()

        assertThat(vm.state.value.saved).isTrue()
        assertThat(vm.state.value.fault).isNull()
        assertThat(writes.submits).containsExactly("w1")
        assertThat(writes.approves).containsExactly("w1", "w1").inOrder()
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun retryAnsweredTheSameWayKeepsTheLine() = runTest(dispatcher) {
        val vm = pressed()
        vm.retry()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun retryOverAChangeThatRanOutClosesTheSeal() = runTest(dispatcher) {
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        writes.serverSays(WriteState.EXPIRED)
        vm.retry()
        assertThat(vm.state.value.expired).isTrue()
        assertThat(profileChangeCard()).isNotNull()
        assertThat(rowsOf()).isEmpty()
    }

    @Test
    fun retryUnderAnotherAccountAsksNothingAndTheLineStands() = runTest(dispatcher) {
        val vm = pressed()
        val asked = writes.reads.size
        switchTo("account-b")

        vm.retry()

        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.signing).isFalse()
        assertThat(writes.reads).hasSize(asked)
        vm.seal.onLeave()
        settle()
        assertThat(rowsOf("account-b")).isEmpty()
        assertThat(rowsOf().map { it.state }).containsExactly(DidntSignState.NO_WORD_BACK)
    }

    // -- 4 and 5: Close keeps it, as one row --

    private suspend fun theOneRowReadsNoWordBack() {
        val row = entriesOf().single().row
        assertThat(rowsOf()).containsExactly(row)
        assertThat(row.kind).isEqualTo(DidntSignKind.PROFILE_CHANGE)
        assertThat(row.state).isEqualTo(DidntSignState.NO_WORD_BACK)
        assertThat(row.name).isEqualTo("Jakob")
        assertThat((row.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        assertThat(keptOf(row)?.sent?.bio).isEqualTo("Hello")
    }

    @Test
    fun closeWritesOneRowThatReadsNoWordBackWithItsRetry() = runTest(dispatcher) {
        val store = ViewModelStore()
        val vm = pressed(vm = storedViewModel(store))
        assertThat(vm.seal.onBack()).isFalse()
        // The route pops: the entry's ViewModel is cleared after Close.
        store.clear()
        settle()
        theOneRowReadsNoWordBack()
        assertThat(line()).isNull()
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun theXWritesTheSameOneRow() = runTest(dispatcher) {
        val vm = pressed()
        vm.seal.onLeave()
        settle()
        theOneRowReadsNoWordBack()
    }

    @Test
    fun aSealClearedWhileItStandsWritesTheRowToo() = runTest(dispatcher) {
        val store = ViewModelStore()
        pressed(vm = storedViewModel(store))
        store.clear()
        settle()
        theOneRowReadsNoWordBack()
    }

    @Test
    fun closeWhileTheRetryIsAskedStillWritesOneRow() = runTest(dispatcher) {
        val vm = pressed()
        writes.approveGate = CompletableDeferred()
        vm.seal.onSign()
        settle()
        vm.seal.onBack()
        settle()
        writes.approveGate?.complete(Unit)
        settle()
        theOneRowReadsNoWordBack()
    }

    @Test
    fun aChangeClosedWhileItSignsAndThenUnknownIsANoWordBackRow() = runTest(dispatcher) {
        writes.approveGate = CompletableDeferred()
        val vm = pressed()
        vm.seal.onBack()
        writes.approveGate?.complete(Unit)
        settle()
        theOneRowReadsNoWordBack()
    }

    // -- 6: a silent leg is read once before it is worded --

    @Test
    fun aSilentApprovalTheServerHoldsUnconfirmedIsNoWordBack() = runTest(dispatcher) {
        val vm = pressed(ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED))
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(writes.reads).containsExactly("w1")
    }

    @Test
    fun aSilentApprovalTheServerTookFinishesAsTaken() = runTest(dispatcher) {
        val vm = pressed(ScriptedApproval.lost(WriteState.RELAYING))
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
        assertThat(writes.approves).containsExactly("w1")
    }

    @Test
    fun aSilentLegWithNothingApprovedReadsTodaysLineAfterOneRead() = runTest(dispatcher) {
        val vm = pressed(ScriptedApproval.lost(WriteState.AWAITING_APPROVAL))
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(writes.reads).containsExactly("w1")
        // Nothing may land: Back steps to the edit as before.
        assertThat(vm.seal.onBack()).isTrue()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
    }

    // -- The coordinator's (1): the read itself gets no answer --

    @Test
    fun aSilentReadAfterASilentLegIsNoWordBackNeverThatDidntSend() = runTest(dispatcher) {
        writes.readsUnanswered = true
        val vm = pressed(ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED))
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        vm.retry()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        vm.seal.onBack()
        settle()
        theOneRowReadsNoWordBack()
    }

    // -- The coordinator's (2): Retry with the key gone --

    private fun keyGoneOver(state: WriteState): ProfileEditViewModel {
        val vm = pressed()
        writes.serverSays(state)
        identity.seed = null
        vm.retry()
        return vm
    }

    @Test
    fun retryWithTheKeyGoneKeepsTheLineWhileTheServerDoesNotKnow() = runTest(dispatcher) {
        val vm = keyGoneOver(WriteState.APPROVAL_UNCONFIRMED)
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(writes.reads).isNotEmpty()
        assertThat(writes.approves).containsExactly("w1")
        vm.seal.onBack()
        settle()
        theOneRowReadsNoWordBack()
    }

    @Test
    fun retryWithTheKeyGoneFinishesAChangeTheServerTook() = runTest(dispatcher) {
        val vm = keyGoneOver(WriteState.RELAYING)
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
    }

    @Test
    fun theKeyNoticeStandsOnlyOnceASigningIsOwed() = runTest(dispatcher) {
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        writes.serverSays(WriteState.AWAITING_APPROVAL)
        identity.seed = null
        vm.retry()
        assertThat(vm.faultName).isEqualTo("KeyAbsent")
        assertThat(writes.approves).containsExactly("w1")
        assertThat(rowsOf(TEST_PROFILE_ID)).isEmpty()
    }
}
