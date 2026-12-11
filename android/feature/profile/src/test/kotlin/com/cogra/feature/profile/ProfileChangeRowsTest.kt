package com.cogra.feature.profile

import androidx.lifecycle.viewModelScope
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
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
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

/**
 * The edit's change closed while it signs (ProfileEditSeal.md:77-87;
 * SigningAfterClose.md:39-47; seam 650 point 1), and what a row keeps.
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
        assertThat(notLanded.standing.first()).isNotNull()
        // Never another account's card.
        switchTo("account-b")
        assertThat(notLanded.standing.first()).isNull()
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
