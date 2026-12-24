// A post edit pressed while a picture the reader picked is on its way: still
// being read off the device, or standing in its crop. The press waits for it
// (EditCompose.md:67 "NEVER anything is signed before the last upload lands",
// :105 "signing proceeds AND NEVER a second press is asked"), so these read WHICH
// pictures each prepare was sent.

package com.cogra.feature.content.edit

import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostDetail
import com.cogra.domain.PreparedContentView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.WriteState
import com.cogra.domain.signing.ContentShape
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.SentContent
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.postEdit
import com.cogra.domain.testing.AnswerLosingWriteRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_POST_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.faithfulContent
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testGraphId
import com.cogra.domain.testing.testPost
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
class PostEditPictureOnItsWayTest {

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
    private val seen = mutableListOf<PostEditUiState>()

    /** The post as loaded; each prepare keeps the placements and the words it was sent. */
    private val content = object : ThrowingContentRepository() {
        var loaded: List<MediaAssetView> = emptyList()
        val sent = mutableListOf<List<AttachmentClaim>>()
        val sentWords = mutableListOf<String?>()

        override suspend fun postBacking(id: String) = Outcome.Success(null)

        override suspend fun postSelfMark(id: String): Outcome<SelfMarkView?> =
            Outcome.Success(SelfMarkView(sensitive = false, reason = null))

        override suspend fun post(
            id: String,
            commentsFirst: Int,
            commentsAfter: String?,
            includePending: Boolean,
        ): Outcome<PostDetail?> = Outcome.Success(
            PostDetail(
                post = testPost(id, title = "Loaded title", body = if (loaded.isEmpty()) "Loaded body" else "")
                    .copy(attachments = loaded),
                comments = Page(emptyList(), null, hasNextPage = false),
            ),
        )

        override suspend fun preparePostEdit(
            id: String,
            title: String?,
            description: String?,
            content: String?,
            attachments: List<AttachmentClaim>,
            sensitive: Boolean,
            sensitiveReason: String?,
            pDirected: Double,
        ): Outcome<PreparedContentView> {
            sent += attachments
            sentWords += content
            val asked = SentContent(title, description, content, attachments, sensitive, sensitiveReason)
            val record = postEdit(testGraphId(id), faithfulContent(id, asked, ContentShape.POST), pDirected)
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

    /** The edit opened on [loaded] and retitled: an act stands in the batch, so Sign the edit answers. */
    private fun retitled(vararg loaded: MediaAssetView): PostEditViewModel = retitled(loaded.toList())

    private fun retitled(loaded: List<MediaAssetView>): PostEditViewModel {
        content.loaded = loaded
        val vm = PostEditViewModel(
            content,
            ThrowingTopicRepository(),
            ThrowingReferenceRepository(),
            WriteSigner(host, identity),
            identity,
            media,
            pictures,
            ScriptedClips(),
            ScriptedSearchRepository(),
            removedMeanwhile(),
            host,
            signedInSession(),
        )
        vm.start(TEST_POST_ID)
        settle()
        vm.onTitleChange("Retitled")
        watching.launch { vm.state.collect { seen += it } }
        return vm
    }

    private fun PostEditViewModel.press() {
        onSign()
        settle()
    }

    private fun PostEditViewModel.pick(vararg uris: String) {
        onAddPictures(uris.toList())
        settle()
    }

    private fun PostEditViewModel.next() {
        onCropDone()
        settle()
    }

    private fun PostEditViewModel.coverNext() {
        onCoverCropDone()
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

    private fun PostEditViewModel.inTheCrop() = (state.value.cropping as? EditCrop.Pictures)?.picked?.map { it.uri }

    private fun PostEditViewModel.isHeldAndFreeToChange() {
        assertWithMessage("prepares sent under the hold").that(content.sent).isEmpty()
        assertThat(state.value.heldPress).isTrue()
        assertThat(state.value.locked).isFalse()
    }

    private fun PostEditViewModel.isDroppedUnsigned() {
        assertWithMessage("prepares sent after a refused picture").that(content.sent).isEmpty()
        assertThat(state.value.pressed).isFalse()
        assertThat(state.value.canSign).isTrue()
    }

    /** One signing, of exactly these pictures, and no crop stood over it at any moment. */
    private fun PostEditViewModel.signedWith(vararg ids: String) {
        assertThat(content.sent.map { sent -> sent.map { it.mediaId } }).containsExactly(ids.toList())
        assertThat(state.value.saved).isTrue()
        noCropStoodOverTheSigning()
    }

    private fun noCropStoodOverTheSigning() {
        assertThat(seen.any { it.submitting }).isTrue()
        assertThat(seen.any { it.submitting && it.cropping != null }).isFalse()
    }

    // -- A picture still being read --

    @Test
    fun aPressWhileAPictureIsReadIsHeldThroughItsCropAndSignsWithIt() = runTest(dispatcher) {
        pictures.held("c.jpg")
        val vm = retitled(fakeUpload("m1"))
        vm.pick("c.jpg")
        vm.press()
        vm.isHeldAndFreeToChange()

        readOff("c.jpg")
        assertThat(vm.inTheCrop()).containsExactly("c.jpg")
        vm.isHeldAndFreeToChange()

        vm.next()
        assertThat(media.sent).isEqualTo(1)
        vm.isHeldAndFreeToChange()

        land(0)
        vm.signedWith("m1", "m-1")
    }

    @Test
    fun aPressWaitsForEveryPickingStillRead() = runTest(dispatcher) {
        pictures.held("a.jpg")
        pictures.held("b.jpg")
        val vm = retitled(fakeUpload("m1"))
        vm.pick("a.jpg")
        vm.pick("b.jpg")
        vm.press()

        readOff("a.jpg")
        vm.onCropBack()
        settle()
        vm.isHeldAndFreeToChange()

        readOff("b.jpg")
        vm.next()
        land(0)
        vm.signedWith("m1", "m-1")
    }

    // EditWords.md: the pictures replace the words, in the signing that waited for them too.
    @Test
    fun aHeldPressOfAWordsEditSignsThePicturesThatReplaceItsWords() = runTest(dispatcher) {
        pictures.held("c.jpg")
        val vm = retitled()
        vm.pick("c.jpg")
        vm.press()
        vm.isHeldAndFreeToChange()

        readOff("c.jpg")
        vm.next()
        land(0)

        vm.signedWith("m-1")
        assertThat(content.sentWords).containsExactly(null)
    }

    // -- Its crop open --

    @Test
    fun aCropOpenedDuringTheHoldKeepsItWhenTheEarlierUploadLands() = runTest(dispatcher) {
        val vm = retitled(fakeUpload("m1"))
        vm.pick("b.jpg")
        vm.next()
        vm.press()
        vm.pick("c.jpg")

        land(0)
        vm.isHeldAndFreeToChange()

        vm.next()
        land(1)
        vm.signedWith("m1", "m-1", "m-2")
    }

    // The reader gave the picture up in its crop: the wait ends and the edit is signed as it stands.
    @Test
    fun backingOutOfTheCropEndsTheHoldWithTheEditAsItStands() = runTest(dispatcher) {
        pictures.held("c.jpg")
        val vm = retitled(fakeUpload("m1"))
        vm.pick("c.jpg")
        vm.press()
        readOff("c.jpg")
        vm.isHeldAndFreeToChange()

        vm.onCropBack()
        settle()

        vm.signedWith("m1")
        assertThat(media.sent).isEqualTo(0)
    }

    // -- Refused as it was read: EditCompose.md:39, :107 --

    @Test
    fun aPictureRefusedInTheReadingDropsThePressItsLineStanding() = runTest(dispatcher) {
        pictures.held("bad.jpg")
        val vm = retitled(fakeUpload("m1"))
        vm.pick("bad.jpg")
        vm.press()

        readOff("bad.jpg")

        vm.isDroppedUnsigned()
        assertThat(vm.state.value.refused.map { it.reason }).containsExactly(UploadFailure.UNREADABLE_FILE)
        vm.press()
        vm.signedWith("m1")
    }

    @Test
    fun aRefusalBesideATakenPictureDropsThePressAndItsCropStands() = runTest(dispatcher) {
        pictures.held("c.jpg")
        val vm = retitled(fakeUpload("m1"))
        vm.pick("c.jpg", "bad.jpg")
        vm.press()

        readOff("c.jpg")

        vm.isDroppedUnsigned()
        assertThat(vm.state.value.refused).hasSize(1)
        assertThat(vm.inTheCrop()).containsExactly("c.jpg")
        vm.next()
        land(0)
        vm.isDroppedUnsigned()
        vm.press()
        vm.signedWith("m1", "m-1")
    }

    @Test
    fun aRefusalInTheSecondOfTwoPickingsDropsThePress() = runTest(dispatcher) {
        pictures.held("a.jpg")
        pictures.held("bad.jpg")
        val vm = retitled(fakeUpload("m1"))
        vm.pick("a.jpg")
        vm.pick("bad.jpg")
        vm.press()
        readOff("a.jpg")
        vm.isHeldAndFreeToChange()

        readOff("bad.jpg")

        vm.isDroppedUnsigned()
        assertThat(vm.inTheCrop()).containsExactly("a.jpg")
    }

    // -- The clip's cover: CoverCrop.md:27, :29 --

    private fun PostEditViewModel.signedWithTheCover(id: String?, taken: Boolean) {
        assertThat(content.sent).containsExactly(listOf(AttachmentClaim("v1", null, id, taken)))
        assertThat(state.value.saved).isTrue()
        noCropStoodOverTheSigning()
    }

    /** Pressed while the clip's first new face goes up, a second one picked since. */
    private fun heldOverASecondCover(): PostEditViewModel {
        val vm = retitled(clip)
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
        val vm = retitled(clip)
        vm.onPickCover("one.jpg")
        vm.press()
        vm.isHeldAndFreeToChange()

        vm.onCropBack()
        settle()
        vm.signedWithTheCover("p9", taken = true)
    }

    // -- Two pickings read at once: EditCompose.md:33 "the picked row grows by them", :39 --

    @Test
    fun aSecondPickingJoinsTheCropTheFirstOneRaised() = runTest(dispatcher) {
        pictures.held("a.jpg")
        pictures.held("b.jpg")
        val vm = retitled(fakeUpload("m1"))
        vm.pick("a.jpg")
        vm.pick("b.jpg")
        vm.press()
        readOff("a.jpg")
        readOff("b.jpg")
        assertThat(vm.inTheCrop()).containsExactly("a.jpg", "b.jpg").inOrder()

        vm.next()
        land(0)
        land(1)
        vm.signedWith("m1", "m-1", "m-2")
    }

    @Test
    fun aSecondPickingPastTheCapIsRefusedInTheCapsWordsAndDropsThePress() = runTest(dispatcher) {
        pictures.held("a.jpg")
        pictures.held("b.jpg")
        val vm = retitled((1..9).map { fakeUpload("m$it") })
        vm.pick("a.jpg")
        vm.pick("b.jpg")
        vm.press()
        readOff("a.jpg")
        vm.isHeldAndFreeToChange()

        readOff("b.jpg")

        assertThat(vm.inTheCrop()).containsExactly("a.jpg")
        assertThat(vm.state.value.refused.map { it.uri to it.reason })
            .containsExactly("b.jpg" to UploadFailure.POST_PICTURE_COUNT)
        vm.isDroppedUnsigned()
    }

    // The same file picked twice is one picture: kept once, sent once, refused never.
    @Test
    fun aFileInBothPickingsIsTakenOnce() = runTest(dispatcher) {
        pictures.held("a.jpg")
        pictures.held("b.jpg")
        val vm = retitled(fakeUpload("m1"))
        vm.pick("a.jpg")
        vm.pick("a.jpg", "b.jpg")
        readOff("a.jpg")
        vm.next()
        readOff("b.jpg")
        assertThat(vm.inTheCrop()).containsExactly("b.jpg")
        vm.next()

        assertThat(vm.state.value.gallery.pictures.map { it.key }).containsExactly("m1", "a.jpg", "b.jpg").inOrder()
        assertThat(vm.state.value.refused).isEmpty()
        assertThat(media.sent).isEqualTo(2)
    }

    // -- Retry after no word back, a new face on its way since: EditCompose.md:81, :89 --

    /** Signed with no word back, a new face going up since, the first attempt read as [state] at the Retry. */
    private fun retriedOverARunningCover(state: WriteState, beforehand: () -> Unit = {}): PostEditViewModel {
        host.unheardApproves = 1
        val vm = retitled(clip)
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
