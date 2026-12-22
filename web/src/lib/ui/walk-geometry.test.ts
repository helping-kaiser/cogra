// @vitest-environment node
// Holds the ported walk to its master, `design/components/brand/WalkDrawing.jsx`:
// the placement set dot for dot, and the trail rule by running the master's own
// functions over the same dots.

import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

import { fieldDots, insideView, trailPath, WALK_LANDING, type WalkDot, type WalkSteps } from "./walk-geometry";
import { WALK_PHONE, WALK_WIDE } from "./walk-drawing";

const MASTER = readFileSync(
  new URL("../../../../design/components/brand/WalkDrawing.jsx", import.meta.url),
  "utf-8",
);
const BOARD = readFileSync(
  new URL("../../../../design/designs/canonical/screens/_shared.jsx", import.meta.url),
  "utf-8",
);

type Trail = [{ x: number; y: number; r: number }, WalkDot, number, number];
type Point = { x: number; y: number };

/** The master's plain part, everything above its component, run as it is written. */
const master = runInNewContext(
  `${MASTER.slice(MASTER.indexOf("export const WALK_LANDING"), MASTER.indexOf("export function WalkDrawing"))
    .replace("export const", "const")}
  ({ WALK_LANDING, trailPath, segments, walkPoints })`,
  // The master's own Math and String, so the numbers are formatted alike.
  {},
) as {
  WALK_LANDING: WalkSteps;
  trailPath: (a: object, b: object, bend: number, gap: number, wig: number) => string;
  segments: (steps: object) => Trail[];
  walkPoints: (steps: object) => Point[];
};

/** Plain data out of the other realm, whose arrays are not this one's. */
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const lit = [WALK_LANDING.pick, ...WALK_LANDING.near, ...WALK_LANDING.second, ...WALK_LANDING.third];

describe("the walk's geometry", () => {
  it("carries the master's placement set, dot for dot", () => {
    expect(plain(WALK_LANDING)).toEqual(plain(master.WALK_LANDING));
  });

  it("draws every trail the master draws, path for path", () => {
    const trails = master.segments(master.WALK_LANDING);
    expect(trails).toHaveLength(22);
    for (const [from, to, bend, wig] of trails) {
      expect(trailPath(from, to, bend, 12, wig)).toBe(master.trailPath(from, to, bend, 12, wig));
    }
  });

  it.each([
    ["LANDING_WALK_PHONE", WALK_PHONE],
    ["LANDING_WALK_WIDE", WALK_WIDE],
  ] as const)("opens %s's window where the board opens it, every lit dot inside", (name, placed) => {
    const board = BOARD.match(new RegExp(`const ${name} = \\{ view: (\\{[^}]*\\}).*dotScale: ([0-9.]+) \\}`))!;
    expect(placed.view).toEqual(plain(runInNewContext(`(${board[1]})`)));
    expect(placed.dotScale).toBe(Number(board[2]));
    for (const dot of lit) {
      expect(insideView(placed.view, dot, dot.r * placed.dotScale - 6), `${dot.x},${dot.y}`).toBe(true);
    }
  });

  it.each([WALK_PHONE, WALK_WIDE])("drops the field dots the master drops", ({ view, dotScale }) => {
    const along = master.walkPoints(master.WALK_LANDING);
    const reach = WALK_LANDING.reach.flat().flatMap((step) => (step.next === null ? [step] : [step, step.next]));
    const far = (points: readonly Point[], x: number, y: number, distance: number) =>
      points.every((point) => Math.hypot(point.x - x, point.y - y) > distance);
    const expected = WALK_LANDING.field.filter(
      ([x, y, r]) =>
        x - r * dotScale >= view.x + 6 &&
        x + r * dotScale <= view.x + view.w - 6 &&
        y - r * dotScale >= view.y + 6 &&
        y + r * dotScale <= view.y + view.h - 6 &&
        far(along, x, y, 44) &&
        far([...lit, ...reach], x, y, 64),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(fieldDots(WALK_LANDING, view, dotScale).map((dot) => [dot.x, dot.y])).toEqual(
      expected.map(([x, y]) => [x, y]),
    );
  });
});
