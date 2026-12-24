// A citation the comment already carries, revised in its edit (RefPairEdit.md,
// CommentEdit.md:57-69): its records net, so what is signed is the pick.

package com.cogra.feature.content.reply

import com.cogra.crypto.ActorKey
import com.cogra.domain.CommentForEdit
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ReferenceClaimView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.node
import com.cogra.domain.signing.referenceClaim
import com.cogra.domain.signing.referenceWithdrawal
import com.cogra.domain.testing.FaithfulMediaRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_COMMENT_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testGraphId
import com.cogra.domain.testing.testMentionTarget
import com.cogra.domain.testing.testReferenceClaim
import com.cogra.feature.content.edit.ScriptedClips
import com.cogra.feature.content.editableRow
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
class CommentEditCitationTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)

    /** Reads the comment with [cited]; every prepare throws, so an edit record would fail the test. */
    private class CitingContent : ThrowingContentRepository() {
        var cited: List<ReferenceClaimView> = emptyList()

        override suspend fun commentForEdit(id: String): Outcome<CommentForEdit?> = Outcome.Success(
            CommentForEdit(
                comment = testComment(id, references = cited),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )
    }

    private class ScriptedReferences(
        private val sealer: SealingWriteRepository,
        private val content: CitingContent,
    ) : ThrowingReferenceRepository() {
        /** What each prepared record was asked to carry: target, relevance, support. */
        val staged = mutableListOf<Triple<String, Double, Double>>()
        val withdrawn = mutableListOf<String>()

        override suspend fun prepareReference(
            artifact: String,
            target: String,
            relevance: Double,
            support: Double,
        ): Outcome<List<PreparedWriteView>> {
            staged += Triple(target, relevance, support)
            val claim = referenceClaim(node(testGraphId(artifact)), testGraphId(target), relevance, support)
            return Outcome.Success(sealer.stageFaithful(Expectation(listOf(claim))))
        }

        override suspend fun prepareReferenceWithdrawal(
            artifact: String,
            target: String,
        ): Outcome<List<PreparedWriteView>> {
            withdrawn += target
            val claim = content.cited.first { it.editableRow()?.targetId == target }
            val walkBack = referenceWithdrawal(
                testGraphId(artifact),
                testGraphId(target),
                claim.rawRelevance,
                claim.rawSupport,
                claim.withdrawalCost,
            )
            return Outcome.Success(sealer.stageFaithful(Expectation(emptyList(), listOf(walkBack))))
        }
    }

    private val content = CitingContent()
    private val references = ScriptedReferences(sealer, content)

    private fun opened(): CommentEditViewModel {
        val vm = CommentEditViewModel(
            content,
            references,
            FaithfulMediaRepository(),
            ThrowingMediaProcessor(),
            WriteSigner(sealer, identity),
            ThrowingTopicRepository(),
            ScriptedClips(),
            ScriptedSearchRepository(),
            removedMeanwhile(),
            sealer,
            identity,
            signedInSession(),
        )
        vm.start(TEST_COMMENT_ID, "A post")
        dispatcher.scheduler.advanceUntilIdle()
        return vm
    }

    @Before
    fun setDispatcher() = Dispatchers.setMain(dispatcher)

    @After
    fun resetDispatcher() = Dispatchers.resetMain()

    /** RefPairEdit.md:25 over a comment: 0.10 + 0.20 = 0.30, and what is signed is the 0.20. */
    @Test
    fun aStandingCitationSignsThePickAndNeverThePairItComesTo() = runTest(dispatcher) {
        content.cited = listOf(testReferenceClaim(testMentionTarget("juno")))
        val vm = opened()
        vm.onReferenceRelevanceChange("user-juno", 0.2)
        vm.onReferenceSupportChange("user-juno", 0.0)

        assertThat(vm.state.value.referenceSection.references.single().relevance).isEqualTo(0.3)
        assertThat(vm.state.value.signedActionCount).isEqualTo(1)
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(references.staged).containsExactly(Triple("user-juno", 0.2, 0.0))
        assertThat(vm.state.value.saved).isTrue()
    }

    /** RefPairEdit.md:27: a pick left at the origin counts no act. */
    @Test
    fun aStandingCitationsPickAtTheOriginIsNoAct() = runTest(dispatcher) {
        content.cited = listOf(testReferenceClaim(testMentionTarget("juno")))
        val vm = opened()
        vm.onReferenceRelevanceChange("user-juno", 0.0)
        vm.onReferenceSupportChange("user-juno", 0.0)

        assertThat(vm.state.value.signedActionCount).isEqualTo(0)
        assertThat(vm.state.value.canSign).isFalse()
    }

    /** 1.40 raw, read as +1.00, picked -0.50: 1.40 - 0.50 = 0.90, and the record is the -0.50. */
    @Test
    fun aCitationPastTheRangeIsCountedFromItsRawSum() = runTest(dispatcher) {
        content.cited =
            listOf(testReferenceClaim(testMentionTarget("juno"), relevance = 1.0).copy(rawRelevance = 1.4))
        val vm = opened()
        vm.onReferenceRelevanceChange("user-juno", -0.5)
        vm.onReferenceSupportChange("user-juno", 0.0)

        assertThat(vm.state.value.referenceSection.references.single().relevance).isEqualTo(0.9)
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(references.staged).containsExactly(Triple("user-juno", -0.5, 0.0))
        assertThat(vm.state.value.saved).isTrue()
    }

    /** CommentEdit.md:57: the withdrawal nets what stands, at its real count, whatever was picked before. */
    @Test
    fun aCitationWithdrawalSignsItsCounterRecordsAndNoPick() = runTest(dispatcher) {
        content.cited = listOf(
            testReferenceClaim(testMentionTarget("juno"), relevance = 1.0, withdrawalCost = 2)
                .copy(rawRelevance = 1.5),
        )
        val vm = opened()
        vm.onReferenceRelevanceChange("user-juno", 0.2)
        vm.onRemoveReference("user-juno")
        assertThat(vm.state.value.signedActionCount).isEqualTo(2)

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(references.withdrawn).containsExactly("user-juno")
        assertThat(references.staged).isEmpty()
        assertThat(vm.state.value.saved).isTrue()
    }
}
