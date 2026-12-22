package com.cogra.core.designsystem.v2.media

import android.os.Build
import android.view.Window
import android.view.WindowManager
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.exclude
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import androidx.media3.common.util.UnstableApi
import coil3.compose.AsyncImage
import com.cogra.core.designsystem.BarGround
import com.cogra.core.designsystem.DeclareBarGround
import com.cogra.core.designsystem.R
import com.cogra.core.designsystem.barAppearanceFor
import com.cogra.core.designsystem.v2.token.MediaOverlay
import net.engawapg.lib.zoomable.ScrollGesturePropagation
import net.engawapg.lib.zoomable.rememberZoomState
import net.engawapg.lib.zoomable.zoomable

/**
 * The fullscreen media viewer (`design/components/media/MediaViewer.jsx`;
 * boards `ViewerPicture`, `ViewerVideo`, `ViewerLandscape`). DV-01 / H-25.
 *
 * **It is the whole surface, on black, with nothing behind it** (`:12-14`) —
 * "not a scrim over the post: a viewer you can still read a card through is not
 * full screen, and the ground has to be black so the frame's own edges are the
 * only edges". It is a `Dialog` with `usePlatformDefaultWidth = false`, which
 * is how Compose says "this window is the screen" rather than a card centred in
 * it (developer.android.com/develop/ui/compose/components/dialog), and it is a
 * dialog rather than a destination because **it never changes the underlying
 * route** (`:26`): the post is still the page the reader is on.
 *
 * **The frame is never cut here** (`:15-17`). `ContentScale.Fit`, centred, as
 * large as the surface allows — "a viewer that crops is not a viewer. This is
 * the surface the feed card's 4:5 clamp exists against: whatever a card crops,
 * the viewer restores." `ViewerLandscape.jsx:5-9` states the same rule for the
 * rotated case: a 16:9 clip fills the height and leaves ground at the sides.
 *
 * **The black reaches the edges — all but the status bar's; the chrome does
 * not** (jakob 2026-09-15, hand test; 2026-10-09, q-fx1a). The window
 * draws under the system bars so the ground is edge to edge at the bottom, the
 * gesture area included, and at the sides. The STATUS BAR'S STRIP is the one
 * edge its content never reaches: the black starts below it. The strip itself
 * shows the viewer's black with light icons while the viewer stands
 * (`ViewerPicture.md:5`, `ViewerVideo.md:5`, `ViewerLandscape.md:11`; jakob
 * 2026-12-17, i), painted by the app's root the way the stream's dark ground
 * is, never by the viewer — see [ShowTheViewersGroundInTheStrip]. Everything the
 * reader has to *press* is then placed inside [WindowInsets.safeDrawing] — the
 * X was landing behind the status bar's clock, which is a way out nobody can
 * reach. Insets rather than a drawn offset because the size of the bars is the
 * device's answer, not a number a board can hold
 * (developer.android.com/develop/ui/compose/layouts/insets).
 *
 * **A tap on the frame is not a way out** (jakob 2026-09-15, hand test; the
 * behaviour web already had). It toggles the clip's chrome and nothing else;
 * the viewer closes by the X, by a swipe DOWN, by the system back gesture, and
 * by a tap on the ground a turned phone leaves at the frame's sides
 * (`ViewerVideo.md:45`, `ViewerPicture.md:29`; [sideGround]). Tapping to
 * collapse made every reach for a control a dismissal.
 *
 * **A picture pinch-zooms, and the gallery's swipe carries over** (`:30-34`):
 * the set pages here exactly as in the card, dots and all — dots only, no
 * arrows, the row windowed at seven ([PagerDots], item 67), and the count in
 * the accessible name rather than on the frame.
 *
 * **A video takes the full transport** (`:39-41`), the ladder's third rung,
 * with the same stop-at-end grammar the detail clip has. Rotating the
 * device fills the screen with it: rotation is the device's own gesture, so
 * there is no rotate control to draw, and the dialog follows the window. The
 * app's other screens never turn; the viewer lifts that lock while it stands
 * ([rememberViewerTurn]).
 *
 * **No acts and no description** (`:42-47`). Acting on a post happens where the
 * post is, and alt text is written for people who cannot see the frame.
 *
 * @param index which attachment the viewer OPENS on. The pager owns the
 *   position from then on.
 * @param insets the system's own safe area. Null asks the window, which is what
 *   every real caller wants; it is a parameter at all so a test can state an
 *   inset and check the chrome moved off the bars without a device. It is read
 *   INSIDE the dialog deliberately — the dialog is its own window, and the
 *   screen that opened the viewer has usually consumed its insets already.
 * @param statusBar the status bar's own inset, the strip the black stops short
 *   of. Null asks the window; a parameter for the same reason as [insets].
 */
