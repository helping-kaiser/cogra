package com.cogra.core.designsystem.v2.media

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.R
import com.cogra.core.designsystem.dataNode

/**
 * THE MEDIA DISC (`design/components/media/MediaAttachment.jsx:139-181`): the
 * one control a media surface draws on photography — sound, play, and the
 * stream's way back sit at one size and one weight wherever the reader meets
 * them, on the snackbar pair (`--surface-snackbar`, Material's
 * `inverseSurface`/`inverseOnSurface`; jakob's F8 ruling, 2026-09-17).
 *
 * **36dp of ink, 48dp of target** (readme §4, the K13 round): Material's
 * `minimumInteractiveComponentSize` grows what the finger can hit around the
 * disc and leaves the disc as drawn (developer.android.com/develop/ui/compose/accessibility,
 * "touch targets should be at least 48 x 48 dp") — the master's `cg-hit`.
 *
 * Placing it is the caller's: the master's `corner` is an 8dp inset from the
 * frame's corner, which the caller states with its own alignment and padding.
 */
@Composable
fun MediaDisc(
    label: String,
    glyph: ImageVector,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    node: DataNode? = null,
) {
    Box(
        modifier = modifier
            .minimumInteractiveComponentSize()
            .size(MEDIA_DISC)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.inverseSurface)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label }
            .dataNode(node),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = glyph,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.inverseOnSurface,
            modifier = Modifier.size(MEDIA_DISC_GLYPH),
        )
    }
}

/**
 * The shared mute as a media disc: it answers for every clip ([VideoSound]),
 * so it commands no player of its own.
 */
@Composable
fun SoundDisc(modifier: Modifier = Modifier, node: DataNode? = null) {
    val muted by VideoSound.muted.collectAsState()
    MediaDisc(
        label = stringResource(if (muted) R.string.designsystem_video_unmute else R.string.designsystem_video_mute),
        glyph = if (muted) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp,
        onClick = VideoSound::toggle,
        modifier = modifier,
        node = node,
    )
}

/** `MediaAttachment.jsx:167-168,178` — the disc is 36px with a 20px glyph. */
val MEDIA_DISC = 36.dp
private val MEDIA_DISC_GLYPH = 20.dp

/** The disc's inset from the frame's corner (`MediaAttachment.jsx:163-164`). */
val MEDIA_DISC_INSET = 8.dp
