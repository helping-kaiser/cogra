package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * `CograButton(drawnBox = true)` (`cg-hit`, design/readme.md §10): the button
 * stands its drawn 40dp in its row, not Material's 48dp reservation, and still
 * answers a 48dp tap. Without the switch it keeps Material's box, so no other
 * caller moves. Layout boxes only, never text widths.
 */
@RunWith(RobolectricTestRunner::class)
class CograButtonDrawnBoxTest {

    @get:Rule
    val compose = createComposeRule()

    @Test
    fun theDrawnBoxStandsItsForty() {
        render(drawnBox = true)

        assertThat(rowHeight()).isWithin(HALF_DP).of(DRAWN.value)
    }

    @Test
    fun theDrawnBoxStillAnswersAtFortyEight() {
        val pressed = render(drawnBox = true)
        val button = compose.onNodeWithTag(BUTTON).fetchSemanticsNode()
        val density = button.layoutInfo.density.density

        assertThat(button.touchBoundsInRoot.height / density).isAtLeast(TOUCH_MIN.value - HALF_DP)
        compose.onNodeWithTag(BUTTON).performClick()
        assertThat(pressed.count).isEqualTo(1)
    }

    @Test
    fun withoutTheSwitchMaterialsBoxStays() {
        render(drawnBox = false)

        assertThat(rowHeight()).isWithin(HALF_DP).of(TOUCH_MIN.value)
    }

    private class Pressed {
        var count = 0
    }

    private fun render(drawnBox: Boolean): Pressed {
        val pressed = Pressed()
        compose.setContent {
            Cogra2PreviewTheme {
                Column(Modifier.testTag(ROW)) {
                    CograButton("Done", { pressed.count++ }, testTag = BUTTON, drawnBox = drawnBox)
                }
            }
        }
        return pressed
    }

    private fun rowHeight(): Float = with(compose.onNodeWithTag(ROW).fetchSemanticsNode()) {
        size.height / layoutInfo.density.density
    }

    private companion object {
        const val ROW = "row"
        const val BUTTON = "button"
        val DRAWN = 40.dp
        val TOUCH_MIN = 48.dp
        const val HALF_DP = 0.5f
    }
}
