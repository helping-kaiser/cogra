import type { MetadataRoute } from "next";

import { STRIP_GROUND } from "@/lib/settings/status-bar";

/**
 * The web app manifest — what makes the app installable to a home screen
 * (Next's `manifest.ts` file convention; it serves `/manifest.webmanifest`
 * and links it from every page's head).
 *
 * It carries Chromium's install criteria (web.dev "What does it take to be
 * installable?"): a name, a 192px and a 512px icon, `start_url`, and a
 * standalone `display`, and the launch's two colours below. No service
 * worker: install no longer requires one.
 *
 * THE STATUS BAR TAKES THE APP'S GROUND: nothing is drawn under it, and its
 * colour follows the app's theme (`status-bar.ts`). While the app runs, the
 * page's theme-color meta carries that colour, and the meta overrides the
 * manifest (MDN, "Customize your app's theme and background colors"). The
 * manifest's `theme_color` is what Android uses before any page has run: with
 * `background_color` and the icon it makes the launch splash (web.dev, "Learn
 * PWA: Web app manifest"). The manifest cannot say light or dark (web.dev,
 * "Add a web app manifest"), so both members are the light theme's
 * `background` role, the strip and the splash one ground — pinned to
 * `design/tokens/scheme.json` through `status-bar.test.ts` and
 * `manifest.test.ts`.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "CoGra",
    short_name: "CoGra",
    description: "The CoGra web app.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // UPRIGHT, EVERY SCREEN (jakob 2026-12-22: "upright everywhere, viewer goes
    // fullscreen and turns"). The default orientation for the life of the app
    // (W3C Web App Manifest, `orientation`), which only the media viewer lifts
    // (`lib/ui2/media/viewer-fullscreen.ts`). `portrait-primary`, not
    // `portrait`: Chrome gives the latter to Android as the orientation that
    // still flips when the phone is held upside down.
    orientation: "portrait-primary",
    background_color: STRIP_GROUND.light,
    theme_color: STRIP_GROUND.light,
    icons: [
      // The tile (`icon.svg`, rounded) where a platform shows the icon as is.
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Android's adaptive launcher icon, full-bleed, for launchers that cut
      // their own shape — the installed web app wears the native app's icon.
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
