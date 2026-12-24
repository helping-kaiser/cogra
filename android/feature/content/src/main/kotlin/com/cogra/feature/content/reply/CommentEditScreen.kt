package com.cogra.feature.content.reply

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograSheetHost
import com.cogra.core.designsystem.v2.atom.CograTextField
import com.cogra.core.designsystem.v2.atom.DiscardConfirm
import com.cogra.core.designsystem.v2.atom.DiscardSubject
import com.cogra.core.designsystem.v2.atom.Hairline
import com.cogra.core.designsystem.v2.atom.HelpDialog
import com.cogra.core.designsystem.v2.atom.InlineAction
import com.cogra.core.designsystem.v2.atom.InlineSize
import com.cogra.core.designsystem.v2.atom.QuietNote
import com.cogra.core.designsystem.v2.atom.SEAL_SLOW_LINE
import com.cogra.core.designsystem.v2.atom.SettingRow
import com.cogra.core.designsystem.v2.atom.WizardHeader
import com.cogra.core.designsystem.v2.atom.rememberParticiple
import com.cogra.core.designsystem.v2.compose.ActsFooter
import com.cogra.core.designsystem.v2.compose.DescribeCounter
import com.cogra.core.designsystem.v2.compose.DescribeSheet
import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.core.designsystem.v2.compose.UploadErrorLine
import com.cogra.core.designsystem.v2.compose.licenseName
import com.cogra.core.designsystem.v2.media.MediaThumb
import com.cogra.core.designsystem.v2.media.ThumbBadge
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.content.MAX_COMMENT_BODY_CHARS
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.MAX_ALT_TEXT_CHARS
import com.cogra.domain.removal.RemovedWhileOpen
import com.cogra.feature.content.InertReferencePicker
import com.cogra.feature.content.InertTagPicker
import com.cogra.feature.content.PairOpener
import com.cogra.feature.content.PickerInPlace
import com.cogra.feature.content.PickerOrigin
import com.cogra.feature.content.R
import com.cogra.feature.content.ReferenceCandidateRow
import com.cogra.feature.content.ReferenceEntry
import com.cogra.feature.content.ReferencePickerHandlers
import com.cogra.feature.content.TagPickerHandlers
import com.cogra.feature.content.TopicEntry
import com.cogra.feature.content.edit.ActsSheet
import com.cogra.feature.content.edit.ClipField
import com.cogra.feature.content.edit.CoverField
import com.cogra.feature.content.edit.EDIT_CLOSE_LABEL
import com.cogra.feature.content.edit.EDIT_COUNT_CHANGED_LINE
import com.cogra.feature.content.edit.EditCropActions
import com.cogra.feature.content.edit.EditCropStage
import com.cogra.feature.content.edit.EditFieldGroup
import com.cogra.feature.content.edit.EditKeyAbsentNotice
import com.cogra.feature.content.edit.EditPicture
import com.cogra.feature.content.edit.EditUploadErrorLine
import com.cogra.feature.content.edit.EditUploadGate
import com.cogra.feature.content.edit.EditWriteRuleNotice
import com.cogra.feature.content.edit.FIELD_GAP
import com.cogra.feature.content.edit.LockedLicenseRow
import com.cogra.feature.content.edit.RefusedFileRows
import com.cogra.feature.content.edit.WithdrawnLine
import com.cogra.feature.content.edit.describeItem
import com.cogra.feature.content.edit.isClip
import com.cogra.feature.content.edit.label
import com.cogra.feature.content.edit.signLabel
import com.cogra.feature.content.edit.withdrawn
import com.cogra.feature.content.wizard.EditFaultFoot
import com.cogra.feature.content.wizard.SealBugNotice
import com.cogra.feature.content.wizard.SealBugTags
import com.cogra.feature.content.wizard.SealFault
import com.cogra.feature.content.wizard.SensitiveSheet
import com.cogra.feature.content.wizard.WizardBody
import com.cogra.feature.content.wizard.WizardFooter
import com.cogra.feature.content.wizard.describeTooLong
import com.cogra.feature.content.wizard.unlandedLine

/** The header X's name: the edit keeps no draft, so leaving discards (CommentEdit board). */
const val COMMENT_EDIT_LEAVE_LABEL = "Leave — the edit is discarded"

