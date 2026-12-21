import React from "react";
import { WalkDrawing } from "./WalkDrawing.jsx";
import { Wordmark } from "./Wordmark.jsx";

/* THE ENTRY HEAD: CoGra's own picture at the top of the entrance (jakob
   2026-12-21, N6 and N7; the look the sign-in draft drew), so the doors in
   read as CoGra and not as a bare form. Two strengths, one per kind of
   screen:

   FULL, on `Sign in` and `Enter your invite` (N6): the upper part of the
   screen on the brand wash, the walk standing still on it and the wordmark
   at its left; the screen's header stands over it, and the form follows on
   a sheet laid over the wash's foot (`ENTRY_SHEET`). The wash is the
   screen's one wash, a full-bleed region and never a card fill (readme §6,
   *The entrance wears the wash*); the field's dots take one step more on it
   so they are still felt.

   QUIET, on `Join` (N6, N7): the wordmark at the head's top left and the
   walk growing out of the inviter's picture, on the plain ground. The walk
   is drawn without its pick (`WalkDrawing pick={false}`): the screen stands
   the picture over the pick's point, the centre of the head's width,
   `ENTRY_QUIET.pick` from its top.

   DECORATION (jakob 2026-12-21, L4): the head is hidden from assistive
   technology, holds no control and no words a reader needs, and the
   wordmark in it is no link. It carries no `data-node`: it names nothing,
   and it never wraps a named element, so no registered path moves under it.

   ONE WORDMARK SIZE, 32px (L12). Both stills are pinned data, the sign-in
   draft's own two compositions set into the walk's 1000-wide field: the
   head is 1000 field units wide at 390, so a phone narrower than that
   slices the drawing's sides evenly and every lit dot stays inside down to
   360. Nothing on a board moves (readme §6, *Motion*). */

/* The full head's still: the draft's, drawn over a 390 × 300 wash. */
export const ENTRY_WALK_FULL = {
  pick: { x: 697.4, y: 384.6, r: 22.5 },
  near: [
    { x: 502.6, y: 307.7, r: 11.3, bend: -0.22, wig: 0.1 },
    { x: 835.9, y: 205.1, r: 12.1, bend: 0.2, wig: -0.12 },
    { x: 902.6, y: 502.6, r: 10.4, bend: -0.18, wig: 0.16 },
    { x: 605.1, y: 548.7, r: 9.5, bend: 0.24, wig: -0.06 },
  ],
  second: [
    { from: 0, x: 323.1, y: 430.8, r: 8.7, bend: 0.22, wig: -0.1 },
    { from: 1, x: 928.2, y: 56.4, r: 8.7, bend: -0.2, wig: 0.12 },
    { from: 1, x: 605.1, y: 112.8, r: 6.9, bend: 0.18, wig: -0.14 },
    { from: 3, x: 389.7, y: 569.2, r: 7.8, bend: -0.14, wig: 0.08 },
  ],
  third: [{ from: 0, x: 148.7, y: 512.8, r: 5.5, bend: 0.24, wig: -0.1 }],
  field: [
    [56.4, 384.6, 4.2, 1], [235.9, 579.5, 3.5], [76.9, 605.1, 4.5], [451.3, 71.8, 4.2],
    [759, 41, 3.8, 1], [543.6, 441, 3.1, 1], [984.6, 384.6, 4.5], [984.6, 184.6, 3.8],
    [384.6, 333.3, 3.1], [769.2, 605.1, 3.5, 1], [307.7, 46.2, 3.1, 1], [246.2, 359, 2.8],
  ],
};

/* The quiet head's still: the draft's Join head, 390 × 132; the pick is the
   inviter's picture's place (its radius the picture's 32px). */
