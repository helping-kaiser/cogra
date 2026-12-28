// The comment edit pressed, or asked again, while its pictures are not settled.
// The edit is complete state, so a prepare sent before every picture has its
// asset would strip the pictures the comment holds: these read WHICH pictures
// each prepare was sent (CommentEdit.md:81 "NEVER anything is signed before the
// last upload lands", :99, :101).

package com.cogra.feature.content.reply

import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.CommentForEdit
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.WriteState
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.ProcessedPicture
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
import com.cogra.domain.testing.ThrowingMediaProcessor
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
import com.cogra.feature.content.edit.ScriptedClips
import com.cogra.feature.content.edit.UnheardApprovalHost
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class CommentEditUnsettledGalleryTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val answers = AnswerLosingWriteRepository(sealer)
    private val host = UnheardApprovalHost(answers)
    private val media = GatedMedia()

    /** Reading a picked file waits for [screening] while one is set: a screening still running. */
    private var screening: CompletableDeferred<Unit>? = null
    private val processor = object : ThrowingMediaProcessor() {
        override suspend fun aspectRatio(uri: String): Float? {
            screening?.await()
            return if (uri.startsWith("bad")) null else 1f
        }

        override suspend fun process(uri: String, crop: CropSpec) = ProcessedPicture(ByteArray(4), 100, 100)
    }

    /** The comment loads holding one picture, `k-1`; each prepare keeps the pictures it was sent. */
    private val content = object : ThrowingContentRepository() {
        val sentPictures = mutableListOf<List<String>>()
        val sentDescriptions = mutableListOf<List<String?>>()

        override suspend fun commentForEdit(id: String): Outcome<CommentForEdit?> = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID, body = "As it stands")
                    .copy(attachments = listOf(fakeUpload("k-1"))),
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
            sentPictures += attachments.map { it.mediaId }
            sentDescriptions += attachments.map { it.altText }
            val sent = SentContent(
                content = content,
                attachments = attachments,
                sensitive = sensitive,
                sensitiveReason = sensitiveReason,
            )
            val record = commentEdit(
                testGraphId(testParentOf(id)),
                testGraphId(id),
                faithfulContent(id, sent, ContentShape.COMMENT),
            )
            return Outcome.Success(PreparedContentView(id, sealer.stageFaithful(Expectation(listOf(record)))))
        }
    }

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private fun CommentEditViewModel.press() {
        onSign()
        settle()
    }

    /** The edit opened and reworded: an act stands in the batch, so Sign the edit answers. */
    private fun reworded() = CommentEditViewModel(
        content,
        ThrowingReferenceRepository(),
        media,
        processor,
        WriteSigner(host, identity),
        ThrowingTopicRepository(),
        ScriptedClips(),
        ScriptedSearchRepository(),
        removedMeanwhile(),
        host,
        identity,
        signedInSession(),
    ).apply {
        start(TEST_COMMENT_ID, "A post")
        settle()
        onBodyChange("Reworded")
    }

    /**
     * Signed with no word back, a picture on its way up since, and the first
     * attempt then run out on the server: its Retry frees a fresh prepare.
     */
    private fun retriedOverARunningUpload(): CommentEditViewModel {
        host.unheardApproves = 1
        val vm = reworded().apply { press() }
        assertThat(vm.state.value.noWordBack).isTrue()
        vm.onPicked(listOf("a.jpg"))
        settle()
        assertThat(media.sent).isEqualTo(1)
        answers.hostSays(host.sent.single(), WriteState.EXPIRED)
        vm.press()
        return vm
    }

    /** Pressed while [file], picked in the edit, is still being read. */
    private fun pressedDuringTheScreeningOf(file: String): CommentEditViewModel {
        screening = CompletableDeferred()
        val vm = reworded()
        vm.onPicked(listOf(file))
        vm.press()
        return vm
    }

    private fun CommentEditViewModel.isHeldAndFreeToChange() {
        assertWithMessage("prepares sent under the hold").that(content.sentPictures).isEmpty()
        assertThat(state.value.heldPress).isTrue()
        assertThat(state.value.locked).isFalse()
    }

    // CommentEdit.md:81, :99.
    @Test
    fun aFreshPrepareAfterNoWordBackWaitsForTheUploadAndSendsEveryPicture() = runTest(dispatcher) {
        val vm = retriedOverARunningUpload()
        assertThat(content.sentPictures).containsExactly(listOf("k-1"))
        assertThat(vm.state.value.heldPress).isTrue()
        assertThat(vm.state.value.locked).isFalse()

        media.land(0)
        settle()

        assertThat(content.sentPictures).containsExactly(listOf("k-1"), listOf("k-1", "m-1")).inOrder()
        assertThat(vm.state.value.saved).isTrue()
    }

    // CommentEdit.md:101.
    @Test
    fun aFreshPrepareAfterNoWordBackIsNeverSentWhenTheUploadFails() = runTest(dispatcher) {
        val vm = retriedOverARunningUpload()

        media.fail(0)
        settle()

        assertThat(content.sentPictures).containsExactly(listOf("k-1"))
        assertThat(vm.state.value.pressed).isFalse()
        assertThat(vm.state.value.saved).isFalse()
    }

    // What the hold signs is the edit as it stands when the picture lands.
    @Test
    fun aDescriptionWrittenInThatHoldIsSent() = runTest(dispatcher) {
        val vm = retriedOverARunningUpload()
        assertThat(content.sentPictures).hasSize(1)
        vm.onAltTextChange("a.jpg", "A lake")

        media.land(0)
        settle()

        assertThat(content.sentPictures.last()).containsExactly("k-1", "m-1").inOrder()
        assertThat(content.sentDescriptions.last()).containsExactly(null, "A lake").inOrder()
        assertThat(vm.state.value.saved).isTrue()
    }

    // The screening is the first part of the upload: CommentEdit.md:81, :99.
    @Test
    fun aPressDuringTheScreeningIsHeldUntilThePictureLands() = runTest(dispatcher) {
        val vm = pressedDuringTheScreeningOf("a.jpg")
        vm.isHeldAndFreeToChange()

        screening?.complete(Unit)
        settle()
        vm.isHeldAndFreeToChange()
        assertThat(media.sent).isEqualTo(1)

        media.land(0)
        settle()
        assertThat(content.sentPictures).containsExactly(listOf("k-1", "m-1"))
        assertThat(vm.state.value.saved).isTrue()
    }

    // CommentEdit.md:101: a picture that cannot go up drops the held press, and its line stands.
    @Test
    fun aPictureRefusedByThatScreeningDropsThePressAndSignsNothing() = runTest(dispatcher) {
        val vm = pressedDuringTheScreeningOf("bad.jpg")

        screening?.complete(Unit)
        settle()

        assertThat(content.sentPictures).isEmpty()
        assertThat(vm.state.value.refused).hasSize(1)
        assertThat(vm.state.value.pressed).isFalse()
        assertThat(vm.state.value.canSign).isTrue()
        screening = null
        vm.press()
        assertThat(content.sentPictures).containsExactly(listOf("k-1"))
        assertThat(vm.state.value.saved).isTrue()
    }

    // Two pickings read at once: the press waits for both.
    @Test
    fun aPressWaitsForEveryScreeningStillRunning() = runTest(dispatcher) {
        val first = CompletableDeferred<Unit>()
        val second = CompletableDeferred<Unit>()
        media.immediate = true
        val vm = reworded()
        screening = first
        vm.onPicked(listOf("a.jpg"))
        settle()
        screening = second
        vm.onPicked(listOf("b.jpg"))
        vm.press()

        first.complete(Unit)
        settle()
        vm.isHeldAndFreeToChange()

        second.complete(Unit)
        settle()
        assertThat(content.sentPictures).containsExactly(listOf("k-1", "m-1", "m-2"))
        assertThat(vm.state.value.saved).isTrue()
    }
}
