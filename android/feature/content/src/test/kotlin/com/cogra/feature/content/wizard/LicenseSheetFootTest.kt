// The composer's license sheet's foot (ComposeLicense; BottomSheet.jsx:121-131,
// the foot gap of 16 on every sheet, ComposeLicense.jsx through its foot slot):
// the record axis, the last content, stands 16dp over the
// foot's hairline, and the drawn Done 11dp under the hairline's top (the constant below).
// Layout boxes only, never text widths.

package com.cogra.feature.content.wizard

import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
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
    fun theLastAxisStands16OverTheFootsHairlineAndTheControlsUnderIt() {
        compose.setContent { LicenseSheet(LicenseChoice.PublicDomain, onDone = {}, onHelp = {}) }
        val record = bounds("wizard_license_record")
        val foot = bounds("wizard_license_foot")
        val done = bounds("wizard_license_done")
        assertThat(foot.top.value - record.bottom.value).isWithin(0.5f).of(16f)
        assertThat(done.top.value - foot.top.value).isWithin(0.5f).of(DRAWN_CONTROLS_UNDER_HAIRLINE)
    }

    // ComposeLicense.jsx:13-14, :48-53: "NO INTRO UNDER THE TITLE" (jakob
    // 2026-11-12); the axes' column follows `SheetTitle`'s `0 24 8` at once.
    @Test
    fun theFirstAxisStandsEightUnderTheTitleWithNoIntro() {
        compose.setContent { LicenseSheet(LicenseChoice.PublicDomain, onDone = {}, onHelp = {}) }
        compose.onNodeWithText("Terms for anyone who reuses this", substring = true).assertDoesNotExist()
        val title = bounds("wizard_license_title")
        val credit = compose.onNodeWithText("Credit", useUnmergedTree = true).getUnclippedBoundsInRoot()
        assertThat(credit.top.value - title.bottom.value).isWithin(0.5f).of(8f)
    }
}

/**
 * Where a foot's drawn Done stands under the hairline's top, as the boards
 * draw it: the hairline's 1 and the foot's 10 (`paddingTop: 10`). The foot's
 * buttons stand their drawn box in the row (`CograButton(drawnBox = true)`),
 * their 48dp target kept by Compose's touch bounds.
 */
private const val DRAWN_CONTROLS_UNDER_HAIRLINE = 11f
