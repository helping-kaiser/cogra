import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CENTERED, stageOf, type Crop, type Size } from "@/lib/ui2/media/crop";

import { SquareCrop, type SquareCropFraming, type SquareCropPicture } from "./square-crop";

// The board is design/designs/canonical/screens/ReplyCrop.jsx, its rules
// behavior/ReplyCrop.md. The real `react-easy-crop` runs here, as in
// `crop-step.test.tsx`: what a picture keeps while another stands on the stage
// lives in the library's own lifecycle, which a stub cannot show. jsdom lays
// nothing out, so the layout the library reads is given: the stage 390 wide,
// its container 390 × 488, and each picture's own pixels by its source.
const SOURCES: Readonly<Record<string, Size>> = {
  "blob:one": { width: 1200, height: 1600 },
  "blob:two": { width: 1600, height: 1200 },
  "blob:three": { width: 1000, height: 1000 },
  "blob:four": { width: 2000, height: 1000 },
  "/media/published-square": { width: 1080, height: 1080 },
  // Drawn at its own pixels, exactly as wide as the frame: its fill is 1.
  "blob:exact": { width: 342, height: 400 },
};
/** The column the stage stands in, and the observers that report its change. */
let stageWidth = 390;
let observers: (() => void)[] = [];

beforeEach(() => {
  stageWidth = 390;
  observers = [];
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
  const widthOf = (element: HTMLElement) => parseFloat(element.style.width) || stageWidth;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return widthOf(this);
  });
  // The library scales a picture down whose offset is under its own pixels.
  const offsetOf = (element: HTMLElement, side: "width" | "height") => {
    const own = SOURCES[element.getAttribute("src") ?? ""];
    return own !== undefined && own.width <= 390 && own.height <= 488 ? own[side] : 1;
  };
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return offsetOf(this, "width");
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return offsetOf(this, "height");
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => {
    const { width, height } = stageOf("cover", widthOf(screen.getByTestId("replyCrop.viewport")));
    return { x: 0, y: 0, left: 0, top: 0, width, height, right: width, bottom: height, toJSON: () => ({}) } as DOMRect;
  });
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockImplementation(function (this: HTMLImageElement) {
    return SOURCES[this.getAttribute("src") ?? ""]?.width ?? 0;
  });
  vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockImplementation(function (this: HTMLImageElement) {
    return SOURCES[this.getAttribute("src") ?? ""]?.height ?? 0;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const picture = (id: string, src = `blob:${id}`, crop: Crop = CENTERED): SquareCropPicture => ({ id, src, crop });
const FOUR = ["one", "two", "three", "four"].map((id) => picture(id));

const LEAVE_REPLY = "Leave — the reply is discarded";
const LEAVE_EDIT = "Leave — the edit is discarded";

/** Opens the crop as the reply does, unless told otherwise, and loads its picture. */
function open(over: Partial<Parameters<typeof SquareCrop>[0]> = {}) {
  const calls = {
    onBack: vi.fn(),
    onLeave: vi.fn(),
    onNext: vi.fn<(framings: readonly SquareCropFraming[]) => void>(),
  };
  const pictures = over.pictures ?? [picture("one")];
  render(
    <SquareCrop
      title="Crop"
      backLabel="Back a step"
      leaveLabel={LEAVE_REPLY}
      pictures={pictures}
      first={pictures[0]!.id}
      {...calls}
      {...over}
    />,
  );
  loaded();
  return calls;
}

/** The element a registered name stands on, once and only once. */
function node(path: string): HTMLElement {
  const found = screen.queryAllByTestId(path);
  expect(found, `elements named ${path}`).toHaveLength(1);
  return found[0]!;
}

/** The browser's `load` on the picture the stage shows. */
function loaded() {
  for (const image of screen.queryByTestId("replyCrop.viewport")?.querySelectorAll("img") ?? []) {
    act(() => {
      fireEvent.load(image);
    });
  }
}

const staged = () => node("replyCrop.viewport").querySelector("img")?.getAttribute("src");
const slider = () => node("replyCrop.zoom.input") as HTMLInputElement;
const thumbs = () => screen.queryAllByTestId("replyCrop.pictures.thumb");
const door = (index: number) => thumbs()[index]!.closest("button")!;

function tap(index: number) {
  fireEvent.click(door(index));
  loaded();
}

/** An arrow pressed and let go on the stage; the library measures on the letting go. */
function arrow(key: string, shiftKey = false) {
  const pan = screen.getByRole("group", { name: "Move the picture" });
  fireEvent.keyDown(pan, { key, shiftKey });
  fireEvent.keyUp(pan, { key, shiftKey });
}

/** What `Next` hands back. */
function framings(calls: ReturnType<typeof open>): readonly SquareCropFraming[] {
  fireEvent.click(node("replyCrop.next"));
  expect(calls.onNext).toHaveBeenCalledTimes(1);
  return calls.onNext.mock.calls[0]![0];
}

describe("the frame", () => {
  // ReplyCrop.md:5: "the frame standing 342 × 342 at 73 below the top of the
  // 390 × 488 stage, between the 24 gutters". The library centres it.
  it("stands the comment's square, 342 × 342, on the 390 × 488 stage", () => {
    open();
    expect(node("replyCrop.viewport").style.aspectRatio).toBe("390 / 488");
    const frame = within(node("replyCrop.viewport")).getByTestId("cropper");
    expect(frame.style.width).toBe("342px");
    expect(frame.style.height).toBe("342px");
    expect(frame).toHaveClass("cg-crop-frame--cover");
  });

  // ReplyCrop.md:7: "the crop offers no shape chips and no line under the zoom slider".
  it("offers no shape chips and no line: one picture leaves the header, the stage, the zoom and Next", () => {
    open();
    expect(screen.queryAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual([
      "Back a step",
      LEAVE_REPLY,
      "Next",
    ]);
    const words = [...document.querySelectorAll("h1, p, button")]
      .filter((element) => !element.classList.contains("sr-only"))
      .map((element) => element.textContent)
      .filter((text) => text !== "");
    expect(words).toEqual(["Crop", "Next"]);
  });
});

describe("the strip", () => {
  // ReplyCrop.md:23: "no strip stands GIVEN one picture was picked".
  it("does not stand for one picture", () => {
    open();
    expect(staged()).toBe("blob:one");
    expect(screen.queryByTestId("replyCrop.pictures")).toBeNull();
    expect(thumbs()).toHaveLength(0);
  });

  // ReplyCrop.md:21: "the framed picture outlined and the rest at 65 %";
  // :39: "the first new picture takes the crop viewport".
  it("holds four pictures in the caller's order, the one the caller names on the stage", () => {
    open({ pictures: FOUR, first: "three" });
    expect(staged()).toBe("blob:three");
    const strip = node("replyCrop.pictures");
    expect(within(strip).getAllByRole("button")).toHaveLength(4);
    expect(thumbs().map((thumb) => thumb.querySelector("img")?.getAttribute("src"))).toEqual(FOUR.map((each) => each.src));
    expect(thumbs().map((thumb) => thumb.getAttribute("data-testid-key"))).toEqual(["1", "2", "3", "4"]);
    for (const [index, thumb] of thumbs().entries()) {
      expect(thumb.style.width).toBe("48px");
      expect(door(index).getAttribute("aria-current")).toBe(index === 2 ? "true" : "false");
      expect(door(index).classList.contains("outline-primary")).toBe(index === 2);
      expect(door(index).classList.contains("opacity-65")).toBe(index !== 2);
    }
  });

  // A door names itself in words the rules already say (copy-voice.md:1116).
  it("names each picture's door by its place", () => {
    open({ pictures: FOUR });
    expect([0, 1, 2, 3].map((index) => thumbs()[index] && door(index).getAttribute("aria-label"))).toEqual([
      "Picture 1 of 4",
      "Picture 2 of 4",
      "Picture 3 of 4",
      "Picture 4 of 4",
    ]);
  });

  // ReplyCrop.md:29: "that picture takes the crop viewport for its own framing
  // AND every other picture keeps the framing it was given".
  it("gives the stage to the picture tapped, and every picture keeps its framing", () => {
    open({ pictures: FOUR });
    expect(staged()).toBe("blob:one");
    fireEvent.change(slider(), { target: { value: "3" } });
    expect(Number(slider().value)).toBeCloseTo(3, 2);
    tap(1);
    expect(staged()).toBe("blob:two");
    expect(door(1).getAttribute("aria-current")).toBe("true");
    expect(door(0).getAttribute("aria-current")).toBe("false");
    expect(Number(slider().value)).toBeCloseTo(1, 2);
    fireEvent.change(slider(), { target: { value: "2" } });
    tap(0);
    expect(staged()).toBe("blob:one");
    expect(Number(slider().value)).toBeCloseTo(3, 2);
    tap(1);
    expect(Number(slider().value)).toBeCloseTo(2, 2);
  });
});

describe("the header", () => {
  // ReplyCrop.md:55, :57, :67, :69: each entrance names the arrow and the X.
  it.each([
    ["the reply", "Back a step", LEAVE_REPLY],
    ["a comment edit", "Back to the edit", LEAVE_EDIT],
  ])("shows and speaks the names it is given from %s, and reports each press once", (_from, backLabel, leaveLabel) => {
    const calls = open({ backLabel, leaveLabel });
    expect(node("replyCrop.header.title")).toHaveTextContent("Crop");
    expect(node("replyCrop.header.back")).toHaveAccessibleName(backLabel);
    expect(node("replyCrop.header.leave")).toHaveAccessibleName(leaveLabel);
    fireEvent.click(node("replyCrop.header.back"));
    expect(calls.onBack).toHaveBeenCalledTimes(1);
    expect(calls.onLeave).not.toHaveBeenCalled();
    fireEvent.click(node("replyCrop.header.leave"));
    expect(calls.onLeave).toHaveBeenCalledTimes(1);
    expect(calls.onBack).toHaveBeenCalledTimes(1);
    expect(calls.onNext).not.toHaveBeenCalled();
  });
});

describe("Next", () => {
  // ReplyCrop.md:19: "Next is pinned in the foot"; :17: "the page scrolls
  // under the pinned Next".
  it("stands outside what scrolls", () => {
    open({ pictures: FOUR });
    const scroller = node("replyCrop.viewport").closest(".overflow-y-auto");
    expect(scroller).not.toBeNull();
    expect(scroller).toContainElement(node("replyCrop.zoom"));
    expect(scroller).toContainElement(node("replyCrop.pictures"));
    expect(scroller).not.toContainElement(node("replyCrop.next"));
  });

  it("reports every picture's framing in the caller's order, the ones never on the stage as they came", () => {
    const held: Crop = { x: 4, y: 5, zoom: 2, area: { x: 1, y: 2, width: 3, height: 3 }, areaPercent: null };
    const pictures = [picture("one"), picture("two"), picture("three"), picture("four", "blob:four", held)];
    const calls = open({ pictures, first: "two" });
    // The 1600 × 1200 picture at twice its fill shows 600 of its 1200 across;
    // Shift and an arrow move it a tenth of itself, 160.
    fireEvent.change(slider(), { target: { value: "2" } });
    arrow("ArrowRight", true);
    tap(0);
    const reported = framings(calls);
    expect(reported.map((each) => each.id)).toEqual(["one", "two", "three", "four"]);
    // The 1200 × 1600 picture at rest: its centred square.
    expect(reported[0]!.crop.area).toEqual({ x: 0, y: 200, width: 1200, height: 1200 });
    expect(reported[1]!.crop.area).toEqual({ x: 340, y: 300, width: 600, height: 600 });
    expect(reported[2]!.crop).toEqual(CENTERED);
    expect(reported[3]!.crop).toEqual(held);
  });
});

// ReplyCrop.md:43, :45: a picture the comment already holds "is framed within
// its published square"; "the zoom slider's floor is the published square's
// fill and its ceiling 10×". The square is handed in as the picture itself.
describe("the limits", () => {
  const HELD = [picture("held", "/media/published-square")];

  it("runs the zoom from the given picture's fill to 10× and never past either", () => {
    open({ pictures: HELD });
    expect(slider()).toHaveAttribute("min", "1");
    expect(slider()).toHaveAttribute("max", "10");
    expect(Number(slider().value)).toBeCloseTo(1, 2);
    fireEvent.keyDown(node("replyCrop.viewport"), { key: "-" });
    expect(Number(slider().value)).toBeCloseTo(1, 2);
    fireEvent.change(slider(), { target: { value: "10" } });
    fireEvent.keyDown(node("replyCrop.viewport"), { key: "+" });
    expect(Number(slider().value)).toBeCloseTo(10, 2);
  });

  it("shows a published square whole at the floor, and no arrow moves it out of the frame", () => {
    const calls = open({ pictures: HELD });
    for (const key of ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"]) arrow(key, true);
    const [held] = framings(calls);
    expect(held!.crop.area).toEqual({ x: 0, y: 0, width: 1080, height: 1080 });
  });

  it("frames it tighter, inside the square it was given", () => {
    const calls = open({ pictures: HELD });
    fireEvent.change(slider(), { target: { value: "2" } });
    for (let press = 0; press < 12; press += 1) arrow("ArrowRight", true);
    const [held] = framings(calls);
    expect(held!.crop.area).toEqual({ x: 0, y: 270, width: 540, height: 540 });
  });
});

// design/designs/canonical/nodes.json, `ReplyCrop`.
describe("the registered names", () => {
  it("stands every replyCrop name on its element", () => {
    open({ pictures: FOUR });
    const header = node("replyCrop.header");
    for (const name of ["back", "title", "leave"]) expect(header).toContainElement(node(`replyCrop.header.${name}`));
    expect(node("replyCrop.header.title").tagName).toBe("H1");
    expect(node("replyCrop.zoom")).toContainElement(node("replyCrop.zoom.input"));
    expect(node("replyCrop.zoom.input")).toHaveAccessibleName("Zoom");
    expect(within(node("replyCrop.pictures")).getAllByTestId("replyCrop.pictures.thumb")).toHaveLength(4);
    expect(node("replyCrop.next").tagName).toBe("BUTTON");
    expect(node("replyCrop.next")).toHaveTextContent("Next");
  });
});

// ReplyCrop.md:15, :47: the picture scales with the stage, and a framing left
// at the whole square replaces nothing. The square stands 624 across at a 672
// column and 342 at 390, not the same share of the stage.
describe("a change of the column's width", () => {
  function resizeTo(width: number) {
    stageWidth = width;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    act(() => {
      for (const report of [...observers]) report();
    });
    loaded();
  }

  it("leaves a published square nobody touched whole", () => {
    stageWidth = 672;
    const calls = open({ pictures: [picture("held", "/media/published-square")] });
    resizeTo(672);
    resizeTo(390);
    const [held] = framings(calls);
    expect(held!.crop.area).toEqual({ x: 0, y: 0, width: 1080, height: 1080 });
  });

  it("brings a picture back framed as it was left", () => {
    const calls = open({ pictures: FOUR, first: "three" });
    fireEvent.change(slider(), { target: { value: "2" } });
    arrow("ArrowRight", true);
    tap(0);
    resizeTo(672);
    tap(2);
    expect(Number(slider().value)).toBeCloseTo(2, 6);
    const reported = framings(calls);
    expect(reported[2]!.crop.area).toEqual({ x: 150, y: 250, width: 500, height: 500 });
  });
});

describe("Home", () => {
  it("centres a picture whose fill is exactly 1, and settles", () => {
    // React only warns of updates without end, and the test would never return.
    vi.spyOn(console, "error").mockImplementation((message: unknown) => {
      throw new Error(String(message));
    });
    const calls = open({ pictures: [picture("exact")] });
    fireEvent.change(slider(), { target: { value: "2" } });
    arrow("ArrowRight", true);
    fireEvent.keyDown(node("replyCrop.viewport"), { key: "Home" });
    expect(Number(slider().value)).toBe(1);
    const [exact] = framings(calls);
    expect(exact!.crop.area).toEqual({ x: 0, y: 29, width: 342, height: 342 });
  });
});

// ReplyCrop.md:13-17 and design/readme.md, "The crop stage fits the window".
// Beside the stage stand the header's 48, the zoom's 48, the foot's 68, 20 of
// the column's padding and a gap of 12, with a strip 48 and 12 more.
describe("the stage fits the window", () => {
  const HEIGHTS: Readonly<Record<string, number>> = {
    "replyCrop.header": 48,
    "replyCrop.zoom": 48,
    "replyCrop.pictures": 48,
  };

  function openIn(width: number, height: number, pictures: SquareCropPicture[], styles = "") {
    stageWidth = width;
    vi.stubGlobal("innerHeight", height);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      if (this.matches(".pb-4.pt-3")) return 68;
      return HEIGHTS[this.dataset.testid ?? ""] ?? 1;
    });
    const sheet = document.createElement("style");
    sheet.textContent =
      ".flex-col { display: flex; flex-direction: column; } .gap-3 { row-gap: 12px; } " +
      ".pb-3 { padding-bottom: 12px; } .m-0 { margin: 0; } .pt-2 { padding-top: 8px; } .sr-only { position: absolute; }" + styles;
    document.head.append(sheet);
    open({ pictures });
    sheet.remove();
  }

  it.each([
    // (720 − 256) · 390 / 488 = 370.8, and with no strip (720 − 196): 418.8.
    [672, 720, "a strip", FOUR, 370],
    [672, 720, "no strip", [FOUR[0]!], 418],
    // (664 − 256) · 390 / 488 = 326.1, and with no strip (664 − 196): 374.02.
    [390, 664, "a strip", FOUR, 326],
    [390, 664, "no strip", [FOUR[0]!], 374],
  ] as const)("in a %i × %i window with %s", (width, height, _strip, pictures, stands) => {
    openIn(width, height, [...pictures]);
    expect(node("replyCrop.viewport").style.width).toBe(`${stands}px`);
    // The frame between the gutters, scaled with the stage up to the column's own 24.
    const frame = within(node("replyCrop.viewport")).getByTestId("cropper");
    expect(parseFloat(frame.style.width)).toBeCloseTo(stands - 48 * Math.min(1, stands / 390), 2);
  });

  // ReplyCrop.md:15: "stands centred in the column", which is the window here:
  // the 24 of the column's own padding and the margin leave 8 on each side.
  it("stands centred, 8 from each edge, where it is 374 in a 390 column", () => {
    openIn(390, 664, [FOUR[0]!], " .px-6 { padding-left: 24px; padding-right: 24px; }");
    const { width, marginLeft, marginRight } = node("replyCrop.viewport").style;
    expect(width).toBe("374px");
    expect(24 + parseFloat(marginLeft)).toBe(8);
    expect(24 + parseFloat(marginRight)).toBe(8);
  });
});
