/* THE LANDING IN A WIDE WINDOW (round 89, jakob 2026-12-21, B4 "for now
   yes"): the one surface the tree draws wider than a phone. Everything
   behind its doors stays the phone column (readme §2, the desktop scope).

   THE BOARD IS WIDE, BECAUSE THE WINDOW IS THE STATE — the way
   `ComposeCropShort` is drawn at 672: a browser window 1440 wide, its first
   screen 900 high, drawn whole to the foot. The words stand on the left, the
   walk beside them to the window's edge; the install block names where to go
   (`Open cogra.me on your phone.`), marks the QR code's place and size
   beside that line (L3: the web build draws the real code), and shows the
   iPhone's and Android's ways side by side. The wide window is the same for
   every visitor: no device chip.

   NOTHING ELSE MOVES. Same words, same doors, same order as `Landing`, which
   stays the master. REGISTERED under the `landing` prefix: it rides that
   board's paths, plus the wide-only `install.open` and `install.qr`. */
export const NODE = "landing";
export const FRAME = { width: 1440, height: 1421 };

export function Screen() {
  return <LandingPage wide />;
}
