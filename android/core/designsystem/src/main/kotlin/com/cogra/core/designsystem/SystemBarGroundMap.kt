package com.cogra.core.designsystem

/**
 * THE ONE PLACE A GROUND BECOMES A SYSTEM-BAR APPEARANCE. Every later change to
 * what the bars look like (the reel going immersive, a different keying, a
 * tinted strip) is an edit to [barAppearanceFor] and nowhere else: surfaces only
 * declare a [BarGround], and the single owner ([SystemBarOwner]) applies what
 * this maps it to.
 */
enum class BarGround {
    /** The app paints its light theme under the bar. */
    AppLight,

    /** The app paints its dark theme under the bar. */
    AppDark,

    /** A surface that paints a dark ground of its own whatever the app theme is (the reel stream). */
    ForcedDark,
}

/**
 * What the bars wear. "Light" icons are the pale ones a dark ground needs — the
 * opposite of the platform's `isAppearanceLight…` flag, which names the
 * ground, not the icon.
 */
data class BarAppearance(val lightStatusIcons: Boolean, val lightNavigationIcons: Boolean)

/**
 * [top] is the ground of the surface under the status bar; [app] is the app
 * theme's. The navigation bar reads [navigationGround].
 */
fun barAppearanceFor(top: BarGround, app: BarGround): BarAppearance = BarAppearance(
    lightStatusIcons = top.hasDarkGround(),
    lightNavigationIcons = navigationGround(top, app).hasDarkGround(),
)

/**
 * THE NAVIGATION STRIP'S GROUND — ONE SWITCH (seam 512, design may flip it):
 * under the stream the strip below the shell's bar shows the surface under it,
 * the stream's dark bar, so it reads that ground with a light pill as the
 * status strip does; under every other surface it stays app-themed. Answering
 * `app` here alone puts the strip back to the app theme on the stream too.
 */
internal fun navigationGround(top: BarGround, app: BarGround): BarGround =
    if (top == BarGround.ForcedDark) top else app

private fun BarGround.hasDarkGround(): Boolean = this != BarGround.AppLight