@UnstableApi
@Composable
fun MediaViewer(
    items: List<MediaItem>,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    index: Int = 0,
    insets: WindowInsets? = null,
    statusBar: WindowInsets? = null,
    testTag: String = VIEWER_TAG,
) {
    if (items.isEmpty()) return
    val start = index.coerceIn(0, items.size - 1)
    val pagerState = rememberPagerState(initialPage = start) { items.size }
    val turn = rememberViewerTurn(onClose)
    if (turn.gone) return

    Dialog(
        // THE SYSTEM BACK CLOSES IT, which is the platform's own way out of a
        // layer and the reason there is no back arrow drawn.
        onDismissRequest = turn.leave,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            // The viewer IS the screen: the window draws under the system bars
            // so the black ground reaches the bottom and side edges, which is
            // what makes the frame's own edges the only ones on the surface.
            // What that costs is the chrome's placement, and `safeArea` below
            // is what pays it — and the status bar's strip, which the black
            // then has to stop short of by itself.
            decorFitsSystemWindows = false,
        ),
    ) {
        ShowTheViewersGroundInTheStrip()
        val bar = statusBar ?: WindowInsets.statusBars
        // The black already starts below the bar, so the chrome's safe area
        // is what is left of the device's once the bar is taken out.
        val safeArea = (insets ?: WindowInsets.safeDrawing).exclude(bar).asPaddingValues()
        Box(
            modifier = modifier
                .fillMaxSize()
                // THE VIEWER PAINTS NOTHING IN THE STATUS BAR'S STRIP (the
                // system-bar law): its ground starts below it, every other edge
                // stays black; the strip's black is the app root's.
                .windowInsetsPadding(bar)
                .background(Color.Black)
                .testTag(testTag),
        ) {
            HorizontalPager(
                state = pagerState,
                modifier = Modifier.fillMaxSize().testTag("${testTag}_pager"),
            ) { page ->
                ViewerStage(
                    item = items[page],
                    onClose = turn.leave,
                    safeArea = safeArea,
                    testTag = testTag,
                )
            }

            // THE DOT ROW, windowed at seven and in the viewer's tone (item
            // 67), held clear of the gesture zone the transport's bar also
            // respects — and of the navigation bar under it. A post carries ten
            // pictures OR one video, so the row and the transport's bar never
            // share the strip.
            PagerDots(
                count = items.size,
                current = pagerState.currentPage,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .padding(bottom = GESTURE_ZONE + safeArea.calculateBottomPadding()),
                tone = DotTone.Viewer,
                testTag = "${testTag}_dots",
            )

            // THE WAY OUT. Top-left, over the frame: the chrome belongs to the
            // surface, not to the picture (`MediaViewer.jsx:167-168`) — and
            // inside the safe area, because the only control that closes the
            // viewer cannot sit behind the clock.
            CloseButton(
                onClose = turn.leave,
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(
                        top = safeArea.calculateTopPadding() + CHROME_INSET,
                        start = safeArea.calculateStartPadding(LocalLayoutDirection.current) +
                            CHROME_INSET,
                    ),
                testTag = "${testTag}_close",
            )
        }
    }
}

/**
 * One item on the black ground, with the viewer's gestures over it.
 *
 * **The zoom is the library's, not ours** (jakob's standing law, 2026-09-15:
 * "we don't re-invent the wheel with the UX, gestures and known motions… we
 * should use what the open-sources already have"). `Modifier.zoomable` carries
 * pinch, double-tap, one-finger zoom, the fling and the pan bounds, and —
 * the part hand-rolled code kept getting wrong — it decides when a drag is the
 * picture's and when it belongs to the pager underneath
 * ([ScrollGesturePropagation]).
 *
 * `detectTransformGestures` was what broke both: it consumes a one-finger drag
 * as a pan whatever the zoom, so the pager never saw a swipe at all, while a
 * slow two-finger drag still leaked one through mid-zoom.
 *
 * The zoom state lives per page rather than on the viewer, so paging away and
 * back gives the next frame whole, which is what the reader asked for by
 * swiping.
 */
