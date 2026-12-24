// A topic's or a citation's own prepare answered EMAIL_NOT_VERIFIED: the whole
// edit is refused, so its line takes the commit's place (NetworkError.md:43),
// and the chip is not marked with the server's words.

package com.cogra.feature.content.edit

import com.cogra.crypto.ActorKey
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.references.ReferenceTargetView
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FaithfulMediaRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_POST_ID
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.cogra.feature.content.ReferenceCandidateRow
import com.cogra.feature.content.wizard.SealFault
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
class PostEditUnverifiedMailTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val refusal = Outcome.Refused(listOf(UserError(ErrorCode.EMAIL_NOT_VERIFIED, "no")))

    private val topics = object : ThrowingTopicRepository() {
        override suspend fun prepareTag(
            target: String,
            name: String,
            pDirected: Double,
            pInterest: Double,
        ): Outcome<List<PreparedWriteView>> = refusal
    }

    private val references = object : ThrowingReferenceRepository() {
        override suspend fun prepareReference(
            artifact: String,
            target: String,
            relevance: Double,
            support: Double,
        ): Outcome<List<PreparedWriteView>> = refusal
    }

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun pressed(change: PostEditViewModel.() -> Unit): PostEditUiState {
        val vm = PostEditViewModel(
            CountingPostEdits(sealer),
            topics,
            references,
            WriteSigner(sealer, identity),
            identity,
            FaithfulMediaRepository(),
            ScriptedPictures(),
            ScriptedClips(),
            ScriptedSearchRepository(),
            removedMeanwhile(),
            sealer,
            signedInSession(),
        )
        vm.start(TEST_POST_ID)
        dispatcher.scheduler.advanceUntilIdle()
        vm.change()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        return vm.state.value
    }

    @Test
    fun aTagsPrepareStandsTheLineAndMarksNoChip() = runTest(dispatcher) {
        val state = pressed { tagPicker.onStageTag("salt") }
        assertThat(state.fault).isEqualTo(SealFault.UnverifiedEmail)
        assertThat(state.refusal).isNull()
        assertThat(state.tagSection).isEqualTo(state.tagSection.withoutErrors())
    }

    @Test
    fun aCitationsPrepareStandsTheLineAndMarksNoChip() = runTest(dispatcher) {
        val row = ReferenceCandidateRow("u1", ReferenceTargetView.Profile("u1", "u1", null))
        val state = pressed { referencePicker.onStageReference(row) }
        assertThat(state.fault).isEqualTo(SealFault.UnverifiedEmail)
        assertThat(state.refusal).isNull()
        assertThat(state.referenceSection).isEqualTo(state.referenceSection.withoutErrors())
    }
}
