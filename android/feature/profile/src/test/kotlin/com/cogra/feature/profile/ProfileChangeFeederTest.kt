package com.cogra.feature.profile

import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.StagedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetries
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.FreshSigning
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.didntsign.RetryAnswer
import com.cogra.domain.didntsign.RetryOutcome
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.Setting
import com.cogra.domain.profile.SignedPicture
import com.cogra.domain.signing.KnownMedia
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.known
import com.cogra.domain.testing.ScriptedViewerStagedWrites
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.faithfulProfileUpdate
import com.cogra.domain.testing.fakeUpload
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

/**
 * The profile change as a `Didn't sign` feeder (seam 650 point 2; DidntSign.md:33,
 * :51; SigningAfterClose.md:27): how its rows are recognised, rebuilt and signed
 * afresh — and above all that NOTHING IS EVER SIGNED OR UPLOADED TWICE.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ProfileChangeFeederTest : ProfileEditHarness() {

    private val signer = WriteSigner(writes, identity)
    private val feeder =
        ProfileChangeFeeder(profiles, media, signer, signedProfile, identity, session, rows, changes, writes)
    private val viewer = ScriptedViewerStagedWrites()
    private val picture = ProcessedPicture(byteArrayOf(1, 2, 3, 4), 100, 100)
    private val m1: KnownMedia = fakeUpload("m1").known()

    private fun retries(scope: CoroutineScope) =
        DidntSignRetries(
            rows,
            signer::signAgain,
            viewer,
            setOf(feeder),
            setOf(ProfileChangeKindHooks(signedProfile, rows)),
            scope,
        )

    private val pictureSent = SentProfile("Jakob", "Old bio", null, MediaFieldUpdate.Set("m1"))
    private val editSent = SentProfile("Jakob", "Hello", null)

    private fun pictureKept(asset: Boolean = false, sent: Boolean = false) = ProfileChangeKept(
        pictureOnly = true,
        profileId = TEST_PROFILE_ID.takeIf { sent },
        sent = pictureSent.takeIf { sent },
        picture = picture,
        asset = KeptAsset("m1", "https://media/m1", m1).takeIf { asset },
    )

    private val editKept = ProfileChangeKept(false, TEST_PROFILE_ID, editSent, null, null)

    private suspend fun rowOf(retry: DidntSignRetry, account: String = TEST_PROFILE_ID): DidntSignRow {
        val id = rows.add(
            account,
            NewDidntSignRow(DidntSignKind.PROFILE_CHANGE, "Jakob", DidntSignMark.Person("jakob", null), 1L, retry),
        )
        return rows.rows(account).single { it.id == id }
    }

    /** The server's copy of a faithfully prepared change, as the viewer's list serves it. */
    private fun staged(sent: SentProfile, state: WriteState = WriteState.AWAITING_PRE_SIGN): StagedWriteView {
        val view: PreparedWriteView = sealer.stageFaithful(faithfulProfileUpdate(TEST_PROFILE_ID, sent)).single()
        writes.serve(listOf(view))
        return StagedWriteView(view.id, state, view.family, view.canonicalProposal, null, null)
    }

    private class Staging(override val account: String) : FreshSigning {
        val staged = mutableListOf<List<String>>()

        override suspend fun staged(writeIds: List<String>, content: FeederContent) {
            staged += writeIds
        }
    }

    // -- firstTry, expectation, adopt --

    @Test
    fun firstTryRecognisesTheChangeTheRowKeptByItsProposalAndNothingElse() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(editKept.content()))
        assertThat(feeder.firstTry(staged(editSent), row)).isTrue()
        // Another change of the same family is not this row's.
        assertThat(feeder.firstTry(staged(editSent.copy(bio = "Other")), row)).isFalse()
        // Bytes that are no proposal at all claim nothing.
        val family = staged(editSent).family
        val garbage = StagedWriteView("x", WriteState.AWAITING_PRE_SIGN, family, ByteArray(3), null, null)
        assertThat(feeder.firstTry(garbage, row))
            .isFalse()
    }

    @Test
    fun firstTryClaimsNothingForAPictureWhoseFieldsWereNeverSentToPrepare() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept(asset = true).content()))
        assertThat(feeder.firstTry(staged(pictureSent), row)).isFalse()
    }

    @Test
    fun expectationIsRebuiltFromTheKeptBytesExactlyAsTheSealBuiltIt() {
        val rebuilt = feeder.expectation(editKept.content())
        assertThat(rebuilt).isEqualTo(editKept.expectation())
        assertThat(rebuilt).isNotNull()
        // Another feeder's or another version's bytes rebuild nothing.
        assertThat(feeder.expectation(FeederContent("other", 1, byteArrayOf()))).isNull()
    }

    @Test
    fun adoptRebuildsExactlyOneMatchingWriteAndNeverABatch() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(editKept.content()))
        val one = staged(editSent)
        assertThat(feeder.adopt(listOf(one), row)).isEqualTo(editKept.content())
        assertThat(feeder.adopt(listOf(one, staged(editSent)), row)).isNull()
        assertThat(feeder.adopt(listOf(staged(editSent.copy(bio = "Other"))), row)).isNull()
    }

    // -- signAfresh --

    @Test
    fun signAfreshUploadsTheKeptPictureOnceKeepsTheAssetThenStagesBeforeItSigns() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept().content()))
        writes.submitOutcome = Outcome.Failed(IOException("offline"))
        val signing = Staging(TEST_PROFILE_ID)

        // No answer: the writes it staged are asked after (DidntSign.md:41, :65; round 88).
        assertThat(feeder.signAfresh(row, signing)).isEqualTo(RetryAnswer.UNANSWERED)

        assertThat(media.calls).isEqualTo(1)
        assertThat(profiles.prepareCalls).isEqualTo(1)
        // Staged before the first signature reached the server.
        assertThat(signing.staged).containsExactly(listOf("w1"))
        assertThat(writes.submits).containsExactly("w1")
        // The asset is the row's: a Retry never uploads it again.
        assertThat(keptOf(rows.rows(TEST_PROFILE_ID).single())?.asset?.mediaId).isEqualTo("m1")
    }

    /** The row's fresh signing whose approval got no word back leaves the row reading so (DidntSign.md:65). */
    @Test
    fun signAfreshWhoseOutcomeIsUnknownIsNoWordBackNeverAPlainFailure() = runTest(dispatcher) {
        writes.approval = ScriptedApproval.Unheard
        val edit = rowOf(DidntSignRetry.Unstaged(editKept.content()))
        assertThat(feeder.signAfresh(edit, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.NO_WORD_BACK)
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    /** Its approval never left: a plain failure, asked after as one, never no word back (NetworkError.md:11). */
    @Test
    fun signAfreshThatNeverLeftTheDeviceIsUnansweredNeverNoWordBack() = runTest(dispatcher) {
        writes.submitOutcome = Outcome.Failed(IOException("no answer"))
        writes.readsUnanswered = true
        val edit = rowOf(DidntSignRetry.Unstaged(editKept.content()))
        assertThat(feeder.signAfresh(edit, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.UNANSWERED)
        assertThat(writes.approves).isEmpty()
    }

    @Test
    fun signAfreshWithTheAssetKeptNeverUploadsAgainAndIsTaken() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept(asset = true).content()))
        assertThat(feeder.signAfresh(row, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.TAKEN)
        assertThat(media.calls).isEqualTo(0)
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m1"))
        // Laid as the seal's own landing lays it.
        assertThat(laid()?.avatar).isEqualTo(Setting(SignedPicture("m1", "https://media/m1")))
    }

    @Test
    fun signAfreshOfAnEditSignsItsKeptFieldsThroughTheSealsOwnPath() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(editKept.content()))
        assertThat(feeder.signAfresh(row, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.TAKEN)
        assertThat(profiles.lastUpdate).isEqualTo(Triple("Jakob", "Hello", null))
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
    }

    @Test
    fun aPictureRefusedOnItsWayUpRewritesTheRowAndSignsNothing() = runTest(dispatcher) {
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "nope", null)))
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept().content()))

        assertThat(feeder.signAfresh(row, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.WAITING)

        val now = rows.rows(TEST_PROFILE_ID).single()
        assertThat(now.state).isEqualTo(DidntSignState.PICTURE_REFUSED)
        assertThat(now.retry).isEqualTo(DidntSignRetry.None)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(writes.submits).isEmpty()
    }

    /**
     * DidntSign.md:77: the rate limit stops the picture again on a Retry -> the row
     * reads the limit and keeps its Retry, nothing is signed; the next Retry, the
     * limit lifted, uploads the same kept bytes and signs, one prepare.
     */
    @Test
    fun aPictureTheRateLimitStopsAgainKeepsItsRetryAndTheNextRetrySigns() = runTest(dispatcher) {
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts")))
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept().content()))

        assertThat(feeder.signAfresh(row, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.WAITING)

        val now = rows.rows(TEST_PROFILE_ID).single()
        assertThat(now.state).isEqualTo(DidntSignState.UPLOAD_LIMITED)
        assertThat(now.retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(writes.submits).isEmpty()

        media.outcome = Outcome.Success(fakeUpload("m1"))
        assertThat(feeder.signAfresh(now, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.TAKEN)
        assertThat(media.calls).isEqualTo(2)
        assertThat(profiles.prepareCalls).isEqualTo(1)
    }

    /** The gated edit closed while its picture went up: kept with its framed bytes, no asset yet. */
    private val gatedEditKept = ProfileChangeKept(false, TEST_PROFILE_ID, editSent, picture, null)

    /**
     * (3) The gated edit's Retry: the kept bytes go up once, the asset is written
     * to the row before the prepare, and the edit signs with the picture named.
     */
    @Test
    fun aGatedEditsRetryUploadsItsKeptPictureOnceThenSignsNamingIt() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(gatedEditKept.content()))

        assertThat(feeder.signAfresh(row, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.TAKEN)

        assertThat(media.calls).isEqualTo(1)
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m1"))
        assertThat(profiles.lastUpdate).isEqualTo(Triple("Jakob", "Hello", null))
        assertThat(laid()?.avatar).isEqualTo(Setting(SignedPicture("m1", "https://media/m1")))
    }

    /** A Retry after the picture went up but the prepare got no answer never sends the bytes again. */
    @Test
    fun aGatedEditsPictureThatWentUpIsNeverSentAgain() = runTest(dispatcher) {
        profiles.prepareOutcome = Outcome.Failed(IOException("offline"))
        val row = rowOf(DidntSignRetry.Unstaged(gatedEditKept.content()))
        feeder.signAfresh(row, Staging(TEST_PROFILE_ID))
        val kept = ProfileChangeKept.of((rows.rows(TEST_PROFILE_ID).single().retry as DidntSignRetry.Unstaged).content)
        assertThat(kept?.asset?.mediaId).isEqualTo("m1")

        profiles.prepareOutcome = null
        feeder.signAfresh(rows.rows(TEST_PROFILE_ID).single(), Staging(TEST_PROFILE_ID))

        assertThat(media.calls).isEqualTo(1)
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Set("m1"))
    }

    /** The gated edit's picture stopped by the rate limit on a Retry: the limit row, its Retry kept, nothing signed. */
    @Test
    fun aGatedEditsPictureTheRateLimitStopsKeepsItsRetry() = runTest(dispatcher) {
        media.outcome = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "too many attempts")))
        val row = rowOf(DidntSignRetry.Unstaged(gatedEditKept.content()))

        assertThat(feeder.signAfresh(row, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.WAITING)

        val now = rows.rows(TEST_PROFILE_ID).single()
        assertThat(now.state).isEqualTo(DidntSignState.UPLOAD_LIMITED)
        assertThat(now.retry).isInstanceOf(DidntSignRetry.Unstaged::class.java)
        assertThat(profiles.prepareCalls).isEqualTo(0)
    }

    /** (4) A plain edit that changed no picture retries as today: no upload, its fields signed. */
    @Test
    fun aPlainEditWithNoNewPictureStillRetriesAsTodayWithNoUpload() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(editKept.content()))

        assertThat(feeder.signAfresh(row, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.TAKEN)

        assertThat(media.calls).isEqualTo(0)
        assertThat(profiles.lastAvatar).isEqualTo(MediaFieldUpdate.Untouched)
        assertThat(profiles.lastUpdate).isEqualTo(Triple("Jakob", "Hello", null))
    }

    @Test
    fun signAfreshUnderAnotherAccountTouchesNothing() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept().content()))
        switchTo("account-b")
        assertThat(feeder.signAfresh(row, Staging(TEST_PROFILE_ID))).isEqualTo(RetryAnswer.FAILED_AGAIN)
        assertThat(media.calls).isEqualTo(0)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(writes.submits).isEmpty()
    }

    // -- NOTHING IS EVER SIGNED TWICE (seam 650 point 2; SigningAfterClose.md:27) --

    @Test
    fun aRetryNeverUploadsPreparesOrSignsAFreshActTwice() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept().content()))
        val retries = retries(this)
        writes.submitOutcome = Outcome.Failed(IOException("offline"))

        // First Retry: nothing alive on the server, so a fresh signing — staged, then not through.
        assertThat(retries.retry(TEST_PROFILE_ID, row.id)).isEqualTo(RetryOutcome.FailedAgain)
        val after = rows.rows(TEST_PROFILE_ID).single()
        assertThat(after.state).isEqualTo(DidntSignState.FAILED_AGAIN)
        assertThat((after.retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")

        // Second Retry: the SAME signing is asked again — no upload, no prepare, no second act.
        writes.submitOutcome = null
        assertThat(retries.retry(TEST_PROFILE_ID, row.id)).isEqualTo(RetryOutcome.Taken(PROFILE_SIGNED))
        assertThat(media.calls).isEqualTo(1)
        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(writes.submits).containsExactly("w1", "w1").inOrder()
        assertThat(rows.rows(TEST_PROFILE_ID)).isEmpty()
        assertThat(viewer.reads).isEqualTo(1)
    }

    /** A process that dies mid-signature leaves a row that asks the same signing again, never a second one. */
    @Test
    fun whatAFreshSigningStagesIsTheRowsBeforeItsFirstSignatureLeaves() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept().content()))
        writes.submitGate = CompletableDeferred()
        val retrying = retries(this)
        val retry = async { retrying.retry(TEST_PROFILE_ID, row.id) }
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(listOf(media.calls, profiles.prepareCalls, viewer.reads)).containsExactly(1, 1, 1).inOrder()
        // The first signature is out and has not answered: the row already asks w1 again.
        assertThat(writes.submits).containsExactly("w1")
        assertThat((rows.rows(TEST_PROFILE_ID).single().retry as DidntSignRetry.Staged).writeIds).containsExactly("w1")

        writes.submitGate?.complete(Unit)
        assertThat(retry.await()).isEqualTo(RetryOutcome.Taken(PROFILE_SIGNED))
    }

    @Test
    fun aClosedEditsStagedRowIsAskedAgainNeverPreparedAgainAndLandsWithTheSealsSnackbar() = runTest(dispatcher) {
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
        val row = rowsOf().single()

        writes.submitGate = null
        writes.submitOutcome = null
        assertThat(retries(this).retry(TEST_PROFILE_ID, row.id)).isEqualTo(RetryOutcome.Taken(PROFILE_SIGNED))

        assertThat(profiles.prepareCalls).isEqualTo(1)
        assertThat(writes.submits).containsExactly("w1", "w1").inOrder()
        // A staged row reads nothing first (DidntSign.md:33).
        assertThat(viewer.reads).isEqualTo(0)
        // The act wears its ordinary wait where it lands: the head wears the change.
        assertThat(laid()?.bio).isEqualTo(Setting("Hello"))
        assertThat(rowsOf()).isEmpty()
    }

    @Test
    fun aFirstTryStillAliveIsAdoptedAndAskedAgainNeverSignedAfresh() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept(asset = true, sent = true).content()))
        val alive = staged(pictureSent)
        viewer.answer = listOf(alive)

        assertThat(retries(this).retry(TEST_PROFILE_ID, row.id)).isEqualTo(RetryOutcome.Taken(PROFILE_SIGNED))

        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(media.calls).isEqualTo(0)
        assertThat(writes.submits).containsExactly(alive.id)
    }

    @Test
    fun aFirstTryFoundLandedIsTakenAndNothingIsSigned() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(editKept.content()))
        viewer.answer = listOf(staged(editSent, WriteState.LANDED))

        assertThat(retries(this).retry(TEST_PROFILE_ID, row.id)).isEqualTo(RetryOutcome.Taken(PROFILE_SIGNED))
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(writes.submits).isEmpty()
    }

    @Test
    fun theRefusedPicturesRowCarriesNoRetry() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.None)
        assertThat(retries(this).hasRetry(row)).isFalse()
        assertThat(retries(this).hasRetry(rowOf(DidntSignRetry.Unstaged(editKept.content())))).isTrue()
    }

    // -- A NEWER CHANGE TAKES THE OLDER ROWS WITH IT (jakob 2026-12-15) --

    /** A newer profile change pressed now, still signing when the test ends. */
    private fun pressANewerChange() {
        val gate = CompletableDeferred<ProfileChangeOutcome>()
        val seed = ProfileChangeSeed("Jakob", DidntSignMark.Person("jakob", null))
        TestScope(dispatcher).launch { changes.sign({ seed }) { _, _ -> gate.await() } }
        dispatcher.scheduler.advanceUntilIdle()
    }

    @Test
    fun aNewerPressDuringTheUploadLetsNothingBePreparedOrSigned() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept().content()))
        media.gate = CompletableDeferred()
        val fresh = async { feeder.signAfresh(row, Staging(TEST_PROFILE_ID)) }
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(media.calls).isEqualTo(1)

        pressANewerChange()
        media.gate?.complete(Unit)

        assertThat(fresh.await()).isEqualTo(RetryAnswer.WAITING)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(writes.submits).isEmpty()
        assertThat(rowsOf()).isEmpty()
    }

    @Test
    fun aNewerPressDuringThePrepareLetsNothingBeSigned() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(editKept.content()))
        profiles.prepareGate = CompletableDeferred()
        val fresh = async { feeder.signAfresh(row, Staging(TEST_PROFILE_ID)) }
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(profiles.prepareCalls).isEqualTo(1)

        pressANewerChange()
        profiles.prepareGate?.complete(Unit)

        assertThat(fresh.await()).isEqualTo(RetryAnswer.WAITING)
        assertThat(writes.submits).isEmpty()
        assertThat(laid()).isNull()
    }

    @Test
    fun aRowsRetryInFlightWhenANewerChangeIsPressedSignsNothingAndLeavesWithNoCard() = runTest(dispatcher) {
        val row = rowOf(DidntSignRetry.Unstaged(pictureKept().content()))
        profiles.prepareGate = CompletableDeferred()
        val retrying = retries(this)
        val retry = async { retrying.retry(TEST_PROFILE_ID, row.id) }
        dispatcher.scheduler.advanceUntilIdle()

        pressANewerChange()
        profiles.prepareGate?.complete(Unit)

        assertThat(retry.await()).isEqualTo(RetryOutcome.Gone)
        assertThat(writes.submits).isEmpty()
        assertThat(entriesOf()).isEmpty()
        assertThat(profileChangeCard()).isNull()
    }

    @Test
    fun aRowStandingPastANewerPressIsRemovedByItsRetryAndNothingIsSigned() = runTest(dispatcher) {
        rows.supersede(TEST_PROFILE_ID, DidntSignKind.PROFILE_CHANGE, 5L)
        // A straggler written after the press, pressed before it.
        val row = rowOf(DidntSignRetry.Unstaged(editKept.content()))

        assertThat(retries(this).retry(TEST_PROFILE_ID, row.id)).isEqualTo(RetryOutcome.Gone)

        assertThat(viewer.reads).isEqualTo(0)
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(writes.submits).isEmpty()
        assertThat(rowsOf()).isEmpty()
    }

    @Test
    fun aRowsRetryTakenSupersedesTheRowsPressedBeforeItNeverALaterOne() = runTest(dispatcher) {
        suspend fun at(pressedAt: Long) = rows.add(
            TEST_PROFILE_ID,
            NewDidntSignRow(
                DidntSignKind.PROFILE_CHANGE,
                "Jakob",
                DidntSignMark.Person("jakob", null),
                pressedAt,
                DidntSignRetry.Unstaged(editKept.content()),
            ),
        )
        at(1L)
        val middle = at(2L)
        val later = at(3L)

        assertThat(retries(this).retry(TEST_PROFILE_ID, middle)).isEqualTo(RetryOutcome.Taken(PROFILE_SIGNED))

        assertThat(rowsOf().map { it.id }).containsExactly(later)
    }

    // -- The kind's landing (DidntSign.md:37) --

    @Test
    fun theLandingSnackbarIsTheSealsOwnWords() {
        // AvatarSeal.md:37: "the snackbar reads Signed — your profile shows it now, still settling."
        assertThat(ProfileChangeKindHooks(signedProfile, rows).snackbar)
            .isEqualTo("Signed — your profile shows it now, still settling.")
        assertThat(ProfileChangeKindHooks(signedProfile, rows).kind).isEqualTo(DidntSignKind.PROFILE_CHANGE)
    }
}
