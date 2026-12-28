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
  // The frame's share of the stage is not the same at 672 (624) and 390 (342).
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
    expect(standing().height).toBeCloseTo(391.66, 2);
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
    // 392 − 2 · 24: the gutter is never wider than the column's own.
    expect(frame().width).toBe("344px");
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
    expect(frame().width).toBe("624px");
    expect(held.area).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
  });
});
