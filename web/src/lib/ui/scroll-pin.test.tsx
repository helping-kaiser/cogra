import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useLayoutEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ScrollHostProvider, useScrollHost } from "./scroll-host";

import {
  anchorIn,
  driftOf,
  measureAnchors,
  placeOf,
  topOfAnchor,
  usePinnedPlace,
  type ScrollPlace,
} from "./scroll-pin";

describe("the anchor", () => {
  const items = [
    { id: "a", top: -400, bottom: -120 },
    { id: "b", top: -120, bottom: 260 },
    { id: "c", top: 260, bottom: 600 },
  ];

  it("is the first item the reader has not read past", () => {
    expect(anchorIn(items)?.id).toBe("b");
  });

  it("is the top item for a reader who has not moved", () => {
    expect(anchorIn([{ id: "a", top: 0, bottom: 280 }])?.id).toBe("a");
  });

  it("is nothing at all once every item is above the reader", () => {
    expect(anchorIn([{ id: "a", top: -800, bottom: -20 }])).toBeNull();
  });

  it("carries the offset with it, so a place survives losing its anchor", () => {
    expect(placeOf(1240, items)).toEqual({ offset: 1240, anchorId: "b", anchorTop: -120 });
    expect(placeOf(1240, [])).toEqual({ offset: 1240, anchorId: null, anchorTop: 0 });
  });
});

describe("the drift", () => {
  const place: ScrollPlace = { offset: 1000, anchorId: "b", anchorTop: 120 };

  it("follows an anchor that something above it pushed down", () => {
    expect(driftOf(place, 320)).toBe(200);
  });

  it("follows an anchor that something above it pulled up", () => {
    expect(driftOf(place, 40)).toBe(-80);
  });

  it("is nothing when the anchor sits where it sat", () => {
    expect(driftOf(place, 120)).toBe(0);
  });

  it("leaves the restored offset alone when the anchor is gone", () => {
    expect(driftOf(place, null)).toBe(0);
    expect(driftOf({ offset: 1000, anchorId: null, anchorTop: 0 }, 400)).toBe(0);
  });
});