export const ENTRY_WALK_QUIET = {
  pick: { x: 500, y: 225.6, r: 69.3 },
  near: [
    { x: 246.2, y: 164.1, r: 10.8, bend: 0.2, wig: -0.1 },
    { x: 769.2, y: 128.2, r: 11.9, bend: -0.2, wig: 0.12 },
    { x: 784.6, y: 307.7, r: 9.8, bend: 0.16, wig: -0.1 },
    { x: 282.1, y: 312.8, r: 9.1, bend: -0.18, wig: 0.1 },
  ],
  second: [
    { from: 0, x: 102.6, y: 235.9, r: 7.8, bend: -0.2, wig: 0.1 },
    { from: 1, x: 928.2, y: 205.1, r: 8.2, bend: 0.18, wig: -0.12 },
  ],
  third: [{ from: 1, x: 846.2, y: 30.8, r: 5.6, bend: -0.2, wig: 0.1 }],
  field: [
    [384.6, 35.9, 3.9, 1], [630.8, 35.9, 4.3], [912.8, 323.1, 4.3], [76.9, 328.2, 4.8, 1],
    [410.3, 328.2, 3.5], [610.3, 328.2, 3.5, 1], [51.3, 112.8, 3.9],
  ],
};

/* The geometry a placer needs. FULL: the wash's height, and where the sheet
   starts under the 48px header (the sheet overlaps the wash's foot by 16, so
   its rounded corners stand on the wash). QUIET: the head's height and the
   inviter's picture's top inside it. */
export const ENTRY_FULL = { height: 300, sheetTop: 236 };
export const ENTRY_QUIET = { height: 132, pick: 56 };

/* The fuller look's form: the screen's own body, laid on `surface` as a
   sheet with the extra-large top corners (`BottomSheet`'s), its own 24px
   inset, over the wash's foot. The board keeps every element, word and size
   inside it; only the body's ground and place change. */
export const ENTRY_SHEET = {
  position: "relative",
  marginTop: ENTRY_FULL.sheetTop,
  flex: 1,
  display: "flex",
  flexDirection: "column",
  padding: "24px 24px 32px",
  overflow: "hidden",
  background: "var(--surface)",
  borderRadius: "var(--radius-extra-large) var(--radius-extra-large) 0 0",
};

const HEAD_CSS = `
.cg-entry-wash .cg-walk { --walk-field: var(--surface-container-high); --walk-field-alt: var(--surface-container-high); }
[data-theme="dark"] .cg-entry-wash .cg-walk { --walk-field: var(--surface-variant); --walk-field-alt: var(--surface-variant); }
`;

export function EntryHead({ strength = "full" }) {
  if (strength === "quiet") {
    /* Stands behind its placer's content: the placer is a positioned box
       that isolates (`position: relative; isolation: isolate`), padded
       `ENTRY_QUIET.pick` at its top so the picture lands on the pick's
       point; the head reaches 24px past it on each side, to the screen's
       edges. */
    return (
      <div aria-hidden="true" style={{ position: "absolute", top: 0, left: -24, right: -24, height: ENTRY_QUIET.height, zIndex: -1 }}>
        <WalkDrawing steps={ENTRY_WALK_QUIET} view={{ x: 0, y: 0, w: 1000, h: 338.5 }} width="100%" height={ENTRY_QUIET.height} dotScale={1.183} pick={false} />
        <Wordmark size={32} style={{ position: "absolute", left: 24, top: 4 }} />
      </div>
    );
  }
  /* Stands at the screen's top, behind the header: the placer lifts the
     header over it (a positioned box) and lays `ENTRY_SHEET` after it. */
  return (
    <div className="cg-entry-wash" aria-hidden="true" style={{ position: "absolute", top: 0, left: 0, right: 0, height: ENTRY_FULL.height, background: "var(--surface-hero)", overflow: "hidden" }}>
      <style dangerouslySetInnerHTML={{ __html: HEAD_CSS }} />
      <WalkDrawing steps={ENTRY_WALK_FULL} view={{ x: 0, y: 0, w: 1000, h: 769.2 }} width="100%" height={ENTRY_FULL.height} dotScale={1.479} />
      <Wordmark size={32} style={{ position: "absolute", left: 24, top: 64 }} />
    </div>
  );
}