@UnstableApi
@Composable
private fun ViewerStage(
    item: MediaItem,
    onClose: () -> Unit,
    safeArea: PaddingValues,
    testTag: String,
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            // THE SWIPE DOWN DISMISSES (`:25-29`). Down only: up is the
            // scroller's gesture and this surface does not scroll. It sits on
            // the stage rather than on the frame so it reads the drags the
            // zoom PROPAGATES — which is exactly the drags made at rest, so a
            // pan inside a magnified picture is never taken for a way out.
            .pointerInput(item) {
                detectVerticalDragGestures { _, delta ->
                    if (delta > DISMISS_DRAG) onClose()
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        val videoUrl = item.videoUrl
        if (videoUrl != null) {
            // THE LADDER'S THIRD RUNG. The stage hands the clip over by URL, so
            // opening the viewer on a clip the detail was already playing
            // continues it on the same decoder rather than starting a second —
            // and the transport it wears is the same component, with the same
            // stop-at-end grammar.
            VideoPlayer(
                url = videoUrl,
                posterUrl = item.imageModel(),
                autoplay = true,
                durationMs = item.durationMs,
                controls = VideoControls.Full,
                // THE FRAME IS NEVER CUT HERE. `Fit`, not the card's `Crop`:
                // the viewer's one promise is that nothing is lost.
                contentScale = ContentScale.Fit,
                // The clip's OWN ratio, uncapped — the 4:5 clamp is a card's
                // law and this is the surface it exists against.
                videoAspectRatio = item.aspectRatio,
                contentDescription = item.altText,
                // The transport here IS at the screen's edges, so its bar takes
                // the same safe area the X and the dots do.
                chromeInsets = safeArea,
                overlay = { GroundBesideTheFrame(item.aspectRatio, onClose) },
                modifier = Modifier.fillMaxSize(),
                testTag = "${testTag}_video",
            )
        } else {
            val zoomState = rememberZoomState(maxScale = MAX_ZOOM)
            var stage by remember { mutableStateOf(IntSize.Zero) }
            AsyncImage(
                model = item.imageModel(),
                contentDescription = item.altText,
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .fillMaxSize()
                    .onSizeChanged { stage = it }
                    .testTag("${testTag}_picture")
                    // A PICTURE PINCH-ZOOMS (`MediaViewer.jsx:30`), AND THE
                    // GALLERY'S SWIPE CARRIES OVER (`:30-31`).
                    //
                    // `NotZoomed` is the whole of that sentence in one
                    // argument: at rest the drag is propagated, so the pager
                    // pages and the swipe down dismisses; magnified, the
                    // gesture is the picture's exclusively and no page can turn
                    // under the reader's fingers.
                    .zoomable(
                        zoomState = zoomState,
                        scrollGesturePropagation = ScrollGesturePropagation.NotZoomed,
                        // The ground's tap is read here, not on a layer over it:
                        // a layer would take a pinch that starts on the ground.
                        onTap = { at ->
                            val ground = sideGround(stage.width.toFloat(), stage.height.toFloat(), item.aspectRatio)
                            val beside = at.x < ground || at.x > stage.width - ground
                            if (beside && zoomState.scale <= 1f) onClose()
                        },
                    ),
            )
        }
    }
}

/**
 * The ground a frame of shape [ratio] (width over height) leaves at EACH of its
 * sides on a TURNED stage, one wider than tall; none on an upright one, where a
 * tap beside the frame stays the frame's (`ViewerVideo.md:45`, "GIVEN the phone
 * is rotated and the frame leaves ground at its sides").
 */
internal fun sideGround(stageWidth: Float, stageHeight: Float, ratio: Float): Float =
    if (stageWidth > stageHeight) ((stageWidth - stageHeight * ratio) / 2).coerceAtLeast(0f) else 0f

/**
 * The ground at a turned clip's sides, whose tap closes the viewer
 * (`ViewerVideo.md:45`). It lies under the transport, so a control over the
 * ground is still that control's, and takes taps alone, so a swipe down that
 * starts on it is still the stage's. Nothing is spoken for it: the X is the
 * control a screen reader leaves by.
 */
@Composable
private fun BoxScope.GroundBesideTheFrame(ratio: Float, onClose: () -> Unit) {
    val close by rememberUpdatedState(onClose)
    BoxWithConstraints(Modifier.matchParentSize()) {
        val ground = sideGround(maxWidth.value, maxHeight.value, ratio).dp
        if (ground > 0.dp) {
            for (side in listOf(Alignment.CenterStart, Alignment.CenterEnd)) {
                Box(
                    Modifier
                        .align(side)
                        .width(ground)
                        .fillMaxHeight()
                        .pointerInput(Unit) { detectTapGestures { close() } },
                )
            }
        }
    }
}

/**
 * THE STRIP SHOWS THE VIEWER'S BLACK WITH LIGHT ICONS WHILE IT STANDS
 * (`ViewerPicture.md:5`, `ViewerVideo.md:5`, `ViewerLandscape.md:11`; jakob
 * 2026-12-17, i; the system-bar law, `app/ui/SystemBars.kt`).
 *
 * The viewer DECLARES its dark ground the way the stream does
 * ([DeclareBarGround] with [BarGround.ForcedDark]): the declaration reaches the
 * one owner through the dialog's composition, so the app's root paints the
 * strip black and the owner gives the app window light icons; leaving the
 * composition is the whole of the return to the app theme's reading. The
 * viewer adds no paint of its own to the strip. Its window is separate, so it
 * keeps out of the way in three ways of its own:
 * - it does not DIM what is behind it — a dialog theme's
 *   `backgroundDimEnabled`, `FLAG_DIM_BEHIND` — which would darken the strip
 *   (developer.android.com/reference/android/view/WindowManager.LayoutParams#FLAG_DIM_BEHIND);
 * - below Android 15 a window paints its own `statusBarColor`, so the strip is
 *   made transparent the way `enableEdgeToEdge()` makes the app's
 *   (androidx.activity `EdgeToEdge`); from 15 on that colour has no effect;
 * - the focused window gives the bar its icon reading, so the viewer's window
 *   wears the declared ground's reading ([barAppearanceFor], the one map) —
 *   light icons on the black (`WindowInsetsControllerCompat
 *   .isAppearanceLightStatusBars`, developer.android.com/reference/androidx/core/view/WindowInsetsControllerCompat).
 *
 * The window is the dialog's own ([DialogWindowProvider], Compose's documented
 * handle on it).
 */
@Composable
private fun ShowTheViewersGroundInTheStrip() {
    DeclareBarGround(BarGround.ForcedDark)
    val window = (LocalView.current.parent as? DialogWindowProvider)?.window ?: return
    SideEffect {
        window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
        window.setDimAmount(0f)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) window.clearStatusBarPaint()
        val icons = barAppearanceFor(top = BarGround.ForcedDark, app = BarGround.ForcedDark)
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars =
            !icons.lightStatusIcons
    }
}

