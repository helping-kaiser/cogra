package com.cogra.feature.content.wizard

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.CograTextField
import com.cogra.core.designsystem.v2.atom.Hairline
import com.cogra.core.designsystem.v2.atom.InlineAction
import com.cogra.core.designsystem.v2.atom.InlineSize
import com.cogra.core.designsystem.v2.atom.taskRing
import com.cogra.core.designsystem.v2.atom.taskRingColors
import com.cogra.core.designsystem.v2.compose.UploadErrorLine
import com.cogra.core.designsystem.v2.media.MediaItem
import com.cogra.core.designsystem.v2.media.MediaThumb
import com.cogra.core.designsystem.v2.media.REMOVE_VIDEO
import com.cogra.core.designsystem.v2.media.ThumbBadge
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.Layout
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.ThemePreviews
import com.cogra.domain.compose.ComposeDraft
import com.cogra.domain.compose.DraftAsset
import com.cogra.domain.compose.DraftBodyKind
import com.cogra.domain.content.MAX_POST_BODY_CHARS
import com.cogra.feature.content.R

/**
 * `ComposeWords` — the words half of the body.
 *
 * The box takes the rest of the screen because the board draws it that
 * way: a post's words are the point of the stage, not one field among
 * several.
 */
@Composable
internal fun ColumnScope.WordsStepBody(
    state: ComposeWizardState,
    onBodyChange: (String) -> Unit,
) {
    CograTextField(
        value = state.body,
        onValueChange = onBodyChange,
        label = "What do you want to publish?",
        singleLine = false,
        // Both halves are needed: the weight gives the field's own
        // column the rest of the stage, and `fillHeight` passes that
        // height down to the box inside it. Either one alone leaves the
        // box at its 44dp minimum with empty screen under it.
        modifier = Modifier.weight(1f),
        fillHeight = true,
        // `WordsBody`: 12 all round inside the 1px field border.
        boxPadding = PaddingValues(13.dp),
        cap = MAX_POST_BODY_CHARS,
        error = if (state.bodyTooLong) {
            stringResource(R.string.content_error_body_too_long)
        } else {
            null
        },
        testTag = "wizard_body",
    )
}

/**
 * `ComposePick` — the media half: the tray, the refusals, and the one region
 * whose button opens the platform's own photo picker. What is picked there
 * lands in the tray, and the tray sets the post's order.
 *
 * The region stays under any number of refusals (`ComposePickedErrors.md:5`):
 * past the room it leaves them, their list scrolls.
 */
@Composable
internal fun ColumnScope.PickStage(
    state: ComposeWizardState,
    onOpenPicker: () -> Unit,
    onRemovePick: (String) -> Unit,
    onShowAll: () -> Unit,
    onDismissRefusal: (Int) -> Unit,
) {
    if (state.picked.isNotEmpty()) {
        PickedTray(state = state, onShowAll = onShowAll, onRemove = onRemovePick)
        Hairline()
    }
    BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
        val refusalsRoom = (maxHeight - PICK_REGION_MIN_HEIGHT).coerceAtLeast(0.dp)
        Column(Modifier.fillMaxSize()) {
            RefusedFiles(
                refused = state.refused,
                onDismiss = onDismissRefusal,
                modifier = Modifier
                    .heightIn(max = refusalsRoom)
                    .verticalScroll(rememberScrollState()),
            )
            PickRegion(
                // A post carries pictures or one video, so a staged clip
                // leaves the step nothing to offer.
                look = if (state.isVideoPost) PickRegionLook.Spent else PickRegionLook.Live,
                onChoose = onOpenPicker,
            )
        }
    }
}

/**
 * The picked tray (`PickTray.jsx`): the count, `Show all` beside it, and
 * the picks in order below — the band that does not change across the four
 * pick boards.
 *
 * **The tray is the board's, tile for tile** (`ComposePick`): the first
 * picture wears the "Cover" badge — the first one IS the cover, and the
 * badge travels with reorder — and every tile carries its ×, the cover's
 * included (ComposePick.md, round 22): removing the cover makes the next
 * picture the cover. Reorder lives in `PickedSheet` (Show all), never as a
 * drag in the tray — that law is gone (round 22).
 *
 * Tiles past the band stand clipped at its edge and never scroll; `Show all`
 * is the way to the rest.
 *
 * **A STAGED CLIP** (`ComposePickVideo`). A video takes the body whole, so
 * there is no set left for `Show all` to reorder — the button drops and the
 * count is the only thing on its line. The clip is one 114×64 tile with its
 * play disc and its own × (`Remove this video`), and beside it the line that
 * says why nothing else can join and what comes next.
 *
 * **ONE CAPTION FOR EVERY SHAPE** (`ComposePickVideo.md:7-9`, round 42):
 * `A video is the whole post.` whether the clip is wide, square or tall, and
 * still once its cover was chosen (`ComposePickVideoCover`; copy-voice
 * "Staging a video").
 */