/** A comment edit's tile: the 56 square, the whole frame contained in it (`CommentEditBody`). */
private val COMMENT_TILE = 56.dp

/**
 * `CommentEdit`, wired.
 *
 * [parentTitle] is the caption's words and nothing else; everything the
 * edit signs is read from the comment itself. The pickers live here, at the
 * route — comments have no pick stage: `+ Add pictures` and the cover field
 * open the platform's own picker (jakob 2026-08-31; CommentEdit.md).
 */
@Composable
fun CommentEditRoute(
    commentId: String,
    parentTitle: String,
    onSaved: () -> Unit,
    onLeave: () -> Unit,
    /**
     * The comment was removed while the edit stood open: the caller closes
     * onto the post's page — [RemovedWhileOpen.postId], its thread's post —
     * the comment wearing its mark (CommentEdit.md:169).
     */
    onRemoved: (RemovedWhileOpen) -> Unit,
    modifier: Modifier = Modifier,
    /** The key-absent seal's `Restore the key`: the key's restore opens. */
    onRestoreKey: () -> Unit = {},
    /** The bug notice's `Report a problem`: the report opens over the edit, which waits as it was. */
    onReportProblem: () -> Unit = {},
    /** Back from Restore with the key (Restore.md:39), until [onRestoreRead]; [keyOnDevice] reads it again. */
    restored: Boolean = false,
    keyOnDevice: suspend () -> Boolean = { false },
    onRestoreRead: () -> Unit = {},
    viewModel: CommentEditViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    // A RESTORE BEGUN AT THE KEY-ABSENT SEAL RETURNS TO IT, THE CHANGES AS THEY WERE
    // (Restore.md:39; CommentEdit.md:199, CommentEditVideo.md:133; jakob 2026-12-16,
    // point e): the key read again, and with it here the notice gives way to the
    // commit, as its own `Not now` does. Nothing is signed.
    LaunchedEffect(restored) {
        if (restored) {
            if (keyOnDevice()) viewModel.onNotNow()
            onRestoreRead()
        }
    }

    LaunchedEffect(commentId) { viewModel.start(commentId, parentTitle) }

    LaunchedEffect(state.saved) {
        if (state.saved) {
            viewModel.onSavedConsumed()
            onSaved()
        }
    }

    LaunchedEffect(state.removed) {
        val removed = state.removed ?: return@LaunchedEffect
        viewModel.onRemovedConsumed()
        onRemoved(removed)
    }

    // Never shut at the cap: a fifth picture is refused in words, which a
    // picker capped at the room left would only hide.
    val picker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickMultipleVisualMedia(CommentEditState.MAX_PICTURES),
    ) { uris ->
        // A picker open since before the edit locked brings nothing into it.
        if (!viewModel.state.value.locked) viewModel.onPicked(uris.map { it.toString() })
    }
    val coverPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        uri?.takeIf { !viewModel.state.value.locked }?.let { viewModel.onPickCover(it.toString()) }
    }

    val actions = viewModel.coreActions(onLeave)
        .withSections(viewModel)
        .withMedia(
            viewModel,
            onOpenPicker = {
                picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
            },
            onPickCover = {
                coverPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
            },
        )
        // The restore leaves the seal behind: back from it, the edit stands with Sign the edit.
        .copy(
            onReport = onReportProblem,
            onRestoreKey = {
                viewModel.onNotNow()
                onRestoreKey()
            },
        )
    CommentEditScreen(state = state, actions = actions, modifier = modifier)
}

/** The edit's words, sheets, leaving and signing. */
private fun CommentEditViewModel.coreActions(onLeave: () -> Unit) = CommentEditActions(
    onBodyChange = this::onBodyChange,
    onOpenActs = this::onOpenActs,
    onOpenSensitive = this::onOpenSensitive,
    onSensitiveChange = this::onSensitiveChange,
    onSensitiveReasonChange = this::onSensitiveReasonChange,
    onCloseSheet = this::onCloseSheet,
    onOpenHelp = this::onOpenHelp,
    onCloseHelp = this::onCloseHelp,
    onSign = this::onSign,
    // The edit keeps no draft, so leaving discards — and an edit that
    // changed something is asked before it goes.
    onLeave = { if (onLeaveRequested()) onLeave() },
    onKeepWriting = this::onKeepWriting,
    onDiscard = onLeave,
    onDiscardAsked = this::onDiscardAsked,
    onNotNow = this::onNotNow,
)

