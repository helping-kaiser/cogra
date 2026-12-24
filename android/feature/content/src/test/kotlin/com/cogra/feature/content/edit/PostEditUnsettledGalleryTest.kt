// The post edit asked again after no word back while its pictures are not
// settled. The edit is complete state, so a prepare sent before every picture
// has its asset would strip the post's pictures: these read WHICH pictures each
// prepare was sent (EditCompose.md: nothing signs before the last byte lands).
// No press in the app reaches this today, since nothing changes while no word
// back stands; the prepare holds the line by itself.

package com.cogra.feature.content.edit

import com.cogra.crypto.ActorKey
import com.cogra.domain.WriteState
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.AnswerLosingWriteRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_POST_ID
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.google.common.truth.Truth.assertThat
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
class PostEditUnsettledGalleryTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val answers = AnswerLosingWriteRepository(sealer)
    private val host = UnheardApprovalHost(answers)
    private val content = CountingPostEdits(sealer)
    private val media = GatedMedia()

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    /**
     * Signed with no word back, a picture on its way up since, and the first
     * attempt then run out on the server: its Retry frees a fresh prepare.
     */
    private fun retriedOverARunningUpload(): PostEditViewModel {
        host.unheardApproves = 1
        val vm = PostEditViewModel(
            content,
            ThrowingTopicRepository(),
            ThrowingReferenceRepository(),
            WriteSigner(host, identity),
            identity,
            media,
            ScriptedPictures(media),
            ScriptedClips(),
            ScriptedSearchRepository(),
            removedMeanwhile(),
            host,
            signedInSession(),
        )
        vm.start(TEST_POST_ID)
        settle()
        vm.onTitleChange("Retitled")
        vm.onSign()
        settle()
        assertThat(vm.state.value.noWordBack).isTrue()
        vm.onAddPictures(listOf("a.jpg"))
        settle()
        vm.onCropDone()
        settle()
        assertThat(media.sent).isEqualTo(1)
        answers.hostSays(host.sent.single(), WriteState.EXPIRED)
        vm.onSign()
        settle()
        return vm
    }

    @Test
    fun aFreshPrepareAfterNoWordBackWaitsForTheUploadAndSendsThePicture() = runTest(dispatcher) {
        val vm = retriedOverARunningUpload()
        assertThat(content.sentPictures).containsExactly(emptyList<String>())
        assertThat(vm.state.value.heldPress).isTrue()
        assertThat(vm.state.value.locked).isFalse()

        media.land(0)
        settle()

        assertThat(content.sentPictures).containsExactly(emptyList<String>(), listOf("m-1")).inOrder()
        assertThat(vm.state.value.saved).isTrue()
    }

    @Test
    fun aFreshPrepareAfterNoWordBackIsNeverSentWhenTheUploadFails() = runTest(dispatcher) {
        val vm = retriedOverARunningUpload()

        media.fail(0)
        settle()

        assertThat(content.sentPictures).containsExactly(emptyList<String>())
        assertThat(vm.state.value.pressed).isFalse()
        assertThat(vm.state.value.saved).isFalse()
    }
}
