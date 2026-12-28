import { describe, expect, it } from "vitest";

import { emptyWizard, wizardReducer, type WizardAction } from "@/lib/compose/wizard";
import { POST_SHAPES } from "./aspect";
import {
  CENTERED,
  CROP_STAGE,
  fillOf,
  fittedPicture,
  frameOf,
  holdOffset,
  holdZoom,
  placeIn,
  reshape,
  sourceOf,
  stageOf,
  usableArea,
  zoomBounds,
  type Crop,
} from "./crop";

const ratio = { tall: POST_SHAPES.tall.ratio, square: POST_SHAPES.square.ratio, wide: POST_SHAPES.wide.ratio };

describe("the crop the wizard carries", () => {
  it("starts centred, at the whole picture, and unmeasured", () => {
    // Unmeasured in BOTH units: the pixels the encoder bakes and the
    // percentages a downstream preview draws from arrive together or not at all.
    expect(CENTERED).toEqual({ x: 0, y: 0, zoom: 1, area: null, areaPercent: null });
  });
});

describe("usableArea", () => {
  it("rejects the states the encoder cannot draw from", () => {
    expect(usableArea(null)).toBe(false);
    expect(usableArea(undefined)).toBe(false);
    expect(usableArea({ x: 0, y: 0, width: 0, height: 100 })).toBe(false);
    expect(usableArea({ x: 0, y: 0, width: 100, height: -1 })).toBe(false);
    expect(usableArea({ x: Number.NaN, y: 0, width: 100, height: 100 })).toBe(false);
  });

  it("accepts a measured rectangle", () => {
    expect(usableArea({ x: 10, y: 20, width: 100, height: 125 })).toBe(true);
  });
});

// THE BOARDS' NUMBERS, recomputed at their 390 artboard (ComposeCrop.md:7-13,
// CoverCrop.md:11, AvatarCrop.md:7; seam 311 as corrected by 319).
describe("every stage and frame at the board's 390", () => {
  const W = 390;

  it("keeps one stage per crop, whatever the shape", () => {
    expect(CROP_STAGE.post).toEqual({ width: 390, height: 488 });
    expect(CROP_STAGE.cover).toEqual({ width: 390, height: 488 });
    expect(CROP_STAGE.avatar).toEqual({ width: 390, height: 390 });
    expect(stageOf("post", W)).toEqual({ width: 390, height: 488 });
  });

  it("stands the post's frames full width and centred: Tall fills, Square at 49, Wide at 142", () => {
    // 4:5 at 390 is 487.5: the board rounds to the stage's 488; the cut keeps
    // the exact ratio, a quarter pixel above and below.
    const tall = frameOf("post", ratio.tall, W);
    expect(tall).toEqual({ width: 390, height: 487.5, left: 0, top: 0.25 });
    expect(frameOf("post", ratio.square, W)).toEqual({ width: 390, height: 390, left: 0, top: 49 });
    const wide = frameOf("post", ratio.wide, W);
    expect(wide.width).toBe(390);
    expect(wide.height).toBeCloseTo(204.19, 2);
    expect(Math.round(wide.height)).toBe(204);
    expect(Math.round(wide.top)).toBe(142);
    expect(wide.left).toBe(0);
  });

  it("stands the cover's frame 342 wide between the gutters at the clip's shape", () => {
    const wide = frameOf("cover", 16 / 9, W);
    expect(wide.width).toBe(342);
    expect(wide.height).toBeCloseTo(192.375, 6);
    expect(Math.round(wide.top)).toBe(148);
    expect(wide.left).toBe(24);
    expect(frameOf("cover", 4 / 5, W)).toEqual({ width: 342, height: 427.5, left: 24, top: 30.25 });
    expect(frameOf("cover", 1, W)).toEqual({ width: 342, height: 342, left: 24, top: 73 });
  });

  it("stands the circle 342 at 24 in the square stage", () => {
    expect(stageOf("avatar", W)).toEqual({ width: 390, height: 390 });
    expect(frameOf("avatar", 1, W)).toEqual({ width: 342, height: 342, left: 24, top: 24 });
  });

  it("keeps the proportions on a wider column (the harness's 412)", () => {
    // 412 · 488 / 390.
    expect(stageOf("post", 412).height).toBeCloseTo(515.528, 3);
    expect(frameOf("post", ratio.square, 412)).toMatchObject({ width: 412, height: 412 });
    // CoverCrop.md:15: "its 390 × 488 and the frame inside it being the figures
    // at a 390 column", so the gutter grows with the stage: 412 · 342 / 390.
    const cover = frameOf("cover", 1, 412);
    expect(cover.width).toBeCloseTo(361.292, 3);
    expect(cover.height).toBeCloseTo(361.292, 3);
    expect(cover.left).toBeCloseTo(25.354, 3);
  });

  it("never lets a frame stand taller than its stage", () => {
    const frame = frameOf("cover", 9 / 16, W);
    expect(frame.height).toBeCloseTo(488, 6);
    expect(frame.width / frame.height).toBeCloseTo(9 / 16, 9);
    expect(frame.top).toBeCloseTo(0, 6);
  });
});

