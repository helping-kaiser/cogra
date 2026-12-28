import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CENTERED, CROP_STAGE, type Crop, type CropKind, type Size } from "./crop";
import { CropFrame, type CropFrameShape, type LockedRatio } from "./crop-frame";

// WHAT THE STAGE'S SIZE MAY NOT CHANGE, and what decides that size. The real
// `react-easy-crop` runs here (`crop-frame.test.tsx` stubs it): what survives
// a width change lives between its own measuring and ours. jsdom lays nothing
// out, so the layout is given: the column's width, each picture's pixels, the
// heights of the blocks around the stage, and an observer the test fires.

/** The column's width, which a stage without a width of its own takes. */
let column = 390;
let kind: CropKind = "cover";
let source: Size = { width: 1000, height: 1000 };
let observers: (() => void)[] = [];

const widthOf = (element: HTMLElement) => parseFloat(element.style.width) || column;
const stage = () => screen.getByTestId("crop-frame");

beforeEach(() => {
  vi.useFakeTimers();
  column = 390;
  kind = "cover";
  observers = [];
  // Room for every stage, unless a test gives the window a height.
  vi.stubGlobal("innerHeight", 2000);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly report: (entries: unknown[]) => void) {}
      observe() {
        observers.push(() => this.report([]));
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return widthOf(this);
  });
  // A picture smaller than its stage stands at its own pixels, any other is
  // scaled down, which the library reads off an offset under the natural size.
  const standsWhole = () => {
    const width = widthOf(stage());
    return source.width <= width && source.height <= (width * CROP_STAGE[kind].height) / CROP_STAGE[kind].width;
  };
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this instanceof HTMLImageElement && standsWhole() ? source.width : 1;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    if (this instanceof HTMLImageElement) return standsWhole() ? source.height : 1;
    return Number(this.dataset.height ?? 0);
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => {
    const width = widthOf(stage());
    const height = (width * CROP_STAGE[kind].height) / CROP_STAGE[kind].width;
    return { x: 0, y: 0, left: 0, top: 0, width, height, right: width, bottom: height, toJSON: () => ({}) } as DOMRect;
  });
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockImplementation(() => source.width);
  vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockImplementation(() => source.height);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let held: Crop;
let writes: Crop[];

function Host({ shape, initial }: { shape: CropFrameShape | LockedRatio; initial: Crop }) {
  const [crop, setCrop] = useState(initial);
  return (
    <CropFrame
      src="blob:picture"
      shape={shape}
      crop={crop}
      zoomSlider
      onChange={(next) => {
        held = next;
        writes.push(next);
        setCrop(next);
      }}
    />
  );
}

function loaded() {
  for (const image of stage().querySelectorAll("img")) {
    act(() => {
      fireEvent.load(image);
    });
  }
}

/** Opens a picture in a column `width` wide. */
function open(shape: CropFrameShape | LockedRatio, picture: Size, width = 390, initial: Crop = CENTERED) {
  kind = typeof shape !== "string" ? "cover" : shape === "avatar" ? "avatar" : "post";
  source = picture;
  column = width;
  held = initial;
  writes = [];
  const mounted = render(<Host shape={shape} initial={initial} />);
  loaded();
  resizeTo(width);
  return mounted;
}

/** The column's new width, reported as a browser reports it, and every wait run out. */
function resizeTo(width: number) {
  column = width;
  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
  act(() => {
    for (const report of [...observers]) report();
  });
  loaded();
  act(() => {
    vi.advanceTimersByTime(1000);
  });
}

const slider = () => screen.getByRole("slider", { name: "Zoom" }) as HTMLInputElement;
const zoomTo = (share: number) => fireEvent.change(slider(), { target: { value: String(share) } });
function arrow(key: string, shiftKey = false) {
  const pan = screen.getByRole("group", { name: "Move the picture" });
  fireEvent.keyDown(pan, { key, shiftKey });
  fireEvent.keyUp(pan, { key, shiftKey });
}

