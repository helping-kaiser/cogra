// @vitest-environment node
import { describe, expect, it } from "vitest";

import { isStreamClip, streamClipsOf, streamFit, type StreamCandidate } from "./stream-clip";

function clip(aspectRatio: string | null, extra: Partial<StreamCandidate> = {}): StreamCandidate {
  return {
    __typename: "Post",
    attachmentsStatus: "PRESENT",
    attachments: [{ mimeType: "video/mp4", status: "PRESENT", options: { aspectRatio } }],
    ...extra,
  };
}

describe("the stream's predicate (Reel.md:3)", () => {
  it("admits a clip at least as tall as it is wide, portrait or square", () => {
    expect(isStreamClip(clip("9:16"))).toBe(true);
    expect(isStreamClip(clip("4:5"))).toBe(true);
    expect(isStreamClip(clip("1:1"))).toBe(true);
    expect(isStreamClip(clip("1080:1080"))).toBe(true);
  });

  it("refuses a clip wider than tall — the post opens for it", () => {
    expect(isStreamClip(clip("16:9"))).toBe(false);
    expect(isStreamClip(clip("101:100"))).toBe(false);
  });

  // Reel.md:37. A value the parser cannot read states no shape either.
  it("admits a clip whose shape the post does not state", () => {
    expect(isStreamClip(clip(null))).toBe(true);
    expect(isStreamClip(clip("9:16:1"))).toBe(true);
    expect(isStreamClip(clip("0:16"))).toBe(true);
  });

  it("refuses pictures, a comment's clip and a removed clip", () => {
    expect(
      isStreamClip({
        __typename: "Post",
        attachments: [{ mimeType: "image/webp", options: { aspectRatio: "4:5" } }],
      }),
    ).toBe(false);
    expect(isStreamClip(clip("9:16", { __typename: "Comment" }))).toBe(false);
    expect(isStreamClip(clip("9:16", { attachmentsStatus: "REDACTED" }))).toBe(false);
    expect(
      isStreamClip({
        __typename: "Post",
        attachments: [{ mimeType: "video/mp4", status: "REDACTED", options: { aspectRatio: "9:16" } }],
      }),
    ).toBe(false);
    expect(isStreamClip({ __typename: "Post", attachments: [] })).toBe(false);
  });

  it("narrows a list in its own order", () => {
    const a = { ...clip("9:16"), id: "a" };
    const b = { ...clip("16:9"), id: "b" };
    const c = { ...clip("3:4"), id: "c" };
    const d = { ...clip("1:1"), id: "d" };
    expect(streamClipsOf([c, b, d, a]).map((row) => (row as { id: string }).id)).toEqual(["c", "d", "a"]);
  });
});

// THE FIT (behavior/Reel.md, design round 89 reel fill; jakob 2026-12-22).
describe("the stream's fit", () => {
  const W = 9 / 16;

  it("fills with a clip of 9:16 or taller, and stands every wider one whole", () => {
    expect(streamFit(W)).toBe("height");
    expect(streamFit(9 / 21)).toBe("height");
    for (const wider of [2 / 3, 3 / 4, 4 / 5, 1, 16 / 9]) expect(streamFit(wider)).toBe("contain");
  });

  it("counts a shape within one percent of 9:16 as 9:16", () => {
    expect(streamFit(1080 / 1918)).toBe("height");
    expect(streamFit(W * 1.0099)).toBe("height");
    expect(streamFit(W * 1.0101)).toBe("contain");
    // 1.05 % wider than 9:16.
    expect(streamFit(1080 / 1900)).toBe("contain");
  });

  it("stands whole while nobody knows the shape", () => {
    expect(streamFit(null)).toBe("contain");
  });
});

/**
 * THE LAW IN NUMBERS. `drawn` is what the CSS each fit wears computes to, on a
 * stage 100 wide: `height` is `FULL_HEIGHT` (`aspect.ts`), the box the stage,
 * its picture covering it where the stage is taller than wide and contained in
 * it elsewhere; `contain` is CSS Images 3's contain. jsdom lays nothing out, so
 * this holds the arithmetic, and the component's test holds the classes.
 */
function drawn(clip: number, stageHeight: number) {
  const stage = { width: 100, height: stageHeight };
  const covers = streamFit(clip) === "height" && stage.height > stage.width;
  const height = (covers ? Math.max : Math.min)(stage.width / clip, stage.height);
  const width = height * clip;
  const seen = { width: Math.min(width, stage.width), height: Math.min(height, stage.height) };
  return {
    /** The whole picture's size, its cut parts included. */
    width,
    height,
    /** Percent of the picture lost at EACH side, and at each of top and bottom. */
    cutSide: ((width - seen.width) / 2 / width) * 100,
    cutEnd: ((height - seen.height) / 2 / height) * 100,
    /** The black at each side, and above and below, in hundredths of the stage's width. */
    beside: (stage.width - seen.width) / 2,
    above: (stage.height - seen.height) / 2,
  };
}

