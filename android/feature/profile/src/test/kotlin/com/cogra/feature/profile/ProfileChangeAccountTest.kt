package com.cogra.feature.profile

import com.cogra.domain.Outcome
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
        // signed nothing: it is A's failed line, standing under A's head again
        // (Profile.md:101, "until Retry or the next change" — a switch is neither).
        assertThat(line()).isNull()
        switchTo(TEST_PROFILE_ID)
        assertThat(line()).isInstanceOf(ProfileChangeLine.Failed::class.java)
    }

    @Test
    fun aRetryHeldPastASwitchDoesNothing() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onBack()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        val failed = line() as ProfileChangeLine.Failed
        assertThat(writes.submits).hasSize(1)

        // The line goes at the switch; its Retry, held by a composition, is pressed under B.
        switchTo("account-b")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(line()).isNull()
        writes.submitGate = null
        writes.submitOutcome = null
        failed.retry()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(writes.submits).hasSize(1)
        assertThat(signedProfile.laid.value).isNull()

        // Back on A the line stands again (Profile.md:101: a switch is neither Retry
        // nor the next change), and its Retry signs once, under A, the same preparation.
        switchTo(TEST_PROFILE_ID)
        dispatcher.scheduler.advanceUntilIdle()
        val again = line() as ProfileChangeLine.Failed
        again.retry()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(writes.submits).hasSize(2)
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(line()).isNull()
        assertThat(signedProfile.laid.value).isNotNull()
    }

    @Test
    fun aFailedLineIsHiddenUnderAnotherAccountAndStandsAgainUnderItsOwn() = runTest(dispatcher) {
        writes.submitGate = CompletableDeferred()
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onBack()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(line()).isInstanceOf(ProfileChangeLine.Failed::class.java)

        switchTo("account-b")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(line()).isNull()
        switchTo(null)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(line()).isNull()
        switchTo(TEST_PROFILE_ID)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(line()).isInstanceOf(ProfileChangeLine.Failed::class.java)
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