/** The tags and citations, their own acts beside the record. */
private fun CommentEditActions.withSections(viewModel: CommentEditViewModel) = copy(
    onTagInputChange = viewModel::onTagInputChange,
    onAddTag = viewModel::onAddTag,
    onRemoveTag = viewModel::onRemoveTag,
    onTuneTag = viewModel::onTuneTag,
    onDoneTuningTag = viewModel::onDoneTuningTag,
    onTagRelevanceChange = viewModel::onTagRelevanceChange,
    onTagConfidenceChange = viewModel::onTagConfidenceChange,
    onOpenFinder = viewModel::onOpenFinder,
    onCloseFinder = viewModel::onCloseFinder,
    onFinderQueryChange = viewModel::onFinderQueryChange,
    onPickReference = viewModel::onPickReference,
    onRemoveReference = viewModel::onRemoveReference,
    onTuneReference = viewModel::onTuneReference,
    onDoneTuningReference = viewModel::onDoneTuningReference,
    onReferenceRelevanceChange = viewModel::onReferenceRelevanceChange,
    onReferenceSupportChange = viewModel::onReferenceSupportChange,
    onUndoTagWithdrawal = viewModel::onUndoTagWithdrawal,
    tagPicker = viewModel.tagPicker,
    referencePicker = viewModel.referencePicker,
    onUndoReferenceWithdrawal = viewModel::onUndoReferenceWithdrawal,
)

/** The comment's pictures or clip: the add path, the uploads' faults, the cover and its crop. */
private fun CommentEditActions.withMedia(
    viewModel: CommentEditViewModel,
    onOpenPicker: () -> Unit,
    onPickCover: () -> Unit,
) = copy(
    onOpenPicker = onOpenPicker,
    onRemovePickAt = viewModel::onRemovePickAt,
    onDismissRefusal = viewModel::onDismissRefusal,
    onRetryUploads = viewModel::onRetryUploads,
    onRemoveFailed = viewModel::onRemoveFailed,
    onPickCover = onPickCover,
    onRemoveCover = viewModel::onRemoveCover,
    onCropBack = viewModel::onCropBack,
    onCoverCropNext = viewModel::onCoverCropDone,
    onCoverCropChanged = viewModel::onCoverCropChanged,
    onDescribePictures = viewModel::onDescribeFirst,
    onAltTextChange = viewModel::onAltTextChange,
)

/** Everything the comment edit's surface can ask for, in one value. */
data class CommentEditActions(
    val onBodyChange: (String) -> Unit = {},
    /** `+ Add pictures · N of 4`: the platform's own picker. */
    val onOpenPicker: () -> Unit = {},
    val onRemovePickAt: (Int) -> Unit = {},
    val onDismissRefusal: (Int) -> Unit = {},
    val onRetryUploads: () -> Unit = {},
    val onRemoveFailed: () -> Unit = {},
    /** `Add a cover` / `Change the cover`: the platform's own picker, one picture. */
    val onPickCover: () -> Unit = {},
    val onRemoveCover: () -> Unit = {},
    val onCropBack: () -> Unit = {},
    val onCoverCropNext: () -> Unit = {},
    val onCoverCropChanged: (CropSpec) -> Unit = {},
    val onDescribePictures: () -> Unit = {},
    val onAltTextChange: (String, String) -> Unit = { _, _ -> },
    val onOpenActs: () -> Unit = {},
    val onOpenSensitive: () -> Unit = {},
    val onSensitiveChange: (Boolean) -> Unit = {},
    val onSensitiveReasonChange: (String) -> Unit = {},
    val onCloseSheet: () -> Unit = {},
    val onOpenHelp: (HelpTopic) -> Unit = {},
    val onCloseHelp: () -> Unit = {},
    val onSign: () -> Unit = {},
    val onLeave: () -> Unit = {},
    val onKeepWriting: () -> Unit = {},
    val onDiscard: () -> Unit = {},
    /** `Discard the edit` under the bug notice: asks first. */
    val onDiscardAsked: () -> Unit = {},
    /** `Not now` under the write rule's notice or the key-absent seal. */
    val onNotNow: () -> Unit = {},
    /** `Restore the key` on the key-absent seal. */
    val onRestoreKey: () -> Unit = {},
    /** `Report a problem` under the bug notice: the report page Settings opens too. */
    val onReport: () -> Unit = {},
    val onTagInputChange: (String) -> Unit = {},
    val onAddTag: () -> Unit = {},
    val onRemoveTag: (String) -> Unit = {},
    val onTuneTag: (String) -> Unit = {},
    val onDoneTuningTag: () -> Unit = {},
    val onTagRelevanceChange: (String, Double) -> Unit = { _, _ -> },
    val onTagConfidenceChange: (String, Double) -> Unit = { _, _ -> },
    val onOpenFinder: () -> Unit = {},
    val onCloseFinder: () -> Unit = {},
    val onFinderQueryChange: (String) -> Unit = {},
    val onPickReference: (ReferenceCandidateRow) -> Unit = {},
    val onRemoveReference: (String) -> Unit = {},
    val onTuneReference: (String) -> Unit = {},
    val onDoneTuningReference: () -> Unit = {},
    val onReferenceRelevanceChange: (String, Double) -> Unit = { _, _ -> },
    val onReferenceSupportChange: (String, Double) -> Unit = { _, _ -> },
    val onUndoTagWithdrawal: (String) -> Unit = {},
    /** `+ Add a tag`: the tag picker in the edit's place (TagPicker; web #341). */
    val tagPicker: TagPickerHandlers = InertTagPicker,
    /** `+ Cite something`: the citation picker in the edit's place (ReferencePicker). */
    val referencePicker: ReferencePickerHandlers = InertReferencePicker,
    val onUndoReferenceWithdrawal: (String) -> Unit = {},
)

