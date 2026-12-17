// THE STATUS BAR'S STRIP IS THE APP'S GROUND (jakob 2026-12-17: "we respect
// the safespace by not drawing images and stuff below it but we change its
// color depending on the theme of the app/webapp"; the Android twin is the
// system-bar law at the head of `android/app/.../ui/SystemBars.kt`). Nothing
// the page lays out runs under the strip; the strip only takes a colour:
//
// - the page's own `background` role for the theme the APP paints — the
//   `data-theme` the reader chose in Settings, else the device's
//   `prefers-color-scheme` (Auto), exactly as `globals.css` decides the
//   page's own ground;
// - while a top-most surface that paints a dark ground of its own stands (the
//   stream, Reel.md: "the system status strip shows the stream's dark ground
//   with light icons while the stream stands"; the full-screen media viewer,
//   ViewerPicture.md:5 and its two siblings), that ground, given back when
//   it leaves.
//
// THE MECHANISM IS ONE `<meta name="theme-color">`. On a phone its colour is
// applied to the status bar, and it overrides the manifest's `theme_color`
// when both are set (MDN, "Customize your app's theme and background
// colors"; web.dev "Learn PWA: Web app manifest"). The HTML Standard re-runs
// the theme-colour algorithm whenever a theme-color meta's `content`
// changes, so a script write is the documented way to change it live
// (html.spec.whatwg.org, "Standard metadata names: theme-color"). The meta is
// the head script's (`theme-boot.ts`), written before the first paint, and
// `StatusBarSync` keeps it in step; Next's `viewport.themeColor` cannot carry
// it, because the chosen theme lives in `localStorage`, which the server never
// sees. Chrome chooses the icons' light or dark reading itself.

/**
 * The page's `background` role per theme — pinned to `design/tokens/scheme.json`
 * by `status-bar.test.ts`, never trusted as a transcription.
 */
export const STRIP_GROUND = { light: "#fff8f6", dark: "#151312" } as const;

/**
 * The stream's and the media viewer's ground: one black (`ReelFrame`,
 * `MediaViewer.jsx`; the Android twin's `StreamOverlay.Ground`). Both paint
 * it from here, so the strip and the ground under it are one value.
 */
export const STREAM_GROUND = "#000000";

/** The stream's route: a document opened on it paints its first frame dark. */
export const STREAM_PATH_PREFIX = "/reel/";

export type PaintedTheme = keyof typeof STRIP_GROUND;

/**
 * The strip's colour: a declared dark surface's ground while one stands, else
 * the page's ground for the theme the app paints.
 */
export function stripColour(theme: PaintedTheme, forcedDark: boolean): string {
  return forcedDark ? STREAM_GROUND : STRIP_GROUND[theme];
}

/**
 * The theme the document paints, read where `globals.css` reads it: a chosen
 * `data-theme` wins, else the device's preference.
 */
export function paintedTheme(root: HTMLElement = document.documentElement): PaintedTheme {
  const chosen = root.dataset.theme;
  if (chosen === "light" || chosen === "dark") return chosen;
  return window.matchMedia(DEVICE_DARK).matches ? "dark" : "light";
}

/** The query Auto follows (`globals.css`). */
export const DEVICE_DARK = "(prefers-color-scheme: dark)";

// THE FORCED-DARK DECLARATIONS: a surface declares while it stands and
// releases when it unmounts, so every way of leaving — back, a door, a
// hand-on to another page — gives the strip back. A count, so two declarers
// overlapping across a transition never hand the strip back early.
let declarations = 0;
const listeners = new Set<() => void>();

/** Declares a dark ground over the strip; the returned function releases it. */
export function declareForcedDark(): () => void {
  declarations += 1;
  notify();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    declarations -= 1;
    notify();
  };
}

export function isForcedDark(): boolean {
  return declarations > 0;
}

export function subscribeForcedDark(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of listeners) listener();
}

/**
 * Writes the strip's colour into the document's theme-color meta, making the
 * meta if the document has none (a whole-document re-render keeps only the
 * stylesheets a script inserted — react.dev, "React 19", hydration).
 */
export function applyStrip(colour: string, doc: Document = document) {
  let meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta === null) {
    meta = doc.createElement("meta");
    meta.name = "theme-color";
    doc.head.appendChild(meta);
  }
  if (meta.content !== colour) meta.content = colour;
}
