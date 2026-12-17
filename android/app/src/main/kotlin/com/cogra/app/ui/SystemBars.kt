package com.cogra.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.cogra.core.designsystem.BarGround
import com.cogra.core.designsystem.declaredBarGround
import com.cogra.core.designsystem.v2.token.StreamOverlay

/*
 * THE SYSTEM-BAR LAW (PR-56, seam 169; it replaces the 2026-10-09 ruling that
 * kept the bar the system's): the app is edge to edge and the status bar is
 * transparent, so the strip IS the app's own ground — no second colour to
 * maintain — and nothing the app lays out collides with it.
 *
 * - Edge to edge comes from `enableEdgeToEdge()` alone (developer.android.com,
 *   "Display content edge-to-edge in views"); the Material theme XML carries no
 *   `statusBarColor`, `windowLightStatusBar` or contrast attribute, because
 *   theme XML fights the API. Targeting SDK 35+ makes the window edge-to-edge
 *   and `statusBarColor` has no effect there anyway.
 * - The ground under the bar is [StatusBarClearance]'s: it paints the theme's
 *   `background` over the whole window and pads its content below the bar's
 *   inset, consuming it, so no screen re-pads it.
 * - The ICONS follow the theme the APP paints, never the system's: a light
 *   ground wears dark icons, a dark ground light ones, re-asserted on every
 *   app-theme change (core:designsystem `SystemBarOwner`, the one owner,
 *   mounted at the theme root in `MainActivity`).
 * - TOP-MOST SURFACE: a surface that paints a dark ground of its own (the reel
 *   stream, the media viewer) declares `BarGround.ForcedDark` while it is up: the strip then
 *   shows that dark ground ([StatusBarClearance] reads the declaration) with
 *   light icons, and the app theme's reading returns when it leaves. The
 *   surface's own content still stops below the bar; it neither paints over
 *   nor hides the bar, and immersive mode stays unused.
 * - The navigation bar rides the same call and stays app-themed: on the stream
 *   too, where the shell's bar wears the app's theme (seam 513, G14).
 *
 * Every separate window (dialogs, sheets, the media viewer) is outside this
 * box. The media viewer, which draws edge to edge, stops its black below the
 * bar and paints nothing in the strip; it declares `BarGround.ForcedDark`, so
 * the strip shows its black with light icons while it stands and the app
 * theme's reading returns when it closes, and its own window leaves the strip
 * undimmed and wears the light icons too (core:designsystem `MediaViewer`;
 * `ViewerPicture.md:5`; jakob 2026-12-17, i).
 */

/**
 * The app's root: paints the theme's ground over the whole window, so the
 * status bar's strip shows it, and lays [content] out below the bar.
 * [insets] is the status bar's; a test states one.
 */
@Composable
fun StatusBarClearance(
    modifier: Modifier = Modifier,
    insets: WindowInsets = WindowInsets.statusBars,
    content: @Composable () -> Unit,
) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(stripGround(declaredBarGround(), MaterialTheme.colorScheme.background))
            .windowInsetsPadding(insets),
    ) {
        content()
    }
}

/** The ground under the status bar: a declared forced dark's black, else the app theme's [background]. */
internal fun stripGround(declared: BarGround?, background: Color): Color =
    if (declared == BarGround.ForcedDark) StreamOverlay.Ground else background
