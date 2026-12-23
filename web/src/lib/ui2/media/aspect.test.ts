// @vitest-environment node
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";

import {
  cssRatio,
  fitFor,
  FULL_HEIGHT,
  nearestPostShape,
  parseAspectRatio,
  PORTRAIT_CAP,
  POST_SHAPES,
  POST_SHAPE_ORDER,
  tileRatio,
} from "./aspect";

describe("post shapes", () => {
  it("offers exactly the three ruled shapes, in the order the crop screen draws them", () => {
    expect(POST_SHAPE_ORDER).toEqual(["tall", "square", "wide"]);
    expect(Object.keys(POST_SHAPES).sort()).toEqual(["square", "tall", "wide"]);
  });

  it("labels them as the canvas does", () => {
    expect(POST_SHAPES.tall.label).toBe("Tall 4:5");
    expect(POST_SHAPES.square.label).toBe("Square 1:1");
    expect(POST_SHAPES.wide.label).toBe("Wide 1.91:1");
  });

  it("makes 4:5 the tallest shape, which is what bounds the card's height", () => {
    const ratios = POST_SHAPE_ORDER.map((shape) => POST_SHAPES[shape].ratio);
    expect(Math.min(...ratios)).toBe(PORTRAIT_CAP);
  });
});

describe("tileRatio", () => {
  it("reserves the source's own ratio when it is inside the cap", () => {
    expect(tileRatio(16 / 9)).toBeCloseTo(16 / 9);
    expect(tileRatio(1)).toBe(1);
    expect(tileRatio(4 / 5)).toBeCloseTo(4 / 5);
  });

  it("caps a taller frame at 4:5 rather than letting it eat the screen", () => {
    // 9:16, 2:3, 3:4 — all taller than the cap.
    expect(tileRatio(9 / 16)).toBe(PORTRAIT_CAP);
    expect(tileRatio(2 / 3)).toBe(PORTRAIT_CAP);
    expect(tileRatio(3 / 4)).toBe(PORTRAIT_CAP);
  });

  it("falls back to a square when the server has not probed the asset yet", () => {
    expect(tileRatio(null)).toBe(1);
    expect(tileRatio(undefined)).toBe(1);
    expect(tileRatio(0)).toBe(1);
    expect(tileRatio(-2)).toBe(1);
    expect(tileRatio(Number.NaN)).toBe(1);
    expect(tileRatio(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe("fitFor", () => {
  it("always fills the tile — nothing is letterboxed (FE-30, the media law)", () => {
    expect(fitFor()).toBe("cover");
  });
});

describe("cssRatio", () => {
  it("renders a ratio the way CSS reserves space with it", () => {
    expect(cssRatio(1)).toBe("1 / 1");
    expect(cssRatio(1.91)).toBe("1.91 / 1");
  });
});

describe("parseAspectRatio", () => {
  it("reads the lowest-terms shape the server states", () => {
    expect(parseAspectRatio("4:5")).toBeCloseTo(0.8, 10);
    expect(parseAspectRatio("1:1")).toBe(1);
    expect(parseAspectRatio("540:283")).toBeCloseTo(540 / 283, 10);
    expect(parseAspectRatio("16:9")).toBeCloseTo(16 / 9, 10);
  });

  it("answers null for a shape it cannot use, never a NaN", () => {
    for (const bad of [null, undefined, "", "4", "4:0", "0:5", "a:b", "4:5:6", "-4:5"]) {
      expect(parseAspectRatio(bad)).toBeNull();
    }
  });

  it("feeds tileRatio the fallback it already knows how to handle", () => {
    expect(tileRatio(parseAspectRatio("bogus"))).toBe(1);
  });
});

describe("nearestPostShape", () => {
  // The edit's crop is locked to the shape the post was published in
  // (ComposeCrop.md), and the pictures' ratio is the only record of it.
  it("reads each of the three back off the ratio the server states", () => {
    expect(nearestPostShape(parseAspectRatio("4:5"))).toBe("tall");
    expect(nearestPostShape(parseAspectRatio("1:1"))).toBe("square");
    expect(nearestPostShape(parseAspectRatio("540:283"))).toBe("wide");
  });

  it("answers null where there is no ratio to read", () => {
    expect(nearestPostShape(null)).toBeNull();
    expect(nearestPostShape(0)).toBeNull();
  });
});

describe("the upright clip's fit, as Tailwind compiles it", () => {
  it("covers the frame, contains on one at least as wide as tall, and declares the container", async () => {
    const compiler = await compile("@tailwind utilities;");
    const css = compiler.build([...FULL_HEIGHT.split(" "), "[container-type:size]"]).replace(/\s+/g, " ");
    expect(css).toMatch(/object-fit: cover/);
    // Tailwind nests the class's rule inside the query's block.
    expect(css).toMatch(/@container \(min-aspect-ratio:1\/1\) \{ [^{}]+\{ object-fit: contain; \} \}/);
    expect(css).toMatch(/container-type: size/);
  });
});
