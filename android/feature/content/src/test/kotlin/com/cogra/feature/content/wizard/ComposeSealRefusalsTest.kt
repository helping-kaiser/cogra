// The post seal's readings of an answered refusal in its ViewModel: an
// unverified mail address (NetworkError.md:43), a rate limit at the prepare
// (copy-voice, Faults by code, RATE_LIMITED), and the reading gone once a fact
// changes on the seal (SealSigning.md:33). The foot each one draws is
// ComposeWizardScreenTest's.

package com.cogra.feature.content.wizard

import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.ErrorCode
import com.cogra.domain.LicenseChoice
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.UserError
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.references.ReferenceClaim
import com.cogra.domain.references.ReferenceTargetView
import com.cogra.domain.signing.ContentShape
import com.cogra.domain.signing.SentContent
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.postExpectation
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.InMemoryComposeDraftStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.InMemorySealedDraftStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_NODE_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingSettingsRepository
import com.cogra.domain.testing.ThrowingVideoProcessor
import com.cogra.domain.testing.ThrowingWriteRepository
import com.cogra.domain.testing.faithfulContent
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testGraphIds
import com.cogra.domain.topics.TagClaim
import com.cogra.feature.content.ReferenceCandidateRow
import com.cogra.feature.content.edit.HeldSubmitHost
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
class ComposeSealRefusalsTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val host = HeldSubmitHost(sealer)
    private val drafts = InMemoryComposeDraftStore()

    /** Every prepare answers [refusal] while one is set, and is faithful otherwise. */
    private val content = object : ThrowingContentRepository() {
        var refusal: ErrorCode? = null

        override suspend fun preparePost(
            title: String?,
            description: String?,
            content: String?,
            license: LicenseChoice,
            tags: List<TagClaim>,
            references: List<ReferenceClaim>,
            attachments: List<AttachmentClaim>,
            sensitive: Boolean,
            sensitiveReason: String?,
            pDirected: Double,
        ): Outcome<PreparedContentView> {
            refusal?.let { return Outcome.Refused(listOf(UserError(it, "no"))) }
            val sent = SentContent(title, description, content, attachments, sensitive, sensitiveReason)
            val ordered = postExpectation(
                pDirected,
                license,
                faithfulContent(TEST_NODE_ID, sent, ContentShape.POST),
                tags,
                references,
                testGraphIds(references.map { it.targetId }),
            )
            return Outcome.Success(PreparedContentView(TEST_NODE_ID, sealer.stageFaithful(ordered)))
        }
    }

    private val settings = object : ThrowingSettingsRepository() {
        override suspend fun defaultLicense(): Outcome<LicenseChoice?> = Outcome.Success(null)
    }

    private fun viewModel() = ComposeWizardViewModel(
        content = content,
        references = ThrowingReferenceRepository(),
        media = ThrowingMediaRepository(),
        processor = ThrowingMediaProcessor(),
        video = ThrowingVideoProcessor(),
        drafts = drafts,
        seals = InMemorySealedDraftStore(drafts),
        signer = WriteSigner(host, identity),
        stagedWrites = host,
        settings = settings,
        search = ScriptedSearchRepository(),
        identity = identity,
        tokens = signedInSession(),
        didntSign = DidntSignRows(InMemoryDidntSignStore(), ThrowingWriteRepository()),
    )

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private fun ComposeWizardViewModel.press() {
        onSign()
        settle()
    }

    /** A words post with one tag and one citation, walked to its seal and signed once. */
    private fun signedOnce(): ComposeWizardViewModel = viewModel().apply {
        start()
        settle()
        onModeChange(BodyMode.Words)
        onBodyChange("Salt maps of the coast road")
        onNext() // body -> details
        tagPicker.onStageTag("salt")
        referencePicker.onStageReference(ReferenceCandidateRow("u1", ReferenceTargetView.Profile("u1", "u1", null)))
        onNext() // details -> seal
        onSensitiveChange(true)
        press()
    }

    // NetworkError.md:43, answered at the prepare.
    @Test
    fun anUnverifiedMailAtThePrepareIsItsOwnFault() = runTest(dispatcher) {
        content.refusal = ErrorCode.EMAIL_NOT_VERIFIED
        assertThat(signedOnce().state.value.fault).isEqualTo(SealFault.UnverifiedEmail)
    }

    // NetworkError.md:43, answered at the signing.
    @Test
    fun anUnverifiedMailAtTheSigningIsItsOwnFault() = runTest(dispatcher) {
        host.refuseSubmits = ErrorCode.EMAIL_NOT_VERIFIED
        assertThat(signedOnce().state.value.fault).isEqualTo(SealFault.UnverifiedEmail)
    }

    // copy-voice, Faults by code, RATE_LIMITED: nothing signed, the draft kept, the submit stays.
    @Test
    fun aRateLimitAtThePrepareIsItsOwnFaultAndKeepsTheDraft() = runTest(dispatcher) {
        content.refusal = ErrorCode.RATE_LIMITED
        val vm = signedOnce()
        assertThat(vm.state.value.fault).isEqualTo(SealFault.Limited)
        assertThat(vm.state.value.signEnabled).isTrue()
        assertThat(vm.state.value.body).isEqualTo("Salt maps of the coast road")
        assertThat(drafts.held?.body).isEqualTo("Salt maps of the coast road")
        assertThat(sealer.staged).isEmpty()

        content.refusal = null
        vm.press()
        assertThat(vm.state.value.fault).isNull()
        assertThat(sealer.staged).isNotEmpty()
    }

    // SealSigning.md:33, the seal's sheets: the mark's reason and the weights.
    @Test
    fun aFactChangedOnTheSealTakesTheRefusalReadingAway() = runTest(dispatcher) {
        content.refusal = ErrorCode.FORBIDDEN
        val vm = signedOnce()
        val changes = mapOf<String, () -> Unit>(
            "reason" to { vm.onSensitiveReasonChange("Coast road at night") },
            "tag relevance" to { vm.onTagRelevanceChange("salt", MOVED) },
            "tag confidence" to { vm.onTagConfidenceChange("salt", MOVED) },
            "cited relevance" to { vm.onReferenceRelevanceChange("u1", MOVED) },
            "cited support" to { vm.onReferenceSupportChange("u1", MOVED) },
        )
        val stood = changes.filter { (_, change) ->
            assertThat(vm.state.value.fault).isEqualTo(SealFault.NotThrough)
            change()
            val stands = vm.state.value.fault != null
            vm.press()
            stands
        }
        assertThat(stood.keys).isEmpty()
    }

    private companion object {
        const val MOVED = 0.9
    }
}
