// The picture's seal once its approval got no word back (NetworkError.md:11-:23,
// SigningAfterClose.md:43, DidntSign.md:65): the picture may still land, so nothing
// may be prepared beside it, nothing is laid as taken, and Close keeps it.

package com.cogra.feature.profile.avatar

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testProfile
import com.cogra.feature.profile.ScriptedApproval
import com.cogra.feature.profile.keptOf
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AvatarNoWordBackTest : AvatarFlowHarness() {

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private fun AvatarFlowViewModel.press() {
        seal.onSign()
        settle()
    }

    /** Framed, up, pressed, and its approval ended as [ending]. */
    private fun pressed(
        ending: ScriptedApproval = ScriptedApproval.Unheard,
        vm: AvatarFlowViewModel = viewModel(),
    ): AvatarFlowViewModel {
        approval = ending
        return startedAtSeal(vm = vm).apply { press() }
    }

    private val AvatarFlowViewModel.faultName get() = state.value.fault?.name

    // -- 1 and 2: the line, and the lock --

    @Test
    fun anUnknownOutcomeOnTheFirstPressIsNoWordBackNeverTheBug() = runTest(dispatcher) {
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.signing).isFalse()
        assertThat(laid()?.avatar).isNull()
        assertThat(rows.rows(TEST_PROFILE_ID)).isEmpty()
    }

    @Test
    fun noNewFramingPickOrSecondChangeWhileItStands() = runTest(dispatcher) {
        val vm = pressed()

        vm.seal.onNotNow()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Seal)
        vm.onCropCommitted(CropSpec(targetRatio = 1f, window = CropWindow(0f, 0f, 0.5f, 0.5f)))
        vm.onPicked("content://pick/2")
        assertThat(vm.onBack()).isFalse()
        vm.onNext()
        settle()

        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Seal)
        assertThat(vm.state.value.uri).isEqualTo("content://pick/1")
        assertThat(vm.state.value.mediaId).isEqualTo("m1")
        assertThat(media.calls).isEqualTo(1)
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    // -- 3: Retry asks the server first, and prepares nothing --

    @Test
    fun retryOverAPictureTheServerTookFinishesAsTakenAndSendsNothing() = runTest(dispatcher) {
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        serverSays(WriteState.RELAYING)
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.avatar).isNotNull()
        assertThat(approves).containsExactly("w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    /** The profile changed meanwhile, so the gesture restates other fields: the same signing is asked all the same. */
    @Test
    fun retryOverAPictureNotTakenAsksTheSameSigningEvenOverAChangedProfile() = runTest(dispatcher) {
        val vm = pressed()
        serverSays(WriteState.AWAITING_APPROVAL)
        changedElsewhere()
        approval = null
        vm.press()
        assertThat(vm.state.value.saved).isTrue()
        assertThat(approves).containsExactly("w1", "w1").inOrder()
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    @Test
    fun retryIsNeverLaidAsTakenWhileTheWriteIsOnlyUnconfirmed() = runTest(dispatcher) {
        val vm = pressed()
        changedElsewhere()
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.saved).isFalse()
        assertThat(laid()?.avatar).isNull()
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    /** The approval leaves on a Retry whose code is refused for good, the write unconfirmed: nothing is retired. */
    @Test
    fun aRefusedRetryOverAnUnconfirmedWritePreparesNothingBesideIt() = runTest(dispatcher) {
        val vm = unansweredOnce()
        approval = ScriptedApproval(
            WriteState.APPROVAL_UNCONFIRMED,
            Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "no"))),
        )
        vm.press()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(vm.faultName).isEqualTo("NoWordBack")
    }

    /** The first press read as not sent; its approval arrived late, and the profile moved. */
    @Test
    fun aLateUnconfirmedApprovalReadAfterTheProfileMovedIsNoWordBack() = runTest(dispatcher) {
        val vm = unansweredOnce()
        serverSays(WriteState.APPROVAL_UNCONFIRMED)
        changedElsewhere()
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.saved).isFalse()
        assertThat(laid()?.avatar).isNull()
        vm.seal.onLeave()
        settle()
        theOneRowReadsNoWordBack()
    }

    @Test
    fun aNewFramingOverALateUnconfirmedPicturePreparesNothingBesideIt() = runTest(dispatcher) {
        val vm = unansweredOnce()
        media.outcome = Outcome.Success(fakeUpload("m2"))
        vm.onBack()
        vm.onCropCommitted(CropSpec(targetRatio = 1f, window = CropWindow(0f, 0f, 0.5f, 0.5f)))
        vm.onNext()
        settle()
        serverSays(WriteState.APPROVAL_UNCONFIRMED)

        vm.press()

        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(vm.faultName).isEqualTo("Offline")
        assertThat(vm.state.value.locked).isFalse()
    }

    @Test
    fun retryUnderAnotherAccountAsksNothingAndTheLineStands() = runTest(dispatcher) {
        val vm = pressed()
        switchedAccount()
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        assertThat(vm.state.value.signing).isFalse()
        assertThat(approves).containsExactly("w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    // -- 4 and 5: Close keeps it, as one row --

    private suspend fun theOneRowReadsNoWordBack() {
        val row: DidntSignRow = didntSignStore.entries(TEST_PROFILE_ID).single().row
        assertThat(rows.rows(TEST_PROFILE_ID)).containsExactly(row)
        assertThat(row.kind).isEqualTo(DidntSignKind.PROFILE_CHANGE)
        assertThat(row.state).isEqualTo(DidntSignState.NO_WORD_BACK)
        assertThat((row.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        assertThat(keptOf(row)?.asset?.mediaId).isEqualTo("m1")
    }

    @Test
    fun closeWritesOneRowThatReadsNoWordBackWithItsRetry() = runTest(dispatcher) {
        val store = ViewModelStore()
        val vm = pressed(vm = stored(store))
        assertThat(vm.onBack()).isFalse()
        store.clear()
        settle()
        theOneRowReadsNoWordBack()
        assertThat(line()).isNull()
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
        pressed(vm = stored(store))
        store.clear()
        settle()
        theOneRowReadsNoWordBack()
    }

    @Test
    fun aPictureClosedWhileItSignsAndThenUnknownIsANoWordBackRow() = runTest(dispatcher) {
        writesGate = CompletableDeferred()
        val vm = pressed()
        vm.seal.onLeave()
        writesGate?.complete(Unit)
        settle()
        theOneRowReadsNoWordBack()
    }

    // -- 6: a silent leg is read once before it is worded --

    @Test
    fun aSilentApprovalTheServerHoldsUnconfirmedIsNoWordBack() = runTest(dispatcher) {
        assertThat(pressed(ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED)).faultName).isEqualTo("NoWordBack")
    }

    @Test
    fun aSilentApprovalTheServerTookFinishesAsTaken() = runTest(dispatcher) {
        val vm = pressed(ScriptedApproval.lost(WriteState.RELAYING))
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.avatar).isNotNull()
        assertThat(approves).containsExactly("w1")
    }

    // -- The coordinator's (1): the read itself gets no answer --

    @Test
    fun aSilentReadAfterASilentLegIsNoWordBackNeverThatDidntSend() = runTest(dispatcher) {
        readsUnanswered = true
        val vm = pressed(ScriptedApproval.lost(WriteState.APPROVAL_UNCONFIRMED))
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        vm.press()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        vm.seal.onLeave()
        settle()
        theOneRowReadsNoWordBack()
    }

    // -- The coordinator's (2): Retry with the key gone --

    private fun keyGoneOver(state: WriteState): AvatarFlowViewModel {
        val vm = pressed()
        assertThat(vm.faultName).isEqualTo("NoWordBack")
        serverSays(state)
        identity.seed = null
        vm.press()
        assertThat(approves).containsExactly("w1")
        assertThat(profiles.prepareCalls).isEqualTo(1)
        return vm
    }

    @Test
    fun retryWithTheKeyGoneKeepsTheLineWhileTheServerDoesNotKnow() = runTest(dispatcher) {
        assertThat(keyGoneOver(WriteState.APPROVAL_UNCONFIRMED).faultName).isEqualTo("NoWordBack")
    }

    @Test
    fun retryWithTheKeyGoneFinishesAPictureTheServerTook() = runTest(dispatcher) {
        assertThat(keyGoneOver(WriteState.RELAYING).state.value.saved).isTrue()
        assertThat(laid()?.avatar).isNotNull()
    }

    @Test
    fun theKeyNoticeStandsOnlyOnceASigningIsOwed() = runTest(dispatcher) {
        assertThat(keyGoneOver(WriteState.AWAITING_APPROVAL).faultName).isEqualTo("KeyAbsent")
    }

    // -- P3-3: the profile's read outlasted the account --

    /** A row never keeps the fields of the account that arrived while the profile was read. */
    @Test
    fun aProfileReadUnderAnotherAccountIsNeverKeptOnTheRow() = runTest(dispatcher) {
        val vm = startedAtSeal()
        val gate = CompletableDeferred<Unit>().also { profiles.mineGate = it }
        vm.press()
        vm.seal.onLeave()
        settle()
        switchedAccount()
        profiles.mine = Outcome.Success(testProfile(id = "p-b", handle = "b", displayName = "B", bio = "B's bio"))
        gate.complete(Unit)
        settle()

        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(keptOf(row)?.sent).isNull()
        assertThat(keptOf(row)?.profileId).isNull()
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /** Pressed once, the server taking the first leg while its answer is lost: today's line. */
    private fun unansweredOnce(): AvatarFlowViewModel {
        submitAnswersLost = 1
        return startedAtSeal().apply {
            press()
            assertThat(faultName).isEqualTo("Offline")
        }
    }

    private fun changedElsewhere() {
        profiles.mine = Outcome.Success(
            testProfile(id = TEST_PROFILE_ID, handle = "jakob", displayName = "Jakob", bio = "New elsewhere"),
        )
    }
}
