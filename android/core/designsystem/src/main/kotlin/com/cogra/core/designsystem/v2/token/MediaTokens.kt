package com.cogra.core.designsystem.v2.token

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/**
 * The three shapes a post's body may take (design/readme.md §13). One shape
 * governs the whole post; the framing inside it is per picture.
 *
 * [Tall] is also the cap design/readme.md §12 puts on any media that did not
 * come through this composer: a taller frame is fitted whole inside a 4:5
 * tile rather than cropped by the layout, because "the layout never decides
 * the author's crop".
 */
enum class MediaShape(val ratio: Float, val label: String) {
    Tall(4f / 5f, "Tall 4:5"),
    Square(1f, "Square 1:1"),
    Wide(1.91f, "Wide 1.91:1"),
}

/**
 * The fixed crop the avatar path takes (D13) — the profile's one image. It
 * reuses the post picker; only the shape and the mask differ.
 */
enum class AvatarShape(val ratio: Float) {
    /** Circle-masked on render; the stored bytes are the square. */
    Avatar(1f),
}

/**
 * The height cap a post's media obeys, and the pager that shows it
 * (`--media-max-height`, `--post-chrome-height` on the canonical boards).
 *
 * **A post fits the screen.** The cap is the viewport less the top safe
 * area, the bottom bar, and the *worst-case* non-media chrome — measured on
 * the heaviest post the system can produce (title, two-line caption,
 * opener, honesty marker, affordance row, padding). Budgeting for the
 * average ships a layout that fits four posts in five, and the fifth is the
 * one with something to say. A short post never reaches the cap; it is a
 * maximum, not a target, and a capped tile *fits* its frame rather than
 * cropping further to obey it.
 */
object MediaFrame {
    /** `--post-chrome-height`: the worst-case non-media chrome. */
    val PostChrome = 360.dp

    /** The floor of `max(180px, …)` — a cap can never squeeze past this. */
    val MinHeight = 180.dp

    /** A comment's pictures are an attachment, not a body: a tighter cap. */
    val CommentMaxHeight = 220.dp

    /** The pager's dot, and the SLOT it is centred in:
     * `const DOT_FULL = 6` (`MediaAttachment.jsx:339`). Slot and dot share the
     * size, which is what keeps the pitch fixed when a dot inside one shrinks. */
    val Dot = 6.dp

    /** `const DOT_EDGE = 4` (`:340`) — the one smaller size, worn by a window
     * edge with more of the set beyond it (item 67). */
    val DotEdge = 4.dp

    /** `gap:6px` between dots, `padding:8px 0 0` above the row. */
    val DotGap = 6.dp
    val DotRowTopPadding = 8.dp

    /** The row's ceiling: `const DOT_WINDOW = 7` (`:338`). */
    const val DOT_WINDOW = 7
}

/**
 * Colours that sit *on media* rather than on a theme surface.
 *
 * These are the one place a 2.0 component names a literal instead of reading
 * a role, and the reason is that they are not theme colours: a scrim over a
 * photograph has to stay legible against arbitrary pixels, in both themes, so
 * it cannot follow the surface. The values are read off the canvas boards
 * (`rgba(255,255,255,0.55)` crop rules).
 *
 * The disc/plate register — `MediaDisc`'s sound, play, and back controls,
 * and the thumbnail's cover/remove/duration badges
 * (`design/components/media/MediaAttachment.jsx:105`,
 * `design/components/compose/MediaThumb.jsx`) — is NOT here: it reads
 * `MaterialTheme.colorScheme.inverseSurface` / `.inverseOnSurface`
 * (`design/tokens/semantic.css`'s `--surface-snackbar`, itself
 * `var(--inverse-surface)`). That pair is deliberately the one Material role
 * designed to read against arbitrary media in both themes, so the plate
 * follows it rather than a literal scrim — jakob's F8 ruling (2026-09-17)
 * that Android and web draw the same plate.
 */
object MediaOverlay {
    /** The lighter scrim an upload ring rides — `rgba(0,0,0,0.35)`. */
    val UploadScrim = Color(0x59000000)

