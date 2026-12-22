package com.cogra.feature.profile

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograTextField
import com.cogra.core.designsystem.v2.atom.HelpDialog
import com.cogra.core.designsystem.v2.atom.HelpDot
import com.cogra.core.designsystem.v2.atom.PageHeader
import com.cogra.core.designsystem.v2.atom.QuietNote
import com.cogra.core.designsystem.v2.compose.ActsFooter
import com.cogra.core.designsystem.v2.compose.HelpTopic
import com.cogra.core.designsystem.v2.compose.UPLOAD_LIMIT_LINE
import com.cogra.core.designsystem.v2.compose.UploadErrorLine
import com.cogra.core.designsystem.v2.compose.failedPicturesLine
import com.cogra.core.designsystem.v2.media.CograAvatar
import com.cogra.domain.content.MAX_BIO_CHARS
import com.cogra.domain.content.MAX_DISPLAY_NAME_CHARS
import com.cogra.domain.content.MAX_WEBSITE_URL_CHARS
import com.cogra.feature.profile.avatar.AVATAR_SETTLING_LINE

/** The board's registered prefix (nodes.json `profileEdit`). */
internal val PROFILE_EDIT = DataNode("profileEdit")

/** The line under the picture's row when the new picture did not go up (nodes.json `profileEdit.uploadError`). */
internal val PROFILE_EDIT_UPLOAD_ERROR = PROFILE_EDIT / "uploadError"

@Composable
fun ProfileEditRoute(
    onSaved: () -> Unit,
    /** A picked profile picture, handed to the crop. */
    onPicturePicked: (String) -> Unit,
    onBack: () -> Unit,
    /** The seal's key-absent notice opens the app's restore route (ProfileEditSeal.md:67). */
    onRestoreKey: () -> Unit = {},
    /** The crop's result on return, or null while there is none. */
    framedPicture: FramedPicture? = null,
    onFramedPictureConsumed: () -> Unit = {},
    /** The seal's bug notice `Report a problem`: the report opens over the seal. */
    onReportProblem: () -> Unit = {},
    viewModel: ProfileEditViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    // The crop's Next brings the picture back to this form, to be signed
    // with the fields under its one seal (ProfileEdit.md, AvatarCrop.md):
    // the form takes it and uploads it, and nothing is signed until Save.
    LaunchedEffect(framedPicture) {
        framedPicture?.let {
            onFramedPictureConsumed()
            viewModel.onAvatarFramed(it.uri, it.window)
        }
    }

    // A one-shot, in an effect rather than in the composition.
    //
    // Run inline, this popped the back stack twice: `onSavedConsumed`
    // writes to the state flow, but the collector is dispatched, so the
    // next recomposition in the same frame still saw `saved` and called
    // `onSaved` again — the second pop took the profile with it and the
    // refresh signal landed on the wrong back-stack entry, which is why a
    // changed avatar never appeared. Same shape the wizard's outcome uses.
    LaunchedEffect(state.saved) {
        if (state.saved) {
            viewModel.onSavedConsumed()
            onSaved()
        }
    }

    // ProfileEditSeal.md:89: an expiry on the open seal closes it as Close does, the
    // feed carrying `Your profile change didn't land`; never the saved snackbar.
    LaunchedEffect(state.expired) {
        if (state.expired) {
            viewModel.onExpiredConsumed()
            onBack()
        }
    }

    // The system photo picker, so no media permission is ever requested
    // (developer.android.com/training/data-storage/shared/photopicker).
    // The pick opens the crop (`AvatarCrop`), whose Next returns here: from
    // this form the picture has no seal of its own — the form's one seal
    // covers it with the fields (design/readme.md §13).
    val avatarPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia(),
    ) { uri -> uri?.let { onPicturePicked(it.toString()) } }

    // The seal's arrow, Back and the system gesture: one stage back to the
    // form before the press; from the press they close the seal and the
    // change goes on (ProfileEditSeal.md:73-:81).
    val back = { if (!viewModel.seal.onBack()) onBack() }
    if (state.stage == ProfileEditStage.Seal) {
        ProfileEditSealStage(
            state = state,
            actions = ProfileSealActions(
                onSign = viewModel.seal::onSign,
                onBack = back,
                onLeave = {
                    viewModel.seal.onLeave()
                    onBack()
                },
                onNotNow = viewModel.seal::onNotNow,
                onReport = onReportProblem,
                onRestoreKey = onRestoreKey,
                // The gate's Retry: the upload again, the gate running (ProfileEditSeal.md:31).
                onRetryUpload = viewModel::onAvatarUploadRetried,
            ),
        )
    } else {
        ProfileEditScreen(
            state = state,
            actions = formActions(
                viewModel = viewModel,
                onPickAvatar = {
                    avatarPicker.launch(
                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                    )
                },
                onBack = onBack,
            ),
        )
    }
}