/** The edit while its signing runs or got no word back: its acts and help still open, and nothing in it changes. */
private fun CommentEditActions.locked() = CommentEditActions(
    onOpenActs = onOpenActs,
    onCloseSheet = onCloseSheet,
    onOpenHelp = onOpenHelp,
    onCloseHelp = onCloseHelp,
    onSign = onSign,
    onLeave = onLeave,
    onKeepWriting = onKeepWriting,
    onDiscard = onDiscard,
    onCropBack = onCropBack,
)

/**
 * `CommentEdit` / `CommentEditVideo` — the whole comment on one screen, in
 * one batch (`_shared.jsx` `CommentEditBody`, `CommentEditVideo.jsx`).
 *
 * The post's one-screen-one-batch scaled to a comment's anatomy: words,
 * pictures (whole, four max, described through the same counter line the
 * reply composer wears) or the one clip and its cover, tags, citations,
 * **and the license shown locked** — an edit can never change it — and the
 * Sensitive row beside it, which is not locked.
 *
 * The edit contract is complete-state, so every field the row leaves
 * standing rides the edit whether or not the author touched it: an edit
 * that omitted the mark would unmark ([CommentEditState.sensitive]).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CommentEditScreen(
    state: CommentEditState,
    actions: CommentEditActions,
    modifier: Modifier = Modifier,
) {
    // The 200ms label swap counts from the press, held at the upload gate or
    // not; while it stands the ways out refuse a press (CommentEdit.md).
    val slowAnswer = rememberParticiple(state.pressed)
    val leave = { if (!slowAnswer) actions.onLeave() }
    BackHandler(onBack = leave)
    // Over the cover's crop, Back is the crop's own back arrow.
    BackHandler(enabled = state.cropping != null, onBack = actions.onCropBack)
    // Nothing is free to change while the signing runs or its approval may still land (NetworkError.md:11).
    val offered = if (state.locked) actions.locked() else actions
    // `+ Add a tag` and `+ Cite something` open their pickers in the edit's
    // place (web #341), each pick staged straight into the edit's batch; the
    // arrow names the comment's edit.
    val picking = !state.locked && PickerInPlace(
        tags = state.tagSection,
        references = state.referenceSection,
        origin = PickerOrigin.Comment,
        tagPicker = actions.tagPicker,
        referencePicker = actions.referencePicker,
    )
    if (picking) return

    if (state.confirmingDiscard) {
        DiscardConfirm(
            subject = DiscardSubject.Edit,
            onKeepWriting = actions.onKeepWriting,
            onDiscard = actions.onDiscard,
            testTag = "comment_edit_discard_confirm",
        )
    }

    val cropping = state.cropping
    if (cropping != null) {
        EditCropStage(
            crop = cropping,
            actions = EditCropActions(
                onBack = offered.onCropBack,
                onLeave = leave,
                onNext = offered.onCoverCropNext,
                onCoverCropChanged = offered.onCoverCropChanged,
            ),
            leaveLabel = state.leaveLabel(),
            testTagPrefix = "comment_edit",
        )
        return
    }

    CommentEditColumn(state, offered, slowAnswer, leave, modifier)

    CommentEditSheets(state, offered)

    state.help?.let { topic ->
        HelpDialog(
            title = topic.title,
            paragraphs = topic.paragraphs,
            onClose = actions.onCloseHelp,
            testTag = "comment_edit_help_dialog",
        )
    }
}

/** The X's name: `Close` from the press on, else the leave it is at rest (CommentEdit.md:191, :101). */
private fun CommentEditState.leaveLabel(): String =
    if (leaveReadsClose) EDIT_CLOSE_LABEL else COMMENT_EDIT_LEAVE_LABEL

