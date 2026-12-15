package com.cogra.feature.profile

import com.cogra.domain.Outcome
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

/**
 * The account boundary and the key: a change Save prepared signs only for the
 * account it was prepared for and that pressed, its line bound to that account
 * (Profile.md:101; auth.md "Multi-account device custody"), and a device without
 * the key signs nothing (ProfileEditSeal.md:65).
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ProfileChangeAccountTest : ProfileEditHarness() {

    @Test
    fun aChangePreparedForOneAccountNeverSignsForAnother() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)

        switchTo("account-b")
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        // Prepared for A, pressed under B: nothing is signed or relayed.
        assertThat(writes.submits).isEmpty()
        assertThat(signedProfile.laid.value).isNull()
        assertThat(vm.state.value.signing).isFalse()
        assertThat(line()).isNull()
    }

    @Test
    fun aPressWithNoAccountActiveSignsNothing() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        switchTo(null)
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(writes.submits).isEmpty()
        assertThat(vm.state.value.signing).isFalse()
    }

    /**
     * Save's preparation got no answer, so the seal's Retry prepares; a switch
     * while that preparation runs stops the act before it signs.
     */
    @Test
    fun aSwitchWhileTheRetrysPreparationRunsSignsNothingForTheOtherAccount() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)

        profiles.prepareOutcome = null
        profiles.prepareGate = CompletableDeferred()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onBack()

        switchTo("account-b")
        profiles.prepareGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        // The prepare answered, the signing never ran: nothing relays.
        assertThat(profiles.prepareCalls).isEqualTo(2)
        assertThat(writes.submits).isEmpty()
        assertThat(signedProfile.laid.value).isNull()
        // Nothing is drawn under B's head. Stopped by the owner guard, the act
        // signed nothing: it is A's row, standing under A alone (SignOutConfirm.md:41).
        // Stopped before its staging was written, it keeps the change itself: its
        // Retry reads the server first and adopts the batch the prepare staged.
        assertThat(line()).isNull()
        assertThat(rowsOf("account-b")).isEmpty()
        val row = rowsOf().single()
        assertThat(row.retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        switchTo(TEST_PROFILE_ID)
        assertThat(line()).isNull()
    }

    @Test
    fun aClosedChangesRowStandsUnderTheAccountThatPressedItAlone() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onBack()
        // The wait stands under A's head only.
        switchTo("account-b")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(line()).isNull()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(rowsOf("account-b")).isEmpty()
        assertThat(rowsOf().map { it.kind }).containsExactly(DidntSignKind.PROFILE_CHANGE)
        assertThat(writes.submits).hasSize(1)
        switchTo(TEST_PROFILE_ID)
        dispatcher.scheduler.advanceUntilIdle()
        // No line under A's head either: the row is the change's only place (Profile.md:127).
        assertThat(line()).isNull()
    }

    @Test
    fun aSwitchWhileItSignsConfirmsNothingToTheOtherAccount() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        val landed = mutableListOf<Unit>()
        backgroundScope.launch { changes.landed.collect { landed += it } }
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onBack()
        // B arrives while A's change signs: never B's snackbar.
        writes.submitGate?.complete(Unit)
        switchTo("account-b")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(landed).isEmpty()
        assertThat(line()).isNull()
    }

    // -- THE KEY NOT ON THIS DEVICE (ProfileEditSeal.md:65-:67) --

    @Test
    fun aPressWithoutTheKeyIsTheKeyNoticeAndSignsNothing() = runTest(dispatcher) {
        identity.seed = null
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.KeyAbsent)
        assertThat(vm.state.value.signing).isFalse()
        // Save prepared; the press found no key and signed nothing.
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(writes.submits).isEmpty()
        assertThat(signedProfile.laid.value).isNull()

        // Not now: the seal as it stood before the press, nothing kept or signed.
        vm.seal.onNotNow()
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.bio).isEqualTo("Hello")

        // The key restored, the same press signs what Save prepared, preparing nothing.
        identity.seed = actor.seed()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(vm.state.value.saved).isTrue()
    }

    /** The key goes while a Retry's preparation runs: the signer finds none, and nothing is signed. */
    @Test
    fun aKeyGoneBeforeTheSigningIsTheKeyNoticeNotACrash() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        profiles.prepareOutcome = null
        profiles.prepareGate = CompletableDeferred()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        identity.seed = null
        profiles.prepareGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.KeyAbsent)
        assertThat(writes.submits).isEmpty()
        assertThat(signedProfile.laid.value).isNull()
    }
}