describe("the zoom's floor and ceiling", () => {
  const W = 390;
  const stage = stageOf("post", W);
  const LANDSCAPE = fittedPicture({ width: 4000, height: 3000 }, stage);
  const PORTRAIT = fittedPicture({ width: 3000, height: 4000 }, stage);

  it("lays the picture as the library does: fitted whole into the stage, never past its own pixels", () => {
    expect(LANDSCAPE).toEqual({ width: 390, height: 292.5 });
    expect(PORTRAIT).toEqual({ width: 366, height: 488 });
    expect(fittedPicture({ width: 200, height: 100 }, stage)).toEqual({ width: 200, height: 100 });
  });

  it("floors the zoom at the frame's fill — the picture just covers the frame", () => {
    // A landscape in Tall: 292.5 tall must cover 487.5.
    expect(fillOf(LANDSCAPE, frameOf("post", ratio.tall, W))).toBeCloseTo(487.5 / 292.5, 9);
    expect(zoomBounds("post", LANDSCAPE, ratio.wide, W).floor).toBe(1);
    expect(zoomBounds("post", PORTRAIT, ratio.square, W).floor).toBeCloseTo(390 / 366, 9);
  });

  it("puts a post's ceiling at 10× of its tallest frame, under every shape", () => {
    const tall = zoomBounds("post", LANDSCAPE, ratio.tall, W);
    expect(tall.ceiling).toBeCloseTo(10 * tall.floor, 9);
    for (const shape of [ratio.square, ratio.wide]) {
      expect(zoomBounds("post", LANDSCAPE, shape, W).ceiling).toBeCloseTo(tall.ceiling, 9);
    }
  });

  it("puts a cover's and the circle's ceiling at 10× their own fill", () => {
    const cover = zoomBounds("cover", LANDSCAPE, 16 / 9, W);
    expect(cover.ceiling).toBeCloseTo(10 * cover.floor, 9);
    const avatar = zoomBounds("avatar", fittedPicture({ width: 4000, height: 3000 }, stageOf("avatar", W)), 1, W);
    expect(avatar.floor).toBeCloseTo(342 / 292.5, 9);
    expect(avatar.ceiling).toBeCloseTo(10 * avatar.floor, 9);
  });

  it("holds a zoom inside the bounds, and a non-number at the floor", () => {
    const bounds = { floor: 1.5, ceiling: 6 };
    expect(holdZoom(1, bounds)).toBe(1.5);
    expect(holdZoom(9, bounds)).toBe(6);
    expect(holdZoom(2, bounds)).toBe(2);
    expect(holdZoom(Number.NaN, bounds)).toBe(1.5);
  });

  it("covers a tiny picture by zooming it up, and a huge one by fitting it first", () => {
    const tiny = fittedPicture({ width: 40, height: 30 }, stage);
    expect(tiny).toEqual({ width: 40, height: 30 });
    expect(zoomBounds("post", tiny, ratio.tall, W).floor).toBeCloseTo(487.5 / 30, 9);
    const huge = fittedPicture({ width: 30000, height: 2000 }, stage);
    expect(huge.width).toBe(390);
    expect(zoomBounds("post", huge, ratio.wide, W).floor).toBeCloseTo(204.18848 / 26, 3);
  });

  it("stops the picture where its edge meets the frame's", () => {
    const frame = frameOf("post", ratio.wide, W);
    // At 2× the landscape lays 780 × 585: x may reach 195, y (585 − 204.19) / 2.
    const held = holdOffset({ x: 400, y: -400 }, LANDSCAPE, frame, 2);
    expect(held.x).toBe(195);
    expect(held.y).toBeCloseTo(-(585 - frame.height) / 2, 9);
    expect(holdOffset({ x: 10, y: 5 }, LANDSCAPE, frame, 2)).toEqual({ x: 10, y: 5 });
  });
});