/** The edit itself: the header, the fields, and the foot. */
@Composable
private fun CommentEditColumn(
    state: CommentEditState,
    actions: CommentEditActions,
    slowAnswer: Boolean,
    leave: () -> Unit,
    modifier: Modifier,
) {
    // THE OPENING FOCUS (CommentEdit.md: "focus lands on the stage's heading
    // AND NEVER the keyboard rises before a field is tapped").
    val heading = remember { FocusRequester() }
    LaunchedEffect(state.loading) {
        if (!state.loading) runCatching { heading.requestFocus() }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .testTag("comment_edit")
            .dataNodeSurface(),
    ) {
        WizardHeader(
            title = "Edit comment",
            onBack = leave,
            onLeave = leave,
            // Leaving discards: comments keep no drafts (jakob
            // 2026-09-01), so the master's "your draft is kept" would be
            // a promise nothing here makes.
            leaveContentDescription = state.leaveLabel(),
            onHelp = { actions.onOpenHelp(HelpTopic.Editing) },
            helpContentDescription = HelpTopic.Editing.title,
            titleFocus = heading,
            testTag = "comment_edit_header",
            node = COMMENT_EDIT / "header",
        )

        WizardBody(gap = FIELD_GAP, top = Space.x3, bottom = Space.x2, scrollable = true) {
            QuietNote(
                text = "Your comment on \"${state.parentTitle}\".",
                modifier = Modifier.dataNode(COMMENT_EDIT / "target"),
            )

            CograTextField(
                value = state.body,
                onValueChange = actions.onBodyChange,
                label = "Words",
                singleLine = false,
                // `CommentEdit` draws the words at three lines, `CommentEditVideo` at two.
                minLines = if (state.gallery.clip != null) 2 else 3,
                modifier = Modifier.fillMaxWidth(),
                cap = MAX_COMMENT_BODY_CHARS,
                error = if (state.bodyTooLong) {
                    stringResource(R.string.content_error_comment_body_too_long)
                } else {
                    null
                },
                testTag = "comment_edit_body",
                node = COMMENT_EDIT / "words",
            )

            Media(state, actions)
            Sections(state, actions)
            Terms(state, actions)
        }

        WizardFooter(gap = FIELD_GAP) { Foot(state, actions, slowAnswer) }
    }
}

/**
 * The comment's media: its pictures — each the 56 square with its own ×,
 * the add control beside them — or its one clip, which stays or leaves
 * whole, and the clip's cover field (`CommentEditVideo`).
 */
@Composable
private fun Media(state: CommentEditState, actions: CommentEditActions) {
    val clip = state.gallery.clip
    if (clip != null) ClipMedia(clip, state, actions) else PictureMedia(state, actions)
}

/** `CommentEditVideo`: the clip, which stays or leaves whole, and its cover row at the comment's square. */
@Composable
private fun ClipMedia(clip: EditPicture.Kept, state: CommentEditState, actions: CommentEditActions) {
    ClipField(
        clip = clip,
        onRemove = { actions.onRemovePickAt(0) },
        onDescribe = actions.onDescribePictures,
        testTagPrefix = "comment_edit",
        squareTile = COMMENT_TILE,
        node = COMMENT_EDIT / "video",
    )
    CoverField(
        gallery = state.gallery,
        onPick = actions.onPickCover,
        onRetry = actions.onRetryUploads,
        onRemoveCover = actions.onRemoveCover,
        testTagPrefix = "comment_edit",
        doorNote = false,
        squareTile = COMMENT_TILE,
        node = COMMENT_EDIT / "cover",
    )
}

