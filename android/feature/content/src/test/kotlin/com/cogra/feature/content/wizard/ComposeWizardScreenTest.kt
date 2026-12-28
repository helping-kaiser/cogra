package com.cogra.feature.content.wizard

import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionContains
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.core.designsystem.v2.media.formatRunningTime
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.MediaShape
import com.cogra.crypto.ActorKey
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.compose.ComposeDraft
import com.cogra.domain.compose.DraftAsset
import com.cogra.domain.compose.DraftBodyKind
import com.cogra.domain.compose.DraftShape
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.media.VideoFrame
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.InMemoryComposeDraftStore
import com.cogra.domain.testing.InMemorySealedDraftStore
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingVideoProcessor
import com.cogra.domain.testing.signedInSession
import com.cogra.feature.content.RecordingReferencePicker
import com.cogra.feature.content.RecordingTagPicker
import com.cogra.feature.content.ReferencePickerState
import com.cogra.feature.content.ReferenceRow
import com.cogra.feature.content.ReferenceSectionState
import com.cogra.feature.content.TagPickerState
import com.cogra.feature.content.TagRow
import com.cogra.feature.content.TagSectionState
import com.cogra.feature.content.UNREACHABLE_BODY
import com.cogra.feature.content.UNREACHABLE_TITLE
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The wizard's screens, bound to test tags rather than to display copy
 * (android/CLAUDE.md), so a wording pass never breaks the suite.
 *
 * These prove the stages are wired to the state machine — the rules
 * themselves are pinned in `ComposeWizardStateTest`, where they belong.
 */
