package com.cogra.feature.profile.avatar

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.Setting
import com.cogra.domain.profile.SignedPicture
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.feature.profile.ProfileChangeLine
import com.cogra.feature.profile.ProfileSealFault
import com.cogra.feature.profile.keptOf
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException


/**
 * The avatar flow once its seal is closed: the change goes on from the press
 * (AvatarSeal.md:31, :65-:73), and a closed change that did not go through is
 * a row (:73-:77); then the key's own refusals.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class AvatarFlowClosedSealTest : AvatarFlowHarness() {

    // -- CLOSE FROM THE PRESS: THE CHANGE GOES ON (AvatarSeal.md:31, :65-:73) --

    @Test
    fun closedWhileItWaitsOnTheUploadTheChangeGoesOnAndLands() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        val landed = mutableListOf<Unit>()
        backgroundScope.launch { changes.landed.collect { landed += it } }
        val store = ViewModelStore()
        val vm = startedAtSeal(vm = stored(store))
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        // Back from the press closes the seal: the route leaves, and the entry is cleared.
        assertThat(vm.onBack()).isFalse()
        store.clear()
        assertThat(line()).isEqualTo(ProfileChangeLine.Signing)

        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(laid()?.avatar).isEqualTo(Setting(SignedPicture("m1", "https://media/m1")))
        assertThat(line()).isNull()
        assertThat(landed).hasSize(1)
    }

    // -- A CLOSED CHANGE THAT DID NOT GO THROUGH IS A ROW (AvatarSeal.md:73-77) --

    /** Seam 650 point 1: written down at Close, before any answer — an entry, never a row. */
    @Test
    fun closeWritesTheInFlightEntryAtOnceBeforeAnyAnswerAndNoRow() = runTest(dispatcher) {
        closedWhileUploading()
        val entry = didntSignStore.entries(TEST_PROFILE_ID).single().row
        assertThat(entry.state).isEqualTo(DidntSignState.IN_FLIGHT)
        assertThat(entry.kind).isEqualTo(DidntSignKind.PROFILE_CHANGE)
        assertThat(entry.name).isEqualTo("Jakob")
        assertThat(entry.mark).isEqualTo(DidntSignMark.Person("jakob", null))
        assertThat(rows.rows(TEST_PROFILE_ID)).isEmpty()
        assertThat(line()).isEqualTo(ProfileChangeLine.Signing)
        // Nothing prepared or signed before the answer.
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /** Airplane mode after Close (:73): no line under the head, the old head kept, a row. */
    @Test
    fun aClosedChangeThatDidNotSignIsARowAndNoLineStandsUnderTheHead() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Failed(IOException("down"))
        closedWhileUploading()
        answerTheUpload()

        assertThat(line()).isNull()
        assertThat(signedProfile.laid.value).isNull()
        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.state).isEqualTo(DidntSignState.FAILED)
        // Nothing staged: it keeps what a fresh signing needs — the asset up, the
        // fields it re-stated for the prepare (seam 650 point 2).
        assertThat(row.retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        val kept = keptOf(row)
        assertThat(kept?.asset?.mediaId).isEqualTo("m1")
        assertThat(kept?.sent?.bio).isEqualTo("Old bio")
    }

    /** The picture never went up after Close: the row keeps the framed bytes for one upload more. */
    @Test
    fun aPictureThatNeverWentUpAfterCloseIsARowKeepingItsFramedBytes() = runTest(dispatcher) {
        closedWhileUploading(Outcome.Failed(IOException("down")))
        answerTheUpload()

        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.state).isEqualTo(DidntSignState.FAILED)
        val kept = keptOf(row)
        assertThat(kept?.picture).isEqualTo(ProcessedPicture(ByteArray(4), 100, 100))
        assertThat(kept?.asset).isNull()
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /**
     * AvatarSeal.md:91, DidntSign.md:77: the rate limit stopped the picture after
     * Close -> the row reads the limit, keeps its Retry with the framed bytes,
     * and nothing is prepared or signed.
     */
    @Test
    fun aPictureTheRateLimitStoppedAfterCloseIsALimitRowKeepingItsRetry() = runTest(dispatcher) {
        closedWhileUploading(Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts"))))
        answerTheUpload()

        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.state).isEqualTo(DidntSignState.UPLOAD_LIMITED)
        assertThat(row.retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        assertThat(keptOf(row)?.picture).isEqualTo(ProcessedPicture(ByteArray(4), 100, 100))
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(signedProfile.laid.value).isNull()
        assertThat(line()).isNull()
    }

    /** The server refused the picture after Close (:77; DidntSign.md:51). */
    @Test
    fun aPictureRefusedAfterCloseIsOnePictureDidntUploadWithNoRetryAndNothingSigned() = runTest(dispatcher) {
        closedWhileUploading(Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "nope", null))))
        answerTheUpload()

        val row = rows.rows(TEST_PROFILE_ID).single()
        assertThat(row.state).isEqualTo(DidntSignState.PICTURE_REFUSED)
        assertThat(row.retry).isEqualTo(DidntSignRetry.None)
        assertThat(media.calls).isEqualTo(1)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(signedProfile.laid.value).isNull()
        assertThat(line()).isNull()
    }

    /**
     * jakob 2026-12-15: EVERY older profile change row of the account leaves
     * at a newer change's press — every state and Retry, and an entry still in
     * flight — since its Retry would sign the old over the new. Another
     * account's rows and another kind's rows stay; the newer change's own row
     * stands.
     */
    @Test
    fun everyOlderProfileChangeRowLeavesAtTheNextChangesPressAndNoOtherRow() = runTest(dispatcher) {
        closedWhileUploading(Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "nope", null))))
        answerTheUpload()
        assertThat(rows.rows(TEST_PROFILE_ID).map { it.state }).containsExactly(DidntSignState.PICTURE_REFUSED)
        val unstaged = DidntSignRetry.Unstaged(FeederContent("profileChange", 1, byteArrayOf(1)))
        val staged = DidntSignRetry.Staged(listOf("w-old"), FeederContent("profileChange", 1, byteArrayOf(2)))
        rows.add(TEST_PROFILE_ID, refusedPictureRow().copy(retry = unstaged), DidntSignState.FAILED)
        rows.add(TEST_PROFILE_ID, refusedPictureRow().copy(retry = staged), DidntSignState.FAILED_AGAIN)
        rows.add(TEST_PROFILE_ID, refusedPictureRow().copy(retry = staged), DidntSignState.NO_WORD_BACK)
        rows.markInFlight(TEST_PROFILE_ID, refusedPictureRow().copy(retry = unstaged))
        val post = refusedPictureRow().copy(kind = DidntSignKind.POST, mark = DidntSignMark.Cover(null))
        rows.add(TEST_PROFILE_ID, post)
        rows.add("account-b", refusedPictureRow(), DidntSignState.PICTURE_REFUSED)

        // The next change: pressed, closed, not through.
        profiles.prepareOutcome = Outcome.Failed(IOException("down"))
        closedWhileUploading()
        answerTheUpload()

        // Every older profile change entry left; the new change's row and the
        // post's row stand; another account's row is never touched.
        val left = didntSignStore.entries(TEST_PROFILE_ID).map { it.row }
        assertThat(left.map { it.kind to it.state }).containsExactly(
            DidntSignKind.PROFILE_CHANGE to DidntSignState.FAILED,
            DidntSignKind.POST to DidntSignState.FAILED,
        )
        assertThat(left.single { it.kind == DidntSignKind.PROFILE_CHANGE }.pressedAt).isGreaterThan(1L)
        assertThat(rows.rows("account-b").map { it.state }).containsExactly(DidntSignState.PICTURE_REFUSED)
    }

    /** DidntSign.md:19: a failure while the seal is still open keeps the seal's own line. */
    @Test
    fun aFailureWhileTheSealIsOpenStaysOnTheSealAndWritesNothingDown() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Failed(IOException("down"))
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.Offline)
        assertThat(didntSignStore.entries(TEST_PROFILE_ID)).isEmpty()
        assertThat(line()).isNull()
    }

    private fun refusedPictureRow() = NewDidntSignRow(
        DidntSignKind.PROFILE_CHANGE,
        "Bea",
        DidntSignMark.Person("bea", null),
        pressedAt = 1L,
        retry = DidntSignRetry.None,
    )

    @Test
    fun aSealLeftUnpressedSignsNothing() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        val store = ViewModelStore()
        startedAtSeal(vm = stored(store))
        store.clear()
        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(line()).isNull()
    }

    // -- THE KEY NOT ON THIS DEVICE (AvatarSeal.md:53-:55): never a crash --

    @Test
    fun aPressWithoutTheKeyIsTheKeyNoticeAndPreparesNothing() = runTest(dispatcher) {
        val vm = startedAtSeal()
        identity.seed = null
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.KeyAbsent)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(signedProfile.laid.value).isNull()

        vm.seal.onNotNow()
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.step).isEqualTo(AvatarStep.Seal)
    }

    /** The key goes while the upload runs: the signer finds none, and nothing is signed. */
    @Test
    fun aKeyGoneBeforeTheSigningIsTheKeyNoticeNotACrash() = runTest(dispatcher) {
        media.gate = CompletableDeferred()
        val vm = startedAtSeal()
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        identity.seed = null
        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.fault).isEqualTo(ProfileSealFault.KeyAbsent)
        assertThat(sealer.staged.values.map { it.state.name }).doesNotContain("RELAYING")
    }
}
