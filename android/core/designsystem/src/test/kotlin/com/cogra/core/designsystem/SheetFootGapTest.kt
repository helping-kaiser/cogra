// THE FOOTED SHEET'S GAP, from the atoms up (BottomSheet.jsx:121-131,
// BottomSheet.prompt.md:15; round 88, H8): a `FilterSection` closes on its own
// 16dp, so a section followed by the `FilterFoot` stands 16 over the foot's
// hairline with nothing between; the foot draws its hairline and then 10dp
// above its controls, the drawn Done 15 under the hairline (see the
// constant). Bounds of layout boxes
// only, never text widths (Robolectric measures text near zero).

package com.cogra.core.designsystem

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.height
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.atom.FilterFoot
import com.cogra.core.designsystem.v2.atom.FilterSection
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SheetFootGapTest {

    @get:Rule
    val compose = createComposeRule()

    private val section = DataNode("probe") / "section"
    private val foot = DataNode("probe") / "foot"

    private fun bounds(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()

    @Test
    fun aSectionOverTheFootStands16OverItsHairlineAndTheFootsControlsUnderIt() {
        compose.setContent {
            Cogra2PreviewTheme {
                Column {
                    FilterSection(label = "Kinds", node = section) {
                        Box(Modifier.height(32.dp).testTag("probe.lastChip"))
                    }
                    FilterFoot(resetLabel = "Reset", doneLabel = "Done", onReset = {}, onDone = {}, node = foot)
                }
            }
        }
        val chip = bounds("probe.lastChip")
        val hairline = bounds(foot.tag)
        val done = bounds((foot / "done").tag)
        assertThat(hairline.top.value - chip.bottom.value).isWithin(0.5f).of(16f)
        // The hairline's 1dp and the foot's 10 stand over the controls' row,
        // whose tallest box is the Done button.
        assertThat(done.top.value - hairline.top.value).isWithin(0.5f).of(DRAWN_CONTROLS_UNDER_HAIRLINE)
    }
}

/**
 * Where a foot's drawn Done stands under the hairline's top: the hairline's 1
 * and the foot's 10 make the 11 the boards measure to the controls' row, and
 * the 40dp ink sits 4 lower inside the 48dp touch target that row lays out
 * (Material's `minimumInteractiveComponentSize`). Round 88, H8: the boards'
 * 11 to the drawn control is a design-system finding, not built here.
 */
private const val DRAWN_CONTROLS_UNDER_HAIRLINE = 15f
