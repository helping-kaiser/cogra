import { describe, expect, it } from "vitest";

import { appendPage, placeReached, placeRow, readThrough, weave, type Row } from "./thread-rows";

const row = (id: string, minute: number, state: "LANDED" | "PENDING" = "LANDED") =>
  ({
    id,
    createdAt: new Date(Date.UTC(2026, 7, 12, 10, minute)).toISOString(),
    landing: { state },
  }) as Row;
const ids = (rows: readonly Row[]) => rows.map((each) => each.id);

describe("placing a comment read by its id", () => {
  it("stands newest first in the thread and oldest first in a branch", () => {
    const thread = [row("c", 9), row("a", 1)];
    expect(ids(placeRow(thread, row("b", 5), "newestFirst"))).toEqual(["c", "b", "a"]);
    expect(ids(placeRow([...thread].reverse(), row("b", 5), "oldestFirst"))).toEqual(["a", "b", "c"]);
  });

  it("keeps the comments still settling at the head of the thread and the end of a branch", () => {
    const pending = row("p", 1, "PENDING");
    expect(ids(placeRow([pending], row("b", 5), "newestFirst"))).toEqual(["p", "b"]);
    expect(ids(placeRow([row("b", 5)], pending, "oldestFirst"))).toEqual(["b", "p"]);
    expect(ids(placeRow([pending], row("b", 5), "oldestFirst"))).toEqual(["b", "p"]);
  });

  it("leaves a row the pages hold where it stands", () => {
    const rows = [row("a", 1), row("b", 5)];
    expect(placeRow(rows, row("b", 5), "newestFirst")).toBe(rows);
  });

  it("knows when the pages have passed the place", () => {
    expect(placeReached([row("c", 9)], row("b", 5), "newestFirst")).toBe(false);
    expect(placeReached([row("c", 9), row("a", 1)], row("b", 5), "newestFirst")).toBe(true);
    expect(placeReached([], row("b", 5), "newestFirst")).toBe(false);
  });

  it("moves down as further pages arrive", () => {
    const held = [row("e", 9), row("a", 1)];
    const next = appendPage(held, [row("d", 7), row("c", 5)], new Set(["a"]), "newestFirst");
    expect(ids(next)).toEqual(["e", "d", "c", "a"]);
    // The page that does hold it settles it.
    expect(ids(appendPage(next, [row("b", 2), row("a", 1)], new Set(["a"]), "newestFirst"))).toEqual([
      "e", "d", "c", "b", "a",
    ]);
  });
});

describe("weaving a fresh read over the rows held", () => {
  const [a, b, c, d] = [row("a", 1), row("b", 2), row("c", 3), row("d", 4)];
  const keeping = (...kept: string[]) => (each: Row) => kept.includes(each.id);

  it("keeps the rows the read left out in their places, the ends included", () => {
    expect(ids(weave([a, b, c, d], [b, d], keeping("a", "c")))).toEqual(["a", "b", "c", "d"]);
    expect(ids(weave([a, b, c, d], [a, c], keeping("b", "d")))).toEqual(["a", "b", "c", "d"]);
    expect(ids(weave([a, b], [], keeping("a", "b")))).toEqual(["a", "b"]);
  });

  it("lets go of a row neither served nor kept, and takes the read's new ones", () => {
    expect(ids(weave([a, b, c], [d, a, c], keeping()))).toEqual(["d", "a", "c"]);
    expect(ids(weave([a, b, c], [d, a], keeping("b")))).toEqual(["d", "a", "b"]);
  });
});

describe("reading a list again as far as it was read", () => {
  const all = [row("a", 1), row("b", 2), row("c", 3), row("d", 4)];
  const page = async (after: string | null) => {
    const from = after === null ? 0 : all.findIndex((each) => each.id === after) + 1;
    return { items: [all[from]!], endCursor: all[from]!.id, hasNextPage: from < all.length - 1 };
  };

  it("stops at the row it is after, at the bound, or at the first page", async () => {
    expect(ids((await readThrough(page, "c", 9))!.rows.items)).toEqual(["a", "b", "c"]);
    expect(ids((await readThrough(page, "gone", 2))!.rows.items)).toEqual(["a", "b"]);
    expect(ids((await readThrough(page, null, 9))!.rows.items)).toEqual(["a"]);
  });

  it("answers nothing where a page does not answer", async () => {
    expect(await readThrough(async (after) => (after === null ? page(null) : null), "c", 9)).toBeNull();
  });
});