// "The zoom's floor is the frame's fill": an untouched picture shows the
// largest rectangle of the shape it holds, whichever crop frames it.
describe("a picture opens at the frame's fill", () => {
  const SQUARE = { width: 1000, height: 1000 };
  const UPRIGHT = { width: 900, height: 1200 };
  const LYING = { width: 1600, height: 900 };
  it.each([
    ["the profile picture", "avatar", SQUARE, [1000, 1000]],
    ["the profile picture", "avatar", UPRIGHT, [900, 900]],
    ["the profile picture", "avatar", LYING, [900, 900]],
    ["a 16:9 cover", { ratio: 16 / 9 }, SQUARE, [1000, 563]],
    ["a 16:9 cover", { ratio: 16 / 9 }, UPRIGHT, [900, 506]],
    ["a 16:9 cover", { ratio: 16 / 9 }, LYING, [1600, 900]],
    ["a square cover", { ratio: 1 }, SQUARE, [1000, 1000]],
    ["a square cover", { ratio: 1 }, UPRIGHT, [900, 900]],
    ["a square cover", { ratio: 1 }, LYING, [900, 900]],
    ["a 4:5 cover", { ratio: 4 / 5 }, SQUARE, [800, 1000]],
    ["a 4:5 cover", { ratio: 4 / 5 }, UPRIGHT, [900, 1125]],
    ["a 4:5 cover", { ratio: 4 / 5 }, LYING, [720, 900]],
    ["the post's Square", "square", SQUARE, [1000, 1000]],
    ["the post's Square", "square", UPRIGHT, [900, 900]],
    ["the post's Square", "square", LYING, [900, 900]],
  ] as const)("%s, %o", (_name, shape, picture, [width, height]) => {
    for (const at of [390, 672]) {
      const { unmount } = open(shape, picture, at);
      expect(held.area, `at ${at}`).toMatchObject({ width, height });
      expect(Number(slider().value), `at ${at}`).toBeCloseTo(1, 6);
      unmount();
    }
  });
});

describe("a framing means the same at every stage width", () => {
  it.each([
    ["the square cover", { ratio: 1 }, 1080, 1080],
    ["the circle", "avatar", 1080, 1080],
    ["a 16:9 cover", { ratio: 16 / 9 }, 1600, 900],
  ] as const)("leaves %s nobody touched whole, narrowed and widened again", (_name, shape, width, height) => {
    open(shape, { width, height }, 672);
    const whole = { x: 0, y: 0, width, height };
    expect(held.area).toEqual(whole);
    for (const at of [390, 672, 360]) {
      resizeTo(at);
      expect(held.area, `at ${at}`).toEqual(whole);
      expect(Number(slider().value), `at ${at}`).toBeCloseTo(1, 6);
    }
  });

  // 1000 × 1000 at twice its fill shows 500 of it. Four Shift presses right, a
  // tenth each, meet the edge after 250; five of a hundredth back leave 50 of
  // the picture to the left of the frame.
  it.each([
    ["the square cover", { ratio: 1 }],
    ["the circle", "avatar"],
    ["the post's Square", "square"],
  ] as const)("keeps the place and the scale of %s through a width change", (_name, shape) => {
    open(shape, { width: 1000, height: 1000 });
    zoomTo(2);
    for (let press = 0; press < 4; press += 1) arrow("ArrowRight", true);
    for (let press = 0; press < 5; press += 1) arrow("ArrowLeft");
    const kept = { x: 50, y: 250, width: 500, height: 500 };
    expect(held.area).toEqual(kept);
    for (const at of [672, 390, 1000]) {
      resizeTo(at);
      expect(held.area, `at ${at}`).toEqual(kept);
      expect(Number(slider().value), `at ${at}`).toBeCloseTo(2, 6);
    }
    // And a press there moves it by the same share as before.
    arrow("ArrowLeft");
    expect(held.area).toEqual({ ...kept, x: 60 });
  });

  it("opens a framing kept at one width as it was at another", () => {
    const first = open({ ratio: 1 }, { width: 1000, height: 1000 });
    zoomTo(2);
    arrow("ArrowRight", true);
    const kept = held;
    expect(kept.area).toEqual({ x: 150, y: 250, width: 500, height: 500 });
    first.unmount();
    open({ ratio: 1 }, { width: 1000, height: 1000 }, 672, kept);
    expect(held.area).toEqual(kept.area);
    expect(Number(slider().value)).toBeCloseTo(2, 6);
    arrow("ArrowLeft");
    expect(held.area).toEqual({ x: 160, y: 250, width: 500, height: 500 });
  });

  it("keeps the picture's focus when the stage changes width", () => {
    open({ ratio: 1 }, { width: 1000, height: 1000 });
    screen.getByRole("group", { name: "Move the picture" }).focus();
    resizeTo(672);
    expect(screen.getByRole("group", { name: "Move the picture" })).toHaveFocus();
  });
});