@Composable
private fun PickedTray(
    state: ComposeWizardState,
    onShowAll: () -> Unit,
    onRemove: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .testTag("wizard_tray")
            .padding(start = Layout.ScreenGutter, end = Layout.ScreenGutter, top = 4.dp, bottom = Space.x3),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        PickedTrayHeader(count = state.picked.size, showAll = !state.isVideoPost, onShowAll = onShowAll)
        val clip = state.video
        if (clip != null) {
            ClipTrayRow(state, clip, onRemove)
        } else {
            PictureTrayRow(state, onRemove)
        }
    }
}

/** `ComposePickVideo`: one 114×64 clip tile, its disc and ×, and the line beside it. */
@Composable
private fun ClipTrayRow(state: ComposeWizardState, clip: PickedAsset, onRemove: (String) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MediaThumb(
            item = MediaItem(clip.uri, clip.sourceRatio ?: 1f, clip.altText.ifBlank { null }),
            width = TRAY_CLIP_WIDTH,
            height = TRAY_CLIP_HEIGHT,
            video = true,
            // The clip's own chosen face, once there is one: back from the
            // cover stage the tile says so rather than reading coverless
            // again (`ComposePickVideoCover`, design/backlog.md 2026-09-15).
            coverSrc = state.coverModel(),
            onRemove = { onRemove(clip.uri) },
            removeLabel = REMOVE_VIDEO,
            removeTestTag = "wizard_tray_0_remove",
            contentDescription = stringResource(R.string.content_tray_video),
            testTag = "wizard_tray_0",
        )
        Text(
            text = stringResource(R.string.content_video_body_caption),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier
                .weight(1f)
                .testTag("wizard_video_body_caption"),
        )
    }
}

/** The pictures: the cover badge on the first, and a × on each. */
@Composable
private fun PictureTrayRow(state: ComposeWizardState, onRemove: (String) -> Unit) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val count = state.picked.size
        val fits = Layout.ThumbSize * count + Space.x2 * (count - 1) <= maxWidth
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .then(
                    if (fits) {
                        Modifier
                    } else {
                        Modifier
                            .clipToBounds()
                            .wrapContentWidth(Alignment.Start, unbounded = true)
                    },
                ),
            horizontalArrangement = Arrangement.spacedBy(Space.x2),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            state.picked.forEachIndexed { index, asset ->
                MediaThumb(
                    item = MediaItem(
                        asset.uri,
                        asset.sourceRatio ?: 1f,
                        asset.altText.ifBlank { null },
                        // An author who cropped, stepped back here, and is on
                        // their way forward again sees the crop they made
                        // rather than the original.
                        state.crops[asset.uri].toFraming(),
                    ),
                    badge = ThumbBadge.Cover.takeIf { index == 0 },
                    onRemove = { onRemove(asset.uri) },
                    removeTestTag = "wizard_tray_${index}_remove",
                    contentDescription = stringResource(R.string.content_picture_at, index + 1),
                    testTag = "wizard_tray_$index",
                )
            }
        }
    }
}

/**
 * The tray's own first line: the count, and `Show all` beside it where
 * there is a set for the sheet to manage. A staged clip drops the button —
 * one clip is not a set to reorder — and the count becomes the only thing
 * on its line rather than a flex row with nothing left to push to the end.
 */
@Composable
private fun PickedTrayHeader(count: Int, showAll: Boolean, onShowAll: () -> Unit) {
    if (showAll) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.x2),
        ) {
            Text(
                text = "Picked · $count",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .weight(1f)
                    .testTag("wizard_picked_count"),
            )
            // `InlineAction size="sm"` is its resting look, value for value
            // (PickTray.jsx; jakob's ruling D): a real button with a 48dp
            // target that leaves the band's line alone.
            InlineAction(text = "Show all", onClick = onShowAll, size = InlineSize.Small, testTag = "wizard_show_all")
        }
    } else {
        Text(
            text = "Picked · $count",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.testTag("wizard_picked_count"),
        )
    }
}