/**
 * The window's own paint in the status bar's strip, made transparent.
 * `statusBarColor` is deprecated at 35 precisely because edge-to-edge made it
 * inert; below 35 it is still painted, so the caller only comes here there.
 */
@Suppress("DEPRECATION")
private fun Window.clearStatusBarPaint() {
    statusBarColor = android.graphics.Color.TRANSPARENT
}

@Composable
private fun CloseButton(onClose: () -> Unit, modifier: Modifier, testTag: String) {
    val label = stringResource(R.string.designsystem_viewer_close)
    Box(
        modifier = modifier
            .size(TOUCH_TARGET_MIN)
            .clip(CircleShape)
            .clickable(onClick = onClose)
            .semantics { contentDescription = label }
            .testTag(testTag),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = Icons.Filled.Close,
            contentDescription = null,
            tint = MediaOverlay.BadgeInk,
            // A GLYPH OVER MEDIA TAKES A SHADOW, NEVER A PLATE (design-confirmed
            // 2026-09-18; `MediaViewer.jsx:195`, `filter:
            // drop-shadow(0 1px 3px rgba(0,0,0,0.6))`). `Modifier.dropShadow` is
            // Compose's CSS-parity shadow, stable since Compose 1.9
            // (developer.android.com/develop/ui/compose/graphics/draw/shadows):
            // unlike `Modifier.shadow`'s elevation model it needs no light
            // source, so it reads the same wherever the button sits on the
            // frame — and unlike a raw `android.graphics.RenderEffect` chain, it
            // is a Compose-Skia primitive with no minSdk floor. It shadows the
            // shape it is given rather than the glyph's own silhouette (CSS's
            // filter does the latter), so `CircleShape` is scoped to the icon's
            // own bounds, not the button's larger touch target, to keep the
            // shadow close to the drawn X rather than a wider disc.
            modifier = Modifier.dropShadow(shape = CircleShape, shadow = OVER_MEDIA_SHADOW),
        )
    }
}

const val VIEWER_TAG = "media_viewer"

/** The master spec, read back for `MediaViewerCloseShadowTest` (`internal` so
 * the test module's friend access can pin it against
 * `design/components/media/MediaViewer.jsx:195`). */
internal val OVER_MEDIA_SHADOW = Shadow(
    radius = 3.dp,
    offset = DpOffset(0.dp, 1.dp),
    color = Color.Black,
    alpha = 0.6f,
)

/** `padding: "8px"` around the X (`MediaViewer.jsx:175`), on top of whatever
 * the device's own bars take. */
private val CHROME_INSET = 8.dp

/** `var(--touch-target-min)` (`:187-188`), which is also Material's floor —
 * "touch targets should be at least 48 x 48 dp"
 * (developer.android.com/develop/ui/compose/accessibility). Controls drawn
 * smaller than this take `minimumInteractiveComponentSize` instead, which grows
 * the target without growing the glyph. */
private val TOUCH_TARGET_MIN = 48.dp

/** Four is far enough to read a face in a group shot without turning the
 * picture into pixels; one — the frame whole, the viewer's own promise — is the
 * zoom's own floor. */
private const val MAX_ZOOM = 4f

/** How far a drag has to travel downward before it is a dismiss rather than a
 * stray touch. Read per drag event, so it is a rate rather than a distance:
 * Compose reports the delta since the last frame and a deliberate flick clears
 * this comfortably while a resting thumb never does. */
private const val DISMISS_DRAG = 40f
