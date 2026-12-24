// The row of a picture's change whose seal was pressed again after a fault, and
// then closed. While the first signing can still be taken, the row's Retry asks
// that same one (SealSigning.md:31); once this device has retired it, the row
// holds what a fresh signing needs and never the retired write, which would
// answer its Retry with the same failure for ever (DidntSign.md:33).

package com.cogra.feature.profile.avatar

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.testProfile
import com.cogra.feature.profile.ProfileSealFault
import com.cogra.feature.profile.keptOf
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class AvatarRetiredAttemptRowTest : AvatarFlowHarness() {

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    /** Pressed once, the server taking the signing's first leg while its answer is lost. */
    private fun unansweredOnce(): AvatarFlowViewModel {
        submitAnswersLost = 1
        val vm = startedAtSeal()
        vm.seal.onSign()
        settle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)
        return vm
    }

    /** The profile changed from another device: the unsigned write is superseded there. */
    private fun changedElsewhere() {
        val id = sealer.staged.keys.single()
        sealer.staged[id] = sealer.staged.getValue(id).copy(state = WriteState.EXPIRED)
        profiles.mine = Outcome.Success(
            testProfile(id = TEST_PROFILE_ID, handle = "jakob", displayName = "Jakob", bio = "New elsewhere"),
        )
    }

    /** Retry, then Close while the fresh prepare is on its way, which then ends as [prepare] says. */
    private fun retriedAndClosed(prepare: Outcome<List<PreparedWriteView>>) {
        val vm = unansweredOnce()
        changedElsewhere()
        profiles.prepareOutcome = prepare
        val gate = CompletableDeferred<Unit>().also { profiles.prepareGate = it }
        vm.seal.onSign()
        settle()
        assertThat(profiles.prepareCalls).isEqualTo(2)
        vm.seal.onLeave()
        settle()
        gate.complete(Unit)
        settle()
    }

    private suspend fun row(): DidntSignRow = rows.rows(TEST_PROFILE_ID).single()

    /** The plain row of a change with nothing staged, keeping the profile as it stands now. */
    private suspend fun rowSignsAfresh() {
        val row = row()
        assertThat(row.state).isEqualTo(DidntSignState.FAILED)
        assertThat(row.retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        assertThat(keptOf(row)?.sent?.bio).isEqualTo("New elsewhere")
        assertThat(keptOf(row)?.asset?.mediaId).isEqualTo("m1")
        assertThat(didntSignStore.cardsOf(TEST_PROFILE_ID)).isEmpty()
    }

    @Test
    fun aRetiredSigningWhoseFreshPrepareIsRefusedLeavesARowThatSignsAfresh() = runTest(dispatcher) {
        retriedAndClosed(Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "no", field = listOf("input")))))
        rowSignsAfresh()
    }

    // The change did not run out: nothing of it stands on the server, so no card says it did.
    @Test
    fun aRetiredSigningWhoseFreshPrepareIsUnansweredLeavesItsRowAndNoCard() = runTest(dispatcher) {
        retriedAndClosed(Outcome.Failed(IOException("down")))
        rowSignsAfresh()
    }

    // Closed while the first signing is still being asked: its entry, written with that signing, lets it go.
    @Test
    fun anEntryWrittenBeforeTheSigningWasRetiredLetsItGo() = runTest(dispatcher) {
        val vm = unansweredOnce()
        val first = sealer.staged.keys.single()
        changedElsewhere()
        profiles.prepareOutcome = Outcome.Failed(IOException("down"))
        val gate = CompletableDeferred<Unit>().also { writesGate = it }
        vm.seal.onSign()
        settle()
        vm.seal.onLeave()
        settle()
        val entry = didntSignStore.entries(TEST_PROFILE_ID).single().row
        assertThat((entry.retry as DidntSignRetry.Staged).writeIds).containsExactly(first)

        gate.complete(Unit)
        settle()

        rowSignsAfresh()
    }

    // SealSigning.md:31: still to be taken, it is the one the row asks.
    @Test
    fun aSigningStillAskedWhenTheSealClosesStaysTheRowsOwn() = runTest(dispatcher) {
        submitOutcome = Outcome.Failed(IOException("down"))
        val vm = startedAtSeal()
        vm.seal.onSign()
        settle()
        val first = sealer.staged.keys.single()
        val gate = CompletableDeferred<Unit>().also { writesGate = it }
        vm.seal.onSign()
        settle()
        vm.seal.onLeave()
        settle()
        gate.complete(Unit)
        settle()

        assertThat(profiles.prepareCalls).isEqualTo(1)
        val retry = rows.rows(TEST_PROFILE_ID).single().retry
        assertThat((retry as DidntSignRetry.Staged).writeIds).containsExactly(first)
    }
}
