// Holds the entry heads to their master, `design/components/brand/EntryHead.jsx`:
// the two stills dot for dot, the windows onto them, and the geometry a placer
// needs. That the heads are decoration is SignIn.md:99, InviteEntry.md:47 and
// Join.md:131.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ENTRY_FULL, ENTRY_QUIET, ENTRY_WALK_FULL, ENTRY_WALK_QUIET, EntryHeadFull, EntryHeadQuiet } from "./entry-head";
import { insideView } from "./walk-geometry";

const MASTER = readFileSync(join(process.cwd(), "..", "design", "components", "brand", "EntryHead.jsx"), "utf-8");

/** The master's plain data, read as it is written. */
const master = JSON.parse(
  JSON.stringify(
    runInNewContext(
      `${MASTER.slice(MASTER.indexOf("export const ENTRY_WALK_FULL"), MASTER.indexOf("export const ENTRY_SHEET")).replaceAll("export const", "const")}
      ({ ENTRY_WALK_FULL, ENTRY_WALK_QUIET, ENTRY_FULL, ENTRY_QUIET })`,
      {},
    ),
  ),
) as Record<string, object>;

/** The `<WalkDrawing …>` the master draws a still with. */
const drawnBy = (still: string) => MASTER.match(new RegExp(`<WalkDrawing steps=\\{${still}\\}[^>]*/>`))![0];

const HEADS = [
  { strength: "full", Head: EntryHeadFull, still: ENTRY_WALK_FULL, name: "ENTRY_WALK_FULL" },
  { strength: "quiet", Head: EntryHeadQuiet, still: ENTRY_WALK_QUIET, name: "ENTRY_WALK_QUIET" },
] as const;

describe("the entry head", () => {
  it("carries the master's two stills, dot for dot, and its geometry", () => {
    expect(ENTRY_WALK_FULL).toEqual({ ...master.ENTRY_WALK_FULL, reach: [] });
    expect(ENTRY_WALK_QUIET).toEqual({ ...master.ENTRY_WALK_QUIET, reach: [] });
    expect(ENTRY_FULL).toEqual(master.ENTRY_FULL);
    expect(ENTRY_QUIET).toEqual(master.ENTRY_QUIET);
  });

  it.each(HEADS)("$strength opens the master's window at its dot scale, every lit dot inside", ({ Head, still, name }) => {
    const { container } = render(<Head />);
    const svg = container.querySelector(".cg-walk svg")!;
    const written = drawnBy(name);
    const [x, y, w, h] = written.match(/view=\{\{ x: (\S+), y: (\S+), w: (\S+), h: (\S+) \}\}/)!.slice(1).map(Number);
    const k = Number(written.match(/dotScale=\{([0-9.]+)\}/)![1]);
    expect(svg).toHaveAttribute("viewBox", `${x} ${y} ${w} ${h}`);
    expect(svg).toHaveAttribute("preserveAspectRatio", "xMidYMid slice");
    const nearest = svg.querySelector('circle[fill="var(--walk-near)"]')!;
    expect(Number(nearest.getAttribute("r"))).toBeCloseTo(still.near[0]!.r * k, 5);
    for (const dot of [...still.near, ...still.second, ...still.third]) {
      expect(insideView({ x: x!, y: y!, w: w!, h: h! }, dot, dot.r * k - 6), `${dot.x},${dot.y}`).toBe(true);
    }
  });

  it("draws the pick on the wash, and leaves its place empty for the inviter's picture", () => {
    const pick = 'circle[fill="var(--walk-pick)"]';
    expect(render(<EntryHeadFull />).container.querySelectorAll(pick)).toHaveLength(1);
    expect(render(<EntryHeadQuiet />).container.querySelectorAll(pick)).toHaveLength(0);
  });

  it.each(HEADS)("$strength is decoration: hidden whole, no control, no link, no name", ({ Head }) => {
    const { container, queryByRole } = render(<Head />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(queryByRole("img")).toBeNull();
    expect(container.querySelector("a, button, [tabindex], [data-testid], .cg-walk-press, .cg-walk-reach")).toBeNull();
  });
});
