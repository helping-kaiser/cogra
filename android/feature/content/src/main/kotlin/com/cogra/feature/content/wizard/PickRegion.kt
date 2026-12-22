package com.cogra.feature.content.wizard

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.Layout
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.ThemePreviews
import com.cogra.feature.content.R

/**
 * The pick step's region: a dashed box, the add disc, and the one button
 * that opens the platform's own photo picker ([onChoose]). Nothing opens by
 * itself (`ComposePick.md:19`).
 *
 * [foot] is the space under the box: 4 above the stage's Next, 24 where the
 * region ends the screen.
 */
@Composable
internal fun ColumnScope.PickRegion(look: PickRegionLook, onChoose: () -> Unit, foot: Dp = Space.x1) {
    val field = MaterialTheme.colorScheme.outline
    val corner = MaterialTheme.shapes.medium.topStart
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .weight(1f)
            .padding(start = Layout.ScreenGutter, end = Layout.ScreenGutter, top = Space.x4, bottom = foot)
            .testTag("wizard_pick_region")
            // Held is out of reach to assistive technology and the keyboard
            // alike (`ComposeDraft.md:7`); the shield over it takes the touch.
            .then(
                if (look == PickRegionLook.Held) {
                    Modifier.clearAndSetSemantics { }.focusProperties { canFocus = false }
                } else {
                    Modifier
                },
            )
            .alpha(look.alpha)
            .drawBehind {
                val stroke = 1.dp.toPx()
                val dash = DASH.toPx()
                drawRoundRect(
                    color = field,
                    topLeft = Offset(stroke / 2f, stroke / 2f),
                    size = Size(size.width - stroke, size.height - stroke),
                    cornerRadius = CornerRadius(corner.toPx(size, this)),
                    style = Stroke(stroke, pathEffect = PathEffect.dashPathEffect(floatArrayOf(dash, dash))),
                )
            }
            .padding(Space.x6),
        verticalArrangement = Arrangement.spacedBy(Space.x3, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            modifier = Modifier
                .size(DISC)
                .background(MaterialTheme.colorScheme.surfaceContainerHigh, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Filled.Add,
                // The button below carries the meaning; the glyph repeats it.
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (look != PickRegionLook.Spent) {
            CograButton(
                text = stringResource(R.string.content_choose_from_gallery),
                onClick = onChoose,
                kind = ButtonKind.Outlined,
                testTag = "wizard_open_picker",
                drawnBox = true,
            )
        }
    }
}

/** The three looks the boards draw the one region in (`PickRegion`, `screens/_shared.jsx`). */
internal enum class PickRegionLook(val alpha: Float) {
    /** The step takes picks (`ComposePick`, `ComposePickedErrors`). */
    Live(1f),

    /** A kept draft waits for its answer, its shield over the region (`ComposeDraft`). */
    Held(HELD_ALPHA),

    /** A clip is staged: dimmed, with nothing to press (`ComposePickVideo.md:3`). */
    Spent(SPENT_ALPHA),
}

/** The region at its smallest: its own padding, the disc, and the 40dp button. */
internal val PICK_REGION_MIN_HEIGHT = 168.dp

private val DISC = 48.dp
private val DASH = 4.dp
private const val HELD_ALPHA = 0.55f
private const val SPENT_ALPHA = 0.45f

@ThemePreviews
@Composable
private fun PickRegionPreview() {
    Cogra2PreviewTheme {
        Column {
            PickRegionLook.entries.forEach { PickRegion(look = it, onChoose = {}) }
        }
    }
}