// design/readme.md, "The crop stage fits the window"; each crop's sidecar. The
// blocks are `ComposeCropShort`'s: 328 of its 672 × 720 window beside the stage.
describe("the stage fits the window", () => {
  const block = (height: number, key: string) => <div key={key} data-height={height} style={{ flex: "none" }} />;

  function page(shape: CropFrameShape | LockedRatio, width: number, height: number) {
    kind = typeof shape !== "string" ? "cover" : shape === "avatar" ? "avatar" : "post";
    source = { width: 1000, height: 1000 };
    column = width;
    held = CENTERED;
    writes = [];
    vi.stubGlobal("innerHeight", height);
    function Page() {
      const [crop, setCrop] = useState(CENTERED);
      return (
        <main style={{ display: "flex", flexDirection: "column" }}>
          {block(48, "header")}
          <div style={{ display: "flex", flexDirection: "column", rowGap: "12px", paddingTop: "8px", paddingBottom: "16px" }}>
            {block(32, "chips")}
            <CropFrame
              src="blob:picture"
              shape={shape}
              crop={crop}
              onChange={(next) => {
                held = next;
                setCrop(next);
              }}
            />
            {block(48, "zoom")}
            {block(16, "line")}
            {block(48, "strip")}
            <div data-height={77} style={{ flexGrow: 1 }} />
            {block(40, "next")}
            <p data-height={500} style={{ position: "absolute" }}>
              Not in the column.
            </p>
          </div>
          <div data-height={500} style={{ position: "fixed" }} />
        </main>
      );
    }
    render(<Page />);
    // The keys' paragraph takes no place either: `sr-only` is absolute, which
    // jsdom has no stylesheet to know.
    screen.getByText(/arrow keys/i).style.position = "absolute";
    loaded();
    resizeTo(width);
  }

  /** How high the stage stands: its width in its kind's proportion. */
  const standing = () => {
    const width = widthOf(stage());
    return { width, height: (width * CROP_STAGE[kind].height) / CROP_STAGE[kind].width };
  };
  const frame = () => screen.getByTestId("cropper").style;

  it("stands 313 × 392 in the board's 672 × 720 window, centred, its frame across it", () => {
    page("square", 672, 720);
    // 720 − 328 = 392, and 392 · 390 / 488 = 313.28, in whole pixels.
    expect(standing().width).toBe(313);
    expect(standing().height).toBeCloseTo(391.65, 2);
    expect(stage().style.aspectRatio).toBe("390 / 488");
    expect(stage()).toHaveClass("mx-auto");
    expect(stage()).not.toHaveClass("-mx-6");
    expect(frame().width).toBe("313px");
    expect(held.area).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
  });

  it("scales a cover's gutter with a stage the window caps", () => {
    page({ ratio: 1 }, 672, 720);
    // 313 · 342 / 390.
    expect(parseFloat(frame().width)).toBeCloseTo(274.48, 2);
    expect(held.area).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
  });

  it("caps it on a phone's 390 × 664 too", () => {
    page("tall", 390, 664);
    // 336 · 390 / 488 = 268.5.
    expect(standing().width).toBe(268);
  });

  it("keeps the circle's stage square", () => {
    page("avatar", 672, 720);
    expect(standing()).toEqual({ width: 392, height: 392 });
    // AvatarCrop.md:15: "the circle and the picture scaling with it": 392 · 342 / 390.
    expect(parseFloat(frame().width)).toBeCloseTo(343.754, 3);
  });

  it("never stands under 240 high", () => {
    page("tall", 390, 500);
    expect(standing().height).toBeGreaterThanOrEqual(240);
    expect(standing().height).toBeLessThan(242);
  });

  it("takes the column's whole width, and bleeds, where the window has the room", () => {
    page("tall", 390, 900);
    expect(standing().width).toBe(390);
    expect(stage().style.width).toBe("");
    expect(stage()).toHaveClass("-mx-6");
  });

  it("grows and shrinks with the window, keeping the framing", () => {
    page({ ratio: 1 }, 672, 720);
    vi.stubGlobal("innerHeight", 620);
    resizeTo(672);
    // 292 · 390 / 488 = 233.4.
    expect(standing().width).toBe(233);
    expect(held.area).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
    vi.stubGlobal("innerHeight", 1400);
    resizeTo(672);
    expect(stage().style.width).toBe("");
    // CoverCrop.md:15: 672 · 342 / 390.
    expect(parseFloat(frame().width)).toBeCloseTo(589.292, 3);
    expect(held.area).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
  });
});

