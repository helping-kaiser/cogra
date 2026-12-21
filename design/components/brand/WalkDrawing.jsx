import React from "react";

/* THE WALK: "Your feed follows your own steps", drawn as footpaths (the
   landing's drawing, direction B "Your own steps", jakob 2026-12-21). One
   orange dot — the pick, the same dot that sits in the mark's bowl — and
   dotted walks out of it: the near dots in `primary`, a softer second step,
   one olive third step, and a quiet field of dots standing around them.

   THE COMPOSITION IS DATA, NEVER GENERATED. A placement set (`steps`) pins
   every dot in a 1000 × 1000 field: the pick, the near dots, the second and
   third steps, the reach (what each near dot lights when it is pointed at;
   field-coloured at rest) and the field. The trails between them are drawn
   from those points by one rule — a gentle cubic with two turns, stopping
   short of both dots — so the same set always draws the same picture. A
   field dot is dropped where it would cross the drawing's edge, stand on a
   trail or crowd a dot the walk can light; that too follows from the set and
   the view. A reach dot the edge would cut is left out of the rest state the
   same way.

   THE VIEW IS THE PLACER'S. `view` is the window onto the field (a viewBox),
   `width` × `height` the box it fills, `dotScale` how much larger every dot
   and trail is drawn than its pinned radius (the phone draws them larger, so
   they read at a thumb's distance). Every lit dot stands wholly inside the
   view: a placer that cuts one picks another view (jakob 2026-12-21, L9: the
   phone's olive step stands inside its strip).

   WITHOUT ITS PICK. `pick={false}` draws the walks and leaves the pick's
   place empty, for a head where something else stands there — Join's walk
   grows out of the inviter's picture (jakob 2026-12-21, N7), the picture
   placed by the screen over the pick's point.

   DECORATION. The drawing is hidden from assistive technology and takes no
   focus (jakob 2026-12-21, L4): nothing a reader needs lives in it. On the
   landing it answers a pointer and a tap — a pointed near dot draws its
   reach in — and that movement is the motion table's one named exception
   (readme §6, *Motion*); a board draws the rest state, which is also what
   reduced motion keeps.

   COLOURS BY ROLE, light and dark: the pick `primary-container`, the near
   dots and their trails `primary`, the second step `secondary-container`
   (dark: `inverse-primary`, so it stays a warm step on the dark ground), the
   third `tertiary-container`, the field `surface-container-highest` and
   `outline-variant` (dark: `surface-container-high` and
   `surface-container-highest`). The trails are drawing, not borders: the
   hairline law (readme §6) governs a box's edge, not a dotted footpath. */

export const WALK_LANDING = {
  pick: { x: 392, y: 612, r: 21 },
  near: [
    { x: 226, y: 488, r: 10, bend: -0.22, wig: 0.1 },
    { x: 560, y: 352, r: 11, bend: 0.2, wig: -0.12 },
    { x: 702, y: 618, r: 9.5, bend: -0.18, wig: 0.16 },
    { x: 352, y: 812, r: 8.5, bend: 0.24, wig: -0.06 },
  ],
  second: [
    { from: 0, x: 118, y: 318, r: 8, bend: 0.22, wig: -0.1 },
    { from: 1, x: 724, y: 196, r: 8.5, bend: -0.2, wig: 0.12 },
    { from: 2, x: 872, y: 772, r: 7.5, bend: 0.18, wig: -0.14 },
    { from: 2, x: 840, y: 476, r: 6.5, bend: -0.14, wig: 0.08 },
  ],
  third: [{ from: 1, x: 900, y: 152, r: 5, bend: 0.24, wig: -0.1 }],
  reach: [
    [
      { x: 84, y: 590, r: 7, bend: 0.2, wig: -0.1, next: { x: 62, y: 742, r: 5, bend: -0.22, wig: 0.08 } },
      { x: 300, y: 300, r: 7.5, bend: -0.2, wig: 0.14, next: { x: 404, y: 178, r: 5, bend: 0.2, wig: -0.1 } },
    ],
    [
      { x: 648, y: 246, r: 7.5, bend: -0.22, wig: 0.1, next: { x: 816, y: 268, r: 5.5, bend: 0.2, wig: -0.12 } },
      { x: 714, y: 404, r: 6.5, bend: 0.2, wig: -0.1, next: null },
    ],
    [
      { x: 928, y: 610, r: 6.5, bend: 0.18, wig: -0.12, next: null },
      { x: 616, y: 846, r: 7.5, bend: -0.2, wig: 0.12, next: { x: 520, y: 950, r: 5, bend: 0.2, wig: -0.1 } },
    ],
    [
      { x: 166, y: 846, r: 7.5, bend: -0.2, wig: 0.1, next: { x: 86, y: 950, r: 5, bend: 0.18, wig: -0.1 } },
      { x: 420, y: 958, r: 6.5, bend: 0.22, wig: -0.12, next: null },
    ],
  ],
  /* [x, y, r, alt]: loose groups toward the corners, a sparse scatter between
     them, clearings around the walk; the outermost only show on the widest views. */
  field: [
    [40, 60, 4], [92, 26, 2.5, 1], [138, 108, 5], [66, 186, 3, 1],
    [262, 64, 2.5, 1], [338, 112, 3], [452, 34, 4, 1], [640, 46, 3],
    [800, 36, 5, 1], [858, 84, 3], [956, 52, 4], [1000, 196, 2.5, 1], [944, 268, 5],
    [1002, 420, 3.5], [968, 512, 2.5, 1],
    [960, 902, 5], [1012, 982, 3, 1], [896, 962, 4], [1040, 806, 2.5],
    [720, 984, 3, 1], [306, 1012, 4], [640, 1062, 2.5, 1],
    [36, 880, 4, 1], [24, 1004, 5], [128, 1062, 3], [204, 990, 2.5, 1],
    [478, 474, 2.5, 1], [612, 520, 3], [520, 728, 2.5, 1], [244, 654, 3], [806, 336, 2.5], [662, 258, 3, 1],
    [-40, 300, 4, 1], [-30, 620, 3], [1062, 640, 4, 1], [1080, 300, 3], [500, -36, 3.5, 1],
    [200, -44, 2.5], [880, -40, 3, 1], [780, 1112, 4], [400, 1110, 3, 1], [-50, 1080, 3],
  ],
};