// A framing saved before it named its stage carries its share of the picture, and
// the share is the framing: half the picture across, its left edge a tenth in.
describe("placeIn, for a framing that names no stage", () => {
  const HERE = { stage: 672, frame: 624 };
  const LAID = { width: 672, height: 672 };
  const unnamed: Crop = {
    x: 136.8,
    y: 0,
    zoom: 1.7538,
    area: { x: 100, y: 250, width: 500, height: 500 },
    areaPercent: { x: 10, y: 25, width: 50, height: 50 },
  };

  it("derives the place from the share", () => {
    const place = placeIn(unnamed, LAID, HERE, 624 / 672);
    // 1000 of it stands 1248 across: 624 over the half the frame shows.
    expect(place.zoom).toBeCloseTo(1248 / 672, 9);
    // The share is centred at 35 %, so the picture stands 15 % of itself right.
    expect(place.x).toBeCloseTo(0.15 * 1248, 9);
    expect(place.y).toBeCloseTo(0, 9);
  });

  it("keeps its own numbers without a share that can be used", () => {
    const without = { ...unnamed, areaPercent: null };
    expect(placeIn(without, LAID, HERE, 624 / 672)).toEqual({ x: 136.8, y: 0, zoom: 1.7538 });
    const unusable = { ...unnamed, areaPercent: { x: 0, y: 0, width: 0, height: 0 } };
    expect(placeIn(unusable, LAID, HERE, 624 / 672)).toEqual({ x: 136.8, y: 0, zoom: 1.7538 });
  });
});