/** `CommentEdit`'s pictures: each the 56 square with its own ×, the add control beside them. */
@Composable
private fun PictureMedia(state: CommentEditState, actions: CommentEditActions) {
    val pictures = COMMENT_EDIT / "pictures"
    EditFieldGroup(label = "Pictures", node = pictures) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.x2),
        ) {
            state.gallery.pickedPictures().forEachIndexed { index, picture ->
                MediaThumb(
                    item = picture.item,
                    size = COMMENT_TILE,
                    // Comment pictures never crop: the whole frame, contained.
                    fit = ContentScale.Fit,
                    badge = ThumbBadge.Failed.takeIf { picture.failed },
                    uploading = picture.uploading,
                    progress = picture.progress,
                    onRemove = { actions.onRemovePickAt(index) },
                    removeTestTag = (pictures / "thumb" / "remove").tag,
                    testTag = (pictures / "thumb").keyed("${index + 1}").tag,
                )
            }
            InlineAction(
                // The same words the reply composer counts with: one add
                // label across the two comment surfaces.
                text = "+ Add pictures · ${state.gallery.size} of ${CommentEditState.MAX_PICTURES}",
                onClick = actions.onOpenPicker,
                size = InlineSize.Small,
                testTag = "comment_edit_add",
                node = pictures / "add",
            )
        }
        EditUploadErrorLine(
            gallery = state.gallery,
            onRetry = actions.onRetryUploads,
            onRemove = actions.onRemoveFailed,
            testTag = "comment_edit_upload_error",
        )
        RefusedFileRows(state.refused, actions.onDismissRefusal, testTagPrefix = "comment_edit")
        if (state.hasPictures) {
            DescribeCounter(
                described = state.gallery.describedCount,
                total = state.gallery.size,
                onDescribe = actions.onDescribePictures,
                testTag = "comment_edit_describe_counter",
                node = pictures / "describeRow",
            )
        }
    }
}

@Composable
private fun Sections(state: CommentEditState, actions: CommentEditActions) {
    Tags(state, actions)
    References(state, actions)
}

/** The comment's tags, and a line under them for each one withdrawn. */
@Composable
private fun Tags(state: CommentEditState, actions: CommentEditActions) {
    val tags = COMMENT_EDIT / "tags"
    EditFieldGroup(label = "Tags", node = tags) {
        TopicEntry(
            section = state.tagSection,
            testTagPrefix = "comment_edit",
            node = tags,
            wearsRoot = false,
            // The edit's tags are the composer's staged pills (`TopicRemovable`, EditCompose).
            staged = true,
            onTagInputChange = actions.onTagInputChange,
            onAddTag = actions.onAddTag,
            onRemoveTag = actions.onRemoveTag,
            onTuneTag = actions.onTuneTag,
            onDoneTuningTag = actions.onDoneTuningTag,
            onTagRelevanceChange = actions.onTagRelevanceChange,
            onTagConfidenceChange = actions.onTagConfidenceChange,
            showHeading = false,
            onOpenPicker = actions.tagPicker::onOpenTagPicker,
            pairOpener = PairOpener.Comment,
        )
        state.tagSection.withdrawn().forEach { name ->
            WithdrawnLine(
                name = "#$name",
                onUndo = { actions.onUndoTagWithdrawal(name) },
                testTag = "comment_edit_withdrawn_tag_$name",
                node = tags / "withdrawn",
            )
        }
    }
}

