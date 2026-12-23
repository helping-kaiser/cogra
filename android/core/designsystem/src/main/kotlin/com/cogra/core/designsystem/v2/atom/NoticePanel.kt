package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.token.Space

/**
 * THE NOTICE PANEL (`design/components/honesty/NoticePanel.jsx`, the failure
 * pack): the `tertiaryContainer` block a surface wears when the one act it
 * exists for cannot happen right now and nothing failed — nothing staged,
 * signed or spent. A notice, not a fault, so it never takes `error`.
 *
 * Its anatomy is the master's: the title in `title-medium`, the panel's one
 * "?" in the panel's own ink beside it ([HelpDot]'s `inverse`), then the
 * lines in `body-medium` ([NoticeLine]). `medium` corner rung by default —
 * the rung the panel takes beside other content; [shape] is the `large` one
 * where it leads a page. [node] is the panel's registered path, whose `title`
 * and `help` its parts then wear in place of the tags.
 */
@Composable
fun NoticePanel(
    title: String,
    modifier: Modifier = Modifier,
    helpLabel: String? = null,
    onHelp: () -> Unit = {},
    helpTestTag: String? = null,
    testTag: String? = null,
    node: DataNode? = null,
    shape: Shape = RoundedCornerShape(12.dp),
    content: @Composable () -> Unit,
) {
    val panelTag = node?.tag ?: testTag
    val ink = MaterialTheme.colorScheme.onTertiaryContainer
    Column(
        verticalArrangement = Arrangement.spacedBy(Space.x3),
        // The tag names the panel, its ground included.
        modifier = modifier
            .fillMaxWidth()
            .then(if (panelTag != null) Modifier.testTag(panelTag) else Modifier)
            .clip(shape)
            .background(MaterialTheme.colorScheme.tertiaryContainer)
            .padding(Space.x4),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.x2)) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = ink,
                modifier = Modifier
                    .weight(1f)
                    .semantics { heading() }
                    .dataNode(node?.div("title")),
            )
            if (helpLabel != null) {
                HelpDot(onHelp, helpLabel, testTag = node?.div("help")?.tag ?: helpTestTag, tint = ink)
            }
        }
        content()
    }
}

/** The panel's sentence — `body-medium` in the panel's own ink (`NoticeLine`). */
@Composable
fun NoticeLine(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onTertiaryContainer,
        modifier = modifier,
    )
}

/**
 * THE NOTICE BAND (`NoticePanel.jsx` `NoticeBand`, jakob 2026-12-15): the panel
 * in small — one line of a notice standing inside another surface's order.
 * The panel's ground and ink, the `medium` corner, 12 by 16 of padding, and
 * nothing else: no title, no "?", no glyph and no act. The words keep the
 * size of the text they stand among (the caller's [LocalTextStyle]). A notice,
 * so it is announced politely, never as an alert, and never takes `error`.
 */
@Composable
fun NoticeBand(text: String, modifier: Modifier = Modifier, testTag: String? = null) {
    Text(
        text = text,
        color = MaterialTheme.colorScheme.onTertiaryContainer,
        modifier = modifier
            .fillMaxWidth()
            .then(if (testTag != null) Modifier.testTag(testTag) else Modifier)
            .clip(MaterialTheme.shapes.medium)
            .background(MaterialTheme.colorScheme.tertiaryContainer)
            .padding(horizontal = Space.x4, vertical = Space.x3)
            .semantics { liveRegion = LiveRegionMode.Polite },
    )
}