// jsdom runs no layout, so the scroller is modelled: an item's client rect is
// where it sits in the column minus how far the column has been scrolled, which
// is the one thing a real scroller does that this file depends on.
describe("holding the reader's place", () => {
  let scroller: HTMLElement;
  let host: { current: HTMLElement };
  let layout: Record<string, number>;
  let resized: Set<() => void>;
  const NativeResizeObserver = globalThis.ResizeObserver;

  function item(id: string) {
    const element = document.createElement("div");
    element.setAttribute("data-scroll-anchor", id);
    element.getBoundingClientRect = () =>
      new DOMRect(0, (layout[id] ?? 0) - scroller.scrollTop, 400, 200);
    return element;
  }

  beforeEach(() => {
    resized = new Set();
    globalThis.ResizeObserver = class {
      constructor(readonly callback: () => void) {
        resized.add(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {
        resized.delete(this.callback);
      }
    } as unknown as typeof ResizeObserver;

    layout = { a: 200, b: 1120, c: 2000 };
    scroller = document.createElement("div");
    scroller.getBoundingClientRect = () => new DOMRect(0, 0, 400, 800);
    scroller.append(item("a"), item("b"), item("c"));
    document.body.append(scroller);
    host = { current: scroller };
  });

  afterEach(() => {
    scroller.remove();
    globalThis.ResizeObserver = NativeResizeObserver;
  });

  /** Everything the surface renders is already in the DOM; this is the hook. */
  function Pinned({
    place,
    record = () => {},
  }: {
    place: ScrollPlace | null;
    record?: (place: ScrollPlace) => void;
  }) {
    usePinnedPlace({ host, place, record });
    return null;
  }

  /** A banner or a picture landing above the reader moves everything under it. */
  function growAbove(by: number) {
    layout = { a: layout.a, b: layout.b + by, c: layout.c + by };
    for (const callback of [...resized]) callback();
  }

  const place: ScrollPlace = { offset: 1000, anchorId: "b", anchorTop: 120 };

  it("lands on the anchor, not on the number", () => {
    // The reader left with `b` 120px down the screen; since then something
    // above it has grown by 200, so the number alone would land 200 too far up.
    layout = { a: 200, b: 1320, c: 2200 };
    render(<Pinned place={place} />);
    expect(scroller.scrollTop).toBe(1200);
    expect(topOfAnchor(scroller, "b")).toBe(120);
  });

  it("follows the anchor through what lands after the restore", () => {
    render(<Pinned place={place} />);
    expect(scroller.scrollTop).toBe(1000);
    growAbove(180);
    expect(topOfAnchor(scroller, "b")).toBe(120);
    expect(scroller.scrollTop).toBe(1180);
  });

  it("stops holding the moment the reader moves it themselves", () => {
    render(<Pinned place={place} />);
    scroller.scrollTop = 400;
    fireEvent.scroll(scroller);

    growAbove(180);
    expect(scroller.scrollTop).toBe(400);
  });

  it("records where the reader stopped, anchor and all", async () => {
    const places: ScrollPlace[] = [];
    render(<Pinned place={place} record={(next) => places.push(next)} />);
    scroller.scrollTop = 1240;
    fireEvent.scroll(scroller);
    // `b` runs 1120..1320 in the column, so at 1240 its last 80px are still on
    // screen — it is what the reader is reading, 120px above the top edge.
    await waitFor(() =>
      expect(places.at(-1)).toEqual({ offset: 1240, anchorId: "b", anchorTop: -120 }),
    );
  });

  // The scroller belongs to the shell, not to the surface, so it arrives
  // carrying wherever the last surface left it — and the surface's own links
  // have turned Next's scroll handling off. A first arrival starts at the top
  // because this puts it there.
  it("starts a first arrival at the top, and then leaves it alone", () => {
    scroller.scrollTop = 900;
    render(<Pinned place={null} />);
    expect(scroller.scrollTop).toBe(0);
    growAbove(180);
    expect(scroller.scrollTop).toBe(0);
  });

  // "If S is not scrolled away from the origin of its scrolling area in its
  // block flow direction, then do not select an anchor node for S" (CSS Scroll
  // Anchoring §2.1). A reader at the top is there to see what is at the top.
  it("anchors nothing at the origin, so what lands above can be seen", () => {
    // `b` sits at 1120 with the column unscrolled; holding it would follow the
    // 180 that lands above it and take the top off the screen.
    render(<Pinned place={{ offset: 0, anchorId: "b", anchorTop: 1120 }} />);
    expect(scroller.scrollTop).toBe(0);
    growAbove(180);
    expect(scroller.scrollTop).toBe(0);
  });

  // The scroller is the shell's, so the surface drawn next moves it in its own
  // first commit — before a passive cleanup of the leaving surface would have
  // run. Whatever it does to the scroller is not the reader's place here.
  describe("on the way out", () => {
    /** The next surface: it clears this one's items and takes the scroller to its top. */
    function NextSurface() {
      useLayoutEffect(() => {
        scroller.replaceChildren();
        scroller.scrollTop = 0;
        fireEvent.scroll(scroller);
      }, []);
      return null;
    }
    function Swap({ leaving, record }: { leaving: boolean; record: (place: ScrollPlace) => void }) {
      return leaving ? <NextSurface /> : <Pinned place={null} record={record} />;
    }
    const twoFrames = () =>
      act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

    it("hears nothing the next surface does to the scroller in the commit that swaps them", async () => {
      const places: ScrollPlace[] = [];
      const record = (next: ScrollPlace) => places.push(next);
      const view = render(<Swap leaving={false} record={record} />);
      scroller.scrollTop = 1240;
      fireEvent.scroll(scroller);
      await waitFor(() => expect(places.at(-1)?.offset).toBe(1240));

      view.rerender(<Swap leaving record={record} />);
      await twoFrames();
      expect(places.at(-1)).toEqual({ offset: 1240, anchorId: "b", anchorTop: -120 });
    });

    it("drops a measurement still waiting on its frame — it would measure the next page", async () => {
      const places: ScrollPlace[] = [];
      const record = (next: ScrollPlace) => places.push(next);
      const view = render(<Swap leaving={false} record={record} />);
      scroller.scrollTop = 1240;
      fireEvent.scroll(scroller);
      // Gone before the frame that would have measured it.
      view.rerender(<Swap leaving record={record} />);
      await twoFrames();
      expect(places).toEqual([]);
    });
  });

  it("stands on the offset alone when the anchor is no longer in the list", () => {
    render(<Pinned place={{ offset: 1000, anchorId: "gone", anchorTop: 120 }} />);
    expect(scroller.scrollTop).toBe(1000);
  });
});

// A COLD LOAD — a typed address, a reload — mounts the shell and the surface in
// ONE commit. The scroller is the shell's element and the surface sits inside
// it, so React attaches the shell's ref only after the surface's own layout
// effects have run: in that commit the surface's layout effect sees no
// scroller. After a client-side navigation the shell is already standing and
// the ref is set; these tests pin that a cold load ends up the same.
describe("on a cold load, where the shell and the surface mount in one commit", () => {
  function Surface({ record }: { record: (place: ScrollPlace) => void }) {
    usePinnedPlace({ host: useScrollHost(), place: null, record });
    return (
      <>
        <div data-scroll-anchor="a" />
        <div data-scroll-anchor="b" />
      </>
    );
  }
  function NextSurface() {
    const host = useScrollHost();
    useLayoutEffect(() => {
      const scroller = host?.current;
      if (!scroller) return;
      scroller.scrollTop = 0;
      fireEvent.scroll(scroller);
    }, [host]);
    return null;
  }
  /** The shell as `shell.tsx` builds it: the scroller is a ref on its own element. */
  function Shell({ leaving = false, record }: { leaving?: boolean; record: (place: ScrollPlace) => void }) {
    const scroller = useRef<HTMLDivElement>(null);
    return (
      <ScrollHostProvider value={scroller}>
        <div ref={scroller} data-testid="app-scroller">
          {leaving ? <NextSurface /> : <Surface record={record} />}
        </div>
      </ScrollHostProvider>
    );
  }
  const twoFrames = () =>
    act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

  it("records where the reader scrolls the shell's scroller to", async () => {
    const places: ScrollPlace[] = [];
    render(<Shell record={(next) => places.push(next)} />);
    const scroller = screen.getByTestId("app-scroller");
    scroller.scrollTop = 1240;
    fireEvent.scroll(scroller);
    await waitFor(() => expect(places.at(-1)?.offset).toBe(1240));
  });

  it("still hears nothing the next surface does to the scroller as it swaps in", async () => {
    const places: ScrollPlace[] = [];
    const record = (next: ScrollPlace) => places.push(next);
    const view = render(<Shell record={record} />);
    const scroller = screen.getByTestId("app-scroller");
    scroller.scrollTop = 1240;
    fireEvent.scroll(scroller);
    await waitFor(() => expect(places.at(-1)?.offset).toBe(1240));

    view.rerender(<Shell leaving record={record} />);
    await twoFrames();
    expect(places.at(-1)?.offset).toBe(1240);
  });
});

describe("measuring the page", () => {
  it("reads every anchored item from the top of the scrollport", () => {
    const scroller = document.createElement("div");
    scroller.getBoundingClientRect = () => new DOMRect(0, 56, 400, 800);
    for (const [id, top] of Object.entries({ a: -244, b: 156 })) {
      const element = document.createElement("div");
      element.setAttribute("data-scroll-anchor", id);
      element.getBoundingClientRect = () => new DOMRect(0, top, 400, 200);
      scroller.append(element);
    }
    document.body.append(scroller);

    // The port's own top is subtracted: a shell that starts 56px down the
    // window must not read as 56px of scroll.
    expect(measureAnchors(scroller)).toEqual([
      { id: "a", top: -300, bottom: -100 },
      { id: "b", top: 100, bottom: 300 },
    ]);
    expect(topOfAnchor(scroller, "b")).toBe(100);
    expect(topOfAnchor(scroller, "gone")).toBeNull();
    scroller.remove();
  });
});