/** What the form's controls do; the route wires them to the ViewModel. */
class ProfileEditFormActions(
    val onDisplayNameChange: (String) -> Unit,
    val onBioChange: (String) -> Unit,
    val onWebsiteChange: (String) -> Unit,
    val onPickAvatar: () -> Unit,
    val onClearAvatar: () -> Unit,
    val onSubmit: () -> Unit,
    val onRetry: () -> Unit,
    val onBack: () -> Unit,
    /** `Retry` under the picture's row: the failed upload tries again (ProfileEdit.md:37). */
    val onRetryAvatarUpload: () -> Unit = {},
    /** `Undo` in the picture's row: what stood before the pick or the removal returns (ProfileEdit.md:25, :117). */
    val onUndoAvatar: () -> Unit = {},
)

/** The form's controls on [viewModel]; the picker and the way out are the route's own. */
private fun formActions(viewModel: ProfileEditViewModel, onPickAvatar: () -> Unit, onBack: () -> Unit) =
    ProfileEditFormActions(
        onDisplayNameChange = viewModel::onDisplayNameChange,
        onBioChange = viewModel::onBioChange,
        onWebsiteChange = viewModel::onWebsiteChange,
        onPickAvatar = onPickAvatar,
        onClearAvatar = viewModel::onAvatarCleared,
        onSubmit = viewModel::onSubmit,
        onRetry = viewModel::load,
        onBack = onBack,
        onRetryAvatarUpload = viewModel::onAvatarUploadRetried,
        onUndoAvatar = viewModel::onAvatarUndone,
    )

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileEditScreen(state: ProfileEditUiState, actions: ProfileEditFormActions) {
    // AN EDIT STAGE PINS ITS TOP (design/readme.md "Browse collapses, task
    // pins", backlog item 98): the way back never leaves mid-task.
    // The house page header and the board's `8 24 24` under it (ProfileEdit.jsx).
    Scaffold(
        modifier = Modifier.dataNodeSurface().dataNode(PROFILE_EDIT),
        topBar = {
            PageHeader(
                title = stringResource(R.string.profile_edit_title),
                onBack = actions.onBack,
                backContentDescription = stringResource(R.string.profile_back),
                node = PROFILE_EDIT / "header",
            )
        },
    ) { padding ->
        // SAVE IS PINNED IN THE FOOT (ProfileEdit.md:3; the board's `flex: 1`
        // spacer): the column is at least the screen's height, so the weighted
        // spacer below the fields takes what they leave, and scrolls once they
        // outgrow it.
        BoxWithConstraints(Modifier.fillMaxSize().padding(padding)) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .heightIn(min = maxHeight)
                    .padding(start = 24.dp, top = 8.dp, end = 24.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                when {
                    state.loading -> CircularProgressIndicator(
                        modifier = Modifier.testTag("profile_edit_loading"),
                    )
                    state.transportFailed -> {
                        Text(
                            text = stringResource(R.string.error_transport),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error,
                            modifier = Modifier.testTag("profile_edit_transport_error"),
                        )
                        TextButton(onClick = actions.onRetry, modifier = Modifier.testTag("profile_edit_retry")) {
                            Text(stringResource(R.string.profile_retry))
                        }
                    }
                    else -> {
                        // The profile's one picture (D13). It goes through the
                        // same pipeline a post's pictures do; only the crop
                        // differs — a circle-masked square — and the monogram
                        // is the permanent fallback rather than an empty state.
                        ProfileImageRow(
                            image = state.avatar,
                            onPick = actions.onPickAvatar,
                            onRemove = actions.onClearAvatar,
                            onUndo = actions.onUndoAvatar,
                            onRetryUpload = actions.onRetryAvatarUpload,
                        ) {
                            CograAvatar(
                                name = state.displayName,
                                size = PICTURE_SIZE,
                                url = state.avatar.previewUrl,
                                testTag = "profile_edit_avatar_preview",
                            )
                        }
                        // A display name is required, so its corner stays empty; Bio and Website
                        // each read Optional (ProfileEdit.md:11; jakob 2026-12-22).
                        CograTextField(
                            value = state.displayName,
                            onValueChange = actions.onDisplayNameChange,
                            label = stringResource(R.string.profile_edit_display_name),
                            cap = MAX_DISPLAY_NAME_CHARS,
                            error = when {
                                state.emptyName -> stringResource(R.string.profile_edit_empty_name)
                                state.displayNameTooLong -> stringResource(R.string.profile_edit_display_name_too_long)
                                state.nameReserved -> stringResource(R.string.profile_edit_name_reserved)
                                else -> null
                            },
                            testTag = "profile_edit_display_name",
                            node = PROFILE_EDIT / "name",
                        )
                        CograTextField(
                            value = state.bio,
                            onValueChange = actions.onBioChange,
                            label = stringResource(R.string.profile_edit_bio),
                            optional = true,
                            singleLine = false,
                            minLines = 3,
                            cap = MAX_BIO_CHARS,
                            error = if (state.bioTooLong) {
                                stringResource(R.string.profile_edit_bio_too_long)
                            } else {
                                null
                            },
                            testTag = "profile_edit_bio",
                            node = PROFILE_EDIT / "bio",
                        )
                        CograTextField(
                            value = state.websiteUrl,
                            onValueChange = actions.onWebsiteChange,
                            label = stringResource(R.string.profile_edit_website),
                            optional = true,
                            cap = MAX_WEBSITE_URL_CHARS,
                            error = if (state.websiteUrlTooLong) {
                                stringResource(R.string.profile_edit_website_too_long)
                            } else {
                                null
                            },
                            testTag = "profile_edit_website",
                            node = PROFILE_EDIT / "website",
                        )
                        // The board's `flex: 1`: what the fields leave stands over the foot.
                        Spacer(Modifier.weight(1f))
                        // Nothing staged: the edit family's zero foot stands on Save,
                        // `Nothing to sign yet` in the quiet voice (ProfileEdit.md:45;
                        // ProfileEdit.jsx's `rest` draws ActsFooter at 0), and goes
                        // with the first staged change (:49).
                        // The last change still settling takes the place of both lines below and
                        // holds Save inert (ProfileEdit.md:103-:109).
                        if (state.settling) {
                            SettlingAtSave()
                        } else if (!state.anythingStaged) {
                            ActsFooter(
                                count = 0,
                                onOpen = {},
                                testTag = "profile_edit_acts",
                                node = PROFILE_EDIT / "acts",
                            )
                        }
                        if (state.writeRuleRefused && !state.settling) WriteRuleAtSave()
                        CograButton(
                            text = stringResource(R.string.profile_edit_save),
                            // Save asks the server to prepare the change and opens its
                            // seal once that passes (ProfileEdit.md:55); the signing's
                            // own refusals and faults stand on the seal
                            // (ProfileEditSeal.md:49-:63).
                            onClick = actions.onSubmit,
                            // Visible and inert with nothing staged (ProfileEdit.md:43);
                            // an over-cap field disables Save too (the counter law), and
                            // so do the write rule's and the reserved name's refusals
                            // at the preparation (:57, :87) — `canSubmit` only makes
                            // visible what the ViewModel's own submit gate refuses.
                            enabled = state.canSubmit,
                            modifier = Modifier.fillMaxWidth().dataNode(PROFILE_EDIT / "save"),
                            // Drawn at its 40, 24 over the edge; the 48 target stays (cg-hit).
                            drawnBox = true,
                        )
                    }
                }
            }
        }
    }
}

