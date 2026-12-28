package com.cogra.feature.content.reply

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.WizardHeader
import com.cogra.core.designsystem.v2.atom.bleedHorizontally
import com.cogra.core.designsystem.v2.media.CropKind
import com.cogra.core.designsystem.v2.media.CropState
import com.cogra.core.designsystem.v2.media.LockedCrop
import com.cogra.core.designsystem.v2.media.MediaItem
import com.cogra.core.designsystem.v2.media.MediaThumb
import com.cogra.core.designsystem.v2.media.rememberCropState
import com.cogra.core.designsystem.v2.token.MediaShape
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.feature.content.R
import com.cogra.feature.content.wizard.WizardBody
import com.cogra.feature.content.wizard.WizardFooter
import com.cogra.feature.content.wizard.toFraming
import com.cogra.feature.content.wizard.toSpec
import kotlin.math.abs

/**
 * One picture handed to the comment's square crop.
 *
 * THE PICTURE HANDED IN IS THE LIMIT: it can be framed anywhere inside itself
 * and never wider. A new pick is the device's file, whole; a picture the
 * comment already holds is its published square, so its floor is that square's
 * fill (ReplyCrop.md:43, :45).
 *
 * A caller holds [id] and [crop] still for the whole visit: the framing is
 * kept under the one, and [SquareFraming.reframed] is measured against the
 * other. A framing taken back at Next goes into [crop] only for the next visit.
 */
@Immutable
data class SquareCropPicture(
    /** Who the picture is, unique in the list and the same for the whole visit. */
    val id: String,
    /** What the stage and the strip draw: a picker's URI or a published URL. */
    val uri: String,
    /** The upright picture's width over its height; null until read, then learned from the drawn picture. */
    val sourceRatio: Float?,
    /** The framing the picture opens at; null for one never framed, which opens centred at the fill. */
    val crop: CropSpec? = null,
)

/** What Next hands back for one picture. */
@Immutable
data class SquareFraming(
    val id: String,
    /**
     * The square cut out of the picture handed in. Its window is null only
     * where the picture's shape was never learned: the exporter then centres
     * the largest square itself.
     */
    val crop: CropSpec,
    /**
     * Whether [crop] differs from the [SquareCropPicture.crop] handed in for
     * this visit or, where none was, from the centred square an unframed
     * picture opens at. It says nothing about the square the comment already
     * publishes: a framing kept from an earlier visit and left alone in this
     * one reads false. False too where the picture's shape was never learned.
     */
    val reframed: Boolean,
)

/**
 * `ReplyCrop` — the square every picture of a comment is cut to, for the reply
 * and for the comment's edit, which open the same body under their own names
 * and take the framings back at Next. It uploads and signs nothing.
 *
 * It lives beside its two openers. The stage is the cover crop's
 * ([CropKind.Cover]: the frame between the gutters with its hairline,
 * ReplyCrop.md:5), the strip the post crop's. No shape chips and no line
 * under the zoom (ReplyCrop.md:7).
 *
 * The framings and the picture on the stage are saveable, so a rotation or a
 * process death keeps them; leaving the crop drops them.
 */
@Composable
internal fun SquareCropStage(
    pictures: List<SquareCropPicture>,
    title: String,
    backLabel: String,
    leaveLabel: String,
    onBack: () -> Unit,
    onLeave: () -> Unit,
    /** Every picture's framing, in the order of [pictures]. */
    onNext: (List<SquareFraming>) -> Unit,
    modifier: Modifier = Modifier,
    /** The place in [pictures] of the one on the stage when the crop opens, or when the list arrives. */
    first: Int = 0,
) {
    val framings = rememberSquareFramings(pictures)
    var chosen by rememberSaveable { mutableStateOf<String?>(null) }
    // Until one is chosen the opening picture is read from the list as it is
    // now, so a list that arrives late still opens at [first]; once it stands
    // it is chosen, and a picture joining the list takes nobody's place.
    val opening = pictures.getOrNull(first)?.id
    val standing = pictures.find { it.id == (chosen ?: opening) } ?: pictures.firstOrNull()
    SideEffect { if (chosen == null) chosen = opening }

    Column(modifier = modifier.fillMaxSize().dataNodeSurface()) {
        WizardHeader(
            title = title,
            onBack = onBack,
            backContentDescription = backLabel,
            onLeave = onLeave,
            leaveContentDescription = leaveLabel,
            node = REPLY_CROP / "header",
        )
        WizardBody(fitsWindow = true, bottom = 0.dp) {
            if (standing != null) {
                // Keyed by the picture: the stage measures itself into each
                // picture's own framing, and one picture's pixels are never
                // drawn under another's.
                key(standing.id) {
                    LockedCrop(
                        item = MediaItem(standing.uri, standing.sourceRatio ?: 0f),
                        ratio = SQUARE,
                        state = framings.getValue(standing.id),
                        modifier = Modifier.weight(1f, fill = false),
                        node = REPLY_CROP,
                        fitsWindow = true,
                    )
                }
            }
            if (pictures.size > 1) {
                PictureStrip(pictures, framings, standing?.id, onStand = { chosen = it })
            }
        }
        WizardFooter {
            CograButton(
                text = "Next",
                onClick = { onNext(pictures.map { it.framed(framings.getValue(it.id)) }) },
                modifier = Modifier.fillMaxWidth(),
                testTag = (REPLY_CROP / "next").tag,
            )
        }
    }
}