describe("the fit on each stage", () => {
  // stage height for a width of 100; then per clip: width, height, cut at each side %, cut at each end %, black beside, black above.
  const STAGES: Record<string, number> = {
    "9:20": 2000 / 9,
    "9:19.5": 1950 / 9,
    "9:18": 200,
    "9:16": 1600 / 9,
    "16:9": 56.25,
    "390:664": 66400 / 390,
    "1:1": 100,
  };
  const CLIPS: Record<string, number> = {
    "9:16": 9 / 16,
    "1080x1918": 1080 / 1918,
    "1080x1900": 1080 / 1900,
    "9:21": 9 / 21,
    "2:3": 2 / 3,
    "3:4": 3 / 4,
    "4:5": 4 / 5,
    "1:1": 1,
    "16:9": 16 / 9,
  };
  it.each([
    ["9:20", "9:16", 125, 222.22, 10, 0, 0, 0],
    ["9:20", "1080x1918", 125.13, 222.22, 10.04, 0, 0, 0],
    ["9:20", "1080x1900", 100, 175.93, 0, 0, 0, 23.15],
    ["9:20", "9:21", 100, 233.33, 0, 2.38, 0, 0],
    ["9:20", "2:3", 100, 150, 0, 0, 0, 36.11],
    ["9:20", "3:4", 100, 133.33, 0, 0, 0, 44.44],
    ["9:20", "4:5", 100, 125, 0, 0, 0, 48.61],
    ["9:20", "1:1", 100, 100, 0, 0, 0, 61.11],
    ["9:20", "16:9", 100, 56.25, 0, 0, 0, 82.99],
    ["9:19.5", "9:16", 121.88, 216.67, 8.97, 0, 0, 0],
    ["9:19.5", "1080x1918", 122, 216.67, 9.02, 0, 0, 0],
    ["9:19.5", "1080x1900", 100, 175.93, 0, 0, 0, 20.37],
    ["9:19.5", "9:21", 100, 233.33, 0, 3.57, 0, 0],
    ["9:19.5", "2:3", 100, 150, 0, 0, 0, 33.33],
    ["9:19.5", "3:4", 100, 133.33, 0, 0, 0, 41.67],
    ["9:19.5", "4:5", 100, 125, 0, 0, 0, 45.83],
    ["9:19.5", "1:1", 100, 100, 0, 0, 0, 58.33],
    ["9:19.5", "16:9", 100, 56.25, 0, 0, 0, 80.21],
    ["9:18", "9:16", 112.5, 200, 5.56, 0, 0, 0],
    ["9:18", "1080x1918", 112.62, 200, 5.6, 0, 0, 0],
    ["9:18", "1080x1900", 100, 175.93, 0, 0, 0, 12.04],
    ["9:18", "9:21", 100, 233.33, 0, 7.14, 0, 0],
    ["9:18", "2:3", 100, 150, 0, 0, 0, 25],
    ["9:18", "3:4", 100, 133.33, 0, 0, 0, 33.33],
    ["9:18", "4:5", 100, 125, 0, 0, 0, 37.5],
    ["9:18", "1:1", 100, 100, 0, 0, 0, 50],
    ["9:18", "16:9", 100, 56.25, 0, 0, 0, 71.88],
    ["9:16", "9:16", 100, 177.78, 0, 0, 0, 0],
    ["9:16", "1080x1918", 100.1, 177.78, 0.05, 0, 0, 0],
    ["9:16", "1080x1900", 100, 175.93, 0, 0, 0, 0.93],
    ["9:16", "9:21", 100, 233.33, 0, 11.9, 0, 0],
    ["9:16", "2:3", 100, 150, 0, 0, 0, 13.89],
    ["9:16", "3:4", 100, 133.33, 0, 0, 0, 22.22],
    ["9:16", "4:5", 100, 125, 0, 0, 0, 26.39],
    ["9:16", "1:1", 100, 100, 0, 0, 0, 38.89],
    ["9:16", "16:9", 100, 56.25, 0, 0, 0, 60.76],
    ["16:9", "9:16", 31.64, 56.25, 0, 0, 34.18, 0],
    ["16:9", "1080x1918", 31.67, 56.25, 0, 0, 34.16, 0],
    ["16:9", "1080x1900", 31.97, 56.25, 0, 0, 34.01, 0],
    ["16:9", "9:21", 24.11, 56.25, 0, 0, 37.95, 0],
    ["16:9", "2:3", 37.5, 56.25, 0, 0, 31.25, 0],
    ["16:9", "3:4", 42.19, 56.25, 0, 0, 28.91, 0],
    ["16:9", "4:5", 45, 56.25, 0, 0, 27.5, 0],
    ["16:9", "1:1", 56.25, 56.25, 0, 0, 21.88, 0],
    ["16:9", "16:9", 100, 56.25, 0, 0, 0, 0],
    ["390:664", "9:16", 100, 177.78, 0, 2.12, 0, 0],
    ["390:664", "1080x1918", 100, 177.59, 0, 2.07, 0, 0],
    ["390:664", "9:21", 100, 233.33, 0, 13.52, 0, 0],
    ["390:664", "4:5", 100, 125, 0, 0, 0, 22.63],
    ["1:1", "9:16", 56.25, 100, 0, 0, 21.88, 0],
    ["1:1", "9:21", 42.86, 100, 0, 0, 28.57, 0],
  ])("on a %s stage a %s clip is %f x %f, cut %f percent a side and %f an end, black %f beside and %f above", (stage, clip, width, height, cutSide, cutEnd, beside, above) => {
    const box = drawn(CLIPS[clip], STAGES[stage]);
    expect(box.width).toBeCloseTo(width, 1);
    expect(box.height).toBeCloseTo(height, 1);
    expect(box.cutSide).toBeCloseTo(cutSide, 1);
    expect(box.cutEnd).toBeCloseTo(cutEnd, 1);
    expect(box.beside).toBeCloseTo(beside, 1);
    expect(box.above).toBeCloseTo(above, 1);
    // Never stretched.
    expect(box.width / box.height).toBeCloseTo(CLIPS[clip], 6);
  });
});
