// The default license sheet's foot (SettingsLicense; BottomSheet.jsx:121-131,
// BottomSheet.prompt.md:15; round 88, H8): the record axis, the last content,
// stands 16dp over the foot's hairline, and the foot's drawn Done stands 11dp
// under the hairline's top (the constant below). Layout boxes only.

package com.cogra.feature.settings

import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.domain.LicenseChoice
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.flow.MutableSharedFlow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class SettingsLicenseFootTest {

    @get:Rule
    val compose = createComposeRule()

    private fun bounds(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()

    @Test
    fun theLastAxisStands16OverTheFootsHairline() {
        compose.setContent {
            SettingsScreen(
                state = SettingsUiState(account = account(), now = NOW, licenseSheet = LicenseChoice.PublicDomain),
                versionName = "0.1.0",
                actions = SettingsActions(),
                doors = SettingsDoors(),
                events = MutableSharedFlow(),
            )
        }
        val record = bounds("settings.licenseSheet.record")
        val foot = bounds("settings.licenseSheet.foot")
        val done = bounds("settings.licenseSheet.foot.done")
        assertThat(foot.top.value - record.bottom.value).isWithin(0.5f).of(16f)
        assertThat(done.top.value - foot.top.value).isWithin(0.5f).of(DRAWN_CONTROLS_UNDER_HAIRLINE)
    }
}

/**
 * Where a foot's drawn Done stands under the hairline's top, as the boards
 * draw it: the hairline's 1 and the foot's 10 (`paddingTop: 10`). The foot's
 * buttons stand their drawn box in the row (`CograButton(drawnBox = true)`),
 * their 48dp target kept by Compose's touch bounds.
 */
private const val DRAWN_CONTROLS_UNDER_HAIRLINE = 11f
