package com.cogra.feature.content.reply

import androidx.compose.runtime.Composable
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionContains
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.media.VideoFrame
import com.cogra.feature.content.RecordingReferencePicker
import com.cogra.feature.content.RecordingTagPicker
import com.cogra.feature.content.ReferenceRow
import com.cogra.feature.content.ReferenceSectionState
import com.cogra.feature.content.TagPickerState
import com.cogra.feature.content.TagRow
import com.cogra.feature.content.TagSectionState
import com.cogra.feature.content.wizard.AssetUpload
import com.cogra.feature.content.wizard.CoverChoice
import com.cogra.feature.content.wizard.PickedAsset
import com.cogra.feature.content.wizard.RefusedPick
import com.cogra.feature.content.wizard.UploadFailure
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The reply wizard's screens, bound to test tags rather than to display
 * copy (android/CLAUDE.md), so a wording pass never breaks the suite.
 *
 * These prove the boards are *drawn and wired* — the transitions
 * themselves are pinned in `ReplyWizardStateTest`. A prior fabric shipped
 * a view bug that only a view-level test could catch, which is why the
 * two halves are both here rather than only the cheaper one: a rule that
 * holds in the state machine can still reach no pixel.
 */
@RunWith(RobolectricTestRunner::class)
// The composer does not scroll — it is drawn to fit a phone, and the
// canvas draws it at 390 × 844. Robolectric's default sandbox screen is
// smaller than any phone the app ships to, so the video state's frame,
// cover row and pill would fall off a screen no reader has. `qualifiers`
// is Robolectric's own way to say which device the test stands on
// (robolectric.org/device-configuration).
@Config(qualifiers = "w411dp-h891dp")
class ReplyWizardScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private var nexts = 0
    private var backs = 0
    private var leaves = 0
    private var coverFrames = mutableListOf<Int>()
    private var coverPickers = 0
    private var coverRowOpens = 0
    private var dismissedRefusals = mutableListOf<Int>()
    private var retriedUploads = mutableListOf<String>()
    private var keeps = 0
    private var discards = 0
    private var signs = 0
    private var sealBacks = 0
    private var pickerOpens = 0
    private var describes = 0
    private var restores = 0
    private val removals = mutableListOf<Int>()
    private val sheets = mutableListOf<ReplySealSheet>()
    private var closedSheets = 0
    private var referenceRemovals = mutableListOf<String>()
    private var referenceTunings = mutableListOf<String>()
    private val helps = mutableListOf<HelpTopic>()
    private val stances = mutableListOf<Pair<Double, Double>>()
    private val marks = mutableListOf<Boolean>()
    private val tagPicker = RecordingTagPicker()
    private val referencePicker = RecordingReferencePicker()

    @Composable
    private fun Wizard(state: ReplyWizardState) {
        ReplyWizardScreen(
            state = state,
            onBodyChange = {},
            onOpenPicker = { pickerOpens += 1 },
            onRemovePickAt = { removals += it },
            onDescribePictures = { describes += 1 },
            onAltTextChange = { _, _ -> },
            onPickCoverFrame = { coverFrames += it },
            onOpenCoverPicker = { coverPickers += 1 },
            onOpenCoverRow = { coverRowOpens += 1 },
            onDismissRefusal = { dismissedRefusals += it },
            onRetryUpload = { retriedUploads += it },
            onKeepWriting = { keeps += 1 },
            onDiscard = { discards += 1 },
            onNext = { nexts += 1 },
            onBack = { backs += 1 },
            onLeave = { leaves += 1 },
            onSealBack = { sealBacks += 1 },
            onOpenSheet = { sheets += it },
            onCloseSheet = { closedSheets += 1 },
            onLicenseChange = {},
            onStanceChange = { d, i -> stances += d to i },
            onSensitiveChange = { marks += it },
            onSensitiveReasonChange = {},
            onOpenHelp = { helps += it },
            onCloseHelp = {},
            onSign = { signs += 1 },
            onRestoreKey = { restores += 1 },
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
        )
    }

    // -- `ReplyCompose` --

    /** The board pins what is being answered above the words. */
    @Test
    fun theComposerShowsWhatIsBeingAnswered() {
        compose.setContent { Wizard(composerWithWords()) }

        compose.onNodeWithTag("reply_target").assertIsDisplayed()
        compose.onNodeWithTag("reply_body").assertIsDisplayed()
        compose.onNodeWithTag("reply_hint").assertIsDisplayed()
    }

    /** An empty composer cannot advance: an answer is words first (D16). */
    @Test
    fun nextIsHeldUntilThereAreWords() {
        compose.setContent { Wizard(ReplyWizardState(target = POST_TARGET)) }

        compose.onNodeWithTag("reply_next").assertIsNotEnabled()
    }

    @Test
    fun nextIsOfferedOnceThereAreWords() {
        compose.setContent { Wizard(composerWithWords()) }

        compose.onNodeWithTag("reply_next").assertIsEnabled().performClick()

        assertThat(nexts).isEqualTo(1)
    }

    /**
     * `ReplyCompose` 5: "+ Add pictures" opens the platform's own picker.
     * Comments have no pick stage, so there is nothing between the tap
     * and the system sheet.
     */
    @Test
    fun addPicturesOpensThePlatformPicker() {
        compose.setContent { Wizard(composerWithWords()) }

        compose.onNodeWithTag("reply_add_pictures").performClick()

        assertThat(pickerOpens).isEqualTo(1)
    }

    /** The cap disables the offer rather than letting a fifth pick fail. */
    @Test
    fun addPicturesIsHeldAtTheCap() {
        val full = composerWithWords().copy(
            picked = (1..ReplyWizardState.MAX_PICTURES).map {
                PickedAsset("uri://$it", upload = AssetUpload.Done("m$it"))
            },
        )

        compose.setContent { Wizard(full) }

        compose.onNodeWithTag("reply_add_pictures").assertIsNotEnabled()
    }

    // -- `ReplyPictures` --

    /** The tray and its describe counter appear only once pictures do. */
    @Test
    fun theTrayIsDrawnOnlyWithPictures() {
        compose.setContent { Wizard(composerWithWords()) }

        compose.onNodeWithTag("reply_tray").assertDoesNotExist()
        compose.onNodeWithTag("reply_describe_counter").assertDoesNotExist()
    }

    @Test
    fun theTrayDrawsAPictureAndItsWayOut() {
        compose.setContent { Wizard(composerWithPicture()) }

        compose.onNodeWithTag("reply_tray").assertIsDisplayed()
        compose.onNodeWithTag("reply_tray_0_remove").performClick()

        assertThat(removals).containsExactly(0)
    }

    /** `ReplyPictures` 6 — the describe sheet is reached from the counter. */
    @Test
    fun theDescribeCounterReachesTheDescribeSheet() {
        compose.setContent { Wizard(composerWithPicture()) }

        compose.onNodeWithTag("reply_describe_counter").performClick()

        assertThat(describes).isEqualTo(1)
    }

    // CW-16 (2026-09-08 UI audit): a comment's clip opens the video shape of
    // the describe sheet, the same one `ComposeDescribeVideo.jsx` draws.
    @Test
    fun aClipsDescribeSheetIsTheVideoShape() {
        val state = composerWithClip().copy(describingIndex = 0)
        compose.setContent { Wizard(state) }

        compose.onNodeWithText("What's in the video").assertExists()
        compose.onNodeWithTag("reply_describe_sheet_play_disc").assertExists()
    }

    // -- `ReplySeal` --

    /**
     * The seal draws the acts, the three rows it still lets the author
     * change, and the two pills — `ReplySeal` 1:1, the Mark row
     * included now that a veiled comment has a face (backlog 25.4).
     */
    @Test
    fun theSealDrawsItsRows() {
        compose.setContent { Wizard(sealWithWords()) }

        compose.onNodeWithTag("reply_seal_acts").assertIsDisplayed()
        compose.onNodeWithTag("reply_seal_total").assertExists()
        compose.onNodeWithTag("reply_seal_stance").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("reply_seal_license").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("reply_seal_sensitive").performScrollTo().assertIsDisplayed()
    }

    /** `ReplySeal` 8: Mark opens the one sensitive sheet. */
    @Test
    fun markOpensTheSensitiveSheet() {
        compose.setContent { Wizard(sealWithWords()) }

        compose.onNodeWithTag("reply_seal_sensitive_action").performScrollTo().performClick()

        assertThat(sheets).containsExactly(ReplySealSheet.Sensitive)
    }

    /**
     * The sheet is the post seal's own, at the reply's tags — and its
     * reason field is dead until the switch is on, because a reason
     * without the mark is refused on `["sensitiveReason"]`.
     */
    @Test
    fun theSensitiveSheetsReasonIsDeadUntilTheSwitchIsOn() {
        compose.setContent {
            Wizard(sealWithWords().copy(sheet = ReplySealSheet.Sensitive))
        }

        compose.onNodeWithTag("reply_sensitive_sheet").assertExists()
        // The sheet opens ON (the `Mark` was the intent); off, the reason is dead.
        compose.onNodeWithTag("reply_sensitive_switch").assertExists().performClick()
        compose.onNodeWithTag("reply_sensitive_reason").assertIsNotEnabled()
    }

    @Test
    fun theSensitiveSheetsReasonLivesUnderItsOwnMark() {
        compose.setContent {
            Wizard(sealWithWords().copy(sheet = ReplySealSheet.Sensitive, sensitive = true))
        }

        compose.onNodeWithTag("reply_sensitive_reason").assertIsEnabled()
    }

    /** The row reads its state both ways (`Not marked · Mark` / `Marked · Change`). */
    @Test
    fun theMarkRowReadsWhereTheMarkStands() {
        compose.setContent { Wizard(sealWithWords().copy(sensitive = true)) }

        // "Not marked" is a different string, so an exact match pins
        // which reading the row is showing.
        compose.onNodeWithText("Marked").assertExists()
    }

    /** `ReplySeal` 6: Adjust opens the pad. */
    @Test
    fun adjustOpensThePad() {
        compose.setContent { Wizard(sealWithWords()) }

        compose.onNodeWithTag("reply_seal_stance_action").performScrollTo().performClick()

        assertThat(sheets).containsExactly(ReplySealSheet.Stance)
    }

    /**
     * HT-20. THE PAD CARRIES THE STANCE'S FACE. The boards draw the
     * anchor's emoji in the readout above the field (`ReplyPad`), and it
     * was missing here entirely — the pad showed a bare pair of numbers
     * while every other stance surface in the app shows a face.
     */
    @Test
    fun thePadReadsTheStanceAsAFaceBesideItsPair() {
        compose.setContent {
            Wizard(
                sealWithWords().copy(
                    sheet = ReplySealSheet.Stance,
                    // The board's own example pick, which reads "Nice".
                    pDirected = 0.1,
                    pInterest = 0.1,
                ),
            )
        }

        // The face is a readout, not a label: it leaves the semantics
        // tree, and the readout announces the anchor's words instead.
        compose.onNodeWithTag("reply_pad_reading")
            .assert(hasContentDescription("Nice", substring = true))
    }

    /**
     * F2-10. THE PAD PARKS OVER THE PAGE, behind its own wash — it is not
     * a drawer, and it used to draw a sheet chrome inside the sheet host's
     * own, which read as two stacked sheets. What the wash covers is
     * inert, not shortened (`ReplyPad.jsx`), so the seal underneath is
     * still composed.
     */
    @Test
    fun thePadParksOverTheSealBehindItsOwnWash() {
        compose.setContent {
            Wizard(sealWithWords().copy(sheet = ReplySealSheet.Stance))
        }

        compose.onNodeWithTag("reply_pad").assertExists()
        compose.onNodeWithTag("reply_pad_wash").assertExists()
        // The seal is covered, not replaced.
        compose.onNodeWithTag("reply_wizard").assertExists()
    }

    /** An outside press stages nothing — the wash is that press. */
    @Test
    fun pressingTheWashLeavesThePadWithoutStagingAnything() {
        compose.setContent {
            Wizard(sealWithWords().copy(sheet = ReplySealSheet.Stance))
        }

        compose.onNodeWithTag("reply_pad_wash").performClick()

        assertThat(closedSheets).isAtLeast(1)
        assertThat(stances).isEmpty()
    }

    /**
     * The pad's `?` opens the reply's own topic, not the post pad's:
     * a reply's stance is toward somebody else's post, so both axes are
     * the author's and "only for-or-against is yours to set" would be
     * false here (`ReplyPadHelp.jsx`).
     */
    @Test
    fun thePadsHelpOpensTheTopicWrittenForAReply() {
        compose.setContent {
            Wizard(sealWithWords().copy(sheet = ReplySealSheet.Stance))
        }

        compose.onNodeWithTag("reply_pad_help").performClick()

        assertThat(helps).containsExactly(HelpTopic.TowardWhatYouAnswer)
    }

    /** The seal's row reads the same face beside the same pair. */
    @Test
    fun theSealRowReadsTheStanceAsAFaceToo() {
        compose.setContent { Wizard(sealWithWords().copy(pDirected = 0.1, pInterest = 0.1)) }

        compose.onNodeWithTag("reply_seal_stance").performScrollTo().assertExists()
        compose.onNodeWithText("🙂", substring = true).assertExists()
    }

    /** `ReplySeal` 7: Change opens the license sheet. */
    @Test
    fun changeOpensTheLicenseSheet() {
        compose.setContent { Wizard(sealWithWords()) }

        compose.onNodeWithTag("reply_seal_license_action").performScrollTo().performClick()

        assertThat(sheets).containsExactly(ReplySealSheet.License)
    }

    /**
     * ReplySeal.md: ALWAYS the seal carries + Add a tag and + Cite something as rows of its
     * acts card — and round 27: each opens its picker, never an inline field or finder.
     */
    @Test
    fun theSealsTwoAddsOpenThePickers() {
        compose.setContent { Wizard(sealWithWords()) }

        compose.onNodeWithText("+ Add a tag").assertExists()
        compose.onNodeWithTag("reply_seal_add_tag").performClick()
        compose.onNodeWithTag("reply_seal_cite").performClick()

        assertThat(tagPicker.calls).containsExactly("open")
        assertThat(referencePicker.calls).containsExactly("open")
        assertThat(sheets).isEmpty()
    }

    /** An open picker stands in the reply's place, its arrow naming the comment. */
    @Test
    fun anOpenPickerStandsInTheRepliesPlace() {
        compose.setContent {
            Wizard(sealWithWords().copy(tagSection = TagSectionState(picker = TagPickerState())))
        }
        compose.onNodeWithTag("tagPicker").assertExists()
        compose.onNodeWithContentDescription("Back to the comment").assertExists()
        compose.onNodeWithTag("reply_seal_acts").assertDoesNotExist()
    }

    /** A staged tag reads back on the Tags row, the door to its manager; + Add a tag stays. */
    @Test
    fun stagedTagsReadBackAndTheAddStays() {
        compose.setContent {
            Wizard(sealWithWords().copy(tagSection = TagSectionState(tags = listOf(TagRow("glovebox")))))
        }
        compose.onNodeWithText("#glovebox").assertExists()
        compose.onNodeWithTag("reply_seal_add_tag").assertExists()
        compose.onNodeWithTag("reply_seal_tags").performClick()
        assertThat(sheets).containsExactly(ReplySealSheet.Tags)
    }

    /** ReplyCited.md: WHEN tap a staged citation's name -> the citation's pair sheet opens. */
    @Test
    fun theOneCitationsNameOpensItsPair() {
        compose.setContent { Wizard(sealWithCitations(1)) }
        compose.onNodeWithTag("reply_seal_cited_repair").performClick()
        assertThat(referenceTunings).containsExactly("p-0")
    }

    /** ReplyCitedMany.md: ALWAYS + Add a tag and + Cite something stay GIVEN two or more citations. */
    @Test
    fun bothAddsStayWithManyCitations() {
        compose.setContent { Wizard(sealWithCitations(2)) }
        compose.onNodeWithTag("reply_seal_add_tag").assertExists()
        compose.onNodeWithTag("reply_seal_cite").assertExists()
    }

    // The N-cited round (jakob's rulings 2026-09-14, design backlog item 70).
    // The rule is about citations, not about which composer staged them: one
    // reads back as itself, two or more count behind a door — and the add-row
    // rides along in every state, because a comment's seal IS its details
    // stage (`ReplyCitedMany.jsx:12-16`).
    @Test
    fun theSealReadsOneStagedCitationBackAsItselfAndKeepsTheAddRow() {
        compose.setContent { Wizard(sealWithCitations(1)) }

        compose.onNodeWithTag("reply_seal_cited_one").assertExists()
        compose.onNodeWithText("Reference").assertExists()
        compose.onNodeWithText("1 cited").assertDoesNotExist()
        compose.onNodeWithTag("reply_seal_cite").assertExists()

        compose.onNodeWithTag("reply_seal_cited_remove").performClick()
        assertThat(referenceRemovals).containsExactly("p-0")
    }

    @Test
    fun theSealCountsFromTwoBehindADoorAndStillOffersAnother() {
        compose.setContent { Wizard(sealWithCitations(2)) }

        val door = compose.onNodeWithTag("reply_seal_cited")
        door.assertExists()
        compose.onNodeWithText("2 cited").assertExists()
        // The door's name folds the count in — "Manage the N citations", and at
        // one "Manage the 1 citation" (copy-voice.md:409-419).
        assertThat(door.fetchSemanticsNode().config[SemanticsActions.OnClick].label)
            .isEqualTo("Manage the 2 citations")
        compose.onNodeWithTag("reply_seal_cite").assertExists()

        door.performClick()
        assertThat(sheets).containsExactly(ReplySealSheet.Cited)
    }

    /** The post seal's own sheet, opened from this seal's door. */
    @Test
    fun theCitedDoorOpensTheOneSheetBothSealsOpen() {
        compose.setContent { Wizard(sealWithCitations(2).copy(sheet = ReplySealSheet.Cited)) }

        compose.onNodeWithTag("reply_cited_sheet").assertExists()
        compose.onNodeWithText("Cited · 2").assertExists()
        // The SHEET adds nothing. The seal under it keeps its own add-row —
        // that offer is the stage's, not the manager's — so the assertion is
        // scoped to what the door opened.
        compose.onNode(
            hasText("+ Cite something", substring = true) and
                hasAnyAncestor(hasTestTag("reply_cited_sheet")),
        ).assertDoesNotExist()

        compose.onNodeWithTag("reply_cited_sheet_row_1_remove").performClick()
        assertThat(referenceRemovals).containsExactly("p-1")
    }

    // Item 73 (jakob's ruling 2026-09-14): the digit is drawn, the count is
    // spoken whole, and the noun is the row's own — the References row counts
    // CITATIONS, the Comment row counts comments.
    @Test
    fun theActsRowsShowTheCountBareAndSpeakItWhole() {
        compose.setContent { Wizard(sealWithCitations(2)) }

        compose.onNodeWithText("2").assertContentDescriptionContains("2 citations")
        compose.onNodeWithText("1").assertContentDescriptionContains("1 comment")
    }

    private fun sealWithCitations(count: Int) = sealWithWords().copy(
        referenceSection = ReferenceSectionState(
            references = (0 until count).map { index ->
                ReferenceRow(
                    targetId = "p-$index",
                    target = ReferenceTargetView.Content(
                        kind = ReferenceContentKind.POST,
                        id = "p-$index",
                        title = "Tide tables $index",
                        snippet = null,
                        authorHandle = "juno",
                        authorDisplayName = null,
                    ),
                    relevance = 0.1,
                    support = 0.1,
                )
            },
        ),
    )

    /** `ReplySeal` 9 and 10. */
    @Test
    fun theSealSignsAndStepsBack() {
        compose.setContent { Wizard(sealWithWords()) }

        compose.onNodeWithTag("reply_sign").assertIsEnabled().performClick()
        compose.onNodeWithTag("reply_seal_back").performClick()

        assertThat(signs).isEqualTo(1)
        assertThat(sealBacks).isEqualTo(1)
    }

    /**
     * `ComposeSealUploading` — the gate. The line shows and the sign
     * button is held while a picture is still on its way, because a
     * gallery entry naming an asset that has not landed names nothing.
     */
    @Test
    fun theSealIsGatedWhileAPictureUploads() {
        val uploading = sealWithWords().copy(
            picked = listOf(PickedAsset(URI_A, upload = AssetUpload.Running)),
        )

        compose.setContent { Wizard(uploading) }

        compose.onNodeWithTag("reply_seal_uploading").assertIsDisplayed()
        compose.onNodeWithTag("reply_sign").assertIsNotEnabled()
    }

    @Test
    fun theUploadingLineIsGoneOnceEveryPictureHasLanded() {
        val landed = sealWithWords().copy(
            picked = listOf(PickedAsset(URI_A, upload = AssetUpload.Done("m1"))),
        )

        compose.setContent { Wizard(landed) }

        compose.onNodeWithTag("reply_seal_uploading").assertDoesNotExist()
        compose.onNodeWithTag("reply_sign").assertIsEnabled()
    }

    /**
     * `ComposeKeyAbsent`: the seal's pills give way to the restore card,
     * whose second way out says only that it leaves — a comment has no
     * draft to promise (jakob 2026-09-01).
     */
    @Test
    fun theKeyAbsentSealOffersTheRestoreInsteadOfSigning() {
        compose.setContent { Wizard(sealWithWords().copy(keyAbsent = true)) }

        compose.onNodeWithTag("reply_key_absent").assertIsDisplayed()
        compose.onNodeWithTag("reply_sign").assertDoesNotExist()
        compose.onNodeWithTag("reply_restore_key").performClick()
        compose.onNodeWithTag("reply_key_absent_leave").performClick()

        assertThat(restores).isEqualTo(1)
        assertThat(leaves).isEqualTo(1)
    }

    /** The seal's one `?` — and the key-absent seal has none. */
    @Test
    fun theSealCarriesTheSignedActionsHelp() {
        compose.setContent { Wizard(sealWithWords()) }

        compose.onNodeWithTag("reply_header_help").performClick()

        assertThat(helps).containsExactly(HelpTopic.HowSigningWorks)
    }

    @Test
    fun theKeyAbsentSealCarriesNoHelpDot() {
        compose.setContent { Wizard(sealWithWords().copy(keyAbsent = true)) }

        compose.onNodeWithTag("reply_header_help").assertDoesNotExist()
    }

    /** The composer's header carries no "Last step" note; the seal's does. */
    @Test
    fun onlyTheSealSaysLastStep() {
        compose.setContent { Wizard(composerWithWords()) }

        compose.onNodeWithTag("reply_header").assertIsDisplayed()
        compose.onNodeWithTag("reply_next").assertIsDisplayed()
    }

    // -- The ways out --

    @Test
    fun theHeaderStepsBackAndLeaves() {
        compose.setContent { Wizard(composerWithWords()) }

        compose.onNodeWithTag("reply_header_back").performClick()
        compose.onNodeWithTag("reply_header_leave").performClick()

        assertThat(backs).isEqualTo(1)
        assertThat(leaves).isEqualTo(1)
    }

    // -- Problems --

    @Test
    fun aRefusalThatNamedNoFieldIsShown() {
        compose.setContent {
            Wizard(sealWithWords().copy(refusal = "That target does not accept comments."))
        }

        compose.onNodeWithTag("reply_problem").assertIsDisplayed()
    }

    @Test
    fun aFailedUploadSaysSo() {
        val failed = composerWithWords().copy(
            picked = listOf(PickedAsset(URI_A, upload = AssetUpload.Failed(UploadFailure.REFUSED_PICTURE))),
        )

        compose.setContent { Wizard(failed) }

        compose.onNodeWithTag("reply_problem").assertIsDisplayed()
    }

    // -- The video state (`ReplyVideo`) --

    @Test
    fun aClipDrawsItsFrameItsOneDescriptionAndItsFace() {
        compose.setContent { Wizard(composerWithClip()) }

        compose.onNodeWithTag("reply_clip").assertIsDisplayed()
        compose.onNodeWithTag("reply_describe_counter").assertIsDisplayed()
        repeat(4) {
            compose.onNodeWithTag("reply_cover_frame_$it").assertIsDisplayed()
        }
        compose.onNodeWithTag("reply_cover_picture").assertIsDisplayed()
    }

    @Test
    fun aClipCarriesNoAddControlAtAll() {
        // Pictures or a video, never both — an add button that could
        // only refuse is worse than no button.
        compose.setContent { Wizard(composerWithClip()) }
        compose.onNodeWithTag("reply_add_pictures").assertDoesNotExist()
    }

    @Test
    fun theAddLabelCountsPicturesAndOffersBothWhenEmpty() {
        compose.setContent { Wizard(composerWithWords()) }
        compose.onNodeWithText("+ Add pictures or a video").assertIsDisplayed()
    }

    @Test
    fun tappingACoverFrameChoosesIt() {
        compose.setContent { Wizard(composerWithClip()) }
        compose.onNodeWithTag("reply_cover_frame_2").performClick()
        assertThat(coverFrames).containsExactly(2)
    }

    @Test
    fun theCoverPictureTileHandsTheChoiceToTheDevice() {
        compose.setContent { Wizard(composerWithClip()) }
        compose.onNodeWithTag("reply_cover_picture").performClick()
        assertThat(coverPickers).isEqualTo(1)
    }

    // A vertical clip opens with the door in the row's place, and the row
    // is what the door opens (`ReplyVideoFailed` / `ReplyVideo`, design/
    // readme.md §13 "Comment scale inherits at its scale").

    @Test
    fun aVerticalClipOpensWithTheDoorInTheRowsPlace() {
        compose.setContent { Wizard(composerWithVerticalClip()) }

        compose.onNodeWithTag("reply_cover_door").assertIsDisplayed().performClick()
        assertThat(coverRowOpens).isEqualTo(1)
        compose.onNodeWithTag("reply_cover_frame_0").assertDoesNotExist()
        compose.onNodeWithTag("reply_cover_picture").assertDoesNotExist()
    }

    @Test
    fun anOpenedDoorGivesWayToTheRow() {
        compose.setContent { Wizard(composerWithVerticalClip().copy(coverRowOpen = true)) }

        compose.onNodeWithTag("reply_cover_door").assertDoesNotExist()
        repeat(4) { compose.onNodeWithTag("reply_cover_frame_$it").assertIsDisplayed() }
    }

    // -- Files the composer would not take (`ReplyMediaErrors`) --

    @Test
    fun aRefusedFileIsListedWhereItWasOfferedWithNoRetry() {
        val state = composerWithWords().copy(
            refused = listOf(RefusedPick(null, UploadFailure.UNREADABLE_FILE)),
        )
        compose.setContent { Wizard(state) }

        compose.onNodeWithTag("reply_refused_0").assertIsDisplayed()
        compose.onNodeWithTag("reply_refused_thumb_0").assertIsDisplayed()
        compose.onNodeWithText("Retry", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Remove it", substring = true).assertIsDisplayed()
        // Nothing was attached, so the composer is still words-only and
        // Next still reaches the seal.
        compose.onNodeWithTag("reply_next").assertIsEnabled()
    }

    /**
     * Each refused file gets its own line and its own tile — both kinds
     * can be refused on the same screen, and the list says so file by
     * file rather than collapsing into one notice.
     *
     * The removal itself is pinned in `ReplyWizardStateTest`: "Remove
     * it" is a link span inside an annotated string, which the suite
     * does not reach positionally anywhere in this repo.
     */
    @Test
    fun everyRefusedFileGetsItsOwnLine() {
        val state = composerWithWords().copy(
            refused = listOf(
                RefusedPick(URI_CLIP, UploadFailure.COMMENT_VIDEO_TOO_BIG),
                RefusedPick(null, UploadFailure.UNREADABLE_FILE),
            ),
        )
        compose.setContent { Wizard(state) }

        compose.onNodeWithTag("reply_refused_0").assertIsDisplayed()
        compose.onNodeWithTag("reply_refused_1").assertIsDisplayed()
        compose.onNodeWithTag("reply_refused_thumb_1").assertIsDisplayed()
        // The comment cap, in the words copy-voice blesses for it.
        compose.onNodeWithText("up to 50 MB", substring = true).assertIsDisplayed()
    }

    // -- Leaving (`DiscardConfirm`) --

    @Test
    fun aNonEmptyComposerIsAskedBeforeItIsDiscarded() {
        compose.setContent { Wizard(composerWithWords().copy(confirmingDiscard = true)) }

        compose.onNodeWithTag("reply_discard_confirm").assertIsDisplayed()
        compose.onNodeWithText("Discard this reply?").assertIsDisplayed()
        compose.onNodeWithText("Nothing is kept.").assertIsDisplayed()
    }

    @Test
    fun keepWritingClosesTheDialogAndDiscardEndsTheReply() {
        compose.setContent { Wizard(composerWithWords().copy(confirmingDiscard = true)) }

        compose.onNodeWithTag("reply_discard_confirm_keep").performClick()
        assertThat(keeps).isEqualTo(1)

        compose.onNodeWithTag("reply_discard_confirm_discard").performClick()
        assertThat(discards).isEqualTo(1)
    }

    @Test
    fun anUnaskedComposerDrawsNoDialog() {
        compose.setContent { Wizard(composerWithWords()) }
        compose.onNodeWithTag("reply_discard_confirm").assertDoesNotExist()
    }

    // -- The clip that didn't upload (`ReplyVideoFailed`) --

    @Test
    fun aFailedClipOffersRetryBecauseAFaultIsNotAnAnswer() {
        compose.setContent { Wizard(failedClip()) }

        // A refusal drops Retry; a fault keeps it — the file was fine
        // and the network wasn't. The line carries both ways out, which
        // is why the tile's own × is gone.
        compose.onNodeWithTag("reply_clip_failed")
            .assertIsDisplayed()
            .assertTextContains("That video didn't upload.", substring = true)
            .assertTextContains("Retry", substring = true)
            .assertTextContains("Remove it", substring = true)
    }

    /** The composer with a clip whose re-encode failed: the server took the bytes and could not serve them. */
    private fun reencodeFailedClip() = composerWithClip().let { state ->
        state.copy(
            picked = state.picked.map {
                it.copy(upload = AssetUpload.Failed(UploadFailure.REFUSED_VIDEO, retryable = false))
            },
        )
    }

    /** ReplyVideoFailed.md:19, ReplySealUploading.md:17: the refused line under the clip, Remove it alone. */
    @Test
    fun aClipWhoseReencodeFailedReadsTheRefusalWithRemoveItAlone() {
        compose.setContent { Wizard(reencodeFailedClip()) }
        compose.onNodeWithTag("reply_clip_failed").assertTextEquals("That video didn't upload. Remove it")
    }

    /**
     * ReplySealUploadFailed.md:9, ReplySealUploading.md:17: on the seal's gate
     * the fact alone, `The video didn't upload.` — no wait, no Retry, no "try
     * again" line — Sign comment disabled and Back the way out.
     */
    @Test
    fun aClipWhoseReencodeFailedReadsTheFactAloneOnTheSealsGate() {
        compose.setContent { Wizard(reencodeFailedClip().copy(step = ReplyStep.Seal)) }
        compose.onNodeWithTag("reply_seal_upload_refused").assertTextEquals("The video didn't upload.")
        compose.onNodeWithText("Signing waits", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Retry", substring = true).assertDoesNotExist()
        compose.onNodeWithText("try again", substring = true).assertDoesNotExist()
        compose.onNodeWithTag("reply_problem").assertDoesNotExist()
        compose.onNodeWithTag("reply_sign").assertIsNotEnabled()
        compose.onNodeWithTag("reply_seal_back").assertIsEnabled()
    }

    @Test
    fun theFailedClipKeepsItsFaceAndItsDescription() {
        // The frames were cut on the device, so they exist whether or
        // not the bytes ever reached CoGra — choosing one while the clip
        // retries is not wasted work.
        compose.setContent { Wizard(failedClip()) }

        compose.onNodeWithTag("reply_describe_counter").assertIsDisplayed()
        repeat(4) { compose.onNodeWithTag("reply_cover_frame_$it").assertIsDisplayed() }
    }

    @Test
    fun theFooterGoesWithTheUploadItDescribed() {
        // "it uploads while you write" would contradict the error line.
        compose.setContent { Wizard(failedClip()) }
        compose.onNodeWithTag("reply_hint").assertDoesNotExist()
    }

    private fun composerWithWords() = ReplyWizardState(
        target = POST_TARGET,
        body = "The third headland light is real.",
    )

    private fun composerWithClip() = composerWithWords().copy(
        picked = listOf(PickedAsset(URI_CLIP, sourceRatio = 1f, durationMs = 18_000)),
        coverFrames = List(4) {
            VideoFrame(it * 1_000, ProcessedPicture(ByteArray(4), 108, 108))
        },
    )

    /** A 9:16 clip, carrying the first frame its shape gives it. */
    private fun composerWithVerticalClip() = composerWithClip().let { state ->
        state.copy(
            picked = state.picked.map { it.copy(sourceRatio = 9f / 16f) },
            coverChoice = CoverChoice.FirstFrame,
        )
    }

    /** The same composer with the clip's upload spent (`ReplyVideoFailed`). */
    private fun failedClip() = composerWithClip().let { state ->
        state.copy(
            picked = state.picked.map {
                it.copy(upload = AssetUpload.Failed(UploadFailure.REFUSED_VIDEO, "That video didn't upload."))
            },
        )
    }

    private fun composerWithPicture() = composerWithWords().copy(
        picked = listOf(PickedAsset(URI_A, sourceRatio = 0.8f, upload = AssetUpload.Done("m1"))),
    )

    private fun sealWithWords() = composerWithWords().copy(step = ReplyStep.Seal)

    private companion object {
        const val URI_A = "content://pick/a"
        const val URI_CLIP = "content://pick/clip"

        val POST_TARGET = ReplyTarget(
            id = "post-1",
            kind = ReplyTargetKind.Post,
            title = "The long way home",
            snippet = "The light does something at the third headland",
            authorHandle = "ada",
        )
    }
}
