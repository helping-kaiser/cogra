// The license axes as `LicenseChooser.jsx` draws them (round 42, A6): a hint
// stands only under the readings that carry one, and a reading without one
// is its label's row alone, 24 tall; the pair reads by its name alone
// (copy-voice `licenseSummary`, jakob 2026-11-12).

package com.cogra.core.designsystem.v2.compose

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class LicenseAxisTest {

    @get:Rule
    val compose = createComposeRule()

    private fun show(tiers: List<LicenseTier>) {
        compose.setContent {
            Cogra2PreviewTheme { LicenseAxis(tiers = tiers, chosen = 0.0, onChoose = {}, node = DataNode("axis")) }
        }
    }

    private fun hints() = compose.onAllNodesWithTag("axis.tier.hint", useUnmergedTree = true)

    @Test
    fun creditCarriesItsOneHintUnderCreditCommercially() {
        show(AttributionTiers)
        hints().assertCountEquals(1)
        hints()[0].assertTextEquals("Commercial uses credit you; everything else is free.")
    }

    @Test
    fun theRecordCarriesItsTwoHintsUnderTheLoggedReadings() {
        show(ProvenanceTiers)
        hints().assertCountEquals(2)
        hints()[0].assertTextEquals("Commercial uses are logged publicly and stay open to audit.")
        hints()[1].assertTextEquals("Every use is logged publicly and stays open to audit.")
    }

    @Test
    fun aReadingWithoutAHintStandsTwentyFourTall() {
        show(AttributionTiers)
        val first = compose.onNodeWithTag("axis.tier:1", useUnmergedTree = true).getUnclippedBoundsInRoot()
        assertThat((first.bottom - first.top).value).isWithin(0.5f).of(24f)
    }

    @Test
    fun thePairReadsByItsNameAlone() {
        assertThat(licenseSummary(0.0, 0.0)).isEqualTo("Public domain")
        assertThat(licenseSummary(1.0, 0.0)).isEqualTo("Credit always · Not logged")
        assertThat(licenseSummary(0.0, 0.5)).isEqualTo("No credit · Log commercial use")
        assertThat(licenseSummary(0.25, 0.0)).isEmpty()
    }
}