// THE FRAME CHANGES AROUND THE PICTURE (ComposeCrop.md:19-23). The numbers are
// the board's 390 stage and the two pictures a camera hands over.
describe("reshape", () => {
  const W = 390;
  /** A framing the frame has measured on this stage: the whole source, in both units. */
  const measured = (source: { width: number; height: number }, over: Partial<Crop> = {}): Crop => ({
    ...CENTERED,
    area: { x: 0, y: 0, width: source.width, height: source.height },
    areaPercent: { x: 0, y: 0, width: 100, height: 100 },
    on: { stage: W, frame: W },
    ...over,
  });
  const LANDSCAPE = { width: 4000, height: 3000 };
  const PORTRAIT = { width: 3000, height: 4000 };

  it("keeps the scale and the position, tall to square to wide", () => {
    const tall = measured(PORTRAIT, { zoom: 1.5, x: 20, y: -30 });
    const square = reshape(tall, ratio.square, W);
    expect(square).toMatchObject({ zoom: 1.5, x: 20, y: -30 });
    const wide = reshape({ ...square, area: tall.area, areaPercent: tall.areaPercent }, ratio.wide, W);
    expect(wide).toMatchObject({ zoom: 1.5, x: 20, y: -30 });
  });

  it("raises the scale to the new frame's fill, and no further", () => {
    // Wide's fill for the landscape is 1 (390 across); Tall's is 487.5 / 292.5.
    const next = reshape(measured(LANDSCAPE, { zoom: 1 }), ratio.tall, W);
    expect(next.zoom).toBeCloseTo(487.5 / 292.5, 9);
  });

  it("never shrinks the picture to fit the new frame", () => {
    const next = reshape(measured(LANDSCAPE, { zoom: 6 }), ratio.wide, W);
    expect(next.zoom).toBe(6);
    const back = reshape(measured(LANDSCAPE, { zoom: 6 }), ratio.tall, W);
    expect(back.zoom).toBe(6);
  });

  it("shifts the picture just enough that its edge meets the new frame's", () => {
    // Wide, 1×: the landscape lays 390 × 292.5 and the frame is 390 × 204.19,
    // so y may reach 44.15. Square at the same scale: the fill rises to 390 /
    // 292.5 and y comes to (390 − 390) / 2 = 0.
    const start = measured(LANDSCAPE, { zoom: 1, x: 0, y: 44 });
    expect(reshape(start, ratio.wide, W).y).toBe(44);
    const square = reshape(start, ratio.square, W);
    expect(square.zoom).toBeCloseTo(390 / 292.5, 9);
    expect(square.y).toBeCloseTo(0, 9);
  });

  it("measures the new shape's rectangle where the picture was kept, in both units", () => {
    // The portrait at 1.5×, moved (20, −30), Tall → Square on the 390 stage:
    // laid 549 × 732 under a 390 square frame — 10.84 % / 27.46 % in, 71.04 %
    // across (react-easy-crop 6.2.5 `computeCroppedArea`).
    const next = reshape(measured(PORTRAIT, { zoom: 1.5, x: 20, y: -30 }), ratio.square, W);
    expect(next.area).toEqual({ x: 325, y: 1098, width: 2131, height: 2131 });
    expect(next.areaPercent!.x).toBeCloseTo((59.5 / 549) * 100, 9);
    expect(next.areaPercent!.y).toBeCloseTo((201 / 732) * 100, 9);
    expect(next.areaPercent!.width).toBeCloseTo((390 / 549) * 100, 9);
    expect(next.areaPercent!.height).toBeCloseTo((390 / 732) * 100, 9);
    // The pair still reads back the source's own extent, to the library's
    // whole-pixel rounding — so a second shape change measures again.
    expect(sourceOf(next)!.width).toBeCloseTo(3000, 0);
    expect(sourceOf(next)!.height).toBeCloseTo(4000, 0);
  });

  // A framing counts its zoom and offset in the stage it was made on. A
  // picture framed on a 390 stage and re-shaped, off the stage, on a 780 one
  // keeps the place and the scale it had in the PICTURE: twice the offset.
  it("keeps the place of a framing made on a stage of another width", () => {
    const made = measured(PORTRAIT, { zoom: 1.5, x: 20, y: -30 });
    const onNarrow = reshape(made, ratio.square, W);
    const tallAgain = reshape(onNarrow, ratio.tall, 2 * W);
    expect(tallAgain.zoom).toBeCloseTo(1.5, 6);
    expect(tallAgain.x).toBeCloseTo(40, 6);
    expect(tallAgain.y).toBeCloseTo(-60, 6);
    const squareAgain = reshape(onNarrow, ratio.square, 2 * W);
    expect(squareAgain.area).toEqual({ x: 325, y: 1098, width: 2131, height: 2131 });
  });

  // A post's draft saved on a 390 stage before a framing named its stage, and
  // opened on a 672 one: Square, twice the fill, moved right by a tenth of the
  // frame, so its share starts a fifth in. A tap on Tall keeps
  // each picture's scale and its position (ComposeCrop.md:19), whether or not
  // the reader has looked at it.
  const drafted = (side: number): Crop => ({
    x: 39,
    y: 0,
    zoom: 2,
    area: { x: 0.2 * side, y: 0.25 * side, width: side / 2, height: side / 2 },
    areaPercent: { x: 20, y: 25, width: 50, height: 50 },
  });
  // The 600 picture is scaled down on the 390 stage and stands at its own
  // pixels on the 672 one, so its zoom does not carry over either.
  it.each([
    [1000, 2],
    [600, 2.24],
  ])("keeps the place of a framing that names no stage: a picture %i square", (side, zoom) => {
    const next = reshape(drafted(side), ratio.tall, 672);
    expect(next.area).toMatchObject({ x: 0.2 * side, width: side / 2, height: 0.625 * side });
    expect(next.areaPercent!.y).toBeCloseTo(18.75, 6);
    expect(next.x).toBeCloseTo(67.2, 6);
    expect(next.zoom).toBeCloseTo(zoom, 6);
    expect(next.on).toEqual({ stage: 672, frame: 672 });
  });

  it("keeps it for the wizard's unvisited picture too", () => {
    const pick = { type: "pick", assets: ["a0", "a1"].map((id) => ({ id, file: new Blob(["x"]) })) } as const;
    const state = [
      pick,
      { type: "shape", shape: "square", stageWidth: 672 },
      { type: "crop", id: "a1", crop: drafted(1000) },
      { type: "focus", index: 0 },
      { type: "shape", shape: "tall", stageWidth: 672 },
    ].reduce((before, action) => wizardReducer(before, action as WizardAction), emptyWizard());
    expect(state.shape).toBe("tall");
    expect(state.assets[1]!.crop.area).toMatchObject({ x: 200, width: 500, height: 625 });
  });

  // THE SHARE WINS. An older build stored a drag's last move after it had
  // measured the share, so such a draft's offset can stand one move ahead: here
  // 7.8, a hundredth of the picture. The share is what that draft would have
  // published untouched, and what the opened crop draws, so a tap follows it
  // and lets that move go, at the draft's own width as at any other.
  it.each([390, 672])("follows the share where the offset ran ahead of it, at %i", (width) => {
    const next = reshape({ ...drafted(1000), x: 46.8 }, ratio.tall, width);
    expect(next.area).toMatchObject({ x: 200, width: 500, height: 625 });
    expect(next.x).toBeCloseTo((39 * width) / 390, 6);
  });

  it("drops the old shape's rectangle where there is no stage to measure against", () => {
    const next = reshape(measured(LANDSCAPE), ratio.square, null);
    expect(next.area).toBeNull();
    expect(next.areaPercent).toBeNull();
  });

  it("keeps the framing as it was where nothing has been measured", () => {
    const given = { ...CENTERED, zoom: 1.5, x: 3, y: -4 };
    expect(reshape(given, ratio.wide, W)).toEqual(given);
    expect(reshape(measured(LANDSCAPE, { zoom: 1.5 }), ratio.wide, null).zoom).toBe(1.5);
  });

  it("reads the source's extent back off the measured rectangle", () => {
    expect(
      sourceOf({
        ...CENTERED,
        area: { x: 0, y: 400, width: 3000, height: 3750 },
        areaPercent: { x: 0, y: 10, width: 100, height: 93.75 },
      }),
    ).toEqual({ width: 3000, height: 4000 });
    expect(sourceOf(CENTERED)).toBeNull();
  });
});
