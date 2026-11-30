// The ground -> bar-appearance map (SystemBarGroundMap.kt), the single
// future-change point of the system-bar law, stated as a table.

package com.cogra.core.designsystem

import com.google.common.truth.Truth.assertThat
import org.junit.Test

class SystemBarGroundMapTest {

    @Test
    fun `a light ground wears dark icons and a dark ground light ones`() {
        assertThat(barAppearanceFor(BarGround.AppLight, BarGround.AppLight))
            .isEqualTo(BarAppearance(lightStatusIcons = false, lightNavigationIcons = false))
        assertThat(barAppearanceFor(BarGround.AppDark, BarGround.AppDark))
            .isEqualTo(BarAppearance(lightStatusIcons = true, lightNavigationIcons = true))
    }

    /**
     * The stream's forced dark reaches both strips (seam 512: the navigation
     * strip shows the surface under it, the stream's dark bar), whatever the
     * app theme.
     */
    @Test
    fun `the forced dark ground lights the status icons and the navigation pill`() {
        assertThat(barAppearanceFor(BarGround.ForcedDark, BarGround.AppLight))
            .isEqualTo(BarAppearance(lightStatusIcons = true, lightNavigationIcons = true))
        assertThat(barAppearanceFor(BarGround.ForcedDark, BarGround.AppDark))
            .isEqualTo(BarAppearance(lightStatusIcons = true, lightNavigationIcons = true))
    }

    @Test
    fun `off the stream the navigation strip stays app themed`() {
        assertThat(navigationGround(BarGround.AppLight, BarGround.AppLight)).isEqualTo(BarGround.AppLight)
        assertThat(navigationGround(BarGround.AppDark, BarGround.AppDark)).isEqualTo(BarGround.AppDark)
        assertThat(navigationGround(BarGround.ForcedDark, BarGround.AppLight)).isEqualTo(BarGround.ForcedDark)
    }
}