/** The comment's citations, the unlanded one's line, and a line for each one withdrawn. */
@Composable
private fun References(state: CommentEditState, actions: CommentEditActions) {
    val references = COMMENT_EDIT / "references"
    EditFieldGroup(label = "References", node = references) {
        ReferenceEntry(
            section = state.referenceSection,
            testTagPrefix = "comment_edit",
            node = references,
            wearsRoot = false,
            // A standing citation is the composer's staged row (`StagedReference`, EditCompose).
            staged = true,
            onOpenFinder = actions.onOpenFinder,
            onCloseFinder = actions.onCloseFinder,
            onFinderQueryChange = actions.onFinderQueryChange,
            onPickReference = actions.onPickReference,
            onRemoveReference = actions.onRemoveReference,
            onTuneReference = actions.onTuneReference,
            onDoneTuningReference = actions.onDoneTuningReference,
            onReferenceRelevanceChange = actions.onReferenceRelevanceChange,
            onReferenceSupportChange = actions.onReferenceSupportChange,
            showHeading = false,
            onOpenPicker = actions.referencePicker::onOpenReferencePicker,
            pairOpener = PairOpener.Comment,
        )
        // CommentEdit.md: a staged citation whose cited post never landed
        // reads `This post didn't land, so it can't be cited.` followed by
        // `Remove it` — NEVER Retry.
        val refused = (state.fault as? SealFault.Row)?.targetId?.let { id ->
            state.referenceSection.references.firstOrNull { it.targetId == id }
        }
        if (refused != null) {
            UploadErrorLine(
                message = unlandedLine(refused),
                onRemove = { actions.onRemoveReference(refused.targetId) },
                testTag = "comment_edit_unlanded",
            )
        }
        state.referenceSection.withdrawn().forEach { row ->
            WithdrawnLine(
                name = row.label(),
                onUndo = { actions.onUndoReferenceWithdrawal(row.targetId) },
                testTag = "comment_edit_withdrawn_reference_${row.targetId}",
                node = references / "withdrawn",
            )
        }
    }
}

@Composable
private fun Terms(state: CommentEditState, actions: CommentEditActions) {
    val facts = COMMENT_EDIT / "facts"
    // The two rows are one block on the board (`facts`), in the edit's field rhythm.
    Column(
        modifier = Modifier.fillMaxWidth().dataNode(facts),
        verticalArrangement = Arrangement.spacedBy(FIELD_GAP),
    ) {
        FactRows(state, actions, facts)
    }

    state.problem()?.let { message ->
        Text(
            text = message,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier
                .fillMaxWidth()
                .testTag("comment_edit_problem")
                .semantics { liveRegion = LiveRegionMode.Assertive },
        )
    }
}

@Composable
private fun FactRows(state: CommentEditState, actions: CommentEditActions, facts: DataNode) {
    LockedLicenseRow(
        name = licenseName(state.license.attribution, state.license.provenance),
        testTag = "comment_edit_license",
        node = facts / "license",
    )
    // The license keeps its lock; this row does not. The license is fixed
    // by contract the moment it is signed, while the mark is the author's
    // ongoing judgment about their own words (design/backlog.md item 25
    // part 2).
    SettingRow(
        label = "Sensitive",
        value = if (state.sensitive) "Marked" else "Not marked",
        actionText = if (state.sensitive) "Change" else "Mark",
        onAction = actions.onOpenSensitive,
        testTag = "comment_edit_sensitive",
        node = facts / "sensitive",
    )
    Hairline()
}

/** The faults said as a line over Retry; the others are a notice or a citation's own row. */
private fun SealFault?.isFootLine(): Boolean = when (this) {
    SealFault.Offline, SealFault.NotThrough, SealFault.UnverifiedEmail, SealFault.NoWordBack -> true
    else -> false
}

/**
 * The foot: the gate over the count over the commit — or, in the commit's
 * place, the write rule's notice, the bug notice or the fault line (CommentEdit.md).
 */