@RunWith(RobolectricTestRunner::class)
class ComposeWizardScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private var modeChanges = mutableListOf<BodyMode>()
    private var nexts = 0
    private var backs = 0
    private var signs = 0
    private var retries = mutableListOf<String>()
    private var sheets = mutableListOf<SealSheet>()
    private var draftContinues = 0
    private var draftDiscards = 0
    private var draftAsks = 0

    private var pickerOpens = 0
    private var leaves = 0
    private var helps = mutableListOf<HelpTopic>()
    private var manages = 0
    private var describes = 0
    private var describedAt = mutableListOf<Int>()
    private var moves = mutableListOf<Pair<Int, Int>>()
    private var removals = mutableListOf<Int>()
    private var trayRemovals = mutableListOf<String>()
    private var sealBacks = 0
    private var coverFrames = mutableListOf<Int>()
    private var coverPickers = 0
    private var coverDoors = 0
    private var dismissedRefusals = mutableListOf<Int>()
    private var restoreKeys = 0
    private var keepDrafts = 0
    private var stanceDrags = mutableListOf<Double>()
    private var stanceSets = 0
    private var keepAdjusting = 0
    private var setUnreachable = 0
    private var referenceRemovals = mutableListOf<String>()
    private var referenceTunings = mutableListOf<String>()
    private val tagPicker = RecordingTagPicker()
    private val referencePicker = RecordingReferencePicker()
    private val publishedOpens = mutableListOf<String>()

    @Composable
    private fun Wizard(
        state: ComposeWizardState,
        onRemovePickAt: (Int) -> Unit = { removals += it },
    ) {
        ComposeWizardScreen(
            state = state,
            onBodyChange = {},
            onModeChange = { modeChanges += it },
            onOpenPicker = { pickerOpens += 1 },
            onRemovePick = { trayRemovals += it },
            onShapeChange = {},
            onFrameAsset = {},
            onCropsChanged = {},
            onPickCoverFrame = { coverFrames += it },
            onOpenCoverPicker = { coverPickers += 1 },
            onOpenCoverStep = { coverDoors += 1 },
            onDismissRefusal = { dismissedRefusals += it },
            onTitleChange = {},
            onDescriptionChange = {},
            onAltTextChange = { _, _ -> },
            onRetryUpload = { retries += it },
            onOpenSheet = { sheets += it },
            onCloseSheet = {},
            onLicenseChange = {},
            onPDirectedChange = { stanceDrags += it },
            onSetStance = { stanceSets += 1 },
            onKeepAdjusting = { keepAdjusting += 1 },
            onSetUnreachable = { setUnreachable += 1 },
            onSensitiveChange = {},
            onSensitiveReasonChange = {},
            onNext = { nexts += 1 },
            onBack = { backs += 1 },
            onLeave = { leaves += 1 },
            onSealBack = { sealBacks += 1 },
            onOpenHelp = { helps += it },
            onCloseHelp = {},
            onManagePictures = { manages += 1 },
            onDescribePictures = { describes += 1 },
            onDescribeAt = { describedAt += it },
            onMovePick = { from, to -> moves += (from to to) },
            onRemovePickAt = onRemovePickAt,
            onSign = { signs += 1 },
            onRetryFailedUploads = {},
            onDiscardPost = {},
            onKeepPost = {},
            onDiscardConfirmed = {},
            onKeepBody = {},
            onDiscardBody = {},
            onAskDiscardDraft = { draftAsks += 1 },
            onKeepDraftOffer = {},
            onContinueDraft = { draftContinues += 1 },
            onDiscardDraft = { draftDiscards += 1 },
            onRestoreKey = { restoreKeys += 1 },
            onKeepDraft = { keepDrafts += 1 },
            onRemoveTag = {},
            onTuneTag = {},
            onDoneTuningTag = {},
            onTagRelevanceChange = { _, _ -> },
            onTagConfidenceChange = { _, _ -> },
            onRemoveReference = { referenceRemovals += it },
            onTuneReference = { referenceTunings += it },
            onDoneTuningReference = {},
            onReferenceRelevanceChange = { _, _ -> },
            onReferenceSupportChange = { _, _ -> },
            tagPicker = tagPicker,
            referencePicker = referencePicker,
            onOpenPublished = { publishedOpens += it },
        )
    }

    private val withPicks = ComposeWizardState(
        mode = BodyMode.Media,
        picked = listOf(PickedAsset("a", 1f), PickedAsset("b", 1f)),
    )

    private val words = ComposeWizardState(mode = BodyMode.Words)

    // -- A real ViewModel, for the questions only the wiring answers --

    private val drafts = InMemoryComposeDraftStore()

    private val pictures = object : ThrowingMediaProcessor() {
        override suspend fun aspectRatio(uri: String): Float? = 1f
    }

    private fun viewModel(): ComposeWizardViewModel {
        val actor = ActorKey.generate()
        val writes = SealingWriteRepository(actor)
        val identity = FakeIdentityStore().apply { seed = actor.seed() }
        return ComposeWizardViewModel(
            content = ThrowingContentRepository(),
            references = ThrowingReferenceRepository(),
            media = ThrowingMediaRepository(),
            processor = pictures,
            video = ThrowingVideoProcessor(),
            drafts = drafts,
            seals = InMemorySealedDraftStore(drafts),
            signer = WriteSigner(writes, identity),
            stagedWrites = writes,
            settings = object : com.cogra.domain.testing.ThrowingSettingsRepository() {
                override suspend fun defaultLicense(): com.cogra.domain.Outcome<com.cogra.domain.LicenseChoice?> =
                    com.cogra.domain.Outcome.Success(null)
            },
            search = com.cogra.domain.testing.ScriptedSearchRepository(),
            identity = identity,
            tokens = signedInSession(),
            didntSign = com.cogra.domain.didntsign.DidntSignRows(
                com.cogra.domain.testing.InMemoryDidntSignStore(),
                com.cogra.domain.testing.ThrowingWriteRepository(),
            ),
        )
    }

    // -- The body stage --

    @Test
    fun aFreshComposerOpensOnThePictures() {
        compose.setContent { Wizard(ComposeWizardState()) }

        // Images-first: the pick region, not the words field.
        compose.onNodeWithTag("wizard_pick_region").assertIsDisplayed()
        compose.onNodeWithTag("wizard_body").assertDoesNotExist()
        compose.onNodeWithTag("wizard_switch_words").performClick()
        assertThat(modeChanges).containsExactly(BodyMode.Words)
    }

    @Test
    fun theWordsStageOffersTheOtherHalf() {
        compose.setContent { Wizard(words) }
        compose.onNodeWithTag("wizard_body").assertIsDisplayed()
        compose.onNodeWithTag("wizard_switch_media").performClick()
        assertThat(modeChanges).containsExactly(BodyMode.Media)
    }

    @Test
    fun theNextPillWaitsForABody() {
        compose.setContent { Wizard(words) }
        compose.onNodeWithTag("wizard_words_next").assertIsNotEnabled()
    }

    // ComposePick.md (round 22): an empty pick step is silent — Next inert, no line asks for a pick.
    @Test
    fun theNextPillWaitsForAPick() {
        compose.setContent { Wizard(ComposeWizardState()) }
        compose.onNodeWithTag("wizard_pick_next").assertIsNotEnabled().performClick()
        compose.onNodeWithText("Pick at least one picture.", substring = true).assertDoesNotExist()
    }

    // ComposePick.md (round 22): the first stage's arrow is named Back, never Back a step.
    @Test
    fun theFirstStagesArrowIsNamedBack() {
        compose.setContent { Wizard(ComposeWizardState()) }
        compose.onNodeWithTag("wizard_header_back").assertContentDescriptionEquals("Back")
    }

    @Test
    fun aLaterStagesArrowIsNamedBackAStep() {
        compose.setContent { Wizard(words.copy(body = "Salt maps", step = WizardStep.Seal)) }
        compose.onNodeWithTag("wizard_header_back").assertContentDescriptionEquals("Back a step")
    }

    @Test
    fun aTypedBodyEnablesTheNextPill() {
        compose.setContent { Wizard(words.copy(body = "Salt maps")) }
        compose.onNodeWithTag("wizard_words_next").assertIsEnabled()
        compose.onNodeWithTag("wizard_words_next").performClick()
        assertThat(nexts).isEqualTo(1)
    }

    @Test
    fun theCropStagePutsItsForwardActionAtTheBottomRatherThanTheHeader() {
        // The corner means "leave" for the whole flow: it used to mean
        // Next on the early stages, and an author trained on it left the
        // flow by reaching for Next (jakob 2026-09-01).
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Crop)) }

        compose.onNodeWithTag("wizard_header_action").assertDoesNotExist()
        compose.onNodeWithTag("composeCrop.next").assertIsDisplayed()
        compose.onNodeWithTag("composeCrop.header.leave").assertIsDisplayed()
    }

    @Test
    fun theComposeXStillReadsTheDraftWordingWhilePostEditsReadDiscarded() {
        // The compose wizard keeps the draft, so its X says so; only the
        // post edits (EditCompose, round 10) say the edit is discarded.
        compose.setContent { Wizard(withPicks) }

        compose.onNodeWithTag("wizard_header_leave")
            .assertContentDescriptionEquals("Leave — your draft is kept")
    }

    @Test
    fun thePickStageAlsoCarriesItsNextAtTheBottom() {
        compose.setContent { Wizard(withPicks) }

        compose.onNodeWithTag("wizard_header_action").assertDoesNotExist()
        compose.onNodeWithTag("wizard_pick_next").assertIsDisplayed()
    }

    @Test
    fun theSealSaysWhereTheSensitiveMarkStands() {
        compose.setContent { Wizard(words.copy(step = WizardStep.Seal)) }
        compose.onNodeWithText("Not marked").assertExists()
        compose.onNodeWithTag("wizard_seal_sensitive_action").performClick()
        assertThat(sheets).containsExactly(SealSheet.Sensitive)
    }

    @Test
    fun aMarkedSealSaysSoAndOffersToChangeIt() {
        compose.setContent {
            Wizard(words.copy(step = WizardStep.Seal, sensitive = true))
        }
        compose.onNodeWithText("Marked").assertExists()
        // Bound to the tag, not the word: the license row says "Change" too.
        compose.onNodeWithTag("wizard_seal_sensitive_action").assertIsDisplayed()
    }

    @Test
    fun theSheetOpensOnAndTheReasonGoesInertWithTheSwitch() {
        // `Mark` opens it ON (jakob 2026-10-01); the contract refuses a reason
        // without the mark, so switching off disables the field.
        compose.setContent {
            Wizard(words.copy(step = WizardStep.Seal, sheet = SealSheet.Sensitive))
        }
        compose.onNodeWithTag("wizard_sensitive_reason").assertIsEnabled()
        compose.onNodeWithTag("wizard_sensitive_switch").performClick()
        compose.onNodeWithTag("wizard_sensitive_reason").assertIsNotEnabled()

        compose.onNodeWithText(
            "Veils the pictures and the words until a reader chooses to look.",
        ).assertExists()
    }

    // Visible but disabled over the cap, never hidden (the caps-affordance
    // round's ruling, PR #755's pattern) — Done stays on screen so the
    // author can trim back under the cap, rather than losing the way out.
    @Test
    fun theSensitiveDoneStaysVisibleButDisabledOverTheCap() {
        compose.setContent {
            Wizard(
                words.copy(
                    step = WizardStep.Seal,
                    sheet = SealSheet.Sensitive,
                    sensitive = true,
                    sensitiveReason = "x".repeat(141),
                ),
            )
        }
        compose.onNodeWithTag("wizard_sensitive_done").assertExists().assertIsNotEnabled()
    }

    @Test
    fun theSensitiveDoneStaysEnabledAtTheCapTheWriteSideAllows() {
        compose.setContent {
            Wizard(
                words.copy(
                    step = WizardStep.Seal,
                    sheet = SealSheet.Sensitive,
                    sensitive = true,
                    sensitiveReason = "x".repeat(140),
                ),
            )
        }
        compose.onNodeWithTag("wizard_sensitive_done").assertExists().assertIsEnabled()
    }

    @Test
    fun theArrowStepsAndTheXLeaves() {
        // Two ways out, each doing one thing (jakob 2026-08-31). The X is
        // wired to leaving, not to the stage-stepping arrow.
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Details)) }

        compose.onNodeWithTag("composeDetails.header.leave").performClick()
        assertThat(leaves).isEqualTo(1)
        assertThat(backs).isEqualTo(0)

        compose.onNodeWithTag("composeDetails.header.back").performClick()
        assertThat(backs).isEqualTo(1)
        assertThat(leaves).isEqualTo(1)
    }

    @Test
    fun theSealCarriesTheOneQuestionMarkAndTheKeyAbsentSealDoesNot() {
        compose.setContent { Wizard(words.copy(step = WizardStep.Seal)) }
        compose.onNodeWithTag("wizard_header_help").performClick()
        assertThat(helps).containsExactly(HelpTopic.HowSigningWorks)
    }

    @Test
    fun theKeyNoticeCarriesItsOwnQuestionBesideTheHeaders() {
        // The stopper exception (ComposeKeyAbsent.jsx): the missing key stops
        // the seal's one act, so its notice carries `Your key` beside the
        // header's `How signing works`.
        compose.setContent { Wizard(words.copy(step = WizardStep.Seal, keyAbsent = true)) }
        compose.onNodeWithTag("wizard_header_help").assertContentDescriptionEquals("How signing works")
        compose.onNodeWithTag("wizard_key_help").assertContentDescriptionEquals("Your key")
    }

    @Test
    fun thePickStageShowsTheTrayAndOpensTheShowAllSheet() {
        compose.setContent { Wizard(withPicks) }
        compose.onNodeWithTag("wizard_picked_count").assertIsDisplayed()
        compose.onNodeWithTag("wizard_tray_0").assertIsDisplayed()
        compose.onNodeWithTag("wizard_tray_1").assertIsDisplayed()

        // The tray shows; the sheet manages.
        compose.onNodeWithTag("wizard_show_all").performClick()
        assertThat(manages).isEqualTo(1)
    }

    // The tiles stand alone, clipped at the band's edge and never scrolled.
    @Test
    fun aFullTrayClipsWithoutScrolling() {
        val ten = (1..10).map { PickedAsset("p$it", 1f) }
        compose.setContent { Wizard(withPicks.copy(picked = ten)) }
        compose.onAllNodes(hasScrollAction() and hasAnyAncestor(hasTestTag("wizard_tray"))).assertCountEquals(0)
        // Every tile still carries its ×, the cover's included.
        compose.onNodeWithTag("wizard_tray_0_remove", useUnmergedTree = true).assertExists()
    }

    @Test
    fun theVideoTrayShowsTheChosenCoverMarkOnceThereIsOne() {
        // ComposePickVideoCover (design/backlog.md intake 2026-09-15): the
        // back arrow from the cover stage lands here, and the tray has to
        // say the cover already exists rather than reading coverless again.
        val withCover = ComposeWizardState(
            picked = listOf(PickedAsset("clip", 0.5625f, durationMs = 42_000)),
            coverFrames = List(3) { VideoFrame(it * 1_000, ProcessedPicture(ByteArray(4), 108, 192)) },
            coverChoice = CoverChoice.Frame(0),
        )
        compose.setContent { Wizard(withCover) }
        compose.onNodeWithTag("media_thumb_cover_mark", useUnmergedTree = true).assertExists()
    }

    @Test
    fun theVideoTrayHasNoCoverMarkBeforeAChoiceIsMade() {
        val coverless = ComposeWizardState(
            picked = listOf(PickedAsset("clip", 0.5625f, durationMs = 42_000)),
            coverFrames = List(3) { VideoFrame(it * 1_000, ProcessedPicture(ByteArray(4), 108, 192)) },
        )
        compose.setContent { Wizard(coverless) }
        compose.onNodeWithTag("media_thumb_cover_mark", useUnmergedTree = true).assertDoesNotExist()
    }

    // The details board's Cover field (`ComposeDetailsVideo`, design/readme.md
    // §13): the door is a field's empty state, and for a vertical clip it is
    // the only entrance to the step the clip skipped.

    @Test
    fun aVerticalClipsDetailsOpenTheSkippedStepThroughTheDoor() {
        val vertical = ComposeWizardState(
            step = WizardStep.Details,
            picked = listOf(PickedAsset("clip", 0.5625f, durationMs = 42_000)),
            coverChoice = CoverChoice.FirstFrame,
        )
        compose.setContent { Wizard(vertical) }

        // The first frame the clip carries is a still, not a face anyone
        // chose: the field stays a door over it.
        compose.onNodeWithTag("wizard_cover_door").assertIsDisplayed().performClick()
        assertThat(coverDoors).isEqualTo(1)
        assertThat(backs).isEqualTo(0)
        compose.onNodeWithTag("media_thumb_cover_mark", useUnmergedTree = true).assertDoesNotExist()
    }

    // "A clip that came through the cover step shows no door — its face is
    // chosen, and the step is one Back away" (`ComposeDetailsVideo.jsx`).
    @Test
    fun aClipThatWalkedTheCoverStepShowsNoDoorEvenWithoutAFace() {
        val walked = ComposeWizardState(
            step = WizardStep.Details,
            picked = listOf(PickedAsset("clip", 16f / 9f, durationMs = 42_000)),
        )
        compose.setContent { Wizard(walked) }

        compose.onNodeWithTag("wizard_cover_door").assertDoesNotExist()
    }

    // Finding 6, jakob's ruling 2026-09-22 (design/readme.md §13 "The
    // cover's tile"): ONE ATTACHMENT IS ONE TILE. A clip that walked the
    // cover step draws no separate Cover section at all — the chosen
    // frame rides the picked row's own tile as its inset corner mark.
    @Test
    fun theDetailsStepMergesTheChosenCoverIntoTheVideoTilesOwnMark() {
        val withVideoCover = ComposeWizardState(
            step = WizardStep.Details,
            picked = listOf(PickedAsset("clip", 0.5625f, durationMs = 42_000)),
            coverFrames = List(3) { VideoFrame(it * 1_000, ProcessedPicture(ByteArray(4), 108, 192)) },
            coverChoice = CoverChoice.Frame(0),
        )
        compose.setContent { Wizard(withVideoCover) }

        compose.onNodeWithTag(CLIP_TILE_NODE.tag).assertIsDisplayed()
        compose.onNodeWithTag("media_thumb_cover_mark", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag("wizard_cover_door").assertDoesNotExist()
        compose.onNodeWithTag("wizard_cover_face", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithTag("wizard_cover_change").assertDoesNotExist()
    }

    @Test
    fun aTrayTilesCrossTakesThatPickOut() {
        compose.setContent { Wizard(withPicks) }
        compose.onNodeWithTag("wizard_tray_1_remove", useUnmergedTree = true).performClick()
        assertThat(trayRemovals).containsExactly("b")
    }

    private val withVideoPicked = ComposeWizardState(
        mode = BodyMode.Media,
        picked = listOf(PickedAsset("clip", 1f, durationMs = 42_000)),
    )

    // CW-06 (`ComposePickVideo`'s `PickTray`): one clip is not a set to
    // reorder, so the tray drops Show all and carries the clip's caption
    // instead of the sheet. A square clip keeps its cover step, and still
    // reads the one line (`ComposePickVideo.md:7`, round 42's trim).
    @Test
    fun theTraySwapsInTheClipsOwnCaptionAndDropsShowAll() {
        compose.setContent { Wizard(withVideoPicked) }

        compose.onNodeWithTag("wizard_picked_count").assertTextEquals("Picked · 1")
        compose.onNodeWithTag("wizard_video_body_caption").assertTextEquals("A video is the whole post.")
        compose.onNodeWithTag("wizard_show_all").assertDoesNotExist()
    }

    // `ComposePickVideoCover`: back from the cover step with a face chosen,
    // the tray's line is still the one sentence (copy-voice "Staging a video").
    @Test
    fun theTrayKeepsTheOneLineOnceTheCoverIsChosen() {
        val withCover = withVideoPicked.copy(
            coverFrames = List(3) { VideoFrame(it * 1_000, ProcessedPicture(ByteArray(4), 108, 192)) },
            coverChoice = CoverChoice.Frame(0),
        )
        compose.setContent { Wizard(withCover) }

        compose.onNodeWithTag("wizard_video_body_caption").assertTextEquals("A video is the whole post.")
    }

    private val withVerticalVideoPicked = ComposeWizardState(
        mode = BodyMode.Media,
        picked = listOf(PickedAsset("clip", 0.5625f, durationMs = 42_000)),
    )

    // A vertical clip skips the cover step and reads the same one line
    // (`ComposePickVideo.md:9`; backlog item 104).
    @Test
    fun theTrayTrimsTheCaptionForAVerticalClip() {
        compose.setContent { Wizard(withVerticalVideoPicked) }

        compose.onNodeWithTag("wizard_video_body_caption").assertTextEquals("A video is the whole post.")
        compose.onNodeWithTag("wizard_show_all").assertDoesNotExist()
    }

    // -- The pick region (`ComposePick.md`) --

    @Test
    fun theRegionsOneButtonOpensThePicker() {
        compose.setContent { Wizard(ComposeWizardState()) }

        // ComposePick.md:19: the picker never opens by itself.
        assertThat(pickerOpens).isEqualTo(0)
        compose.onNodeWithTag("wizard_open_picker").assertTextEquals("Choose from your gallery").performClick()
        assertThat(pickerOpens).isEqualTo(1)
    }

    @Test
    fun theRegionsWordsAreTheLaws() {
        val law = java.io.File("../../../design/designs/canonical/behavior/ComposePick.md").readText()
        assertThat(law).contains("Choose from your gallery")
    }

    /** `PickPrompt` on the boards is the escape alone: no line says what to do. */
    @Test
    fun theStepCarriesNoSentenceOfItsOwn() {
        compose.setContent { Wizard(withPicks) }
        compose.onNodeWithTag("wizard_switch_words").assertIsDisplayed()
        compose.onNodeWithText("Pick one picture", substring = true).assertDoesNotExist()
        compose.onNodeWithText("The first one is the cover", substring = true).assertDoesNotExist()
    }

    // ComposePickVideo.md:3: a staged clip leaves the region dimmed, nothing in it to press.
    @Test
    fun aStagedClipLeavesTheRegionNothingToPress() {
        compose.setContent { Wizard(withVideoPicked) }
        compose.onNodeWithTag("wizard_pick_region").assertIsDisplayed()
        compose.onNodeWithTag("wizard_open_picker").assertDoesNotExist()
    }

    // ComposePickedErrors.md:5: the region stands under the refusals and still
    // opens the picker — at the cap, and under more refusals than the step has room for.
    @Test
    fun theRegionStandsUnderAFullTrayAndAnyNumberOfRefusals() {
        val state = withPicks.copy(
            picked = (1..ComposeWizardState.MAX_POST_ASSETS).map { PickedAsset("p$it", 1f) },
            refused = (1..10).map { RefusedPick("r$it", UploadFailure.POST_PICTURE_COUNT) },
        )
        compose.setContent { Wizard(state) }

        compose.onNodeWithTag("wizard_open_picker").assertIsDisplayed().performClick()
        assertThat(pickerOpens).isEqualTo(1)
        compose.onNodeWithTag("wizard_refused_9").performScrollTo().assertIsDisplayed()
    }

    // ComposeDraftDiscard: one sentence says why the tap did nothing.
    @Test
    fun theDraftsDiscardDialogSaysTheOneSentence() {
        val asking = ComposeWizardState(
            draftOffer = ComposeDraft(DraftBodyKind.Media, assets = listOf(DraftAsset("a"))),
            askingDraftDiscard = true,
        )
        compose.setContent { Wizard(asking) }
        compose.onNodeWithText("Picking pictures starts a new post.").assertIsDisplayed()
    }

    // -- The draft offer --

    @Test
    fun aHeldDraftIsOfferedWithBothAnswers() {
        val offered = ComposeWizardState(
            draftOffer = ComposeDraft(
                bodyKind = DraftBodyKind.Media,
                title = "Salt maps",
                assets = listOf(DraftAsset("a")),
            ),
        )
        compose.setContent { Wizard(offered) }
        compose.onNodeWithTag("wizard_draft_offer").assertIsDisplayed()
        compose.onNodeWithTag("wizard_draft_continue").performClick()
        compose.onNodeWithTag("wizard_draft_discard").performClick()
        assertThat(draftContinues).isEqualTo(1)
        assertThat(draftDiscards).isEqualTo(1)

        // The question on the table is the draft, so the branch is gone.
        compose.onNodeWithTag("wizard_switch_words").assertDoesNotExist()
    }

    /**
     * `ComposeDraft.md:7`: the dimmed region waits for the draft's answer.
     * Driven through the real ViewModel, so answering is what frees it.
     */
    @Test
    fun theRegionUnderTheOfferIsOutOfReachUntilTheDraftIsAnswered() {
        drafts.held = ComposeDraft(
            bodyKind = DraftBodyKind.Media,
            title = "Salt maps",
            assets = listOf(DraftAsset("old")),
        )
        val wizard = viewModel()
        wizard.start()

        compose.setContent {
            val state by wizard.state.collectAsState()
            Wizard(state)
        }
        compose.onNodeWithTag("wizard_draft_offer").assertIsDisplayed()
        // ComposeDraft.md: the dimmed region is out of reach — one shield stands
        // in its place, and a tap on it raises the ask.
        compose.onNodeWithTag("wizard_open_picker").assertDoesNotExist()
        compose.onNodeWithTag("wizard_draft_shield").performClick()
        assertThat(draftAsks).isEqualTo(1)

        // `Discard it`: the region comes into reach and a fresh pick begins.
        wizard.onAskDiscardDraft()
        wizard.onDiscardDraft()
        compose.waitForIdle()
        compose.onNodeWithTag("wizard_draft_offer").assertDoesNotExist()
        compose.onNodeWithTag("wizard_open_picker").performClick()
        assertThat(pickerOpens).isEqualTo(1)
    }

    // -- The crop stage --

    @Test
    fun theCropStageOffersTheThreeShapesAndANonDragRoute() {
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Crop)) }
        compose.onNodeWithTag("composeCrop.shapes.tallChip").assertIsDisplayed()
        compose.onNodeWithTag("composeCrop.shapes.squareChip").assertIsDisplayed()
        compose.onNodeWithTag("composeCrop.shapes.wideChip").assertIsDisplayed()

        // D17: completable without a gesture. The board draws no controls
        // under the crop, so the route is named actions in the semantics
        // tree — nothing visible to scroll to.
        val actions = compose.onNodeWithTag("composeCrop.viewport")
            .fetchSemanticsNode()
            .config[SemanticsActions.CustomActions]
            .map { it.label }
        assertThat(actions).containsAtLeast("Nudge left", "Zoom in", "Reset framing")
        compose.onNodeWithTag("wizard_crop_left").assertDoesNotExist()
        compose.onNodeWithTag("wizard_crop_zoom_in").assertDoesNotExist()
    }

    /** ComposeCropShort.md: capped by the window, the strip and Next inside it, nothing scrolled. */
    @Test
    @Config(qualifiers = "w672dp-h720dp")
    fun theCropStageFitsAShortWideWindow() {
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Crop)) }
        val stage = compose.onNodeWithTag("composeCrop.viewport").getUnclippedBoundsInRoot()
        val thumb = compose.onNodeWithTag("composeCrop.pictures.thumb:1").getUnclippedBoundsInRoot()
        val next = compose.onNodeWithTag("composeCrop.next").getUnclippedBoundsInRoot()
        assertThat((stage.right - stage.left).value / (stage.bottom - stage.top).value).isWithin(5e-3f).of(390f / 488f)
        assertThat((next.top - thumb.bottom).value).isWithin(3f).of(14f)
        compose.onNodeWithTag("composeCrop.next").assertIsDisplayed()
    }

    @Test
    fun theCropStageCarriesTheQuietNoteExactlyOnce() {
        // ComposeCrop.md: "the line under the zoom slider reads One shape for
        // the whole post." — once, and with no how-to after it (round 44's
        // removable-text pass took `Drag to move, pinch to zoom.` off every crop).
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Crop)) }
        compose.onAllNodesWithText("One shape for the whole post.").assertCountEquals(1)
        compose.onAllNodesWithText("pinch to zoom", substring = true).assertCountEquals(0)
    }

    /**
     * ComposeCrop.md:17-23 for a post of several pictures: a shape chip
     * re-shapes EVERY picture, the ones off the stage too, so none uploads or
     * previews a framing of a shape the post no longer has.
     */
    @Test
    fun aShapeChipReshapesThePicturesOffTheStageToo() {
        val reported = mutableListOf<Map<String, CropSpec>>()
        var shape by mutableStateOf(DraftShape.Tall)
        compose.setContent {
            Cogra2PreviewTheme {
                Column {
                    CropFrames(
                        picked = withPicks.picked.map { it.copy(sourceRatio = 1.5f) },
                        crops = emptyMap(),
                        shape = shape,
                        framingIndex = 0,
                        onShapeChange = { shape = it },
                        onFrameAsset = {},
                        onCropsChanged = { reported += it },
                    )
                }
            }
        }
        compose.onNodeWithTag("crop_shape_wide").performClick()
        compose.waitForIdle()
        val last = reported.last()
        assertThat(last).hasSize(withPicks.picked.size)
        last.values.forEach { spec ->
            val window = requireNotNull(spec.window)
            assertThat(spec.targetRatio).isEqualTo(MediaShape.Wide.ratio)
            // Every window is the Wide shape on its 3:2 picture: its width
            // over its height, times the picture's own ratio, is 1.91.
            assertThat(window.width / window.height * 1.5f).isWithin(1e-3f).of(MediaShape.Wide.ratio)
        }
    }

    @Test
    fun theFilmstripAppearsOnlyWhenThereIsMoreThanOnePicture() {
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Crop)) }
        // Existence rather than display: whether the strip sits above
        // the fold is a screen-height question the hand test answers,
        // and the claim here is that a second picture puts it there at
        // all.
        compose.onNodeWithTag("composeCrop.pictures.thumb:2").assertExists()
    }

    @Test
    fun oneAloneNeedsNoFilmstrip() {
        val single = withPicks.copy(step = WizardStep.Crop, picked = withPicks.picked.take(1))
        compose.setContent { Wizard(single) }
        compose.onNodeWithTag("composeCrop.pictures.thumb:1").assertDoesNotExist()
    }

    // -- The details stage --

    @Test
    fun theCropStageCarriesNoKeyboard() {
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Crop)) }

        // Never from the crop step: a geometry step is no place for a
        // keyboard. Descriptions are authored on Details, in DescribeSheet.
        compose.onNodeWithTag("wizard_alt_0").assertDoesNotExist()
        compose.onNodeWithTag("wizard_describe_sheet").assertDoesNotExist()
    }

    // ComposeUploading.md:11: a picture the server refuses at its upload reads
    // One picture didn't upload. with Remove it alone.
    @Test
    fun aPictureTheServerRefusedSaysItsLineWithRemoveItAlone() {
        val state = withPicks
            .copy(step = WizardStep.Details)
            .withUpload("b", AssetUpload.Failed(UploadFailure.REFUSED_PICTURE, retryable = false))
        compose.setContent { Wizard(state) }

        // The line carries the failure's words; the tile only wears the badge.
        compose.onNodeWithTag("wizard_upload_failed_1").performScrollTo()
            .assertTextContains("One picture didn't upload.", substring = true)
            .assertTextContains("Remove it", substring = true)
        compose.onNodeWithText("Retry", substring = true).assertDoesNotExist()
    }

    @Test
    fun thePickedRowOpensTheShowAllSheetAndCarriesNoCropOrEditLinks() {
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Details)) }

        // "none" (jakob 2026-08-31): managing the set is the sheet's job,
        // and the crop step is reached with Back.
        compose.onNodeWithTag("wizard_details_crop").assertDoesNotExist()
        compose.onNodeWithTag("wizard_details_edit").assertDoesNotExist()

        compose.onNodeWithTag("composeDetails.mediaRow").performScrollTo().performClick()
        assertThat(manages).isEqualTo(1)
        assertThat(backs).isEqualTo(0)
    }

    @Test
    fun theDetailsStageWearsTheRegisteredDataNodePaths() {
        // The conformance harness finds the `ComposeDetails` board's elements on
        // this stage by exactly these paths (design/designs/canonical/nodes.json).
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Details)) }

        listOf(
            "composeDetails.header", "composeDetails.header.back", "composeDetails.header.title",
            "composeDetails.header.leave", "composeDetails.mediaRow", "composeDetails.mediaRow.thumb:1",
            "composeDetails.mediaRow.thumb:2", "composeDetails.mediaRow.caption", "composeDetails.describeRow",
            "composeDetails.describeRow.describe", "composeDetails.describeRow.count",
            "composeDetails.describeRow.reason", "composeDetails.title", "composeDetails.title.label",
            "composeDetails.title.corner", "composeDetails.title.input", "composeDetails.description",
            "composeDetails.description.label", "composeDetails.description.corner",
            "composeDetails.description.input", "composeDetails.tags", "composeDetails.tags.label",
            "composeDetails.tags.add", "composeDetails.references", "composeDetails.references.label",
            "composeDetails.references.add", "composeDetails.next",
        ).forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertExists() }
        // Only the details stage is registered: the header's wizard tags are gone here.
        compose.onNodeWithTag("wizard_header").assertDoesNotExist()
    }

    /** K8.1/D4 (ComposeDetailsWords.md:3, ComposeCited.md:15): no description on the words path. */
    @Test
    fun theWordsPathDrawsNoDescription() {
        compose.setContent {
            Wizard(words.copy(step = WizardStep.Details, body = "Three weekends", description = "left over"))
        }

        compose.onNodeWithTag("composeDetails.title", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("composeDetails.description", useUnmergedTree = true).assertDoesNotExist()
    }

    // -- The pickers' doors (ComposeDetails.md; TagPicker, ReferencePicker) --

    /** `+ Add a tag` opens the tag picker — never an inline field on the stage. */
    @Test
    fun addATagOpensThePicker() {
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Details)) }
        compose.onNodeWithTag("wizard_tag_input").assertDoesNotExist()
        compose.onNodeWithTag("composeDetails.tags.add").performScrollTo()
            .performSemanticsAction(SemanticsActions.OnClick)
        assertThat(tagPicker.calls).containsExactly("open")
    }

    /** ComposeDetails.md: WHEN tap composeDetails.references.add -> the citation picker opens. */
    @Test
    fun citeSomethingOpensThePicker() {
        compose.setContent { Wizard(words.copy(step = WizardStep.Details, body = "Three weekends")) }
        compose.onNodeWithTag("composeDetails.references.add").performScrollTo()
            .performSemanticsAction(SemanticsActions.OnClick)
        assertThat(referencePicker.calls).containsExactly("open")
    }

    /** The open picker stands in the stage's place, its arrow naming the post's composer. */
    @Test
    fun anOpenPickerStandsInTheStagesPlace() {
        val picking = withPicks.copy(
            step = WizardStep.Details,
            tagSection = TagSectionState(tags = listOf(TagRow("fieldnotes")), picker = TagPickerState()),
        )
        compose.setContent { Wizard(picking) }
        compose.onNodeWithTag("tagPicker").assertExists()
        compose.onNodeWithTag("tagPicker.staged.tag:fieldnotes").assertExists()
        compose.onNodeWithTag("composeDetails.next").assertDoesNotExist()
        compose.onNodeWithContentDescription("Back to the post").assertExists()
    }

    @Test
    fun anOpenCitationPickerStandsInTheStagesPlace() {
        val picking = withPicks.copy(
            step = WizardStep.Details,
            referenceSection = ReferenceSectionState(picker = ReferencePickerState()),
        )
        compose.setContent { Wizard(picking) }
        compose.onNodeWithTag("referencePicker").assertExists()
        compose.onNodeWithTag("composeDetails.next").assertDoesNotExist()
    }

    // -- ComposeDetailsReused --

    private val landed = withPicks.copy(
        step = WizardStep.Details,
        picked = listOf(
            PickedAsset("a", 1f, upload = AssetUpload.Done("m1")),
            PickedAsset("b", 1f, upload = AssetUpload.Done("m2")),
        ),
    )

    /**
     * ALWAYS composeDetails.published, Already in your post from <date>., stands under
     * composeDetails.mediaRow GIVEN the stage's media matches a published post of the author;
     * the date is day and month, the year only when it differs; its name is its own words.
     */
    @Test
    fun theMarkerNamesThePostsDatelineAndOpensIt() {
        val now = java.time.Instant.now()
        val publishedAt = now.minusSeconds(86_400L * 400)
        compose.setContent {
            Wizard(landed.copy(published = PublishedMarker(listOf("m1", "m2"), "p-old", publishedAt)))
        }
        val words = "Already in your post from ${com.cogra.domain.datelineWords(publishedAt, now)}."
        assertThat(words).endsWith("${publishedAt.atZone(java.time.ZoneId.systemDefault()).year}.")
        compose.onNodeWithTag("composeDetails.published").performScrollTo().assertTextEquals(words)

        // WHEN tap composeDetails.published -> the post it names opens AND NEVER a dialog opens.
        compose.onNodeWithTag("composeDetails.published").performClick()
        assertThat(publishedOpens).containsExactly("p-old")
        // ALWAYS the line never blocks: Next stays as live as at rest.
        compose.onNodeWithTag("composeDetails.next").assertIsEnabled()
    }

    /** An answer for media the stage no longer holds is never read: the stage at rest. */
    @Test
    fun aMarkerForOtherMediaIsNeverDrawn() {
        compose.setContent {
            Wizard(landed.copy(published = PublishedMarker(listOf("m1"), "p-old", java.time.Instant.now())))
        }
        compose.onNodeWithTag("composeDetails.published").assertDoesNotExist()
    }

    /** ComposeDetailsVideo: the clip's block is this path's media row, its tile the row's first thumb. */
    @Test
    fun theClipsBlockIsTheMediaRow() {
        val clip = ComposeWizardState(
            mode = BodyMode.Media,
            step = WizardStep.Details,
            picked = listOf(PickedAsset("clip", 0.5625f, durationMs = 42_000)),
            coverChoice = CoverChoice.FirstFrame,
        )
        compose.setContent { Wizard(clip) }
        compose.onNodeWithTag("composeDetails.mediaRow").assertExists()
        compose.onNodeWithTag(CLIP_TILE_NODE.tag).assertExists()
    }

    @Test
    fun theDetailsStageCountsWhatHasBeenDescribed() {
        val state = withPicks
            .copy(step = WizardStep.Details)
            .withAltText("a", "A salt crust")
        compose.setContent { Wizard(state) }

        compose.onNodeWithText("· 1 of 2 described").performScrollTo().assertExists()
        compose.onNodeWithTag("composeDetails.describeRow.describe").performScrollTo().performClick()
        assertThat(describes).isEqualTo(1)
    }

    @Test
    fun theShowAllSheetManagesOneSetAndNothingElseDoes() {
        val state = withPicks.copy(step = WizardStep.Details, pickedSheetOpen = true)
        compose.setContent { Wizard(state) }

        compose.onNodeWithText("The first one is the cover.").assertExists()
        compose.onNodeWithTag("wizard_picked_sheet_row_1_describe").performClick()
        assertThat(describedAt).containsExactly(1)
        // The drag's non-drag twins (PickedSheet.jsx): only where each move
        // is possible — the cover offers neither, the last no Move down.
        compose.onNodeWithTag("wizard_picked_sheet_row_0_make_cover").assertDoesNotExist()
        compose.onNodeWithTag("wizard_picked_sheet_row_0_up").assertDoesNotExist()
        compose.onNodeWithTag("wizard_picked_sheet_row_1_down").assertDoesNotExist()
        compose.onNodeWithTag("wizard_picked_sheet_row_1_make_cover").assertExists()

        compose.onNodeWithTag("wizard_picked_sheet_row_1_remove").performClick()
        assertThat(removals).containsExactly(1)
    }

    // Finding 4 of jakob's round-four review, 2026-09-23 (jakob's
    // 2026-09-23 ruling, ComposePicked.jsx / ComposeDetails.jsx): the
    // manager's own last x behaves like the video path's — the sheet
    // closes and the pick step comes back, tray empty.
    @Test
    fun removingTheLastPictureInTheManagerClosesItAndReturnsThePickStep() {
        var state by mutableStateOf(
            withPicks.copy(
                picked = listOf(PickedAsset("a", 1f)),
                step = WizardStep.Details,
                pickedSheetOpen = true,
            ),
        )
        compose.setContent {
            Wizard(
                state = state,
                onRemovePickAt = { index -> state = state.removePick(state.picked[index].uri) },
            )
        }

        compose.onNodeWithTag("wizard_picked_sheet_row_0_remove").performClick()

        compose.onNodeWithTag("wizard_picked_sheet").assertDoesNotExist()
        compose.onNodeWithTag("wizard_pick_next").assertIsDisplayed()
    }

    @Test
    fun theDescribeSheetIsWhereAltTextIsAuthored() {
        val state = withPicks.copy(step = WizardStep.Details, describingIndex = 0)
        compose.setContent { Wizard(state) }

        compose.onNodeWithTag("wizard_describe_sheet_field").assertExists()
        // CW-15 (2026-09-08 UI audit): the reason rides under the title,
        // permanently — not an extended trailing line near the field. Two
        // matches are expected: the sheet's own line and the counter's
        // (CW-18), both still on screen behind the open sheet.
        compose.onAllNodesWithText("Read aloud to people who can't see it.")
            .assertCountEquals(2)
        compose.onNodeWithTag("wizard_describe_sheet_play_disc").assertDoesNotExist()
    }

    // The video body's describe shape (CW-16, CW-17) has its own tests in
    // ComposeWizardVideoDescribeTest — this class is already at detekt's
    // LargeClass edge.

    // -- The seal --

    @Test
    fun theSealsBackPillStepsBackWhileTheArrowLeaves() {
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Seal)) }

        compose.onNodeWithTag("wizard_seal_back").performClick()
        compose.onNodeWithTag("wizard_header_back").performClick()

        assertThat(sealBacks).isEqualTo(1)
        assertThat(backs).isEqualTo(1)
    }

    @Test
    fun theSealNamesEveryActAndItsCost() {
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Seal)) }
        compose.onNodeWithTag("wizard_seal_acts").assertIsDisplayed()
        compose.onNodeWithTag("wizard_seal_total").assertIsDisplayed()
    }

    @Test
    fun theSealsCommitStaysEnabledThroughTheUploadGate() {
        // ComposeSealUploading.md: enabled while the uploads run, the gate line
        // above it; a press is held by the ViewModel until the bytes land.
        compose.setContent { Wizard(withPicks.copy(step = WizardStep.Seal)) }
        compose.onNodeWithTag("wizard_seal_uploading").assertIsDisplayed()
        compose.onNodeWithTag("wizard_sign").assertIsEnabled().performClick()
        assertThat(signs).isEqualTo(1)
    }

    @Test
    fun aFailedUploadStopsTheCommitAndTheGateSaysWhy() {
        val failed = withPicks.copy(step = WizardStep.Seal)
            .withUpload("a", AssetUpload.Done("m1"))
            .withUpload("b", AssetUpload.Failed(UploadFailure.TRANSPORT))
        compose.setContent { Wizard(failed) }
        compose.onNodeWithTag("wizard_seal_upload_failed").assertIsDisplayed()
        compose.onNodeWithTag("wizard_sign").assertIsNotEnabled()
    }

    /** ComposeSealUploading.md:45: the rate limit's short line, Retry staying, Sign disabled. */
    @Test
    fun composeSealUploadingMd45ARateLimitedUploadReadsTheShortLimitLineWithRetry() {
        val limited = withPicks.copy(step = WizardStep.Seal)
            .withUpload("a", AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true))
            .withUpload("b", AssetUpload.Failed(UploadFailure.TRANSPORT, limited = true))
        compose.setContent { Wizard(limited) }
        compose.onNodeWithTag("wizard_seal_upload_failed")
            .assertTextEquals("Limit reached for now. Signing waits for it. Retry")
        compose.onNodeWithTag("wizard_sign").assertIsNotEnabled()
    }

    /** A clip whose re-encode failed: the server took the bytes, then could not make them servable. */
    private val reencodeFailedClip = ComposeWizardState(
        mode = BodyMode.Media,
        picked = listOf(
            PickedAsset(
                "clip",
                9f / 16f,
                durationMs = 42_000,
                upload = AssetUpload.Failed(UploadFailure.REFUSED_VIDEO, retryable = false),
            ),
        ),
    )

    /**
     * ComposeDetailsVideo.md:35, ComposeUploading.md:27: a clip whose re-encode
     * failed reads as a file the server refused — `That video didn't upload.`
     * with Remove it alone, never Retry.
     */
    @Test
    fun aClipWhoseReencodeFailedReadsTheRefusalUnderItsRowWithRemoveItAlone() {
        compose.setContent { Wizard(reencodeFailedClip.copy(step = WizardStep.Details)) }
        compose.onNodeWithTag("wizard_upload_failed_0").performScrollTo()
            .assertTextEquals("That video didn't upload. Remove it")
    }

    /**
     * ComposeSealUploading.md:17, :27: on the seal's gate the refusal is the
     * fact alone, `The video didn't upload.` — no `Signing waits for it.`, no
     * Retry — and Sign and publish is disabled with Back the way out.
     */
    @Test
    fun aClipWhoseReencodeFailedReadsTheFactAloneOnTheSealsGate() {
        compose.setContent { Wizard(reencodeFailedClip.copy(step = WizardStep.Seal)) }
        compose.onNodeWithTag("wizard_seal_upload_refused").assertTextEquals("The video didn't upload.")
        compose.onNodeWithTag("wizard_seal_upload_failed").assertDoesNotExist()
        compose.onNodeWithText("Signing waits", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Retry", substring = true).assertDoesNotExist()
        compose.onNodeWithTag("wizard_sign").assertIsNotEnabled()
        compose.onNodeWithTag("wizard_seal_back").assertIsEnabled()
    }

    /** A mixed set keeps the fault reading: its Retry still has work to do. */
    @Test
    fun aRefusalBesideAFaultKeepsTheGatesFaultReading() {
        val mixed = withPicks.copy(step = WizardStep.Seal)
            .withUpload("a", AssetUpload.Failed(UploadFailure.REFUSED_PICTURE, retryable = false))
            .withUpload("b", AssetUpload.Failed(UploadFailure.TRANSPORT))
        compose.setContent { Wizard(mixed) }
        compose.onNodeWithTag("wizard_seal_upload_failed").assertIsDisplayed()
        compose.onNodeWithTag("wizard_seal_upload_refused").assertDoesNotExist()
    }

    // ComposeUploading.md (round 22): from two up the gate reads the plural.
    @Test
    fun twoFailedUploadsReadThePluralAtTheGate() {
        val failed = withPicks.copy(step = WizardStep.Seal)
            .withUpload("a", AssetUpload.Failed(UploadFailure.TRANSPORT))
            .withUpload("b", AssetUpload.Failed(UploadFailure.TRANSPORT))
        compose.setContent { Wizard(failed) }
        compose.onNodeWithText("2 pictures didn't upload. Signing waits for them.", substring = true).assertExists()
    }

    // ComposeUploading.md (round 22): one line counts every failed picture,
    // with Retry and Remove them; Remove them takes every failed one out.
    @Test
    fun twoFailedUploadsUnderTheRowReadOneLineAndRemoveThemTakesBoth() {
        val failed = withPicks.copy(step = WizardStep.Details)
            .withUpload("a", AssetUpload.Failed(UploadFailure.TRANSPORT))
            .withUpload("b", AssetUpload.Failed(UploadFailure.TRANSPORT))
        compose.setContent { Wizard(failed) }
        compose.onNodeWithTag("wizard_upload_failed").performScrollTo()
            .assertTextEquals("2 pictures didn't upload. Retry · Remove them")
        compose.onNodeWithTag("wizard_upload_failed_0").assertDoesNotExist()
        compose.onNodeWithTag("wizard_upload_failed_1").assertDoesNotExist()
    }

    @Test
    fun aPressedCommitRefusesASecondPressAndSaysSoPast200ms() {
        compose.mainClock.autoAdvance = false
        compose.setContent { Wizard(words.copy(body = "x", step = WizardStep.Seal, submitting = true)) }
        compose.mainClock.advanceTimeBy(300)
        compose.onNodeWithText("Signing and publishing…").assertExists()
        compose.onNodeWithTag("wizard_sign").assertIsEnabled().performClick()
        assertThat(signs).isEqualTo(0)
        compose.onNodeWithTag("wizard_seal_slow").assertDoesNotExist()
        compose.mainClock.advanceTimeBy(5_000)
        compose.onNodeWithTag("wizard_seal_slow").assertExists()
    }

    @Test
    fun eachFaultTakesTheCommitsPlace() {
        var fault by mutableStateOf<SealFault?>(SealFault.Bug)
        compose.setContent { Wizard(words.copy(body = "x", step = WizardStep.Seal, fault = fault)) }
        compose.onNodeWithTag("wizard_seal_bug").assertIsDisplayed()
        compose.onNodeWithTag("wizard_sign").assertDoesNotExist()
        compose.onNodeWithTag("wizard_try_again").performClick()
        assertThat(signs).isEqualTo(1)

        fault = SealFault.WriteRule
        compose.onNodeWithTag("wizard_write_rule").assertIsDisplayed()
        compose.onNodeWithTag("wizard_retry").assertDoesNotExist()

        fault = SealFault.Offline
        compose.onNodeWithTag("wizard_seal_offline").assertIsDisplayed()
        compose.onNodeWithTag("wizard_retry").performClick()
        assertThat(signs).isEqualTo(2)
    }

    // NetworkError.md:43.
    @Test
    fun anUnverifiedMailStandsItsLineWithRetryInTheCommitsPlace() {
        compose.setContent { Wizard(words.copy(body = "x", step = WizardStep.Seal, fault = SealFault.UnverifiedEmail)) }
        compose.onNodeWithTag("wizard_seal_unverified_email")
            .assertTextEquals("Verify your email first — the link is in your inbox.")
        compose.onNodeWithTag("wizard_sign").assertDoesNotExist()
        compose.onNodeWithTag("wizard_retry").performClick()
        assertThat(signs).isEqualTo(1)
    }

    // copy-voice, Faults by code, RATE_LIMITED: the line above the commit, "The submit stays."
    @Test
    fun aRateLimitStandsItsLineAboveTheCommitWithNoRetry() {
        compose.setContent { Wizard(words.copy(body = "x", step = WizardStep.Seal, fault = SealFault.Limited)) }
        compose.onNodeWithTag("wizard_seal_limited")
            .assertTextEquals("Limit reached for now. Try again in a little while.")
        compose.onNodeWithTag("wizard_retry").assertDoesNotExist()
        val line = compose.onNodeWithTag("wizard_seal_limited").fetchSemanticsNode().boundsInRoot
        val commit = compose.onNodeWithTag("wizard_sign").fetchSemanticsNode().boundsInRoot
        assertThat(line.bottom).isAtMost(commit.top)
        compose.onNodeWithTag("wizard_sign").assertTextEquals("Sign and publish").performClick()
        assertThat(signs).isEqualTo(1)
    }

    // NetworkError.md:37-41.
    @Test
    fun anAnsweredRefusalStandsItsOwnLineWithRetryInTheCommitsPlace() {
        compose.setContent { Wizard(words.copy(body = "x", step = WizardStep.Seal, fault = SealFault.NotThrough)) }
        compose.onNodeWithTag("wizard_seal_not_through").assertTextEquals("That didn't go through. Try again.")
        compose.onNodeWithTag("wizard_sign").assertDoesNotExist()
        compose.onNodeWithTag("wizard_retry").performClick()
        assertThat(signs).isEqualTo(1)
    }

    @Test
    fun aRefusedCitationIsSaidOnItsOwnRowWithRemoveIt() {
        val seal = sealWithTwoCitations().copy(fault = SealFault.Row("u1"))
        compose.setContent { Wizard(seal) }
        compose.onNodeWithTag("wizard_seal_refused").assertIsDisplayed()
        compose.onNodeWithTag("wizard_sign").assertIsDisplayed()
        compose.onNodeWithTag("wizard_seal_refused_remove").performClick()
        assertThat(referenceRemovals).containsExactly("u1")
    }

    @Test
    fun theDimmedRollIsOneShieldThatAsksAboutTheDraft() {
        val offered = withPicks.copy(
            draftOffer = ComposeDraft(bodyKind = DraftBodyKind.Media, assets = listOf(DraftAsset("a"))),
        )
        compose.setContent { Wizard(offered) }
        compose.onNodeWithTag("wizard_draft_shield")
            .assertContentDescriptionEquals("Answer your draft before starting a new post")
            .performClick()
        assertThat(draftAsks).isEqualTo(1)
    }

    @Test
    fun aCompleteGalleryLetsTheSealSign() {
        val ready = withPicks
            .copy(step = WizardStep.Seal)
            .withUpload("a", AssetUpload.Done("m1"))
            .withUpload("b", AssetUpload.Done("m2"))
        compose.setContent { Wizard(ready) }
        compose.onNodeWithTag("wizard_sign").assertIsEnabled().performClick()
        assertThat(signs).isEqualTo(1)
    }

    // Finding 4's upload-line guard (design/components/compose/UploadNotice.prompt.md
    // lines 1, 11): the line is strictly the in-flight gate and must never
    // draw "Uploading 0 of 0" for a media-mode batch the removal fix left
    // empty — reachable only transitionally (`canSign` already refuses an
    // empty batch on its own, see `ComposeWizardStateTest`), but the line
    // has to hold the contract regardless of how the state arrived.
    @Test
    fun theUploadLineNeverDrawsForAnEmptyBatch() {
        val emptied = ComposeWizardState(mode = BodyMode.Media, step = WizardStep.Seal)
        compose.setContent { Wizard(emptied) }

        compose.onNodeWithTag("wizard_seal_uploading").assertDoesNotExist()
    }

    @Test
    fun theSealRefusesToSignWithAnEmptyMediaBatch() {
        val emptied = ComposeWizardState(mode = BodyMode.Media, step = WizardStep.Seal)
        compose.setContent { Wizard(emptied) }

        compose.onNodeWithTag("wizard_sign").assertIsNotEnabled()
    }

    @Test
    fun theSealsRowsOpenTheirOwnSheets() {
        compose.setContent { Wizard(ComposeWizardState(body = "x", step = WizardStep.Seal)) }
        compose.onNodeWithTag("wizard_seal_license_action").performClick()
        compose.onNodeWithTag("wizard_seal_stance_action").performClick()
        assertThat(sheets).containsExactly(SealSheet.License, SealSheet.Stance).inOrder()
    }

    @Test
    fun theSealCarriesTheAuthorsOwnSensitiveMark() {
        // The contract carries the self-mark now, so the row is real: it
        // says where the mark stands and opens the sheet that sets it.
        compose.setContent { Wizard(ComposeWizardState(body = "x", step = WizardStep.Seal)) }
        compose.onNodeWithTag("wizard_seal_sensitive").assertIsDisplayed()
    }

    // CW-22: the act block's label is "Tags", the board's word
    // (_shared.jsx:839), not "Topics".
    @Test
    fun theSealsTagRowIsLabelledTagsNotTopics() {
        val state = ComposeWizardState(
            body = "x",
            step = WizardStep.Seal,
            tagSection = TagSectionState(tags = listOf(TagRow("fieldnotes"))),
        )
        compose.setContent { Wizard(state) }
        compose.onNodeWithText("Tags").assertExists()
        compose.onNodeWithText("Topics").assertDoesNotExist()
    }

    // CW-22 (the parked half): each tag draws as its own readout-tone chip
    // (`_shared.jsx:840-845`'s `<Chip tone="readout">`), not a single
    // joined string — and a readout is shown, not pressed.
    @Test
    fun theSealsTagsEachDrawAsANonInteractiveReadoutChip() {
        val state = ComposeWizardState(
            body = "x",
            step = WizardStep.Seal,
            tagSection = TagSectionState(tags = listOf(TagRow("fieldnotes"), TagRow("coastroad"))),
        )
        compose.setContent { Wizard(state) }
        compose.onNodeWithText("#fieldnotes").assertExists().assert(hasClickAction().not())
        compose.onNodeWithText("#coastroad").assertExists().assert(hasClickAction().not())
    }

    // CW-21: the References act row reads the citation's own name and its
    // stance, not a bare count.
    @Test
    fun theSealsReferencesRowNamesTheCitationAndItsStance() {
        val target = ReferenceTargetView.Profile(id = "u1", handle = "ada", displayName = "Ada")
        val state = ComposeWizardState(
            body = "x",
            step = WizardStep.Seal,
            referenceSection = ReferenceSectionState(
                references = listOf(ReferenceRow("u1", target, relevance = 0.1, support = 0.1)),
            ),
        )
        compose.setContent { Wizard(state) }
        // A person cited reads by their name (`StagedReference`'s `name`).
        compose.onNodeWithText("Ada").assertExists()
        compose.onNodeWithText("1 cited").assertDoesNotExist()
    }

    // The N-cited round (jakob's rulings 2026-09-14, design backlog item 70):
    // at two the name stops being the shortest true answer, so the row counts
    // and the whole row becomes the door to the sheet that lists them.
    @Test
    fun theSealsReferencesRowCountsFromTwoAndTheWholeRowOpensTheSheet() {
        compose.setContent { Wizard(sealWithTwoCitations()) }

        val door = compose.onNodeWithTag("wizard_seal_cited")
        door.assertExists()
        // The name it stopped saying is not said anywhere on the seal.
        compose.onNodeWithText("@ada").assertDoesNotExist()
        // No chevron and no trailing word: the label on the gesture is what
        // says the line is a door at all, count folded in — "Manage the N
        // citations", and at one "Manage the 1 citation" (copy-voice.md:409-419).
        door.assertContentDescriptionEquals("Manage the 2 citations")

        door.performClick()
        assertThat(sheets).containsExactly(SealSheet.Cited)
    }

    // `ComposeCitations`: the count opens the list, each control names its own
    // citation, and the sheet adds nothing — citations are staged where they
    // are staged.
    @Test
    fun theCitedSheetListsWhatTheRowCountsAndOffersNoSecondPick() {
        compose.setContent { Wizard(sealWithTwoCitations().copy(sheet = SealSheet.Cited)) }

        compose.onNodeWithTag("wizard_cited_sheet").assertExists()
        compose.onNodeWithText("Cited · 2").assertExists()
        compose.onNodeWithTag("wizard_cited_sheet_row_0").assertExists()
        compose.onNodeWithTag("wizard_cited_sheet_row_1").assertExists()
        compose.onNodeWithText("+ Cite something", substring = true).assertDoesNotExist()

        compose.onNodeWithTag("wizard_cited_sheet_row_0_remove").performClick()
        assertThat(referenceRemovals).containsExactly("u1")
        compose.onNodeWithTag("wizard_cited_sheet_row_1_repair").performClick()
        assertThat(referenceTunings).containsExactly("p2")
    }

    // Item 73 (jakob's ruling 2026-09-14): the digit is what the eye gets,
    // and an ear given "2" alone gets nothing — so the count's node answers
    // with the whole reading, in the ROW's own noun.
    @Test
    fun theActsRowsShowTheCountBareAndSpeakItWhole() {
        compose.setContent { Wizard(sealWithTwoCitations()) }

        // A counted row is a door, and its name carries the count.
        compose.onNodeWithTag("wizard_seal_cited").assertContentDescriptionEquals("Manage the 2 citations")
        compose.onNodeWithText("1").assertContentDescriptionContains("1 post")
    }

    private fun sealWithTwoCitations() = ComposeWizardState(
        body = "x",
        step = WizardStep.Seal,
        referenceSection = ReferenceSectionState(
            references = listOf(
                ReferenceRow(
                    "u1",
                    ReferenceTargetView.Profile(id = "u1", handle = "ada", displayName = "Ada"),
                    relevance = 0.1,
                    support = 0.1,
                ),
                ReferenceRow(
                    "p2",
                    ReferenceTargetView.Content(
                        kind = ReferenceContentKind.POST,
                        id = "p2",
                        title = "Tide tables",
                        snippet = null,
                        authorHandle = "juno",
                        authorDisplayName = null,
                    ),
                    relevance = -0.2,
                    support = 0.1,
                ),
            ),
        ),
    )

    // ComposeSeal.md (round 15): "the Your backing row reads one number,
    // never a pair" and "+0.10 GIVEN the author has not adjusted it". The
    // post's own record is a Publish with one free parameter — the author's
    // BACKING — so a pair would read back a figure nobody chose.
    @Test
    fun theSealsBackingRowReadsOneNumberNotAPair() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal)
        compose.setContent { Wizard(state) }
        compose.onNodeWithTag("wizard_seal_stance").assertIsDisplayed()
        compose.onNodeWithTag("wizard_seal_stance_label", useUnmergedTree = true).assertTextEquals("Your backing")
        compose.onNodeWithTag("wizard_seal_stance_value")
            .assertContentDescriptionEquals("Nice, For or against +0.10")
        compose.onNodeWithText("+0.10 / +1.00", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Where you stand on it").assertDoesNotExist()
    }

    @Test
    fun aBackingOfExactlyZeroThinksOnTheRow() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal, pDirected = 0.0)
        compose.setContent { Wizard(state) }
        compose.onNodeWithTag("wizard_seal_stance_value")
            .assertContentDescriptionEquals("No side taken, For or against +0.00")
    }

    // CW-31/CW-32/CW-33/CW-34: the pad parks over the page with its own
    // wash, carries the blessed "?" and a drawn one-axis field, and only
    // Set moves the stance the seal reads.
    @Test
    fun theStancePadParksOverThePageRatherThanRidingTheSheetHost() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal, sheet = SealSheet.Stance)
        compose.setContent { Wizard(state) }
        compose.onNodeWithTag("wizard_pad_wash").assertExists()
        compose.onNodeWithTag("wizard_stance_pad").assertIsDisplayed()
        compose.onNodeWithTag("wizard_stance_field").assertIsDisplayed()
        // The drawer host draws nothing for the pad any more.
        compose.onNodeWithTag("wizard_stance_sheet").assertDoesNotExist()
        compose.onNodeWithTag("wizard_stance_slider").assertDoesNotExist()
    }

    @Test
    fun thePadsHelpDotOpensTheBackingTopic() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal, sheet = SealSheet.Stance)
        compose.setContent { Wizard(state) }
        // The "?" is heard by what it opens (copy-voice: the pad's "?" is
        // `Your backing on your post`).
        compose.onNodeWithTag("wizard_stance_help")
            .assertContentDescriptionEquals("Your backing on your post")
            .performClick()
        assertThat(helps).containsExactly(HelpTopic.YourBackingOnYourPost)
    }

    @Test
    fun thePadReadsTheStagedValueAndCommitsOnlyOnSet() {
        val state = ComposeWizardState(
            body = "x",
            step = WizardStep.Seal,
            sheet = SealSheet.Stance,
            pDirected = 0.1,
            stagedPDirected = 0.6,
        )
        compose.setContent { Wizard(state) }
        // The pad shows what the finger has, not what the seal is holding.
        compose.onNodeWithTag("wizard_stance_pick")
            .assertContentDescriptionContains("Your pick: Like this, For or against +0.60")
        assertThat(stanceSets).isEqualTo(0)

        compose.onNodeWithTag("wizard_stance_set").performClick()
        assertThat(stanceSets).isEqualTo(1)
    }

    // ComposePad.md (round 15): one axis, never a second; the pick is the
    // result at compose, so `Your pick` reads alone — no Current backing,
    // no Backing after, no walk-back; and the round-13 line "Your own post
    // always reaches you in full" is not drawn.
    @Test
    fun theComposePadIsOneAxisWithYourPickAlone() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal, sheet = SealSheet.Stance)
        compose.setContent { Wizard(state) }
        compose.onNodeWithTag("wizard_stance_pick").assertExists()
        compose.onNodeWithTag("wizard_stance_current").assertDoesNotExist()
        compose.onNodeWithTag("wizard_stance_after").assertDoesNotExist()
        compose.onNodeWithTag("wizard_stance_walk_back").assertDoesNotExist()
        compose.onNodeWithText("Less").assertDoesNotExist()
        compose.onNodeWithText("Your own post always reaches you in full.").assertDoesNotExist()
    }

    @Test
    fun startItUnreachableStandsOverTheParkedPad() {
        val state = ComposeWizardState(
            body = "x",
            step = WizardStep.Seal,
            sheet = SealSheet.Stance,
            stagedPDirected = 0.0,
            confirmingUnreachable = true,
        )
        compose.setContent { Wizard(state) }
        compose.onNodeWithTag("wizard_stance_pad").assertExists()
        compose.onNodeWithText(UNREACHABLE_TITLE).assertIsDisplayed()
        compose.onNodeWithText(UNREACHABLE_BODY).assertIsDisplayed()

        compose.onNodeWithTag("wizard_unreachable_keep").assertTextEquals("Keep adjusting").performClick()
        assertThat(keepAdjusting).isEqualTo(1)
        compose.onNodeWithTag("wizard_unreachable_set").assertTextEquals("Set it anyway").performClick()
        assertThat(setUnreachable).isEqualTo(1)
    }

    @Test
    fun theDialogsWordsAreCopyVoices() {
        val voice = java.io.File("../../../design/guidelines/copy-voice.md").readText().replace(Regex("\\s+"), " ")
        assertThat(voice).contains("Dialog `$UNREACHABLE_TITLE`, body `$UNREACHABLE_BODY`")
        val law = java.io.File("../../../design/designs/canonical/behavior/ComposePad.md").readText()
        assertThat(law).contains("reads $UNREACHABLE_BODY with Keep adjusting filled and Set it anyway quiet")
    }

    // ComposePick.md (round 22, ask 13 H): the one-video refusal is the law's words.
    @Test
    fun theOneVideoRefusalIsTheLaws() {
        val law = java.io.File("../../../design/designs/canonical/behavior/ComposePick.md").readText()
        val strings = java.io.File("src/main/res/values/strings.xml").readText()
        assertThat(law).contains("each other video is refused with A post carries one video.")
        assertThat(strings)
            .contains("<string name=\"content_upload_post_one_video\">A post carries one video.</string>")
    }

    // CW-27: the license sheet's "?" opens the same house explanation the
    // sensitive sheet's own "?" already opens through.
    //
    // Two "?"s coexist here — the header's own (`wizard_header_help`,
    // "Signed actions") is unconditional on the seal step regardless of
    // any sheet open over it, a pre-existing condition this finding did
    // not touch — so the sheet's is picked out by excluding that tag.
    @Test
    fun theLicenseSheetsHelpOpensItsTopic() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal, sheet = SealSheet.License)
        compose.setContent { Wizard(state) }
        compose.onNodeWithTag("wizard_license_help").assertContentDescriptionEquals("License").performClick()
        assertThat(helps).containsExactly(HelpTopic.License)
    }

    // CW-29: the audit clause the board carries on both non-zero
    // provenance degrees, and the credit degree's "everything else is
    // free" clause.
    @Test
    fun theLicenseSheetsHintsCarryTheirAuditClause() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal, sheet = SealSheet.License)
        compose.setContent { Wizard(state) }
        compose.onNodeWithText("Commercial uses credit you; everything else is free.").assertExists()
        compose.onNodeWithText("Commercial uses are logged publicly and stay open to audit.").assertExists()
        compose.onNodeWithText("Every use is logged publicly and stays open to audit.").assertExists()
    }

    @Test
    fun anAbsentKeyReplacesTheSignPillWithTheWayToRestoreIt() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal, keyAbsent = true)
        compose.setContent { Wizard(state) }
        compose.onNodeWithTag("wizard_key_absent").assertIsDisplayed()
        compose.onNodeWithTag("wizard_sign").assertDoesNotExist()
    }

    // CW-36: the key-absent seal reads back only the license — the stance
    // and sensitive rows the sign flow still lets a reader adjust are gone,
    // and a live seal still shows all three.
    @Test
    fun theKeyAbsentSealShowsOnlyTheLicenseRow() {
        val absent = ComposeWizardState(body = "x", step = WizardStep.Seal, keyAbsent = true)
        compose.setContent { Wizard(absent) }
        compose.onNodeWithTag("wizard_seal_license").assertIsDisplayed()
        compose.onNodeWithTag("wizard_seal_stance").assertDoesNotExist()
        compose.onNodeWithTag("wizard_seal_sensitive").assertDoesNotExist()
    }

    @Test
    fun aLiveSealStillShowsAllThreeTerms() {
        val live = ComposeWizardState(body = "x", step = WizardStep.Seal, keyAbsent = false)
        compose.setContent { Wizard(live) }
        compose.onNodeWithTag("wizard_seal_license").assertIsDisplayed()
        compose.onNodeWithTag("wizard_seal_stance").assertIsDisplayed()
        compose.onNodeWithTag("wizard_seal_sensitive").assertIsDisplayed()
    }

    // CW-37/38: the panel carries its own inverse "?" (opening the "Your
    // key" topic) and an inverse restore action.
    @Test
    fun theKeyAbsentPanelCarriesItsOwnHelpAndRestoresTheKey() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal, keyAbsent = true)
        compose.setContent { Wizard(state) }

        compose.onNodeWithTag("wizard_key_help").performClick()
        assertThat(helps).containsExactly(HelpTopic.Key)

        compose.onNodeWithTag("wizard_restore_key").performClick()
        assertThat(restoreKeys).isEqualTo(1)
    }

    // CW-39/40: keep-draft is a sibling below the panel — reachable and
    // wired to its own callback, distinct from the seal's ordinary back
    // (`onKeepDraft` leaves the wizard; `wizard-view.tsx`'s web counterpart
    // wires the same shape to `leaveFlow` rather than `dispatch({type:
    // "back"})`).
    @Test
    fun keepDraftSitsBesideThePanelAndLeavesRatherThanSteppingBack() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal, keyAbsent = true)
        compose.setContent { Wizard(state) }

        compose.onNodeWithTag("wizard_key_absent").assertIsDisplayed()
        compose.onNodeWithTag("wizard_keep_draft").assertIsDisplayed()
        compose.onNodeWithTag("wizard_keep_draft").performClick()

        assertThat(keepDrafts).isEqualTo(1)
        assertThat(sealBacks).isEqualTo(0)
        assertThat(backs).isEqualTo(0)
    }

    @Test
    fun theBugNoticesDiscardAsksFirst() {
        val state = ComposeWizardState(body = "x", step = WizardStep.Seal, fault = SealFault.Bug, discardingPost = true)
        compose.setContent { Wizard(state) }
        compose.onNodeWithTag("wizard_discard_post_ask").assertExists()
        compose.onNodeWithText("Discard this post?").assertExists()
    }

    // -- The cover stage (`ComposeCover`) --

    private val onCover = ComposeWizardState(
        mode = BodyMode.Media,
        step = WizardStep.Cover,
        picked = listOf(PickedAsset("clip", 0.5625f, durationMs = 42_000)),
        coverFrames = List(3) {
            VideoFrame(it * 1_000, ProcessedPicture(ByteArray(4), 108, 192))
        },
    )

    @Test
    fun theCoverStageOffersEveryFrameAndAPictureOfYourOwn() {
        compose.setContent { Wizard(onCover) }
        compose.onNodeWithTag("wizard_cover_preview").assertIsDisplayed()
        // The preview is as tall as the clip's frame — 4:5 for this
        // vertical one — so the tile row sits below the fold on a test
        // viewport and the stage scrolls to reach it.
        repeat(3) {
            compose.onNodeWithTag("wizard_cover_frame_$it").performScrollTo().assertIsDisplayed()
        }
        compose.onNodeWithTag("wizard_cover_picture").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("wizard_cover_next").assertIsDisplayed()
    }

    @Test
    fun tappingAFrameChoosesIt() {
        compose.setContent { Wizard(onCover) }
        compose.onNodeWithTag("wizard_cover_frame_2").performScrollTo().performClick()
        assertThat(coverFrames).containsExactly(2)
    }

    @Test
    fun thePictureTileHandsTheChoiceToTheDevice() {
        compose.setContent { Wizard(onCover) }
        compose.onNodeWithTag("wizard_cover_picture").performScrollTo().performClick()
        assertThat(coverPickers).isEqualTo(1)
    }

    /**
     * The preview's measured frame, as a width ÷ height ratio.
     *
     * Read off the laid-out node rather than from the state: the finding
     * this pins was a preview that *computed* nothing wrong and still
     * drew a square, because its height was a constant.
     */
    private fun previewRatio(): Float {
        val bounds = compose.onNodeWithTag("wizard_cover_preview").getUnclippedBoundsInRoot()
        return bounds.width.value / bounds.height.value
    }

    @Test
    fun aWideClipIsPreviewedWide() {
        val clip = PickedAsset("clip", 16f / 9f, durationMs = 42_000)
        compose.setContent { Wizard(onCover.copy(picked = listOf(clip))) }
        assertThat(previewRatio()).isWithin(TOLERANCE).of(16f / 9f)
    }

    @Test
    fun aSquareClipIsPreviewedSquare() {
        val clip = PickedAsset("clip", 1f, durationMs = 42_000)
        compose.setContent { Wizard(onCover.copy(picked = listOf(clip))) }
        assertThat(previewRatio()).isWithin(TOLERANCE).of(1f)
    }

    /**
     * A phone's own recording is 9:16, and the reel round clamps it:
     * "anything taller than 4:5 centre-crops to 4:5". The preview is the
     * frame the post will have, so it clamps with it.
     */
    @Test
    fun aVerticalClipIsPreviewedAtTheFourFiveClamp() {
        compose.setContent { Wizard(onCover) }
        assertThat(previewRatio()).isWithin(TOLERANCE).of(0.8f)
    }

    /**
     * The header is read a beat after the pick, and the preview cannot
     * wait for it — nor may it hand `Modifier.aspectRatio` a number that
     * would throw.
     */
    @Test
    fun aClipThatHasNotSaidItsShapeIsPreviewedSquare() {
        assertThat(coverPreviewRatio(null)).isEqualTo(1f)
        assertThat(coverPreviewRatio(0f)).isEqualTo(1f)
        assertThat(coverPreviewRatio(-2f)).isEqualTo(1f)
        assertThat(coverPreviewRatio(Float.NaN)).isEqualTo(1f)
        assertThat(coverPreviewRatio(Float.POSITIVE_INFINITY)).isEqualTo(1f)
    }

    @Test
    fun theClampIsOnlyEverAFloor() {
        // Wider than 4:5 keeps its own shape; taller is raised to it.
        assertThat(coverPreviewRatio(1.91f)).isWithin(TOLERANCE).of(1.91f)
        assertThat(coverPreviewRatio(0.8f)).isWithin(TOLERANCE).of(0.8f)
        assertThat(coverPreviewRatio(0.5625f)).isWithin(TOLERANCE).of(0.8f)
    }

    @Test
    fun theCoverStageSaysItIsForVideoOnly() {
        compose.setContent { Wizard(onCover) }
        compose.onNodeWithText("Video only").assertIsDisplayed()
        compose.onNodeWithText("The video's face").assertIsDisplayed()
    }

    // -- Files the step would not take (`ComposePickedErrors`) --

    @Test
    fun aRefusedFileIsListedUnderTheTrayWithItsOwnWords() {
        val state = withPicks.copy(
            refused = listOf(
                RefusedPick(null, UploadFailure.UNREADABLE_FILE),
            ),
        )
        compose.setContent { Wizard(state) }

        compose.onNodeWithTag("wizard_refused_0").assertIsDisplayed()
        compose.onNodeWithTag("wizard_refused_thumb_0").assertIsDisplayed()
        // The accepted batch is untouched — a refused file never joined it.
        compose.onNodeWithTag("wizard_picked_count").assertIsDisplayed()
        compose.onNodeWithTag("wizard_pick_next").assertIsEnabled()
    }

    @Test
    fun aRefusalOffersNoRetryBecauseRetryingCannotHelp() {
        // A picture is never refused at the pick (ComposePickedErrors.md); a clip over its cap is.
        val clip = RefusedPick(null, UploadFailure.POST_VIDEO_TOO_BIG, isVideo = true)
        val state = withPicks.copy(refused = listOf(clip))
        compose.setContent { Wizard(state) }

        compose.onNodeWithText("Retry", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Remove it", substring = true).assertIsDisplayed()
        // A size and its unit never part across lines (copy-voice, *Screens say MB*).
        compose.onNodeWithText("up to 100 MB.", substring = true).assertIsDisplayed()
    }

    // ComposePickedErrors.md:21 and :9: a moving GIF is refused in the board's
    // words, its only way out Remove it.
    @Test
    fun aMovingGifIsRefusedInTheBoardsWords() {
        val moving = RefusedPick("content://media/moving.gif", UploadFailure.ANIMATED_GIF)
        val state = withPicks.copy(refused = listOf(moving))
        compose.setContent { Wizard(state) }

        // The line is one string: the refusal, then its `Remove it` span.
        compose.onNodeWithTag("wizard_refused_0").assertIsDisplayed().assertTextContains(
            "That GIF moves, and CoGra can't take a moving GIF here. A still one is fine.",
            substring = true,
        )
        compose.onNodeWithText("Retry", substring = true).assertDoesNotExist()
    }

    @Test
    fun theStepStaysUsableWithNothingPickedButSomethingRefused() {
        val state = ComposeWizardState(
            mode = BodyMode.Media,
            refused = listOf(RefusedPick(null, UploadFailure.REFUSED_PICTURE)),
        )
        compose.setContent { Wizard(state) }

        compose.onNodeWithTag("wizard_refused_0").assertIsDisplayed()
        compose.onNodeWithTag("wizard_pick_region").assertIsDisplayed()
        // Nothing accepted yet, so there is nowhere to go on to.
        compose.onNodeWithTag("wizard_pick_next").assertIsNotEnabled()
    }

    @Test
    fun theRunningTimeIsWrittenTheWayTheBoardWritesIt() {
        assertThat(formatRunningTime(42_000)).isEqualTo("0:42")
        assertThat(formatRunningTime(95_000)).isEqualTo("1:35")
        // No duration cap, so an hour is a case rather than an accident.
        assertThat(formatRunningTime(3_725_000)).isEqualTo("1:02:05")
    }
}

/**
 * A laid-out frame is measured in whole pixels, so its ratio lands a
 * rounding away from the number that produced it.
 */
private const val TOLERANCE = 0.02f
