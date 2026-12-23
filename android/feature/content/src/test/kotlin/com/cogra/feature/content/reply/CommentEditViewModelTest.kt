package com.cogra.feature.content.reply

import com.cogra.crypto.ActorKey
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.CommentForEdit
import com.cogra.domain.ErrorCode
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedContentView
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ReferenceClaimView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.TopicClaimView
import com.cogra.domain.UserError
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.MediaProcessor
import com.cogra.domain.media.MediaRepository
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.signing.ContentShape
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.SentContent
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.commentEdit
import com.cogra.domain.signing.node
import com.cogra.domain.signing.referenceClaim
import com.cogra.domain.signing.referenceWithdrawal
import com.cogra.domain.signing.tagClaim
import com.cogra.domain.testing.FaithfulMediaRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_COMMENT_ID
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.faithfulContent
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testGraphId
import com.cogra.domain.testing.testHashtag
import com.cogra.domain.testing.testMentionTarget
import com.cogra.domain.testing.testParentOf
import com.cogra.domain.testing.testReferenceClaim
import com.cogra.feature.content.edit.GatedMedia
import com.cogra.feature.content.edit.ScriptedClips
import com.cogra.feature.content.edit.ScriptedPictures
import com.cogra.feature.content.editableRow
import com.cogra.feature.content.wizard.AssetUpload
import com.cogra.feature.content.wizard.SealFault
import com.cogra.feature.content.wizard.UploadFailure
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
import java.io.IOException

