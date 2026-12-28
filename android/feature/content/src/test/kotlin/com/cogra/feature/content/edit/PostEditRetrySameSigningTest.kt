// The post edit's Retry (EditCompose.md:81 "the same signing is asked again",
// :89 "the server is asked what became of the attempt before anything is
// signed AND NEVER a second edit is signed"). A second prepare beside a first
// whose approval may be out would sign the edit twice, so these count them.

package com.cogra.feature.content.edit

import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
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
import com.cogra.domain.testing.FaithfulMediaRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_ACCOUNT_ID
import com.cogra.domain.testing.TEST_POST_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.faithfulContent
import com.cogra.domain.testing.removedMeanwhile
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testGraphId
import com.cogra.domain.testing.testPost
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

/** The post loads; each edit record's prepare is faithful, stages a NEW write and counts itself. */
internal class CountingPostEdits(private val sealer: SealingWriteRepository) : ThrowingContentRepository() {
    var prepares = 0

    /** The pictures each prepare was sent, by their assets. */
    val sentPictures = mutableListOf<List<String>>()

    override suspend fun post(
        id: String,
        commentsFirst: Int,
        commentsAfter: String?,
        includePending: Boolean,
    ): Outcome<PostDetail?> = Outcome.Success(
        PostDetail(
            post = testPost(id, title = "Loaded title", body = "Loaded body"),
            comments = Page(emptyList(), null, hasNextPage = false),
        ),
    )

    override suspend fun postSelfMark(id: String): Outcome<SelfMarkView?> =
        Outcome.Success(SelfMarkView(sensitive = false, reason = null))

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
        prepares += 1
        sentPictures += attachments.map { it.mediaId }
        val sent = SentContent(title, description, content, attachments, sensitive, sensitiveReason)
        val record = postEdit(testGraphId(id), faithfulContent(id, sent, ContentShape.POST), pDirected)
        return Outcome.Success(PreparedContentView(id, sealer.stageFaithful(Expectation(listOf(record)))))
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class PostEditRetrySameSigningTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val answers = AnswerLosingWriteRepository(sealer)
    private val host = UnheardApprovalHost(answers)
    private val session = signedInSession()
    private val content = CountingPostEdits(sealer)

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    /** The edit retitled and signed once. */
    private fun signedOnce(): PostEditViewModel = PostEditViewModel(
        content,
        ThrowingTopicRepository(),
        ThrowingReferenceRepository(),
        WriteSigner(host, identity),
        identity,
        FaithfulMediaRepository(),
        ScriptedPictures(),
        ScriptedClips(),
        ScriptedSearchRepository(),
        removedMeanwhile(),
        host,
        session,
    ).apply {
        start(TEST_POST_ID)
        dispatcher.scheduler.advanceUntilIdle()
        onTitleChange("Retitled")
        press()
    }

    private fun PostEditViewModel.press() {
        onSign()
        dispatcher.scheduler.advanceUntilIdle()
    }

    // EditCompose.md:81: the pre-commitment was taken, its answer lost.
    @Test
    fun aLostSubmitAnswerRetriedSignsTheSameEditAndPreparesNothing() = runTest(dispatcher) {
        answers.loseSubmits = 1
        val vm = signedOnce()
        val first = answers.submitted.toList()

        vm.press()

        assertThat(content.prepares).isEqualTo(1)
        assertThat(host.sent).isEqualTo(first)
        assertThat(vm.state.value.saved).isTrue()
    }

    // NetworkError.md:11: the server, asked once at the lost answer, says the
    // approval was taken: the edit closes as signed, nothing sent again.
    @Test
    fun aLostApprovalAnswerTheServerSaysWasTakenClosesAsSigned() = runTest(dispatcher) {
        answers.loseApproves = 1
        val vm = signedOnce()

        assertThat(vm.state.value.saved).isTrue()
        assertThat(answers.read).hasSize(1)
        assertThat(host.sent).hasSize(1)
        assertThat(content.prepares).isEqualTo(1)
    }