    /** Ink on a literal scrim (e.g. [UploadScrim]); white because the scrim
     * itself is not a theme surface. */
    val BadgeInk = Color(0xFFFFFFFF)

    /** The post crop's rule-of-thirds lines — `rgba(255,255,255,0.55)` (ComposeCrop.jsx:55). */
    val CropRule = Color(0x8CFFFFFF)

    /** What every crop dims outside its frame — `rgba(0,0,0,0.45)` (CropViewport.jsx, ComposeCrop.jsx). */
    val CropScrim = Color(0x73000000)

    /** The cover's and the circle's frame edge — `1px solid rgba(255,255,255,0.7)` (CropViewport.jsx:100). */
    val CropHairline = Color(0xB3FFFFFF)

    /** The unselected picker tile's ring. */
    val PickerRing = Color(0xFFFFFFFF)

    /**
     * The transport's own three values
     * (`design/components/media/VideoControls.jsx`).
     *
     * The play/pause plate is `rgba(0,0,0,0.35)` — the same scrim the upload
     * ring rides, named separately because the two would not move together.
     * The timeline's unplayed track is `rgba(255,255,255,0.32)` (`:122`), and
     * the wash under the bar is a gradient to `rgba(0,0,0,0.6)` (`:178`)
     * rather than a bar, "so nothing cuts the frame".
     */
    val TransportPlate = Color(0x59000000)
    val TimelineTrack = Color(0x52FFFFFF)
    val TransportWash = Color(0x99000000)

    /**
     * The stream's own values (`design/designs/canonical/screens/Reel.jsx`,
     * `ReelRail.jsx`, `ReelCaption.jsx`): its ground `#000`; the top wash from
     * `rgba(0,0,0,0.45)` and the bottom from `rgba(0,0,0,0.62)`, each to
     * clear (`Reel.jsx:120,125`); the plate a pill at `rgba(0,0,0,0.6)`
     * (`ReelRail.jsx:75`); the caption's text shadow `rgba(0,0,0,0.6)` at 4px
     * (`ReelCaption.jsx:65`) and the rail's `rgba(0,0,0,0.75)` at 6px (`:53`).
     */
    val StreamGround = Color(0xFF000000)
    val StreamWashTop = Color(0x73000000)
    val StreamWashBottom = Color(0x9E000000)
    val StreamPlate = Color(0x99000000)
    val StreamCaptionShadow = Color(0x99000000)
    val StreamRailShadow = Color(0xBF000000)
    val StreamInk = Color(0xFFFFFFFF)
}

/**
 * The sensitive veil (design/readme.md §9, D12).
 *
 * D12 rules the veil covers the post's whole body — media, text and
 * description together, as ONE state, with the title outside it. The blur
 * *treatment* is the part design/readme.md §12 still lists as open, so the
 * radius here is a deliberately gentle starting value rather than a settled
 * one.
 */
object Veil {
    /** Gentle enough to read as a veil, strong enough to defeat recognition. */
    val BlurRadius = 24.dp

    /**
     * The wash every veil face wears. design/readme.md §9 asks for "a neutral
     * wash of the standard scrim" and forbids `error` colouring, so this is an
     * alpha applied to the theme's own `scrim` role rather than a new colour.
     *
     * One expression, so the faces cannot drift apart: the boards' `WASH` is
     * `--scrim-dialog` at 55%, and `--scrim-dialog` is itself the `scrim` at
     * 50% — 0.275 of a scrim that is `#000000` in both themes
     * (`design/components/honesty/SensitiveVeil.jsx`, `tokens/semantic.css`).
     */
    const val ScrimAlpha = 0.275f

    /**
     * What covers the body where [androidx.compose.ui.draw.blur] cannot run.
     *
     * `Modifier.blur` is a no-op below API 31, and a veil that silently fails
     * to blur would publish exactly the content the reader asked not to see.
     * Below 31 the body is covered opaquely instead — less pretty, never
     * leaky. See [com.cogra.core.designsystem.v2.media.SensitiveVeil].
     */
    const val OpaqueFallbackAlpha = 0.97f
}