/**
 * `CommentEdit`'s flow.
 *
 * Two rules carry the weight here and neither was covered: the edit is
 * complete-state on every axis — so the standing sensitive mark has to
 * ride back untouched or the edit silently unveils the comment — and
 * topics and citations are never edit fields, so each change is its own
 * staged act beside the edit record.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class CommentEditViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)

    private class ScriptedContent(private val sealer: SealingWriteRepository) :
        ThrowingContentRepository() {
        var loaded: Outcome<CommentForEdit?> = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID, body = "As it stands"),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )
        var editOutcome: Outcome<PreparedContentView>? = null
        var editCalls = 0
        var lastBody: String? = null
        var lastAttachments: List<AttachmentClaim> = emptyList()
        var lastSensitive: Boolean? = null
        var lastSensitiveReason: String? = null

        /** The citations the read carries, once a test opens the edit on them. */
        var cited: List<ReferenceClaimView> = emptyList()
            set(value) {
                field = value
                loaded = Outcome.Success(
                    CommentForEdit(
                        comment = testComment(TEST_COMMENT_ID, body = "As it stands", references = value),
                        selfMark = SelfMarkView(sensitive = false, reason = null),
                    ),
                )
            }

        override suspend fun commentForEdit(id: String): Outcome<CommentForEdit?> = loaded

        override suspend fun prepareCommentEdit(
            id: String,
            content: String,
            attachments: List<AttachmentClaim>,
            sensitive: Boolean,
            sensitiveReason: String?,
        ): Outcome<PreparedContentView> {
            editCalls += 1
            lastBody = content
            lastAttachments = attachments
            lastSensitive = sensitive
            lastSensitiveReason = sensitiveReason
            return editOutcome
                ?: Outcome.Success(
                    PreparedContentView(
                        id,
                        // A faithful prepare: the edit record, its A leg at
                        // the node the comment answers.
                        sealer.stageFaithful(
                            Expectation(
                                listOf(
                                    commentEdit(
                                        testGraphId(testParentOf(id)),
                                        testGraphId(id),
                                        faithfulContent(
                                            id,
                                            SentContent(
                                                content = content,
                                                attachments = attachments,
                                                sensitive = sensitive,
                                                sensitiveReason = sensitiveReason,
                                            ),
                                            ContentShape.COMMENT,
                                        ),
                                    ),
                                ),
                            ),
                        ),
                    ),
                )
        }
    }

    private class ScriptedTopics(private val sealer: SealingWriteRepository) :
        ThrowingTopicRepository() {
        val staged = mutableListOf<Triple<String, String, Double>>()
        val interests = mutableListOf<Double>()
        var outcome: Outcome<List<PreparedWriteView>>? = null

        override suspend fun prepareTag(
            target: String,
            name: String,
            pDirected: Double,
            pInterest: Double,
        ): Outcome<List<PreparedWriteView>> {
            staged += Triple(target, name, pDirected)
            interests += pInterest
            return outcome ?: Outcome.Success(
                sealer.stageFaithful(
                    Expectation(listOf(tagClaim(node(testGraphId(target)), name, pDirected, pInterest))),
                ),
            )
        }
    }

    private class ScriptedReferences(
        private val sealer: SealingWriteRepository,
        private val content: ScriptedContent,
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

    private class ScriptedMedia : FaithfulMediaRepository() {
        var outcome: Outcome<MediaAssetView> = Outcome.Success(
            fakeUpload("m1"),
        )
        var calls = 0

        override suspend fun uploadMedia(picture: ProcessedPicture): Outcome<MediaAssetView> {
            calls += 1
            return outcome
        }
    }

    private class ScriptedProcessor : ThrowingMediaProcessor() {
        var processed: ProcessedPicture? = ProcessedPicture(ByteArray(4), 100, 100)
        var ratio: Float? = 1f

        override suspend fun process(uri: String, crop: CropSpec): ProcessedPicture? = processed
        override suspend fun aspectRatio(uri: String): Float? = ratio
    }

    private val content = ScriptedContent(sealer)
    private val topics = ScriptedTopics(sealer)
    private val media = ScriptedMedia()
    private val processor = ScriptedProcessor()
    private val references = ScriptedReferences(sealer, content)
    private val removals = com.cogra.domain.testing.ScriptedRemovalRepository()
    private val marks = com.cogra.domain.removal.RemovedMarks()

    private fun opened(
        media: MediaRepository = this.media,
        processor: MediaProcessor = this.processor,
    ): CommentEditViewModel {
        val vm = CommentEditViewModel(
            content,
            references,
            media,
            processor,
            WriteSigner(sealer, identity),
            topics,
            ScriptedClips(),
            com.cogra.domain.testing.ScriptedSearchRepository(),
            com.cogra.domain.testing.removedMeanwhile(removals, marks),
        )
        vm.start(TEST_COMMENT_ID, "A post")
        dispatcher.scheduler.advanceUntilIdle()
        return vm
    }

    @Before
    fun setDispatcher() = Dispatchers.setMain(dispatcher)

    @After
    fun resetDispatcher() = Dispatchers.resetMain()

    // -- Opening --

    @Test
    fun theEditOpensOnTheCommentAsItStands() = runTest(dispatcher) {
        val vm = opened()

        val s = vm.state.value
        assertThat(s.loading).isFalse()
        assertThat(s.body).isEqualTo("As it stands")
        assertThat(s.loadedBody).isEqualTo("As it stands")
        assertThat(s.parentTitle).isEqualTo("A post")
        // Nothing moved yet, so there is nothing to sign.
        assertThat(s.canSign).isFalse()
    }

    /** The editor opens on real stored parameters, not a fresh chip's defaults. */
    @Test
    fun standingTopicsOpenAtTheirOwnParameters() = runTest(dispatcher) {
        content.loaded = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID).copy(
                    topics = listOf(
                        TopicClaimView(testHashtag("rust"), relevance = 0.8, confidence = 0.6, pending = false),
                    ),
                ),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )
        val vm = opened()

        val tag = vm.state.value.tagSection.tags.single()
        assertThat(tag.name).isEqualTo("rust")
        assertThat(tag.relevance).isEqualTo(0.8)
        assertThat(tag.confidence).isEqualTo(0.6)
        // Loaded as the baseline, so leaving it alone re-declares nothing.
        assertThat(vm.state.value.tagSection.adds).isEmpty()
    }

    @Test
    fun aCommentThatIsNoLongerThereSaysSoRatherThanLoadingForever() = runTest(dispatcher) {
        content.loaded = Outcome.Success(null)
        val vm = opened()

        assertThat(vm.state.value.loading).isFalse()
        assertThat(vm.state.value.refusal).isNotNull()
    }

    @Test
    fun aFailedReadIsATransportFaultRatherThanAMissingComment() = runTest(dispatcher) {
        content.loaded = Outcome.Failed(IOException("down"))
        val vm = opened()

        assertThat(vm.state.value.transportFailed).isTrue()
        assertThat(vm.state.value.refusal).isNull()
    }

    /**
     * A card counting 3 opens an edit holding exactly those 3 citations: the
     * card carries only the count, and the edit's own read (`CommentForEdit`)
     * carries the list beside it — the set the edit is reckoned against.
     */
    @Test
    fun anEditOpenedFromACardCountingThreeHoldsAllThreeCitations() = runTest(dispatcher) {
        val cited = listOf("ada", "mira", "sol").map { testReferenceClaim(testMentionTarget(it)) }
        content.loaded = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID, references = cited).copy(referenceCount = 3),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )
        val vm = opened()

        val section = vm.state.value.referenceSection
        // The rows name their targets by L2 id — what a write addresses.
        assertThat(section.references.map { it.targetId }).containsExactly("user-ada", "user-mira", "user-sol")
        assertThat(section.loaded.map { it.targetId }).containsExactly("user-ada", "user-mira", "user-sol")
        // Loaded as the baseline: nothing staged, nothing withdrawn.
        assertThat(section.adds).isEmpty()
        assertThat(vm.state.value.canSign).isFalse()
    }

    /** A read that carried the count without the list never opens an edit that would lose citations. */
    @Test
    fun aReadWithoutTheListOpensNoEdit() = runTest(dispatcher) {
        content.loaded = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID, references = null).copy(referenceCount = 3),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )
        val vm = opened()

        assertThat(vm.state.value.loading).isFalse()
        assertThat(vm.state.value.transportFailed).isTrue()
        assertThat(vm.state.value.referenceSection.loaded).isEmpty()
    }

    // -- A standing citation (RefPairEdit.md, CommentEdit.md:57-69) --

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
        assertThat(content.editCalls).isEqualTo(0)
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
                .copy(rawRelevance = 1.4),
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

    // -- Signing --

    /** The rule the class exists to keep. */
    @Test
    fun theStandingSensitiveMarkRidesBackUntouched() = runTest(dispatcher) {
        content.loaded = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID, body = "As it stands"),
                selfMark = SelfMarkView(sensitive = true, reason = "graphic"),
            ),
        )
        val vm = opened()
        vm.onBodyChange("Reworded")

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastSensitive).isTrue()
        assertThat(content.lastSensitiveReason).isEqualTo("graphic")
        assertThat(vm.state.value.saved).isTrue()
    }

    /**
     * The mark is a term of the edit record, so moving it alone still
     * has to write one — otherwise the switch moves on screen and
     * nothing reaches the graph (backlog 25.2).
     */
    @Test
    fun anEditWhoseOnlyChangeIsTheMarkStillStagesItsRecord() = runTest(dispatcher) {
        val vm = opened()
        assertThat(vm.state.value.canSign).isFalse()

        vm.onSensitiveChange(true)
        vm.onSensitiveReasonChange("A dead seabird.")
        assertThat(vm.state.value.signedActionCount).isEqualTo(1)
        assertThat(vm.state.value.canSign).isTrue()

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.editCalls).isEqualTo(1)
        // The words are untouched and ride complete all the same.
        assertThat(content.lastBody).isEqualTo("As it stands")
        assertThat(content.lastSensitive).isTrue()
        assertThat(content.lastSensitiveReason).isEqualTo("A dead seabird.")
    }

    /** A reason moved under an off switch is a change to nothing. */
    @Test
    fun aReasonTypedWhileUnmarkedStagesNothing() = runTest(dispatcher) {
        val vm = opened()
        vm.onSensitiveReasonChange("Never shown")
        assertThat(vm.state.value.signedActionCount).isEqualTo(0)
        assertThat(vm.state.value.canSign).isFalse()
    }

    @Test
    fun unmarkingAMarkedCommentDropsItsReasonWithIt() = runTest(dispatcher) {
        content.loaded = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID, body = "As it stands"),
                selfMark = SelfMarkView(sensitive = true, reason = "graphic"),
            ),
        )
        val vm = opened()
        vm.onSensitiveChange(false)

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastSensitive).isFalse()
        assertThat(content.lastSensitiveReason).isNull()
    }

    @Test
    fun anEditThatChangedOnlyATopicStagesNoEditRecord() = runTest(dispatcher) {
        val vm = opened()
        vm.onTagInputChange("rust")
        vm.onAddTag()

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.editCalls).isEqualTo(0)
        assertThat(topics.staged).hasSize(1)
        assertThat(vm.state.value.saved).isTrue()
    }

    /** A topic taken off is a further Tag at (0,0) (hashtag.md §4). */
    @Test
    fun aRemovedTopicIsStagedAsAWithdrawalRatherThanADeletion() = runTest(dispatcher) {
        content.loaded = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID).copy(
                    topics = listOf(
                        TopicClaimView(testHashtag("rust"), relevance = 0.8, confidence = 0.6, pending = false),
                    ),
                ),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )
        val vm = opened()
        vm.onRemoveTag("rust")

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        val staged = topics.staged.single()
        assertThat(staged.second).isEqualTo("rust")
        assertThat(staged.third).isEqualTo(0.0)
        // The un-tag signs (0,0) whatever the removed chip showed (0.6):
        // zero on one parameter alone would still be a claim.
        assertThat(topics.interests.single()).isEqualTo(0.0)
    }

    @Test
    fun anEditThatChangedNothingSignsNothing() = runTest(dispatcher) {
        val vm = opened()

        assertThat(vm.state.value.signedActionCount).isEqualTo(0)
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.editCalls).isEqualTo(0)
        assertThat(topics.staged).isEmpty()
    }

    @Test
    fun theGalleryIsSentComplete() = runTest(dispatcher) {
        val vm = opened()
        vm.onPicked(listOf("a.jpg"))
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAltTextChange("a.jpg", "A picture")

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastAttachments).containsExactly(AttachmentClaim("m1", "A picture"))
    }

    /**
     * A covered clip's cover rides the edit unchanged: the screen draws
     * no cover picker, so the loaded cover is the only source for it,
     * and dropping it on the way to the signed claim would silently
     * erase it (root CLAUDE.md "never erase silently").
     */
    @Test
    fun anEditKeepsTheClipsCoverThrough() = runTest(dispatcher) {
        content.loaded = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID).copy(
                    attachments = listOf(
                        MediaAssetView(
                            id = "m1",
                            url = "https://media/m1",
                            altText = null,
                            status = FieldStatus.NORMAL,
                            aspectRatio = 16f / 9f,
                            durationMs = 12_000,
                            cover = MediaAssetView(
                                id = "cover-1",
                                url = "https://media/cover-1",
                                altText = null,
                                status = FieldStatus.NORMAL,
                                aspectRatio = 16f / 9f,
                            ),
                            coverTaken = true,
                        ),
                    ),
                ),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )
        val vm = opened()

        vm.onBodyChange("Reworded")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastAttachments)
            .containsExactly(AttachmentClaim("m1", null, "cover-1", coverTaken = true))
    }

    /**
     * A chosen cover's `coverTaken` is the same kind of state as a taken
     * one's — carried through, never flipped by the round trip (PR #874).
     */
    @Test
    fun anEditKeepsAChosenCoversNotTakenFlagThrough() = runTest(dispatcher) {
        content.loaded = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID).copy(
                    attachments = listOf(
                        MediaAssetView(
                            id = "m1",
                            url = "https://media/m1",
                            altText = null,
                            status = FieldStatus.NORMAL,
                            aspectRatio = 16f / 9f,
                            durationMs = 12_000,
                            cover = MediaAssetView(
                                id = "cover-1",
                                url = "https://media/cover-1",
                                altText = null,
                                status = FieldStatus.NORMAL,
                                aspectRatio = 16f / 9f,
                            ),
                            coverTaken = false,
                        ),
                    ),
                ),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )
        val vm = opened()

        vm.onBodyChange("Reworded")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastAttachments)
            .containsExactly(AttachmentClaim("m1", null, "cover-1", coverTaken = false))
    }

    /** No cover was ever chosen, so the edit re-states none. */
    @Test
    fun anEditOfAnUncoveredClipSendsNoCover() = runTest(dispatcher) {
        content.loaded = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID).copy(
                    attachments = listOf(
                        MediaAssetView(
                            id = "m1",
                            url = "https://media/m1",
                            altText = null,
                            status = FieldStatus.NORMAL,
                            aspectRatio = 16f / 9f,
                            durationMs = 12_000,
                        ),
                    ),
                ),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )
        val vm = opened()

        vm.onBodyChange("Reworded")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastAttachments).containsExactly(AttachmentClaim("m1", null))
    }

    // CommentEdit.md: the signing refused for one staged act whose target landed
    // stands the notice This shouldn't have happened, no row marked (SealFaultBug).
    @Test
    fun aRefusedStagedActStandsTheBugNotice() = runTest(dispatcher) {
        val vm = opened()
        vm.onBodyChange("Reworded")
        vm.onTagInputChange("rust")
        vm.onAddTag()
        topics.outcome = Outcome.Refused(
            listOf(UserError(ErrorCode.BAD_INPUT, "no such topic", field = listOf("tags", "0"))),
        )

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.fault).isEqualTo(SealFault.Bug)
        assertThat(vm.state.value.tagSection.tags.single().error).isNull()
        assertThat(vm.state.value.refusal).isNull()
        assertThat(vm.state.value.submitting).isFalse()
    }

    @Test
    fun aTransportFaultAtPrepareIsNotARefusal() = runTest(dispatcher) {
        content.editOutcome = Outcome.Failed(IOException("down"))
        val vm = opened()
        vm.onBodyChange("Reworded")

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.transportFailed).isTrue()
        assertThat(vm.state.value.submitting).isFalse()
        assertThat(vm.state.value.saved).isFalse()
    }

    // -- Pictures --

    @Test
    fun bytesThatDoNotDecodeNeverReachTheWire() = runTest(dispatcher) {
        processor.processed = null
        val vm = opened()

        vm.onPicked(listOf("a.jpg"))
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(media.calls).isEqualTo(0)
        assertThat(vm.state.value.gallery.uploads.single().upload)
            .isEqualTo(AssetUpload.Failed(UploadFailure.UNREADABLE_PICTURE))
        assertThat(vm.state.value.gallery.uploadsFailed).isEqualTo(1)
    }

    @Test
    fun removingAPickTakesItOutOfTheGallery() = runTest(dispatcher) {
        val vm = opened()
        vm.onPicked(listOf("a.jpg"))
        dispatcher.scheduler.advanceUntilIdle()

        vm.onRemovePickAt(0)

        assertThat(vm.state.value.gallery.isEmpty).isTrue()
    }

    // -- Leaving --

    @Test
    fun anUntouchedEditLeavesWithoutAsking() = runTest(dispatcher) {
        val vm = opened()

        // True is "you may go now" — nothing was changed.
        assertThat(vm.onLeaveRequested()).isTrue()
        assertThat(vm.state.value.confirmingDiscard).isFalse()
    }

    @Test
    fun aChangedEditIsAskedFirst() = runTest(dispatcher) {
        val vm = opened()
        vm.onBodyChange("Reworded")

        assertThat(vm.onLeaveRequested()).isFalse()
        assertThat(vm.state.value.confirmingDiscard).isTrue()

        vm.onKeepWriting()
        assertThat(vm.state.value.confirmingDiscard).isFalse()
    }

    @Test
    fun theSavedFlagIsAOneShot() = runTest(dispatcher) {
        val vm = opened()
        vm.onBodyChange("Reworded")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.saved).isTrue()

        vm.onSavedConsumed()

        assertThat(vm.state.value.saved).isFalse()
    }

    // -- The upload gate (CommentEdit.md) --

    private val gated = GatedMedia()

    private fun gatedEdit(): CommentEditViewModel {
        val vm = opened(media = gated, processor = ScriptedPictures(gated))
        vm.onBodyChange("Reworded")
        vm.onPicked(listOf("a.jpg"))
        dispatcher.scheduler.advanceUntilIdle()
        return vm
    }

    @Test
    fun aPressWhileAPictureUploadsIsHeldAndSignsWhenItLands() = runTest(dispatcher) {
        val vm = gatedEdit()
        assertThat(vm.state.value.canSign).isTrue()

        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.heldPress).isTrue()
        assertThat(content.editCalls).isEqualTo(0)
        vm.onSign()

        gated.land(0)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.saved).isTrue()
        assertThat(content.editCalls).isEqualTo(1)
        assertThat(content.lastAttachments.map { it.mediaId }).containsExactly("m-1")
    }

    @Test
    fun aFailedUploadDropsTheHeldPressAndRetryNeverSignsOnItsOwn() = runTest(dispatcher) {
        val vm = gatedEdit()
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        gated.fail(0)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.pressed).isFalse()
        assertThat(vm.state.value.canSign).isFalse()

        vm.onRetryUploads()
        dispatcher.scheduler.advanceUntilIdle()
        gated.land(1)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(content.editCalls).isEqualTo(0)
        assertThat(vm.state.value.canSign).isTrue()
    }

    @Test
    fun removingTheFailedPictureUngatesSign() = runTest(dispatcher) {
        val vm = gatedEdit()
        gated.fail(0)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onRemoveFailed()

        assertThat(vm.state.value.gallery.isEmpty).isTrue()
        assertThat(vm.state.value.canSign).isTrue()
    }

    @Test
    fun aCommentsPicturesGoUpWhole() = runTest(dispatcher) {
        val vm = opened(media = gated, processor = ScriptedPictures(gated).apply { ratio = 0.5f })
        vm.onPicked(listOf("a.jpg"))
        dispatcher.scheduler.advanceUntilIdle()

        // A target equal to the source frames nothing away.
        assertThat(gated.crops.single()).isEqualTo(CropSpec(targetRatio = 0.5f))
        assertThat(vm.state.value.recordStaged).isTrue()
    }

    /** Copy-voice, *Refused files*: a fifth picture is refused in words, never dropped in silence. */
    @Test
    fun aFifthPictureIsRefusedInWords() = runTest(dispatcher) {
        val vm = opened()
        vm.onPicked(listOf("a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg"))
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.gallery.size).isEqualTo(CommentEditState.MAX_PICTURES)
        assertThat(vm.state.value.refused.single().reason).isEqualTo(UploadFailure.COMMENT_PICTURE_COUNT)
    }

    // -- CommentEditVideo --

    private fun clipComment(cover: MediaAssetView? = null) {
        content.loaded = Outcome.Success(
            CommentForEdit(
                comment = testComment(TEST_COMMENT_ID, body = "As it stands").copy(
                    attachments = listOf(fakeUpload("v1").copy(cover = cover, durationMs = 18_000)),
                ),
                selfMark = SelfMarkView(sensitive = false, reason = null),
            ),
        )
    }

    /** CommentEditVideo.md: the new face passes the crop locked to the comment's square and rides the placement. */
    @Test
    fun aNewFaceIsCutToTheSquareAndTheClipPointsAtIt() = runTest(dispatcher) {
        clipComment(cover = fakeUpload("p8"))
        val vm = opened(media = gated, processor = ScriptedPictures(gated))

        vm.onPickCover("face.jpg")
        assertThat(vm.state.value.cropping?.ratio).isEqualTo(1f)
        vm.onCoverCropDone()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(gated.crops.single().targetRatio).isEqualTo(1f)
        vm.onSign()
        gated.land(0)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastAttachments)
            .containsExactly(AttachmentClaim("v1", null, coverMediaId = "m-1", coverTaken = false))
    }

    @Test
    fun removingAFailedFaceReadsTheCoverRowAsItStood() = runTest(dispatcher) {
        clipComment(cover = fakeUpload("p8"))
        val vm = opened(media = gated, processor = ScriptedPictures(gated))
        vm.onPickCover("face.jpg")
        vm.onCoverCropDone()
        dispatcher.scheduler.advanceUntilIdle()
        gated.fail(0)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onRemoveCover()

        assertThat(vm.state.value.gallery.newCover).isNull()
        assertThat(vm.state.value.gallery.coverChosen).isTrue()
        assertThat(vm.state.value.canSign).isTrue()
    }

    @Test
    fun theClipLeavesWholeAndTheCommentIsItsWords() = runTest(dispatcher) {
        clipComment()
        val vm = opened()

        vm.onRemovePickAt(0)
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(content.lastAttachments).isEmpty()
        assertThat(content.lastBody).isEqualTo("As it stands")
    }

    // -- The faults (CommentEdit.md) --

    @Test
    fun theWriteRuleIsANoticeAndNotNowStandsTheEditAgain() = runTest(dispatcher) {
        content.editOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "balance")))
        val vm = opened()
        vm.onBodyChange("Reworded")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.writeRuleRefused).isTrue()
        vm.onNotNow()
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.body).isEqualTo("Reworded")
        assertThat(vm.state.value.canSign).isTrue()
    }

    @Test
    fun anyOtherRefusalIsTheBugNotice() = runTest(dispatcher) {
        content.editOutcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "nope", listOf("content"))))
        val vm = opened()
        vm.onBodyChange("Reworded")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.fault).isEqualTo(SealFault.Bug)
        assertThat(vm.state.value.pressed).isFalse()
    }

    // CommentEdit.md:167-169 — BAD_INPUT at id, and the comment's own read
    // finds it removed: the edit closes onto its thread's post, the comment's
    // mark recorded for every surface; never Retry, never the bug notice.
    @Test
    fun aCommentRemovedMeanwhileClosesOntoThePostsPage() = runTest(dispatcher) {
        content.editOutcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "removed", listOf("id"))))
        val vm = opened()
        vm.onBodyChange("Reworded")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(removals.reads)
            .containsExactly(com.cogra.domain.removal.RemovalKind.Comment to TEST_COMMENT_ID)
        assertThat(vm.state.value.removed)
            .isEqualTo(com.cogra.domain.removal.RemovedWhileOpen(com.cogra.domain.testing.TEST_POST_ID))
        assertThat(marks.marks.value).containsKey(TEST_COMMENT_ID)
        assertThat(vm.state.value.fault).isNull()
        assertThat(vm.state.value.pressed).isFalse()
        vm.onRemovedConsumed()
        assertThat(vm.state.value.removed).isNull()
    }

    // CommentEdit.md:167 — the same code where the read finds no mark is not a removal.
    @Test
    fun aRefusalAtIdWithNoMarkIsNotARemoval() = runTest(dispatcher) {
        content.editOutcome = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "in flight", listOf("id"))))
        removals.readAnswers += Outcome.Success(null)
        val vm = opened()
        vm.onBodyChange("Reworded")
        vm.onSign()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.removed).isNull()
        assertThat(marks.marks.value).isEmpty()
    }

    @Test
    fun aSlowSigningShowsTheSlowLineAndItGoesWithTheAnswer() = runTest(dispatcher) {
        val vm = gatedEdit()
        vm.onSign()
        dispatcher.scheduler.advanceTimeBy(CommentEditViewModel.SLOW_SIGNING_MS + 1)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.slow).isTrue()

        gated.land(0)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.slow).isFalse()
    }
}