/** The strip (ReplyCrop.md:21): each picture as it is framed, the one on the stage ringed, the rest at 65 %. */
@Composable
private fun PictureStrip(
    pictures: List<SquareCropPicture>,
    framings: Map<String, CropState>,
    standing: String?,
    onStand: (String) -> Unit,
) {
    val strip = REPLY_CROP / "pictures"
    // The ring stands outside its tile and a scroll container clips, so the
    // strip reaches past the gutter by the ring and pads back in.
    Row(
        modifier = Modifier
            .dataNode(strip)
            .bleedHorizontally(RING_ROOM)
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = RING_ROOM),
        horizontalArrangement = Arrangement.spacedBy(Space.x2),
    ) {
        pictures.forEachIndexed { index, picture ->
            MediaThumb(
                item = MediaItem(
                    url = picture.uri,
                    aspectRatio = picture.sourceRatio ?: SQUARE,
                    framing = framings.getValue(picture.id).framing,
                ),
                selected = picture.id == standing,
                dimmed = picture.id != standing,
                onClick = { onStand(picture.id) },
                contentDescription = stringResource(R.string.content_frame_picture_at, index + 1),
                testTag = (strip / "thumb").keyed("${index + 1}").tag,
            )
        }
    }
}

/** One framing per picture, keyed by who it is, so a picture joining the list moves nobody's framing. */
@Composable
private fun rememberSquareFramings(pictures: List<SquareCropPicture>): Map<String, CropState> {
    val framings = pictures.associate { picture ->
        picture.id to key(picture.id) {
            rememberCropState(
                initial = picture.crop.toFraming(),
                sourceRatio = picture.sourceRatio,
                kind = CropKind.Cover,
                frameRatio = SQUARE,
            )
        }
    }
    // A ratio read after the crop opened reaches the pictures off the stage too.
    SideEffect { pictures.forEach { picture -> picture.sourceRatio?.let(framings.getValue(picture.id)::learnSource) } }
    return framings
}

private fun SquareCropPicture.framed(state: CropState): SquareFraming {
    // With nothing known of its shape nothing could be framed: the exporter centres the square.
    val opened = crop?.window
        ?: state.sourceRatio?.let(::centredSquare)
        ?: return SquareFraming(id, CropSpec(SQUARE), reframed = false)
    val spec = state.toSpec(SQUARE)
    return SquareFraming(id, spec, reframed = spec.window?.sameAs(opened) != true)
}

/** Where an unframed picture of [ratio] opens: the largest square, centred. */
private fun centredSquare(ratio: Float): CropWindow {
    val width = minOf(1f, 1f / ratio)
    val height = minOf(1f, ratio)
    return CropWindow((1f - width) / 2f, (1f - height) / 2f, (1f + width) / 2f, (1f + height) / 2f)
}

private fun CropWindow.sameAs(other: CropWindow): Boolean =
    abs(left - other.left) <= SAME_WINDOW &&
        abs(top - other.top) <= SAME_WINDOW &&
        abs(right - other.right) <= SAME_WINDOW &&
        abs(bottom - other.bottom) <= SAME_WINDOW

/** `ReplyCrop`'s registered prefix (nodes.json). */
private val REPLY_CROP = DataNode("replyCrop")

/** The comment's one shape. */
private val SQUARE = MediaShape.Square.ratio

/** The selection ring's reach past its tile: 1dp offset + 2dp stroke. */
private val RING_ROOM = 3.dp

/** How far two windows may stand apart and be one framing: a hundredth of an arrow key's step. */
private const val SAME_WINDOW = 1e-4f
