/* THE LANDING, A PHONE (round 89, jakob 2026-12-21, direction B "Your own
   steps"): the web's root for a signed-out visitor — who CoGra is, the doors,
   and the two ways onto a phone. A signed-in reader never sees it (B5); the
   app never carries it, and the installed web app opens signed out on
   `SignIn` (B3, L1).

   THE BOARD IS DRAWN WHOLE, top to foot, in a frame tall enough to show the
   page's scroll, as `Join` and History draw theirs. The first screen is its
   top 844: the doors and, for an iPhone and an Android phone, the whole
   install block stand there; with no device known the iPhone steps fall just
   below it (L7).

   THE `device` CHIP IS WHAT THE BROWSER REPORTS (N2, N3, L10): `any` (the
   default: every way drawn), `iphone`, `android`. It only reorders and hides
   (`LandingPage` in _shared.jsx), so every path renders in every value.

   REGISTERED under the `landing` prefix, with `LandingWide`: the wordmark,
   the walk, the title, the lead, the doors (`signInDoor`, `invite`,
   `browse`), the install block (`install` and its `title`, `ios`, `android`
   with their `label`s, the iPhone `steps`, the download `apk`, the `chrome`
   line), the intro cards' trail (`intro`) and the foot (`inviteOnly`,
   `about`). */
export const NODE = "landing";
export const FRAME = { width: 390, height: 1854 };
export const PROPS = { device: { editor: "enum", options: ["any", "iphone", "android"], default: "any" } };
export const VALS = `iosOrder: this.props.device === "iphone" ? "1" : "2", androidOrder: this.props.device === "iphone" ? "2" : "1", iosShown: this.props.device === "android" ? "none" : "flex", labelShown: this.props.device === "any" ? "block" : "none", chromeShown: this.props.device === "iphone" ? "none" : "block", apkGround: this.props.device === "iphone" ? "transparent" : "var(--surface)", apkPadding: this.props.device === "iphone" ? "9px 0" : "10px 16px", apkHeight: this.props.device === "iphone" ? "40px" : "48px"`;

export function Screen() {
  return <LandingPage />;
}
