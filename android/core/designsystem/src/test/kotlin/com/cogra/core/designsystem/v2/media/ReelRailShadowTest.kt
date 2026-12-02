package com.cogra.core.designsystem.v2.media

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.StreamOverlay
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The rail's drop shadow is on the whole column, the author's avatar included
 * (`design/components/media/ReelRail.jsx:181`, `filter: RAIL_SHADOW` on the
 * column holding the author link at `:184-193`; seam 525 point 8).
 *
 * Structural coverage only, as [MediaViewerCloseShadowTest] gives: the
 * real-pixel path of `captureToImage()` does not complete under this repo's
 * Robolectric, so what is pinned is the shadow's spec against the master's
 * numbers and that the avatar composes with it attached.
 */
@RunWith(RobolectricTestRunner::class)
class ReelRailShadowTest {

    @get:Rule
    val compose = createComposeRule()

    @Test
    fun `the rail's shadow is the master's`() {
        assertThat(RAIL_SHADOW.radius).isEqualTo(6.dp)
        assertThat(RAIL_SHADOW.offset).isEqualTo(DpOffset(0.dp, 1.dp))
        assertThat(RAIL_SHADOW.color).isEqualTo(StreamOverlay.Ground)
        assertThat(RAIL_SHADOW.alpha).isEqualTo(0.75f)
    }

    @Test
    fun `the author's avatar composes with the rail's shadow attached`() {
        compose.setContent {
            Cogra2PreviewTheme {
                ReelRail {
                    ReelRailAuthor(
                        name = "Mira",
                        avatarUrl = null,
                        onOpenProfile = {},
                        node = DataNode("reel.rail.author"),
                    )
                }
            }
        }
        compose.onNodeWithTag("reel.rail.author", useUnmergedTree = true).assertExists()
    }
}