/**
 * The write rule's refusal at Save's preparation (ProfileEdit.md:57-:63, the
 * board's `refused`): `Signing limit reached for now.` on Save in the quiet voice,
 * announced politely as a status, never the failure voice, with its "?"
 * opening `Why signing waits` — its second paragraph the reading for a surface
 * that keeps no draft (:59).
 */
@Composable
private fun WriteRuleAtSave() {
    var help by remember { mutableStateOf(false) }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(PROFILE_EDIT / "refused")
            .semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        QuietNote(text = WRITE_RULE_AT_SAVE, modifier = Modifier.dataNode(PROFILE_EDIT / "refused" / "line"))
        HelpDot(
            onHelp = { help = true },
            contentDescription = HelpTopic.WhySigningWaits.title,
            testTag = (PROFILE_EDIT / "refused" / "help").tag,
        )
    }
    if (help) {
        HelpDialog(
            title = HelpTopic.WhySigningWaits.title,
            paragraphs = WHY_SIGNING_WAITS_TEXT,
            onClose = { help = false },
            testTag = "profile_edit_write_rule_dialog",
        )
    }
}

/**
 * THE LINE UNDER THE PICTURE'S ROW when the new picture did not go up
 * (`profileEdit.uploadError`; ProfileEdit.md:31-:39, :113): `One picture didn't
 * upload.` with Retry; the line alone for a refused picture, retrying being
 * unable to change the answer; `Limit reached for now.` with Retry when the rate
 * limit stopped it. Never Remove it: the row's Undo is the one way back (:39).
 * Its words and Retry are spans of one line, so the line wears the node.
 */
@Composable
internal fun PictureUploadError(fault: PictureUploadFault, onRetry: () -> Unit) {
    UploadErrorLine(
        message = if (fault == PictureUploadFault.Limited) UPLOAD_LIMIT_LINE else failedPicturesLine(1),
        onRetry = onRetry.takeIf { fault != PictureUploadFault.Refused },
        onRemove = null,
        node = PROFILE_EDIT_UPLOAD_ERROR,
    )
}

