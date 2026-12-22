// The landing's walk and its one movement (Landing.md:37-45).

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { stubMatchMedia } from "@/test/match-media";
import { WalkDrawing, WIDE_QUERY } from "./walk-drawing";

const css = (name: string) => readFileSync(join(process.cwd(), "src", ...name.split("/")), "utf8");

afterEach(() => {
  vi.unstubAllGlobals();
});

function walk() {
  const { container } = render(<WalkDrawing node={{ path: "landing.walk" }} />);
  return {
    container,
    near: (i: number) => container.querySelector(`[data-near="${i}"]`)!,
    /** The near dots whose reach stands drawn out. */
    lit: () => [...container.querySelectorAll("[data-reach][data-lit]")].map((g) => Number(g.getAttribute("data-reach"))),
  };
}

describe("the walk", () => {
  it(":37 is hidden from assistive technology and takes no focus", () => {
    const { container } = walk();
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector("svg")).toHaveAttribute("focusable", "false");
    expect(container.querySelector("a, button, [tabindex], [role]")).toBeNull();
    expect(container).toHaveTextContent("");
  });

  it(":39 arrives with the walk drawn and every near dot's reach at rest", () => {
    const { container, lit } = walk();
    expect(lit()).toEqual([]);
    expect(container.querySelectorAll("[data-near]")).toHaveLength(4);
    // Pick to near, near to second, second to third: the board's nine trails.
    expect(container.querySelectorAll('svg > g:first-child > path[stroke^="var"]')).toHaveLength(9);
  });

  it(":41, :45 a pointer draws a near dot's reach in, and the one before withdraws", () => {
    const { near, lit } = walk();
    fireEvent.pointerEnter(near(1), { pointerType: "mouse" });
    expect(lit()).toEqual([1]);
    fireEvent.pointerEnter(near(2), { pointerType: "mouse" });
    expect(lit()).toEqual([2]);
    fireEvent.pointerLeave(near(2), { pointerType: "mouse" });
    expect(lit()).toEqual([2]);
  });

  it(":41 a tap draws it in, and a finger that only scrolls across does not", () => {
    const { near, lit } = walk();
    fireEvent.pointerEnter(near(0), { pointerType: "touch" });
    expect(lit()).toEqual([]);
    fireEvent.click(near(0));
    expect(lit()).toEqual([0]);
  });

  it("draws every reach through a mask of its own", () => {
    const { container } = walk();
    const masks = [...container.querySelectorAll("mask")].map((mask) => mask.id);
    expect(new Set(masks).size).toBe(masks.length);
    expect([...container.querySelectorAll("path[mask]")].map((path) => path.getAttribute("mask"))).toEqual(
      masks.map((id) => `url(#${id})`),
    );
  });

  it("opens the phone's window below 900px and the wide one from there, live", () => {
    const screen = stubMatchMedia();
    const { container } = walk();
    const view = () => container.querySelector("svg")!.getAttribute("viewBox");
    expect(view()).toBe("-172 130 1364 710");
    act(() => screen.flip(WIDE_QUERY, true));
    expect(view()).toBe("20 -145 960 1350");
  });

  // The durations are the law's (:41); reduced motion zeroes them (:43).
  it("moves at the law's durations, which reduced motion takes to nothing", () => {
    const rules = css("lib/ui/walk-drawing.css");
    const rule = (selector: string) => rules.slice(rules.indexOf(`${selector} {`)).split("}")[0]!;
    expect(rule(".cg-walk-reach[data-lit] .cg-walk-mask")).toContain("stroke-dashoffset var(--duration-medium-2)");
    expect(rule(".cg-walk-reach[data-lit] .cg-walk-mask-further")).toContain("transition-delay: var(--duration-short-4)");
    expect(rule("\n.cg-walk-mask")).toContain("stroke-dashoffset var(--duration-short-4)");
    // Every time in the sheet is one of the tokens, so none escapes the zeroing.
    expect(rules.replace(/\/\*[\s\S]*?\*\//g, "").match(/\b[1-9]\d*m?s\b/g)).toBeNull();
    const tokens = css("app/tokens-2.css");
    const still = tokens.slice(tokens.indexOf("@media (prefers-reduced-motion: reduce)")).split("}")[0]!;
    expect(still).toContain("--duration-medium-2: 0ms");
    expect(still).toContain("--duration-short-4: 0ms");
  });
});
