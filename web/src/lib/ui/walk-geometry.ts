// THE WALK'S GEOMETRY (design/components/brand/WalkDrawing.jsx): the landing's
// placement set and the one rule every trail is drawn by. The set is the
// master's, dot for dot, and walk-geometry.test.ts holds both to it: a
// composition is data, never generated and never redrawn here.

export type WalkDot = {
  readonly x: number;
  readonly y: number;
  /** The pinned radius, in field units; drawn at `r * dotScale`. */
  readonly r: number;
  /** The trail's first turn into this dot. */
  readonly bend: number;
  /** The trail's second turn: an S where its sign differs from `bend`. */
  readonly wig: number;
};

/** What a near dot reaches when it is pointed at: a step, and for some a step further. */
export type ReachStep = WalkDot & { readonly next: WalkDot | null };

type Point = Pick<WalkDot, "x" | "y">;
type Disc = Pick<WalkDot, "x" | "y" | "r">;

export type WalkSteps = {
  readonly pick: Disc;
  readonly near: readonly WalkDot[];
  /** `from` is the near dot each second step hangs off. */
  readonly second: readonly (WalkDot & { readonly from: number })[];
  /** `from` names the near dot whose second step leads here. */
  readonly third: readonly (WalkDot & { readonly from: number })[];
  /** One list per near dot. */
  readonly reach: readonly (readonly ReachStep[])[];
  /** The quiet field: x, y, r, and 1 for the fainter ink. */
  readonly field: readonly (readonly [number, number, number, 1?])[];
};

/** The window onto the 1000 by 1000 field. */
export type WalkView = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

/** The landing's composition (jakob 2026-12-21, direction B). */
export const WALK_LANDING: WalkSteps = {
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

const f1 = (value: number): string => value.toFixed(1);

/**
 * A trail from `a` to `b`: a cubic with two turns, `bend` the first and `wig`
 * the second, stopping `gap` short of both dots.
 */
export function trailPath(a: Disc, b: Disc, bend: number, gap: number, wig: number): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  const start = { x: a.x + ux * (a.r + gap), y: a.y + uy * (a.r + gap) };
  const end = { x: b.x - ux * (b.r + gap), y: b.y - uy * (b.r + gap) };
  const turn = (part: number, lean: number): Point => ({
    x: start.x + (part * (end.x - start.x)) / 3 - uy * lean * length,
    y: start.y + (part * (end.y - start.y)) / 3 + ux * lean * length,
  });
  const c1 = turn(1, bend);
  const c2 = turn(2, wig);
  return `M${f1(start.x)} ${f1(start.y)} C${f1(c1.x)} ${f1(c1.y)} ${f1(c2.x)} ${f1(c2.y)} ${f1(end.x)} ${f1(end.y)}`;
}

/** The second step a third step grows out of. */
export function thirdFrom(steps: WalkSteps, third: { readonly from: number }): WalkDot {
  const from = steps.second.find((second) => second.from === third.from);
  if (from === undefined) throw new Error(`no second step leads from near dot ${third.from}`);
  return from;
}

/** Every trail the walk has or can grow. */
function trails(steps: WalkSteps): [from: Point, to: WalkDot][] {
  return [
    ...steps.near.map((dot): [Point, WalkDot] => [steps.pick, dot]),
    ...steps.second.map((dot): [Point, WalkDot] => [steps.near[dot.from]!, dot]),
    ...steps.third.map((dot): [Point, WalkDot] => [thirdFrom(steps, dot), dot]),
    ...steps.reach.flatMap((list, i) =>
      list.flatMap((step): [Point, WalkDot][] => [
        [steps.near[i]!, step],
        ...(step.next === null ? [] : [[step, step.next] as [Point, WalkDot]]),
      ]),
    ),
  ];
}

/** Points along every trail, for the field's clearings. */
function trailPoints(steps: WalkSteps): Point[] {
  return trails(steps).flatMap(([a, b]) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    // The unit normal times the length is the trail's own normal.
    const c1 = { x: a.x + dx / 3 - dy * b.bend, y: a.y + dy / 3 + dx * b.bend };
    const c2 = { x: a.x + (2 * dx) / 3 - dy * b.wig, y: a.y + (2 * dy) / 3 + dx * b.wig };
    return Array.from({ length: 21 }, (_, i) => {
      const t = i / 20;
      const u = 1 - t;
      const along = (axis: "x" | "y") =>
        u * u * u * a[axis] + 3 * u * u * t * c1[axis] + 3 * u * t * t * c2[axis] + t * t * t * b[axis];
      return { x: along("x"), y: along("y") };
    });
  });
}

/** Whether a dot stands wholly inside the view, clear of its edge. */
export function insideView(view: WalkView, dot: Point, radius: number): boolean {
  const reach = radius + 6;
  return (
    dot.x - reach >= view.x &&
    dot.x + reach <= view.x + view.w &&
    dot.y - reach >= view.y &&
    dot.y + reach <= view.y + view.h
  );
}

export type FieldDot = Disc & { readonly faint: boolean };

/**
 * The field dots a view draws: never one its edge would cut, on a trail, or
 * crowding a dot the walk can light.
 */
export function fieldDots(steps: WalkSteps, view: WalkView, dotScale: number): FieldDot[] {
  const along = trailPoints(steps);
  const lit: Point[] = [
    steps.pick,
    ...steps.near,
    ...steps.second,
    ...steps.third,
    ...steps.reach.flat().flatMap((step) => (step.next === null ? [step] : [step, step.next])),
  ];
  const clearOf = (points: readonly Point[], dot: Point, distance: number) =>
    points.every((point) => Math.hypot(point.x - dot.x, point.y - dot.y) > distance);
  return steps.field
    .map(([x, y, r, faint]) => ({ x, y, r, faint: faint === 1 }))
    .filter((dot) => insideView(view, dot, dot.r * dotScale) && clearOf(along, dot, 44) && clearOf(lit, dot, 64));
}
