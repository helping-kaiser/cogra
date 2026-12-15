package com.cogra.core.designsystem

import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsNodeInteraction
import com.google.common.truth.Truth.assertWithMessage

/**
 * The notice band as SeveranceConfirm.md:49 and EmptySignConfirm.md:39 draw it
 * (`NoticePanel.jsx` `NoticeBand`): the tertiary container's ink, never the
 * error colour; the dialog body's own size (`body-medium`, the dialog's text
 * slot), no size of its own; announced politely, never as an alert. The
 * tests render in the default theme, so its roles are read from it.
 */
fun SemanticsNodeInteraction.assertIsTheNoticeBand(): SemanticsNodeInteraction {
    val drawn = laidOutStyle()
    assertWithMessage("band ink").that(drawn.color).isEqualTo(lightColorScheme().onTertiaryContainer)
    assertWithMessage("band size").that(drawn.fontSize).isEqualTo(Typography().bodyMedium.fontSize)
    val live = fetchSemanticsNode().config.getOrNull(SemanticsProperties.LiveRegion)
    assertWithMessage("band announcement").that(live).isEqualTo(LiveRegionMode.Polite)
    return this
}