@Composable
private fun Foot(state: CommentEditState, actions: CommentEditActions, slowAnswer: Boolean) {
    EditUploadGate(
        gallery = state.gallery,
        onRetry = actions.onRetryUploads,
        testTag = "comment_edit_gate",
        node = COMMENT_EDIT / "gate",
    )
    ActsFooter(
        count = state.signedActionCount,
        onOpen = actions.onOpenActs,
        testTag = "comment_edit_acts_footer",
        // CommentEditVideo draws the foot once per `upload` value while the clip's cover goes up.
        node = (COMMENT_EDIT / "acts").keyed(
            if (state.gallery.clip != null && state.gallery.uploadsPending > 0) "uploading" else "none",
        ),
        subline = when {
            state.slow -> SEAL_SLOW_LINE
            state.countChanged -> EDIT_COUNT_CHANGED_LINE
            else -> null
        },
    )
    when {
        // The key-absent seal, its way out `Not now`, never a kept draft
        // (CommentEdit.md:147, CommentEditVideo.md:93).
        state.keyAbsent -> EditKeyAbsentNotice(
            onHelp = actions.onOpenHelp,
            onRestoreKey = actions.onRestoreKey,
            onNotNow = actions.onNotNow,
            testTagPrefix = "comment_edit",
        )
        state.fault == SealFault.WriteRule -> EditWriteRuleNotice(
            onHelp = actions.onOpenHelp,
            onNotNow = actions.onNotNow,
            testTagPrefix = "comment_edit",
        )
        state.fault == SealFault.Bug -> BugNotice(actions)
        // CommentEdit.md:135, :137, NetworkError.md:25: the acts footer stays above, and the line
        // and Retry take the commit's place until the Retry's own label does (CommentEdit.md:139).
        state.fault.isFootLine() && !slowAnswer -> EditFaultFoot(
            fault = checkNotNull(state.fault),
            onRetry = actions.onSign,
            retryEnabled = state.canRetry,
            node = COMMENT_EDIT / "fault",
        )
        // Inert, never hidden, at an empty batch; enabled while uploads run —
        // a press there is held — and disabled at the gate's fault reading; a
        // press while the signing is out is refused without the button
        // dimming, and past 200ms it reads `Signing the edit…` in its place.
        else -> CograButton(
            text = signLabel(slowAnswer),
            onClick = { if (!state.pressed) actions.onSign() },
            enabled = state.canSign || state.pressed,
            modifier = Modifier.fillMaxWidth(),
            testTag = (COMMENT_EDIT / "sign").tag,
        )
    }
}

/**
 * `This shouldn't have happened` (CommentEdit.md): the notice in the bug's
 * own words, `Try again` in the panel, and `Report a problem` and `Discard
 * the edit` under it — the discard asking first.
 */
@Composable
private fun BugNotice(actions: CommentEditActions) {
    SealBugNotice(
        onTryAgain = actions.onSign,
        onReport = actions.onReport,
        discardLabel = "Discard the edit",
        onDiscard = actions.onDiscardAsked,
        tags = SealBugTags("comment_edit_bug", "comment_edit_try_again", "comment_edit_report", "comment_edit_discard"),
    )
}

/**
 * Every drawer the edit can open, in one place.
 *
 * They are one at a time by construction ([CommentEditState.anySheetOpen]),
 * so they share the one `ModalBottomSheet` rather than each mounting a
 * sheet of its own.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CommentEditSheets(state: CommentEditState, actions: CommentEditActions) {
    if (!state.anySheetOpen) return
    CograSheetHost(onDismissRequest = actions.onCloseSheet) {
        val describing = state.describingIndex?.let { state.gallery.pictures.getOrNull(it) }
        when {
            describing != null -> DescribeSheet(
                item = describing.describeItem(),
                value = describing.altText,
                onValueChange = { actions.onAltTextChange(describing.key, it) },
                onDone = actions.onCloseSheet,
                onHelp = { actions.onOpenHelp(HelpTopic.DescribingPictures) },
                video = describing.isClip(),
                cap = MAX_ALT_TEXT_CHARS,
                tooLongMessage = describeTooLong(describing.isClip()),
                testTag = "comment_edit_describe_sheet",
            )

            state.actsOpen -> ActsSheet(
                rows = state.actRows,
                onDone = actions.onCloseSheet,
                testTag = "comment_edit_acts_sheet",
            )

            // The post seal's own sheet — one sheet for every surface
            // that marks (ruling 42).
            state.sensitiveOpen -> SensitiveSheet(
                marked = state.sensitive,
                reason = state.sensitiveReason.orEmpty(),
                onMarkedChange = actions.onSensitiveChange,
                onReasonChange = actions.onSensitiveReasonChange,
                onDone = actions.onCloseSheet,
                onHelp = { actions.onOpenHelp(HelpTopic.MarkingAsSensitive) },
                testTagPrefix = "comment_edit",
            )

            else -> Unit
        }
    }
}

/** `CommentEdit`'s registered prefix: both comment edit boards (seam 248). */
internal val COMMENT_EDIT = DataNode("commentEdit")

/** The one line the edit shows when it could not be read. */
internal fun CommentEditState.problem(): String? = when {
    refusal != null -> refusal
    transportFailed -> "That could not reach the server. Try again."
    else -> null
}