const WALK_CSS = `
.cg-walk { --walk-pick: var(--primary-container); --walk-near: var(--primary); --walk-2: var(--secondary-container); --walk-3: var(--tertiary-container); --walk-field: var(--surface-container-highest); --walk-field-alt: var(--outline-variant); }
[data-theme="dark"] .cg-walk { --walk-2: var(--inverse-primary); --walk-field: var(--surface-container-high); --walk-field-alt: var(--surface-container-highest); }
`;

const f1 = (v) => v.toFixed(1);

/* A trail from a to b: a cubic with two turns, `bend` the first and `wig` the
   second (an S when their signs differ), stopping `gap` short of both dots. */
function trailPath(a, b, bend, gap, wig = 0) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const s = { x: a.x + ux * (a.r + gap), y: a.y + uy * (a.r + gap) };
  const e = { x: b.x - ux * (b.r + gap), y: b.y - uy * (b.r + gap) };
  const c1x = s.x + (e.x - s.x) / 3 - uy * bend * len;
  const c1y = s.y + (e.y - s.y) / 3 + ux * bend * len;
  const c2x = s.x + (2 * (e.x - s.x)) / 3 - uy * wig * len;
  const c2y = s.y + (2 * (e.y - s.y)) / 3 + ux * wig * len;
  return `M${f1(s.x)} ${f1(s.y)} C${f1(c1x)} ${f1(c1y)} ${f1(c2x)} ${f1(c2y)} ${f1(e.x)} ${f1(e.y)}`;
}

/* Every segment the walk has or can grow, as [from, to, bend, wig]. */
function segments(steps) {
  const segs = [];
  steps.near.forEach((n) => segs.push([steps.pick, n, n.bend, n.wig]));
  steps.second.forEach((s) => segs.push([steps.near[s.from], s, s.bend, s.wig]));
  steps.third.forEach((s) => {
    const from = steps.second.find((q) => q.from === s.from);
    if (from) segs.push([from, s, s.bend, s.wig]);
  });
  (steps.reach ?? []).forEach((list, i) =>
    list.forEach((s) => {
      segs.push([steps.near[i], s, s.bend, s.wig]);
      if (s.next) segs.push([s, s.next, s.next.bend, s.next.wig]);
    }),
  );
  return segs;
}

/* Points along every trail, for the field's clearings. */
function walkPoints(steps) {
  const pts = [];
  for (const [a, b, bend, wig] of segments(steps)) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    const c1 = { x: a.x + dx / 3 - uy * bend * len, y: a.y + dy / 3 + ux * bend * len };
    const c2 = { x: a.x + (2 * dx) / 3 - uy * wig * len, y: a.y + (2 * dy) / 3 + ux * wig * len };
    for (let i = 0; i <= 20; i += 1) {
      const t = i / 20;
      const u = 1 - t;
      pts.push({
        x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
        y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
      });
    }
  }
  return pts;
}