/** The keys' paragraph is `sr-only`, so absolute, which jsdom has no stylesheet to know. */
function outOfFlow() {
  screen.getByText(/arrow keys/i).style.position = "absolute";
}

// CSS Flexible Box Layout §9.6: an item wider than its line takes auto margins
// of zero and overflows at the end. The stage's line is its parent's content,
// 48 narrower than the column a stage bleeds into, so a stage of any width
// between the two stood off centre and past the window's edge. Its margins are
// numbers now, and with the parent's 24 they say where it stands.
describe("a stage the window caps stands centred in the bled column", () => {
  const GUTTER = 24;
  const CROPS = [
    ["the post's crop", "square"],
    ["a cover's crop", { ratio: 16 / 9 }],
    ["the comment's crop", { ratio: 1 }],
    ["the profile picture's crop", "avatar"],
  ] as const;

  /** Opens a crop in its callers' column (`px-6`), in a window that leaves the stage `room` in height. */
  function standIn(shape: CropFrameShape | LockedRatio, width: number, room: number) {
    kind = typeof shape !== "string" ? "cover" : shape === "avatar" ? "avatar" : "post";
    source = { width: 1000, height: 1000 };
    column = width;
    vi.stubGlobal("innerHeight", room);
    const mounted = render(
      <div style={{ display: "flex", flexDirection: "column", paddingLeft: `${GUTTER}px`, paddingRight: `${GUTTER}px` }}>
        <CropFrame src="blob:picture" shape={shape} onChange={() => {}} />
      </div>,
    );
    outOfFlow();
    resizeTo(width);
    return mounted;
  }

  // 343 to 389 on a 390 column and 625 to 671 on a 672 one are the widths
  // between the content and the column.
  const WIDTHS = [
    [390, 250],
    [390, 341],
    [390, 342],
    [390, 343],
    [390, 374],
    [390, 389],
    [672, 313],
    [672, 624],
    [672, 625],
    [672, 671],
  ] as const;

  it.each(CROPS)("%s", (_name, shape) => {
    for (const [inColumn, stands] of WIDTHS) {
      const board = CROP_STAGE[typeof shape !== "string" ? "cover" : shape === "avatar" ? "avatar" : "post"];
      const { unmount } = standIn(shape, inColumn, Math.ceil((stands * board.height) / board.width));
      const at = `${stands} in ${inColumn}`;
      const { width, marginLeft, marginRight } = stage().style;
      expect(width, at).toBe(`${stands}px`);
      const left = GUTTER + parseFloat(marginLeft);
      const right = GUTTER + parseFloat(marginRight);
      expect(left, at).toBe((inColumn - stands) / 2);
      expect(right, at).toBe(left);
      expect(left, at).toBeGreaterThan(0);
      // It fills its line exactly, so the column has nothing to scroll to.
      expect(parseFloat(marginLeft) + stands + parseFloat(marginRight), at).toBe(inColumn - 2 * GUTTER);
      unmount();
    }
  });

  it("goes back to the bleed when the window has the room again", () => {
    standIn("avatar", 390, 374);
    expect(parseFloat(stage().style.marginLeft)).toBe(-16);
    vi.stubGlobal("innerHeight", 900);
    resizeTo(390);
    expect(stage().style.width).toBe("");
    expect(stage().style.marginLeft).toBe("");
    expect(stage()).toHaveClass("-mx-6");
  });
});