/**
 * THE LAST CHANGE STILL SETTLES (ProfileEdit.md:103, :105): `Your last change is still
 * settling.` on Save in the quiet voice, announced politely as a status and never
 * in the failure voice; it goes once the change lands or its did-not-land card
 * arrives (:107, :109).
 */
@Composable
private fun SettlingAtSave() {
    Row(
        horizontalArrangement = Arrangement.Center,
        modifier = Modifier
            .fillMaxWidth()
            .dataNode(PROFILE_EDIT / "settling")
            .semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        QuietNote(text = AVATAR_SETTLING_LINE, modifier = Modifier.dataNode(PROFILE_EDIT / "settling" / "line"))
    }
}

/** The write rule's line on Save (ProfileEdit.md:57; copy-voice). */
internal const val WRITE_RULE_AT_SAVE = "Signing limit reached for now."

/** The row's disc (ProfileEdit.jsx `MonogramAvatar size={64}`). */
internal val PICTURE_SIZE = 64.dp

/** The gap between the disc and its buttons (ProfileEdit.jsx, the row's `gap: 16`). */
private val PICTURE_GAP = 16.dp

/** The button beside Change, if one stands (ProfileEdit.md:15, :19, :115). */
internal enum class PictureSecond { Remove, UndoRemoval, UndoPick }

/**
 * Remove while a picture stands and nothing new is staged; Undo once its
 * removal is staged, and Undo once a new picture is back from the crop,
 * whatever became of its upload; none over no picture. The two Undos read
 * alike and are spoken apart (jakob 2026-12-21, point 42).
 */
internal fun pictureSecond(image: ProfileImageState): PictureSecond? = when (image) {
    ProfileImageState.Cleared -> PictureSecond.UndoRemoval
    is ProfileImageState.Held -> PictureSecond.Remove.takeIf { image.url != null }
    is ProfileImageState.Picked, is ProfileImageState.Uploaded, is ProfileImageState.Failed -> PictureSecond.UndoPick
}

/**
 * THE PICTURE'S ROW (ProfileEdit.md:13-25; ProfileEdit.dc.html `state` rest /
 * picture / removed / picked): the 64 disc, then its buttons side by side on
 * one line, outlined and small. `Change picture` alone; `Change` · `Remove`
 * while a picture stands untouched; `Change` · `Undo` once its removal or a new
 * picture is staged, Undo where Remove stood. The short words are spoken in
 * full. Remove only stages: the monogram returns at once and nothing is signed
 * before the seal (:21).
 *
 * The removal is a control of its own rather than "pick nothing" because the
 * contract distinguishes the two (D13). The failed upload's line stands under
 * the row (:31-:39).
 */
@Composable
private fun ProfileImageRow(
    image: ProfileImageState,
    onPick: () -> Unit,
    onRemove: () -> Unit,
    onUndo: () -> Unit,
    onRetryUpload: () -> Unit,
    preview: @Composable () -> Unit,
) {
    val second = pictureSecond(image)
    val changeSpoken = stringResource(R.string.profile_edit_picture_change_spoken)
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(PICTURE_GAP),
        ) {
            preview()
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PictureButton(
                    text = if (second == null) changeSpoken else stringResource(R.string.profile_edit_picture_change),
                    spoken = changeSpoken,
                    node = PROFILE_EDIT / "picture",
                    onClick = onPick,
                )
                when (second) {
                    PictureSecond.Remove -> PictureButton(
                        text = stringResource(R.string.profile_edit_picture_remove),
                        spoken = stringResource(R.string.profile_edit_picture_remove_spoken),
                        node = PROFILE_EDIT / "remove",
                        onClick = onRemove,
                    )
                    PictureSecond.UndoRemoval, PictureSecond.UndoPick -> PictureButton(
                        text = stringResource(R.string.profile_edit_picture_undo),
                        spoken = stringResource(
                            if (second == PictureSecond.UndoPick) {
                                R.string.profile_edit_picture_undo
                            } else {
                                R.string.profile_edit_picture_undo_spoken
                            },
                        ),
                        node = PROFILE_EDIT / "undo",
                        onClick = onUndo,
                    )
                    null -> Unit
                }
            }
        }
        if (image is ProfileImageState.Failed) {
            PictureUploadError(fault = image.fault, onRetry = onRetryUpload)
        }
    }
}

/** One of the row's buttons: `Button variant="outline" size="sm"`, its word spoken in full. */
@Composable
private fun PictureButton(text: String, spoken: String, node: DataNode, onClick: () -> Unit) {
    CograButton(
        text = text,
        onClick = onClick,
        kind = ButtonKind.Outlined,
        size = ButtonSize.Compact,
        singleLine = true,
        drawnBox = true,
        modifier = Modifier
            .semantics { contentDescription = spoken }
            .dataNode(node),
    )
}