export function WalkDrawing({ steps = WALK_LANDING, view, width, height, dotScale = 1, pick = true, node, style }) {
  const k = dotScale;
  const v = view ?? { x: 0, y: 0, w: 1000, h: 1000 };
  const sr = (d) => ({ x: d.x, y: d.y, r: d.r * k });
  const lit = [steps.pick, ...steps.near, ...steps.second, ...steps.third];
  const reachDots = [];
  (steps.reach ?? []).forEach((list) =>
    list.forEach((s) => {
      reachDots.push(s);
      if (s.next) reachDots.push(s.next);
    }),
  );
  const pts = walkPoints(steps);
  const clear = (p) =>
    pts.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 44) &&
    [...lit, ...reachDots].every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 64);
  const edge = 6;
  const inside = (p, r) => p.x - r >= v.x + edge && p.x + r <= v.x + v.w - edge && p.y - r >= v.y + edge && p.y + r <= v.y + v.h - edge;
  const field = (steps.field ?? [])
    .map(([x, y, r, alt]) => ({ x, y, r, alt: !!alt }))
    .filter((p) => inside(p, p.r * k) && clear(p));
  const fromOf = (s) => steps.second.find((q) => q.from === s.from);

  return (
    <div className="cg-walk" aria-hidden="true" style={{ width, height, flex: "none", ...style }} data-node={node}>
      <style dangerouslySetInnerHTML={{ __html: WALK_CSS }} />
      <svg viewBox={`${f1(v.x)} ${f1(v.y)} ${f1(v.w)} ${f1(v.h)}`} preserveAspectRatio="xMidYMid slice" width="100%" height="100%" focusable="false" style={{ display: "block" }}>
        <g fill="none" strokeLinecap="round">
          {steps.near.map((n, i) => (
            <path key={`t1-${i}`} d={trailPath(sr(steps.pick), sr(n), n.bend, 14 * k, n.wig)} stroke="var(--walk-near)" strokeWidth={f1(5.2 * k)} strokeDasharray={`0 ${f1(13 * k)}`} />
          ))}
          {steps.second.map((s, i) => (
            <path key={`t2-${i}`} d={trailPath(sr(steps.near[s.from]), sr(s), s.bend, 12 * k, s.wig)} stroke="var(--walk-2)" strokeWidth={f1(4 * k)} strokeDasharray={`0 ${f1(11 * k)}`} />
          ))}
          {steps.third.map((s, i) =>
            fromOf(s) ? (
              <path key={`t3-${i}`} d={trailPath(sr(fromOf(s)), sr(s), s.bend, 10 * k, s.wig)} stroke="var(--walk-3)" strokeWidth={f1(3.2 * k)} strokeDasharray={`0 ${f1(10 * k)}`} />
            ) : null,
          )}
        </g>
        <g>
          {field.map((p, i) => (
            <circle key={`f-${i}`} cx={p.x} cy={p.y} r={f1(p.r * k)} fill={p.alt ? "var(--walk-field-alt)" : "var(--walk-field)"} />
          ))}
          {(steps.reach ?? []).flatMap((list, i) =>
            list.flatMap((s, j) => [
              inside(s, s.r * k) ? <circle key={`r-${i}-${j}`} cx={s.x} cy={s.y} r={f1(s.r * k)} fill="var(--walk-field)" /> : null,
              s.next && inside(s.next, s.next.r * k) ? <circle key={`rn-${i}-${j}`} cx={s.next.x} cy={s.next.y} r={f1(s.next.r * k)} fill="var(--walk-field-alt)" /> : null,
            ]),
          )}
          {steps.second.map((s, i) => (
            <circle key={`d2-${i}`} cx={s.x} cy={s.y} r={f1(s.r * k)} fill="var(--walk-2)" />
          ))}
          {steps.third.map((s, i) => (
            <circle key={`d3-${i}`} cx={s.x} cy={s.y} r={f1(s.r * k)} fill="var(--walk-3)" />
          ))}
          {steps.near.map((n, i) => (
            <circle key={`d1-${i}`} cx={n.x} cy={n.y} r={f1(n.r * k)} fill="var(--walk-near)" />
          ))}
          {pick && <circle cx={steps.pick.x} cy={steps.pick.y} r={f1(steps.pick.r * k)} fill="var(--walk-pick)" />}
        </g>
      </svg>
    </div>
  );
}
