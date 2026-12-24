// A comment edit pressed while a picture the reader picked is on its way: two
// pickings read at once, or a clip's cover standing in its crop. Nothing picked
// is left out of the signed edit without a word (CommentEdit.md:81 "NEVER anything
// is signed before the last upload lands", :99, :101), so these read WHICH
// pictures each prepare was sent and which files were refused in words.

package com.cogra.feature.content.reply

import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.CommentForEdit
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.WriteState
import com.cogra.domain.signing.ContentShape
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.SentContent
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.commentEdit
import com.cogra.domain.testing.AnswerLosingWriteRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_COMMENT_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.faithfulContent
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testGraphId
import com.cogra.domain.testing.testParentOf
import com.cogra.feature.content.edit.GatedMedia
import com.cogra.feature.content.edit.GatedPictures
import com.cogra.feature.content.edit.ScriptedClips
import com.cogra.feature.content.edit.UnheardApprovalHost
import com.cogra.feature.content.wizard.SealFault
import com.cogra.feature.content.wizard.UploadFailure
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class CommentEditPictureOnItsWayTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val answers = AnswerLosingWriteRepository(sealer)
    private val host = UnheardApprovalHost(answers)
    private val media = GatedMedia()
    private val pictures = GatedPictures()

    /** Hears every state the edit passes through, on the test's own clock. */
    private val watching = CoroutineScope(UnconfinedTestDispatcher(dispatcher.scheduler))
    private val seen = mutableListOf<CommentEditState>()

    /** The comment as loaded; each prepare keeps the placements it was sent. */
    private val content = object : ThrowingContentRepository() {
        var loaded: List<MediaAssetView> = emptyList()
        val sent = mutableListOf<List<AttachmentClaim>>()

        override suspend fun commentForEdit(id: String): Outcome<CommentForEdit?> = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID, body = "As it stands").copy(attachments = loaded),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )

        override suspend fun prepareCommentEdit(
            id: String,
            content: String,
            attachments: List<AttachmentClaim>,
            sensitive: Boolean,
            sensitiveReason: String?,
        ): Outcome<PreparedContentView> {
            sent += attachments
            val asked = SentContent(
                content = content,
                attachments = attachments,
                sensitive = sensitive,
                sensitiveReason = sensitiveReason,
            )
            val record = commentEdit(
                testGraphId(testParentOf(id)),
                testGraphId(id),
                faithfulContent(id, asked, ContentShape.COMMENT),
            )
            return Outcome.Success(PreparedContentView(id, sealer.stageFaithful(Expectation(listOf(record)))))
        }
    }

    private val clip = fakeUpload("v1").copy(aspectRatio = 9f / 16f, cover = fakeUpload("p9"), coverTaken = true)

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() {
        watching.cancel()
        Dispatchers.resetMain()
    }

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    /** The edit opened on [loaded] and reworded: an act stands in the batch, so Sign the edit answers. */
    private fun reworded(vararg loaded: MediaAssetView): CommentEditViewModel {
        content.loaded = loaded.toList()
        val vm = opened()
        vm.onBodyChange("Reworded")
        return vm
    }

    private fun opened(): CommentEditViewModel {
        val vm = CommentEditViewModel(
            content,
            ThrowingReferenceRepository(),
            media,
            pictures,
            WriteSigner(host, identity),
            ThrowingTopicRepository(),
            ScriptedClips(),
            ScriptedSearchRepository(),
            removedMeanwhile(),
            host,
            identity,
            signedInSession(),
        )
        vm.start(TEST_COMMENT_ID, "A post")
        settle()
        watching.launch { vm.state.collect { seen += it } }
        return vm
    }

    private fun CommentEditViewModel.press() {
        onSign()
        settle()
    }

    private fun CommentEditViewModel.pick(vararg uris: String) = pick(uris.toList())

    private fun CommentEditViewModel.pick(uris: List<String>) {
        onPicked(uris)
        settle()
    }

    private fun readOff(uri: String) {
        pictures.read(uri)
        settle()
    }

    private fun land(index: Int) {
        media.land(index)
        settle()
    }

    private fun CommentEditViewModel.holds() = state.value.gallery.pictures.map { it.key }

    private fun CommentEditViewModel.isHeldAndFreeToChange() {
        assertWithMessage("prepares sent under the hold").that(content.sent).isEmpty()
        assertThat(state.value.heldPress).isTrue()
        assertThat(state.value.locked).isFalse()
    }

    private fun noCropStoodOverTheSigning() {
        assertThat(seen.any { it.submitting }).isTrue()
        assertThat(seen.any { it.submitting && it.cropping != null }).isFalse()
    }

    // -- Two pickings read at once: the cap of four --

    /** One picture held already; two pickings, [first] and [second], read at the same time. */
    private fun pickedTwice(first: List<String>, second: List<String>, pressed: Boolean): CommentEditViewModel {
        (first + second).distinct().forEach { pictures.held(it) }
        val vm = reworded(fakeUpload("k-1"))
        vm.pick(first)
        vm.pick(second)
        if (pressed) vm.press()
        (first + second).distinct().forEach { readOff(it) }
        return vm
    }

    private fun CommentEditViewModel.refusedPastTheCap() = state.value.refused.map {
        assertThat(it.reason).isEqualTo(UploadFailure.COMMENT_PICTURE_COUNT)
        it.uri
    }

    @Test
    fun aSecondPickingWithNoRoomLeftIsRefusedInTheCapsWords() = runTest(dispatcher) {
        val vm = pickedTwice(listOf("a", "b", "c"), listOf("d", "e", "f"), pressed = false)

        assertThat(vm.holds()).containsExactly("k-1", "a", "b", "c").inOrder()
        assertThat(vm.refusedPastTheCap()).containsExactly("d", "e", "f").inOrder()
        assertThat(media.sent).isEqualTo(3)
    }

    @Test
    fun onlyWhatDoesNotFitOfASecondPickingIsRefused() = runTest(dispatcher) {
        val vm = pickedTwice(listOf("a", "b"), listOf("c", "d"), pressed = false)

        assertThat(vm.holds()).containsExactly("k-1", "a", "b", "c").inOrder()
        assertThat(vm.refusedPastTheCap()).containsExactly("d")
        assertThat(media.sent).isEqualTo(3)
    }

    @Test
    fun aPictureThatDoesNotFitDropsTheHeldPressAndNothingIsSigned() = runTest(dispatcher) {
        val vm = pickedTwice(listOf("a", "b", "c"), listOf("d", "e", "f"), pressed = true)
        media.land(0)
        media.land(1)
        media.land(2)
        settle()

        assertWithMessage("prepares sent after a refused picture").that(content.sent).isEmpty()
        assertThat(vm.refusedPastTheCap()).hasSize(3)
        assertThat(vm.state.value.pressed).isFalse()

        vm.press()
        assertThat(content.sent.map { sent -> sent.map { it.mediaId } })
            .containsExactly(listOf("k-1", "m-1", "m-2", "m-3"))
        assertThat(vm.state.value.saved).isTrue()
    }

    // The same file picked twice is one picture: kept once, sent once, refused never.
    @Test
    fun aFileInBothPickingsIsTakenOnce() = runTest(dispatcher) {
        val vm = pickedTwice(listOf("a"), listOf("a", "b"), pressed = false)

        assertThat(vm.holds()).containsExactly("k-1", "a", "b").inOrder()
        assertThat(vm.state.value.refused).isEmpty()
        assertThat(media.sent).isEqualTo(2)
    }

    // -- The clip's cover: CoverCrop.md:27, :29 --

    private fun CommentEditViewModel.coverNext() {
        onCoverCropDone()
        settle()
    }

    private fun CommentEditViewModel.signedWithTheCover(id: String?, taken: Boolean) {
        assertThat(content.sent).containsExactly(listOf(AttachmentClaim("v1", null, id, taken)))
        assertThat(state.value.saved).isTrue()
        noCropStoodOverTheSigning()
    }

    /** Pressed while the clip's first new face goes up, a second one picked since. */
    private fun heldOverASecondCover(): CommentEditViewModel {
        val vm = reworded(clip)
        vm.onPickCover("one.jpg")
        vm.coverNext()
        vm.press()
        vm.onPickCover("two.jpg")
        land(0)
        vm.isHeldAndFreeToChange()
        return vm
    }

    @Test
    fun aCoversCropOpenedDuringTheHoldKeepsItAndItsFaceIsSigned() = runTest(dispatcher) {
        val vm = heldOverASecondCover()
        vm.coverNext()
        land(1)
        vm.signedWithTheCover("m-2", taken = false)
    }

    @Test
    fun backingOutOfTheCoversCropSignsTheFaceThatStands() = runTest(dispatcher) {
        val vm = heldOverASecondCover()
        vm.onCropBack()
        settle()
        vm.signedWithTheCover("m-1", taken = false)
    }

    @Test
    fun aPressUnderAnOpenCoversCropWaitsForIt() = runTest(dispatcher) {
        val vm = reworded(clip)
        vm.onPickCover("one.jpg")
        vm.press()
        vm.isHeldAndFreeToChange()

        vm.onCropBack()
        settle()
        vm.signedWithTheCover("p9", taken = true)
    }

    // -- Refused as it was read: CommentEdit.md:101 --

    @Test
    fun aRefusalBesideATakenPictureDropsThePressAndTheTakenOneStays() = runTest(dispatcher) {
        pictures.held("a")
        val vm = reworded(fakeUpload("k-1"))
        vm.pick("a", "bad")
        vm.press()
        vm.isHeldAndFreeToChange()

        readOff("a")
        land(0)

        assertWithMessage("prepares sent after a refused picture").that(content.sent).isEmpty()
        assertThat(vm.state.value.pressed).isFalse()
        assertThat(vm.state.value.refused.map { it.reason }).containsExactly(UploadFailure.UNREADABLE_FILE)
        vm.press()
        assertThat(content.sent.map { sent -> sent.map { it.mediaId } }).containsExactly(listOf("k-1", "m-1"))
    }

    @Test
    fun aRefusalInTheSecondOfTwoPickingsDropsThePress() = runTest(dispatcher) {
        val vm = pickedTwice(listOf("a"), listOf("bad"), pressed = true)
        land(0)

        assertWithMessage("prepares sent after a refused picture").that(content.sent).isEmpty()
        assertThat(vm.state.value.pressed).isFalse()
        assertThat(vm.holds()).containsExactly("k-1", "a").inOrder()
    }

    // -- Retry after no word back, a new face on its way since: NetworkError.md:11, :25 --

    /** Signed with no word back, a new face going up since, the first attempt read as [state] at the Retry. */
    private fun retriedOverARunningCover(state: WriteState, beforehand: () -> Unit = {}): CommentEditViewModel {
        host.unheardApproves = 1
        val vm = reworded(clip)
        vm.press()
        assertThat(vm.state.value.noWordBack).isTrue()
        vm.onPickCover("one.jpg")
        vm.coverNext()
        beforehand()
        answers.hostSays(host.sent.single(), state)
        vm.press()
        return vm
    }

    private fun coversSent() = content.sent.map { it.single().coverMediaId }

    @Test
    fun aFreshPrepareWaitsForTheClipsNewFace() = runTest(dispatcher) {
        val vm = retriedOverARunningCover(WriteState.EXPIRED)
        assertThat(coversSent()).containsExactly("p9")
        assertThat(vm.state.value.heldPress).isTrue()

        land(0)
        assertThat(coversSent()).containsExactly("p9", "m-1").inOrder()
        assertThat(vm.state.value.saved).isTrue()
    }

    // A face that failed is an answer: nothing is prepared short of it, and the line says so.
    @Test
    fun aFreshPrepareIsNeverSentOverAFailedFace() = runTest(dispatcher) {
        val vm = retriedOverARunningCover(WriteState.EXPIRED) {
            media.fail(0)
            settle()
        }
        assertThat(coversSent()).containsExactly("p9")
        assertThat(vm.state.value.fault).isEqualTo(SealFault.NotThrough)
        assertThat(vm.state.value.pressed).isFalse()
    }

    // The gallery cannot be claimed yet, and the first attempt was taken: it is the edit, never a second one.
    @Test
    fun anAttemptTakenClosesTheEditWhileAFaceStillGoesUp() = runTest(dispatcher) {
        val vm = retriedOverARunningCover(WriteState.RELAYING)
        assertThat(coversSent()).containsExactly("p9")
        assertThat(vm.state.value.saved).isTrue()
    }
}