// CoverCrop.md:15, :17 (ReplyCrop.md:13, :15; ComposeCrop.md:75, :77;
// AvatarCrop.md:13, :15): the frame's figures are those at a 390 column, and
// the frame scales with the stage, whether the window caps it or not.
describe("the frame scales with the stage", () => {
  // Each stage as [the column, the room in height, the stage's width]: the
  // least a stage may be, the board's, a 524 one capped and not, and the widest
  // column. 192 · 488 / 390 is the first at least 240 high.
  const TALL_STAGES = [
    [390, 240, 192],
    [390, 2000, 390],
    [672, 656, 524],
    [524, 2000, 524],
    [672, 2000, 672],
  ] as const;
  const SQUARE_STAGES = [
    [390, 240, 240],
    [390, 2000, 390],
    [672, 524, 524],
    [524, 2000, 524],
    [672, 2000, 672],
  ] as const;

  // [width, height, left, top] of the frame at each of the five stages.
  it.each([
    [
      "the post's Square, which spans the stage",
      "square",
      TALL_STAGES,
      [
        [192, 192, 0, 24.123],
        [390, 390, 0, 49],
        [524, 524, 0, 65.836],
        [524, 524, 0, 65.836],
        [672, 672, 0, 84.431],
      ],
    ],
    [
      "a 16:9 cover's",
      { ratio: 16 / 9 },
      TALL_STAGES,
      [
        [168.369, 94.708, 11.815, 72.769],
        [342, 192.375, 24, 147.8125],
        [459.508, 258.473, 32.246, 198.599],
        [459.508, 258.473, 32.246, 198.599],
        [589.292, 331.477, 41.354, 254.692],
      ],
    ],
    [
      "the comment's square",
      { ratio: 1 },
      TALL_STAGES,
      [
        [168.369, 168.369, 11.815, 35.938],
        [342, 342, 24, 73],
        [459.508, 459.508, 32.246, 98.082],
        [459.508, 459.508, 32.246, 98.082],
        [589.292, 589.292, 41.354, 125.785],
      ],
    ],
    [
      "the profile picture's circle",
      "avatar",
      SQUARE_STAGES,
      [
        [210.462, 210.462, 14.769, 14.769],
        [342, 342, 24, 24],
        [459.508, 459.508, 32.246, 32.246],
        [459.508, 459.508, 32.246, 32.246],
        [589.292, 589.292, 41.354, 41.354],
      ],
    ],
  ] as const)("%s", (_name, shape, stages, frames) => {
    for (const [index, [inColumn, room, stands]] of stages.entries()) {
      vi.stubGlobal("innerHeight", room);
      const { unmount } = open(shape, { width: 1000, height: 1000 }, inColumn);
      outOfFlow();
      resizeTo(inColumn);
      const at = `${stands} in ${inColumn}`;
      expect(widthOf(stage()), at).toBe(stands);
      expect(stage().style.width, at).toBe(stands < inColumn ? `${stands}px` : "");
      const [width, height, left, top] = frames[index]!;
      const cut = screen.getByTestId("cropper").style;
      expect(parseFloat(cut.width), at).toBeCloseTo(width, 3);
      expect(parseFloat(cut.height), at).toBeCloseTo(height, 3);
      // The library centres the cut in the stage.
      const high = (stands * CROP_STAGE[kind].height) / CROP_STAGE[kind].width;
      expect((stands - parseFloat(cut.width)) / 2, at).toBeCloseTo(left, 2);
      expect((high - parseFloat(cut.height)) / 2, at).toBeCloseTo(top, 2);
      unmount();
    }
  });

  // What is kept is the share of the picture, never the frame's own pixels.
  it("shows a framing made under a 624 frame on a 672 stage as it was", () => {
    // 1000 × 1000 at twice the fill there: 1248 across, moved a tenth of it right.
    const made: Crop = {
      x: 124.8,
      y: 0,
      zoom: 1248 / 672,
      area: { x: 150, y: 250, width: 500, height: 500 },
      areaPercent: { x: 15, y: 25, width: 50, height: 50 },
      on: { stage: 672, frame: 624 },
    };
    for (const width of [672, 390]) {
      const { unmount } = open({ ratio: 1 }, { width: 1000, height: 1000 }, width, made);
      expect(held.area, `at ${width}`).toEqual(made.area);
      expect(Number(slider().value), `at ${width}`).toBeCloseTo(2, 6);
      // Drawn at the frame's size there: half the picture across it.
      const across = parseFloat(screen.getByTestId("cropper").style.width);
      expect(across, `at ${width}`).toBeCloseTo((width * 342) / 390, 3);
      const [, scale] = /scale\(([\d.]+)\)/.exec(stage().querySelector("img")!.style.transform)!;
      expect(Number(scale) * width, `at ${width}`).toBeCloseTo(2 * across, 2);
      unmount();
    }
  });
});

