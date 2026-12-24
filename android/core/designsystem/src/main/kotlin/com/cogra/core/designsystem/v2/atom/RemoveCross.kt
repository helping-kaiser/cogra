package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * The × that takes a staged thing back out, named for what it removes; it
 * answers at 48. Drawn at `StagedReference`'s × box unless a row says
 * otherwise: 32 drawn, 18 glyph.
 */
@Composable
fun RemoveCross(
    name: String,
    onRemove: () -> Unit,
    tag: String?,
    drawn: Dp = 32.dp,
    glyph: Dp = 18.dp,
    tint: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    focus: FocusRequester? = null,
) {
    Box(
        modifier = Modifier
            .then(if (tag != null) Modifier.testTag(tag) else Modifier)
            .then(if (focus != null) Modifier.focusRequester(focus) else Modifier)
            .hitTarget(
                interactive = Modifier
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClick = onRemove)
                    .semantics { contentDescription = name },
                drawnWidth = drawn,
                drawnHeight = drawn,
            )
            .size(drawn),
        contentAlignment = Alignment.Center,
    ) {
        Icon(imageVector = Icons.Filled.Close, contentDescription = null, tint = tint, modifier = Modifier.size(glyph))
    }
}