/**
 * The files the step would not take (`ComposePickedErrors`).
 *
 * Each is a failed tile beside its own words, drawn where the file was
 * offered — never in a dialog and never in a snackbar. There is no
 * Retry: asking again cannot make a file smaller or a format readable,
 * so removing the notice is the only way out. A file nothing can read
 * has no preview, so its tile is empty on purpose.
 */
@Composable
private fun RefusedFiles(refused: List<RefusedPick>, onDismiss: (Int) -> Unit, modifier: Modifier = Modifier) {
    if (refused.isEmpty()) return
    // `ComposePickedErrors`: the list stands `14px 24px 0` under the tray, a
    // refusal every 10 — the board's own rhythm, off the 4dp grid.
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(start = Space.x6, end = Space.x6, top = REFUSALS_TOP),
        verticalArrangement = Arrangement.spacedBy(REFUSALS_GAP),
    ) {
        refused.forEachIndexed { index, file ->
            Row(
                modifier = Modifier.testTag("wizard_refused_row_$index"),
                horizontalArrangement = Arrangement.spacedBy(Space.x2),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                MediaThumb(
                    item = MediaItem(file.uri, 1f),
                    badge = ThumbBadge.Failed,
                    video = file.isVideo,
                    contentDescription = stringResource(R.string.content_refused_file),
                    testTag = "wizard_refused_thumb_$index",
                )
                UploadErrorLine(
                    message = file.reason.text(),
                    onRemove = { onDismiss(index) },
                    modifier = Modifier.weight(1f),
                    testTag = "wizard_refused_$index",
                )
            }
        }
    }
}

/** `ComposePickedErrors.jsx`: the refusals' `14px` lead and `gap: 10`. */
private val REFUSALS_TOP = 14.dp
private val REFUSALS_GAP = 10.dp

/** `ComposePickVideo.jsx`: the staged clip's tray tile, `width={114} height={64}`. */
private val TRAY_CLIP_WIDTH = 114.dp
private val TRAY_CLIP_HEIGHT = 64.dp

/**
 * `ComposeDraft` — the held draft, offered back above the pick step.
 *
 * The board leads the screen with the card and dims what is behind it,
 * so the offer reads as the thing to answer first.
 */
@Composable
internal fun DraftOffer(
    draft: ComposeDraft,
    onContinue: () -> Unit,
    onDiscard: () -> Unit,
    modifier: Modifier = Modifier,
) {
    // `ComposeDraftBody`: a `Card` (surface-card, the medium rung, padding
    // 16, gap 12) wearing the task ring OUTSIDE its padding — a 2dp edge in
    // a border-box — at the `8 24` margin.
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = Layout.ScreenGutter, vertical = Space.x2)
            .testTag("wizard_draft_offer")
            .clip(MaterialTheme.shapes.medium)
            .background(MaterialTheme.colorScheme.surfaceContainerHighest)
            .taskRing(taskRingColors(), MaterialTheme.shapes.medium)
            .padding(Space.x4 + 2.dp),
        verticalArrangement = Arrangement.spacedBy(Space.x3),
    ) {
        Text(
            text = "Your draft is here",
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.x2),
        ) {
            draft.assets.firstOrNull()?.let { asset ->
                MediaThumb(
                    item = MediaItem(asset.uri, 1f, asset.altText.ifBlank { null }),
                    size = 40.dp,
                    contentDescription = stringResource(R.string.content_draft_first_picture),
                )
            }
            Column(Modifier.weight(1f)) {
                Text(
                    text = draft.label,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    // A row title: one line, cut (`ComposeDraftBody`).
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = if (draft.assets.isEmpty()) {
                        "Kept on this device"
                    } else {
                        "${draft.pictureCount} — kept on this device"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(Space.x2, Alignment.End),
        ) {
            CograButton(
                text = "Discard",
                onClick = onDiscard,
                kind = ButtonKind.Text,
                testTag = "wizard_draft_discard",
            )
            CograButton(
                text = "Continue",
                onClick = onContinue,
                testTag = "wizard_draft_continue",
            )
        }
    }
}

@ThemePreviews
@Composable
private fun DraftOfferPreview() {
    Cogra2PreviewTheme {
        DraftOffer(
            draft = ComposeDraft(
                bodyKind = DraftBodyKind.Media,
                title = "Salt maps of the coast road",
                assets = listOf(DraftAsset("a"), DraftAsset("b")),
            ),
            onContinue = {},
            onDiscard = {},
        )
    }
}