// The library listens on the document from the press to the release, so a
// cropper replaced on the way takes the gesture with it.
describe("a gesture in progress survives a change of the stage's size", () => {
  const PICTURE = { width: 1000, height: 1000 };
  const CROPS = [
    ["the square cover", { ratio: 1 }],
    ["the circle", "avatar"],
    ["the post's Square", "square"],
  ] as const;

  const container = () => stage().querySelector<HTMLElement>(".reactEasyCrop_Container")!;
  const picture = () => stage().querySelector("img");
  const frameWidth = () => parseFloat(screen.getByTestId("cropper").style.width);
  /** The next frame, in which the library answers a move. */
  const nextFrame = () =>
    act(() => {
      vi.advanceTimersByTime(20);
    });

  /** The column's new width, with no `load`: a picture that stays is not loaded again. */
  function relay(width: number) {
    column = width;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    act(() => {
      for (const report of [...observers]) report();
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
  }

  let at = { clientX: 0, clientY: 0 };
  function press() {
    at = { clientX: 200, clientY: 200 };
    fireEvent.mouseDown(container(), at);
  }
  /** Moves the pointer by shares of the frame; at twice the fill, a tenth of it is 50 of the 1000. */
  function drag(right: number, down: number) {
    at = { clientX: at.clientX + right * frameWidth(), clientY: at.clientY + down * frameWidth() };
    fireEvent.mouseMove(document, at);
  }

  it.each(CROPS)("a drag of %s, wider and narrower", (_name, shape) => {
    open(shape, PICTURE);
    zoomTo(2);
    const drawn = picture();
    press();
    drag(0.1, -0.1);
    nextFrame();
    expect(held.area).toEqual({ x: 200, y: 300, width: 500, height: 500 });

    relay(672);
    expect(held.area).toEqual({ x: 200, y: 300, width: 500, height: 500 });
    expect(Number(slider().value)).toBeCloseTo(2, 6);
    drag(0.1, -0.1);
    nextFrame();
    expect(held.area).toEqual({ x: 150, y: 350, width: 500, height: 500 });

    relay(360);
    expect(held.area).toEqual({ x: 150, y: 350, width: 500, height: 500 });
    // Let go before the frame that would have drawn the last move.
    drag(0.1, 0);
    fireEvent.mouseUp(document, at);
    nextFrame();
    expect(held.area).toEqual({ x: 100, y: 350, width: 500, height: 500 });
    expect(picture()).toBe(drawn);

    // Let go is let go, and the next drag starts from where the picture stands.
    drag(0.1, 0);
    nextFrame();
    expect(held.area).toEqual({ x: 100, y: 350, width: 500, height: 500 });
    press();
    drag(-0.1, 0);
    nextFrame();
    expect(held.area).toEqual({ x: 150, y: 350, width: 500, height: 500 });
  });

  it("a drag still reaches the picture's edges after it, and never past them", () => {
    open({ ratio: 1 }, PICTURE, 672);
    zoomTo(2);
    press();
    drag(0.4, 0.4);
    nextFrame();
    expect(held.area).toEqual({ x: 50, y: 50, width: 500, height: 500 });
    relay(390);
    drag(3, 3);
    nextFrame();
    expect(held.area).toEqual({ x: 0, y: 0, width: 500, height: 500 });
    drag(-6, -6);
    nextFrame();
    expect(held.area).toEqual({ x: 500, y: 500, width: 500, height: 500 });
  });

  it("a pinch", () => {
    open({ ratio: 1 }, PICTURE);
    zoomTo(2);
    const drawn = picture();
    const touch = (target: EventTarget, name: string, apart: number) => {
      const event = new Event(name, { bubbles: true, cancelable: true });
      const fingers = [200 - apart / 2, 200 + apart / 2].map((clientX) => ({ clientX, clientY: 200 }));
      Object.defineProperty(event, "touches", { value: name === "touchend" ? [] : fingers });
      act(() => {
        target.dispatchEvent(event);
      });
    };
    touch(container(), "touchstart", 100);
    touch(document, "touchmove", 120);
    nextFrame();
    expect(Number(slider().value)).toBeCloseTo(2.4, 6);
    relay(672);
    expect(Number(slider().value)).toBeCloseTo(2.4, 6);
    touch(document, "touchmove", 150);
    nextFrame();
    expect(Number(slider().value)).toBeCloseTo(3, 6);
    expect(held.area).toEqual({ x: 333, y: 333, width: 333, height: 333 });
    touch(document, "touchend", 0);
    nextFrame();
    expect(held.area).toEqual({ x: 333, y: 333, width: 333, height: 333 });
    expect(picture()).toBe(drawn);
  });

  /** Turns the wheel at `point`, in the stage's pixels: `by` is what the library's zoom gains. */
  const wheel = (point: { clientX: number; clientY: number }, by: number) =>
    fireEvent.wheel(container(), { ...point, deltaY: -200 * by });

  // The library takes a wheel's turn whether or not a button is held.
  it("a wheel's zoom with the button held stands about the pointer, and the drag goes on from it", () => {
    open({ ratio: 1 }, PICTURE);
    const at = { clientX: 295, clientY: 244 };
    fireEvent.mouseDown(container(), at);
    // From the fill, 342 / 390, to 1: 100 right of the stage's centre, the
    // picture's 792nd pixel stays under the pointer.
    wheel(at, 1 - 342 / 390);
    expect(held.zoom).toBeCloseTo(1, 6);
    expect(held.x).toBeCloseTo(-14.035, 2);
    expect(held.area).toEqual({ x: 98, y: 62, width: 877, height: 877 });
    // A twitch of the pointer moves the picture by as much, not back to the press.
    fireEvent.mouseMove(document, { ...at, clientX: 290 });
    nextFrame();
    expect(held.x).toBeCloseTo(-19.035, 2);
    expect(held.area).toEqual({ x: 110, y: 62, width: 877, height: 877 });
    fireEvent.mouseUp(document, { ...at, clientX: 290 });
    nextFrame();
    expect(held.area).toEqual({ x: 110, y: 62, width: 877, height: 877 });
  });

  it("a wheel's zoom with the button held, after the stage changed its size", () => {
    open({ ratio: 1 }, PICTURE);
    zoomTo(2);
    fireEvent.mouseDown(container(), { clientX: 295, clientY: 244 });
    const at = { clientX: 329.2, clientY: 244 };
    fireEvent.mouseMove(document, at);
    nextFrame();
    expect(held.area).toEqual({ x: 200, y: 250, width: 500, height: 500 });
    relay(672);
    // On the 672 stage the pointer stands 6.8 left of the centre and 176.4 over it.
    wheel(at, 0.5);
    expect(held.x).toBeCloseTo(77.668, 2);
    expect(held.y).toBeCloseTo(50.298, 2);
    expect(held.area).toEqual({ x: 254, y: 272, width: 389, height: 389 });
    fireEvent.mouseMove(document, { ...at, clientX: at.clientX - 0.1 * frameWidth() });
    nextFrame();
    expect(held.area).toEqual({ x: 293, y: 272, width: 389, height: 389 });
  });

  // AvatarCrop.md:23-29: the settling line stands until the last change lands.
  it("a drag of the profile picture while the settling line leaves the page", async () => {
    kind = "avatar";
    source = PICTURE;
    vi.stubGlobal("innerHeight", 360);
    function Page({ settling }: { settling: boolean }) {
      const [crop, setCrop] = useState(CENTERED);
      return (
        <main style={{ display: "flex", flexDirection: "column", paddingLeft: "24px", paddingRight: "24px" }}>
          <CropFrame
            src="blob:picture"
            shape="avatar"
            crop={crop}
            zoomSlider
            onChange={(next) => {
              held = next;
              setCrop(next);
            }}
          />
          {settling && <div data-height={16} />}
          <div data-height={40} />
        </main>
      );
    }
    const page = render(<Page settling />);
    outOfFlow();
    loaded();
    resizeTo(390);
    expect(stage().style.width).toBe("304px");
    zoomTo(2);
    const drawn = picture();
    press();
    drag(0.1, 0);
    nextFrame();
    expect(held.area).toEqual({ x: 200, y: 250, width: 500, height: 500 });
    await act(async () => {
      page.rerender(<Page settling={false} />);
    });
    expect(stage().style.width).toBe("320px");
    drag(0.1, 0);
    nextFrame();
    expect(held.area).toEqual({ x: 150, y: 250, width: 500, height: 500 });
    expect(picture()).toBe(drawn);
  });
});

// A draft saved before a framing named its stage holds the share all the same.
describe("a framing that names no stage", () => {
  it.each([
    ["the square cover", { ratio: 1 }],
    ["the circle", "avatar"],
    ["the post's Square", "square"],
  ] as const)("is drawn from its share: %s", (_name, shape) => {
    const first = open(shape, { width: 1000, height: 1000 });
    zoomTo(2);
    arrow("ArrowRight", true);
    const { x, y, zoom, area, areaPercent } = held;
    const saved: Crop = { x, y, zoom, area, areaPercent };
    expect(saved.area).toEqual({ x: 150, y: 250, width: 500, height: 500 });
    first.unmount();
    for (const width of [672, 390, 360]) {
      const { unmount } = open(shape, { width: 1000, height: 1000 }, width, saved);
      expect(Number(slider().value), `at ${width}`).toBeCloseTo(2, 6);
      // Looked at, it stays what would have been published.
      expect(held.area, `at ${width}`).toEqual(saved.area);
      for (const write of writes) expect(write.area, `at ${width}`).toEqual(saved.area);
      // And it is counted on this stage from then on, which a change of the
      // post's shape reads its place by.
      expect(held.on?.stage, `at ${width}`).toBe(width);
      arrow("ArrowLeft");
      expect(held.area, `at ${width}`).toEqual({ x: 160, y: 250, width: 500, height: 500 });
      unmount();
    }
  });

  // Looked at and left: the one write names the stage and says the place in
  // its pixels, and what would be published is the saved draft's to the digit.
  it.each([672, 390, 360])("is written once at %i, its rectangle and its share untouched", (width) => {
    const first = open("square", { width: 1000, height: 1000 });
    zoomTo(2);
    arrow("ArrowRight", true);
    const { x, y, zoom, area, areaPercent } = held;
    const saved: Crop = { x, y, zoom, area, areaPercent };
    first.unmount();
    const { unmount } = open("square", { width: 1000, height: 1000 }, width, saved);
    unmount();
    expect(writes).toHaveLength(1);
    const { on, ...written } = writes[0]!;
    expect(on).toEqual({ stage: width, frame: width });
    expect(JSON.stringify([written.area, written.areaPercent])).toBe(JSON.stringify([area, areaPercent]));
    expect(Object.keys(written).sort()).toEqual(["area", "areaPercent", "x", "y", "zoom"]);
    expect(written.x).toBeCloseTo((x * width) / 390, 6);
    expect(written.y).toBeCloseTo((y * width) / 390, 6);
    expect(written.zoom).toBeCloseTo(zoom, 6);
  });

  it("keeps its own numbers where it has no share to be drawn from", () => {
    open({ ratio: 1 }, { width: 1000, height: 1000 }, 672, { x: 20, y: 0, zoom: 1.5, area: null, areaPercent: null });
    expect(held).toMatchObject({ x: 20, y: 0, zoom: 1.5 });
  });
});
