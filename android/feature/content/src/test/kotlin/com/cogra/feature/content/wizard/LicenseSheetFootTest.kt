// The composer's license sheet's foot (ComposeLicense; BottomSheet.jsx:121-131;
// seam 702: the master's 16 holds on every sheet, ComposeLicense.jsx's inline 8
// is the stale side): the record axis, the last content, stands 16dp over the
// foot's hairline, and the foot's controls 11dp under the hairline's top.
// Layout boxes only, never text widths.

package com.cogra.feature.content.wizard

import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.domain.LicenseChoice
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class LicenseSheetFootTest {

    @get:Rule
    val compose = createComposeRule()

    private fun bounds(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()

    @Test
    fun theLastAxisStands16OverTheFootsHairlineAndTheControls11UnderIt() {
        compose.setContent { LicenseSheet(LicenseChoice.PublicDomain, onDone = {}, onHelp = {}) }
        val record = bounds("wizard_license_record")
        val foot = bounds("wizard_license_foot")
        val done = bounds("wizard_license_done")
        assertThat(foot.top.value - record.bottom.value).isWithin(0.5f).of(16f)
        assertThat(done.top.value - foot.top.value).isWithin(0.5f).of(11f)
    }
}
