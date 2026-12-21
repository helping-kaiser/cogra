// The default-license sheet's head as `SettingsLicense.jsx` draws it: the
// `SheetTitle` master's `0 24 8` stands the note 8 under the title's row, and
// the grip stays 12 over the title (BottomSheet.jsx).

package com.cogra.feature.settings

import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.domain.LicenseChoice
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SettingsLicenseSheetTest {

    @get:Rule
    val compose = createComposeRule()

    private fun bounds(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()

    @Test
    fun theNoteStandsEightUnderTheTitleAndTheTitleTwelveUnderTheGrip() {
        compose.setContent {
            SettingsLicenseSheet(staged = LicenseChoice.PublicDomain, onStage = {}, onDone = {}, onDismiss = {})
        }
        val grip = bounds("settings.licenseSheet.dragHandle")
        val title = bounds("settings.licenseSheet.title")
        val note = bounds("settings.licenseSheet.note")
        assertThat((title.top - grip.bottom).value).isWithin(0.5f).of(12f)
        assertThat((note.top - title.bottom).value).isWithin(0.5f).of(8f)
    }
}
