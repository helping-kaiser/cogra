package com.cogra.feature.profile

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.profile.Setting
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

/**
 * Save asks the server to prepare the change, and the seal signs that one
 * preparation (ProfileEdit.md:53-61, jakob 2026-12-10). Every preparation that
 * passes spends one unit of the server's rate limit, kept also when nothing is
 * signed, so the commit, its Retry and the head's Retry never prepare again.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ProfileEditSaveAsksTest : ProfileEditHarness() {

    @Test
    fun saveAsksTheServerToPrepareAndTheSealOpensSigningNothing() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        assertThat(vm.state.value.preparing).isTrue()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(profiles.lastUpdate).isEqualTo(Triple("Jakob", "Hello", null))
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.preparing).isFalse()
        // Nothing is signed before the seal's own commit.
        assertThat(writes.submits).isEmpty()
        assertThat(vm.state.value.saved).isFalse()
    }

    @Test
    fun aSecondSavePressWhileThePreparationRunsAsksNothingMore() = runTest(dispatcher) {
        profiles.prepareGate = CompletableDeferred()
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSubmit()
        profiles.prepareGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
    }

    /** Each preparation that passes spends one unit of the rate limit: the commit signs it, never a second. */
    @Test
    fun theSealSignsWhatSavePreparedAndPreparesNothing() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(writes.submits).isEmpty()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(writes.submits).containsExactly("w1")
        assertThat(vm.state.value.saved).isTrue()
    }

    @Test
    fun theWriteRuleAtSaveStandsOnSaveDimsItAndNeverOpensTheSeal() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        val s = vm.state.value
        assertThat(s.writeRuleRefused).isTrue()
        assertThat(s.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(s.fault).isNull()
        assertThat(s.canSubmit).isFalse()
        assertThat(writes.submits).isEmpty()

        // Dimmed: a press asks nothing.
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    /** ProfileEdit.md:61: the line and the dimmed Save stand until the next staged change, which gets one fresh try. */
    @Test
    fun theNextStagedChangeEndsTheWriteRulesLineAndGetsOneFreshTry() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.writeRuleRefused).isTrue()

        // A value that did not move stages nothing and keeps the line.
        vm.onBioChange("Hello")
        assertThat(vm.state.value.writeRuleRefused).isTrue()

        vm.onWebsiteChange("https://ada.example")
        assertThat(vm.state.value.writeRuleRefused).isFalse()
        assertThat(vm.state.value.canSubmit).isTrue()
        profiles.prepareOutcome = null
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(2)
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
    }

    @Test
    fun aPictureChangeIsAStagedChangeThatEndsTheWriteRulesLine() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarCleared()
        assertThat(vm.state.value.writeRuleRefused).isFalse()
    }

    /** The next opening of the edit gets one fresh try too (ProfileEdit.md:61): nothing is remembered. */
    @Test
    fun theNextOpeningOfTheEditRemembersNoRefusal() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule")))
        val first = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        first.onBioChange("Hello")
        first.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(first.state.value.writeRuleRefused).isTrue()

        val again = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        again.onBioChange("Hello")
        assertThat(again.state.value.writeRuleRefused).isFalse()
        assertThat(again.state.value.canSubmit).isTrue()
    }

    /**
     * Save prepared, the seal closed without signing, the form edited, Save again:
     * the second preparation is what the seal signs (the server supersedes the
     * unsigned first at that preparation), and the first is never signed.
     */
    @Test
    fun aSealLeftUnsignedThenAnEditedSaveSignsOnlyTheNewPreparation() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.seal.onBack()).isTrue()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)

        vm.onBioChange("Hello again")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(2)
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(writes.submits).containsExactly("w2")
        assertThat(profiles.prepareCalls).isEqualTo(2)
        assertThat(laid()?.bio).isEqualTo(Setting("Hello again"))
    }

    /**
     * The process dies between Save and Sign: the edit opens again with nothing
     * staged and nothing prepared (ProfileEdit.md:51). Its commit cannot sign the
     * lost preparation, and nothing is prepared until Save is pressed again.
     */
    @Test
    fun aProcessDeathBetweenSaveAndSignLeavesNothingToSign() = runTest(dispatcher) {
        val store = ViewModelStore()
        val vm = storedViewModel(store)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        store.clear()

        val reborn = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(reborn.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(reborn.state.value.anythingStaged).isFalse()
        reborn.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(writes.submits).isEmpty()
        assertThat(line()).isNull()
    }

    @Test
    fun aFormMovedWhileThePreparationRanOpensNoSeal() = runTest(dispatcher) {
        profiles.prepareGate = CompletableDeferred()
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello, later")
        profiles.prepareGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
        assertThat(vm.state.value.preparing).isFalse()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(writes.submits).isEmpty()
    }

    /** No answer at Save's own preparation: the seal's fault line, and its Retry prepares this change once. */
    @Test
    fun noAnswerAtSavesPreparationIsTheSealsFaultLineAndItsRetryPreparesOnce() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Seal)
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)

        profiles.prepareOutcome = null
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(2)
        assertThat(vm.state.value.saved).isTrue()
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
    }
}