    // EditCompose.md:89, :91: the read got no answer either, then Retry does.
    @Test
    fun anEditAlreadyTakenClosesAsSignedOnRetryAndSignsNoSecondOne() = runTest(dispatcher) {
        answers.loseApproves = 1
        answers.readsFail = true
        val vm = signedOnce()
        assertThat(vm.state.value.saved).isFalse()
        answers.readsFail = false

        vm.press()

        assertThat(content.prepares).isEqualTo(1)
        assertThat(host.sent).hasSize(1)
        assertThat(vm.state.value.saved).isTrue()
    }

    // EditCompose.md:85, api-spec.md APPROVAL_OUTCOME_UNKNOWN: the act may land.
    @Test
    fun anUnknownOutcomeIsNeverTheBugNoticeAndItsRetryPreparesNothing() = runTest(dispatcher) {
        host.unheardApproves = 1
        val vm = signedOnce()
        assertThat(vm.state.value.bugNotice).isFalse()

        vm.press()

        assertThat(content.prepares).isEqualTo(1)
        assertThat(host.sent.distinct()).hasSize(1)
        assertThat(vm.state.value.saved).isTrue()
    }

    // EditCompose.md:89: a refusal of the re-sent approval says nothing of the
    // first one, which the server still reads as unconfirmed.
    @Test
    fun aRefusedResendOverAnUnconfirmedApprovalPreparesNoSecondEdit() = runTest(dispatcher) {
        host.unheardApproves = 1
        host.refuseApproves = ErrorCode.FORBIDDEN
        val vm = signedOnce()

        vm.press()
        vm.press()

        assertThat(content.prepares).isEqualTo(1)
        assertThat(vm.state.value.saved).isFalse()
        assertThat(vm.state.value.bugNotice).isFalse()

        // The host's own later word ends it: taken.
        answers.hostSays(host.sent.first(), WriteState.LANDED)
        vm.press()
        assertThat(content.prepares).isEqualTo(1)
        assertThat(vm.state.value.saved).isTrue()
    }

    // EditCompose.md:89: with no answer to the question, nothing is signed.
    @Test
    fun aRetryWhoseReadDoesNotAnswerSignsNothing() = runTest(dispatcher) {
        answers.loseApproves = 1
        answers.readsFail = true
        val vm = signedOnce()

        vm.press()

        assertThat(content.prepares).isEqualTo(1)
        assertThat(host.sent).hasSize(1)
        assertThat(vm.state.value.saved).isFalse()
    }

    // EditCompose.md:89: the question is the signed batch's alone, so no form guard holds it back.
    @Test
    fun aRetryAfterNoWordBackAsksPastTheFormsGuards() = runTest(dispatcher) {
        host.unheardApproves = 1
        val vm = signedOnce()
        vm.onTitleChange("x".repeat(OVER_ANY_CAP))
        assertThat(vm.state.value.canSign).isFalse()

        vm.press()

        assertThat(content.prepares).isEqualTo(1)
        assertThat(vm.state.value.saved).isTrue()
    }

    // SigningAfterClose.md:27: a fresh one only when nothing of the first is alive.
    @Test
    fun anExpiredAttemptIsAskedAfterAndThenPreparedAnew() = runTest(dispatcher) {
        answers.loseSubmits = 1
        val vm = signedOnce()
        val first = answers.submitted.single()
        answers.hostSays(first, WriteState.EXPIRED)
        answers.read.clear()

        vm.press()

        assertThat(answers.read).contains(first)
        assertThat(content.prepares).isEqualTo(2)
        assertThat(host.sent).doesNotContain(first)
        assertThat(vm.state.value.saved).isTrue()
    }

    // auth.md "Multi-account device custody": the attempt is its account's.
    @Test
    fun aRetryUnderAnotherAccountRunsNothingAndTheAttemptStands() = runTest(dispatcher) {
        answers.loseSubmits = 1
        val vm = signedOnce()
        session.tokens.value = AuthTokens("access-b", "refresh-b", "acct-b")

        vm.press()

        assertThat(content.prepares).isEqualTo(1)
        assertThat(host.sent).isEmpty()
        assertThat(vm.state.value.pressed).isFalse()

        session.tokens.value = AuthTokens("access-a", "refresh-a", TEST_ACCOUNT_ID)
        vm.press()

        assertThat(content.prepares).isEqualTo(1)
        assertThat(vm.state.value.saved).isTrue()
    }

    private companion object {
        const val OVER_ANY_CAP = 20_000
    }
}
