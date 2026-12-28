package com.cogra.feature.profile

import androidx.lifecycle.viewModelScope
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.signing.KnownMedia
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

/**
 * The edit's change closed while it signs (ProfileEditSeal.md:77-87;
 * SigningAfterClose.md:47-55; seam 650 point 1), and what a row keeps.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ProfileChangeRowsTest : ProfileEditHarness() {

    private fun ProfileEditViewModel.closedWhileItSigns() {
        writes.submitGate = CompletableDeferred()
        onBioChange("Hello")
        save()
        dispatcher.scheduler.advanceUntilIdle()
        seal.onBack()
        viewModelScope.cancel()
        dispatcher.scheduler.advanceUntilIdle()
    }

    @Test
    fun closeWritesTheInFlightEntryWithItsStagedWritesBeforeAnyAnswer() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.closedWhileItSigns()

        val entry = entriesOf().single().row
        assertThat(entry.state).isEqualTo(DidntSignState.IN_FLIGHT)
        // Staged at Save: written down with the ids its Retry would ask again.
        assertThat((entry.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")
        // No row yet: the door card counts nothing in flight.
        assertThat(rowsOf()).isEmpty()
    }

    @Test
    fun aClosedChangeTakenLeavesNoEntryNoRowAndConfirmsOnTheProfile() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.closedWhileItSigns()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entriesOf()).isEmpty()
        assertThat(line()).isNull()
    }

    /** ProfileEditSeal.md:87: expired after Close — the feed's card, NEVER a row. */
    @Test
    fun aClosedChangeThatExpiredRaisesYourProfileChangeDidntLandAndIsNeverARow() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Refused(listOf(UserError(ErrorCode.STAGED_WRITE_EXPIRED, "gone")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.closedWhileItSigns()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entriesOf()).isEmpty()
        assertThat(line()).isNull()
        assertThat(profileChangeCard()).isNotNull()
        // Never another account's card.
        switchTo("account-b")
        assertThat(profileChangeCard()).isNull()
    }

    /**
     * ProfileEditSeal.md:87: an expiry on the OPEN seal closes it and the feed's card
     * stands, NEVER the bug notice and NEVER a row. Mutation: Expired read as Bug again,
     * or the open seal's settle returning before the card.
     */
    @Test
    fun anExpiryOnTheOpenSealClosesItAndRaisesTheCardNeverTheBugNotice() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Refused(listOf(UserError(ErrorCode.STAGED_WRITE_EXPIRED, "gone")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.expired).isTrue()
        assertThat(vm.state.value.fault).isNull()
        assertThat(entriesOf()).isEmpty()
        assertThat(profileChangeCard()).isNotNull()
        switchTo("account-b")
        assertThat(profileChangeCard()).isNull()
    }

    @Test
    fun aRefusalAfterCloseIsARowAndNeverYouCantSignRightNowUnderTheHead() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.closedWhileItSigns()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(line()).isNull()
        assertThat(rowsOf().single().state).isEqualTo(DidntSignState.FAILED)
    }

    // DidntSign.md:57, :65 (jakob 2026-12-11; round 88): a closed change whose
    // approval left and got no word back is asked after once; the row reads so.
    @Test
    fun aClosedChangeWhoseApprovalGotNoWordBackIsARowReadingSo() = runTest(dispatcher) {
        writes.approvalLost = true
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.closedWhileItSigns()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(line()).isNull()
        assertThat(rowsOf().single().state).isEqualTo(DidntSignState.NO_WORD_BACK)
    }

    // An approval answered by a server fault decides nothing: the write is asked after all the same.
    @Test
    fun aClosedChangeWhoseApprovalMetAServerFaultIsAskedAfterToo() = runTest(dispatcher) {
        writes.approvalLost = true
        writes.approvalFault = ServerFaultException(listOf("boom"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.closedWhileItSigns()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(rowsOf().single().state).isEqualTo(DidntSignState.NO_WORD_BACK)
    }

    // A closed change that failed before its approval left is known not to have gone
    // through: the write still waits on the server, the plain row (DidntSign.md:39).
    @Test
    fun aClosedChangeWhoseSubmitGotNoAnswerIsAPlainRow() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.closedWhileItSigns()
        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(rowsOf().single().state).isEqualTo(DidntSignState.FAILED)
    }

    @Test
    fun aFailureWhileTheSealIsOpenStaysOnTheSealAndWritesNothingDown() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)
        assertThat(entriesOf()).isEmpty()
    }

    // -- A NEWER CHANGE TAKES THE OLDER ROWS WITH IT (jakob 2026-12-15) --

    @Test
    fun anOlderClosedChangeStillSigningWhenANewerIsPressedNeverBecomesARow() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.closedWhileItSigns()
        assertThat(entriesOf()).hasSize(1)

        val seed = ProfileChangeSeed("Jakob", DidntSignMark.Person("jakob", null))
        val stillSigning = CompletableDeferred<ProfileChangeOutcome>()
        TestScope(dispatcher).launch { changes.sign({ seed }) { _, _ -> stillSigning.await() } }
        dispatcher.scheduler.advanceUntilIdle()
        // The press took the older change's entry at once.
        assertThat(entriesOf()).isEmpty()

        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entriesOf()).isEmpty()
        assertThat(profileChangeCard()).isNull()
    }

    /**
     * The older change is written down only AFTER a newer press elsewhere
     * (kept with the rows, read by this process from the store): when it
     * settles not through, it still never becomes a row.
     */
    @Test
    fun anOlderChangeWrittenDownAfterANewerPressSettlesIntoNoRow() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        writes.submitGate = CompletableDeferred()
        vm.onBioChange("Hello")
        vm.save()
        dispatcher.scheduler.advanceUntilIdle()
        rows.supersede(TEST_PROFILE_ID, DidntSignKind.PROFILE_CHANGE, System.currentTimeMillis() + 60_000)
        vm.seal.onBack()
        vm.viewModelScope.cancel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entriesOf().single().row.state).isEqualTo(DidntSignState.IN_FLIGHT)

        writes.submitGate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entriesOf()).isEmpty()
    }

    // -- What a row keeps (ProfileChangeKept) --

    @Test
    fun theKeptChangeRoundTripsAndAnotherShapeIsNoRetry() {
        val kept = ProfileChangeKept(
            pictureOnly = true,
            profileId = TEST_PROFILE_ID,
            sent = SentProfile("Jakob", null, "https://x.test", MediaFieldUpdate.Set("m1")),
            picture = ProcessedPicture(byteArrayOf(9, 8, 7), 10, 20),
            asset = KeptAsset("m1", "https://media/m1", KnownMedia("aa", "bb", "image/webp")),
        )
        assertThat(ProfileChangeKept.of(kept.content())).isEqualTo(kept)
        val bare = ProfileChangeKept(false, null, null, null, null)
        assertThat(ProfileChangeKept.of(bare.content())).isEqualTo(bare)
        // Another version, another feeder, or bytes this build cannot read: nothing.
        val content = kept.content()
        assertThat(ProfileChangeKept.of(content.copyAs(version = 2))).isNull()
        assertThat(ProfileChangeKept.of(content.copyAs(feeder = "post"))).isNull()
        assertThat(ProfileChangeKept.of(content.copyAs(data = content.data.copyOf(5)))).isNull()
        assertThat(ProfileChangeKept.of(content.copyAs(data = content.data + 0))).isNull()
    }

    @Test
    fun aKeptChangeRebuildsNoExpectationBeforeItsFieldsWereSent() {
        val picture = ProfileChangeKept(true, null, null, ProcessedPicture(byteArrayOf(1), 1, 1), null)
        assertThat(picture.expectation()).isNull()
        assertThat(picture.signable).isTrue()
        assertThat(ProfileChangeKept(true, null, null, null, null).signable).isFalse()
    }

    private fun FeederContent.copyAs(
        feeder: String = this.feeder,
        version: Int = this.version,
        data: ByteArray = this.data,
    ) = FeederContent(feeder, version, data)
}
