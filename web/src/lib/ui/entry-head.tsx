"use client";

// THE ENTRY HEAD (design/components/brand/EntryHead.jsx): CoGra's own picture
// at the top of the entrance. FULL, on sign-in and the invite door: the walk
// still on the brand wash and the wordmark at its left, behind the header, the
// form on a sheet over its foot (`TaskPage entrance`). QUIET, on the join
// form: the walk growing out of the inviter's picture, which the form stands
// over the pick's empty place, on the plain ground.
//
// DECORATION: hidden from assistive technology whole, no control, no link, no
// registered node, and nothing in it moves. Both stills are the master's
// pinned data, held to it by entry-head.test.tsx.

import "./entry-head.css";

import { WalkStill } from "@/lib/ui/walk-drawing";
import type { WalkSteps } from "@/lib/ui/walk-geometry";
import { Wordmark } from "@/lib/ui/wordmark";

/** The full head's still, over a wash 390 by 300 on the board. */
export const ENTRY_WALK_FULL: WalkSteps = {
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
  reach: [],
  field: [
    [56.4, 384.6, 4.2, 1], [235.9, 579.5, 3.5], [76.9, 605.1, 4.5], [451.3, 71.8, 4.2],
    [759, 41, 3.8, 1], [543.6, 441, 3.1, 1], [984.6, 384.6, 4.5], [984.6, 184.6, 3.8],
    [384.6, 333.3, 3.1], [769.2, 605.1, 3.5, 1], [307.7, 46.2, 3.1, 1], [246.2, 359, 2.8],
  ],
};

/** The quiet head's still, 390 by 132 on the board; the pick is the picture's place. */
export const ENTRY_WALK_QUIET: WalkSteps = {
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
  reach: [],
  field: [
    [384.6, 35.9, 3.9, 1], [630.8, 35.9, 4.3], [912.8, 323.1, 4.3], [76.9, 328.2, 4.8, 1],
    [410.3, 328.2, 3.5], [610.3, 328.2, 3.5, 1], [51.3, 112.8, 3.9],
  ],
};

/** The wash's height, and where the sheet starts under the 48px header. */
export const ENTRY_FULL = { height: 300, sheetTop: 236 } as const;
/** The head's height, and the inviter's picture's top inside it. */
export const ENTRY_QUIET = { height: 132, pick: 56 } as const;

/**
 * Fills a positioned box, `ENTRY_FULL.height` tall, behind the header its
 * placer lifts over it.
 */
export function EntryHeadFull() {
  return (
    <div aria-hidden="true" className="cg-entry-wash absolute inset-0 overflow-hidden">
      <WalkStill steps={ENTRY_WALK_FULL} view={{ x: 0, y: 0, w: 1000, h: 769.2 }} dotScale={1.479} className="absolute inset-0" />
      <Wordmark className="absolute left-6 top-16" />
    </div>
  );
}

/**
 * Stands behind its placer's content, out to the screen's edges: the placer is
 * a positioned box that isolates, inside the 24px gutter, padded
 * `ENTRY_QUIET.pick` at its top so the picture lands on the pick's point.
 */
export function EntryHeadQuiet() {
  return (
    <div aria-hidden="true" className="absolute -inset-x-6 top-0 -z-10" style={{ height: ENTRY_QUIET.height }}>
      <WalkStill steps={ENTRY_WALK_QUIET} view={{ x: 0, y: 0, w: 1000, h: 338.5 }} dotScale={1.183} pick={false} className="absolute inset-0" />
      <Wordmark className="absolute left-6 top-1" />
    </div>
  );
}
