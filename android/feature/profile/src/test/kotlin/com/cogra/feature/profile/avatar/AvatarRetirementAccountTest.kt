// A retirement of the picture's first signing lets go of the pressing account's
// material, or of nothing (auth.md "Multi-account device custody"): the wait for
// the row's writes can outlast the account that pressed, and the device's custody
// is always the active account's. While the material stands, the row holds the
// signing it belongs to, never a fresh one beside it (DidntSign.md:33).

package com.cogra.feature.profile.avatar

import com.cogra.domain.Outcome
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.testProfile
import com.cogra.feature.profile.ProfileSealFault
import com.cogra.feature.profile.keptOf
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class AvatarRetirementAccountTest : AvatarFlowHarness() {

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private fun AvatarFlowViewModel.press() {
        seal.onSign()
        settle()
    }

    private suspend fun row() = rows.rows(TEST_PROFILE_ID).single()

    /** The one write the first press staged. */
    private fun first(): String = sealer.staged.keys.first()

    /** Pressed once, the server taking the signing's first leg while its answer is lost. */
    private fun unansweredOnce(vm: AvatarFlowViewModel): AvatarFlowViewModel {
        submitAnswersLost = 1
        vm.press()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)
        assertThat(identity.handshakes).containsKey(first())
        return vm
    }

    /** The seal whose opening read of the profile got no answer: a Close reads it to name the row. */
    private fun startedUnnamed(): AvatarFlowViewModel {
        val standing = profiles.mine
        profiles.mine = Outcome.Failed(IOException("down"))
        return startedAtSeal().also { profiles.mine = standing }
    }

    /** The profile changed from another device: the unsigned write is superseded there. */
    private fun changedElsewhere() {
        sealer.staged[first()] = sealer.staged.getValue(first()).copy(state = WriteState.EXPIRED)
        profiles.mine = Outcome.Success(
            testProfile(id = TEST_PROFILE_ID, handle = "jakob", displayName = "Jakob", bio = "New elsewhere"),
        )
    }

    /**
     * Pressed again and closed while the first signing is asked: writing the row
     * down holds the row's writes for as long as its name is read, and the
     * retirement waits on them until [duringTheWait] ran and the name came.
     */
    private fun retiredWhileTheRowIsWritten(duringTheWait: () -> Unit) {
        val vm = unansweredOnce(startedUnnamed())
        changedElsewhere()
        val asked = CompletableDeferred<Unit>().also { writesGate = it }
        vm.press()
        val named = CompletableDeferred<Unit>().also { profiles.mineGate = it }
        vm.seal.onLeave()
        settle()
        asked.complete(Unit)
        settle()
        assertThat(identity.handshakes).containsKey(first())
        duringTheWait()
        named.complete(Unit)
        settle()
    }

    @Test
    fun anAccountChangedDuringTheWaitKeepsTheMaterialAndTheRowThatAsksIt() = runTest(dispatcher) {
        retiredWhileTheRowIsWritten(duringTheWait = ::switchedAccount)

        assertWithMessage("prepares sent").that(profiles.prepareCalls).isEqualTo(1)
        assertThat(identity.handshakes).containsKey(first())
        val row = row()
        assertThat(row.state).isEqualTo(DidntSignState.FAILED)
        assertThat((row.retry as DidntSignRetry.Staged).writeIds).containsExactly(first())
    }

    // The same wait with the account unchanged: the first signing goes, and the fresh one is the row's.
    @Test
    fun aRetirementThatWaitedLetsGoAndSignsAfresh() = runTest(dispatcher) {
        profiles.prepareOutcome = null
        retiredWhileTheRowIsWritten(duringTheWait = { profiles.prepareOutcome = Outcome.Failed(IOException("down")) })

        assertThat(profiles.prepareCalls).isEqualTo(2)
        assertThat(identity.handshakes).doesNotContainKey(first())
        assertThat(row().retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        assertThat(keptOf(row())?.sent?.bio).isEqualTo("New elsewhere")
    }

    @Test
    fun anAccountChangedAsTheMaterialGoesPreparesNothingForTheOther() = runTest(dispatcher) {
        val custody = object : IdentityStore by identity {
            override suspend fun clearHandshake(stagedWriteId: String) {
                identity.clearHandshake(stagedWriteId)
                switchedAccount()
            }
        }
        val vm = unansweredOnce(startedAtSeal(vm = viewModel(custody)))
        changedElsewhere()

        vm.press()

        assertThat(identity.handshakes).doesNotContainKey(first())
        assertWithMessage("prepares sent").that(profiles.prepareCalls).isEqualTo(1)
        assertThat(vm.state.value.saved).isFalse()
    }

    @Test
    fun anAccountChangedAsTheProfileIsReadPreparesNothingForTheOther() = runTest(dispatcher) {
        val vm = startedAtSeal()
        val read = CompletableDeferred<Unit>().also { profiles.mineGate = it }
        vm.press()

        switchedAccount()
        read.complete(Unit)
        settle()

        assertWithMessage("prepares sent").that(profiles.prepareCalls).isEqualTo(0)
        assertThat(vm.state.value.saved).isFalse()
    }

    // -- Not retired: the row keeps asking the first signing (SealSigning.md:31) --

    @Test
    fun aFirstSigningThatCannotBeReadStaysTheClosedSealsRow() = runTest(dispatcher) {
        val vm = unansweredOnce(startedAtSeal())
        changedElsewhere()
        readsUnanswered = true
        closedDuringTheProfileRead(vm)

        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat((row().retry as DidntSignRetry.Staged).writeIds).containsExactly(first())
        assertThat(identity.handshakes).containsKey(first())
    }

    @Test
    fun aKeyGoneFromTheDeviceKeepsTheFirstSigningTheClosedSealsRow() = runTest(dispatcher) {
        val vm = unansweredOnce(startedAtSeal())
        closedDuringTheProfileRead(vm) { identity.seed = null }

        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat((row().retry as DidntSignRetry.Staged).writeIds).containsExactly(first())
    }

    /** Pressed again and closed while that press reads the profile, [meanwhile] before the answer. */
    private fun closedDuringTheProfileRead(vm: AvatarFlowViewModel, meanwhile: () -> Unit = {}) {
        val read = CompletableDeferred<Unit>().also { profiles.mineGate = it }
        vm.press()
        vm.seal.onLeave()
        settle()
        meanwhile()
        read.complete(Unit)
        settle()
    }
}
