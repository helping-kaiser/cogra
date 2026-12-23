// WHERE A COMMENT STANDS AMONG THE ROWS OF ITS THREAD, for the two kinds of row
// no page brings: the comment a door reached by its id, and a hidden person's
// rows, which the sheet keeps so that `Undo` brings them back in their places
// (CommentMenu.md:51; ReplyEntry.md:67-69).
//
// The pages are the server's and their order is never changed here: an extra
// row is set between two of them.

import { isPending } from "@/lib/api/content-api";
import { appendDeduped } from "@/lib/api/pagination";

/** What the order reads of a comment. */
export type Row = Parameters<typeof isPending>[0] & {
  readonly id: string;
  readonly createdAt: string;
};

/**
 * A thread's top level stands newest first, the comments still settling at its
 * head; a branch stands oldest first, the replies still settling closing it
 * (ReplyEntry.md:11, :13).
 */
export type ThreadOrder = "newestFirst" | "oldestFirst";

/**
 * Whether `a` stands before `b`. By the time each was written: the landing
 * position itself is not on the wire, and only a row read by its id is ever
 * placed by this, never two rows a page served.
 */
function standsBefore(a: Row, b: Row, order: ThreadOrder): boolean {
  if (isPending(a) !== isPending(b)) return isPending(a) === (order === "newestFirst");
  const apart = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  return order === "newestFirst" ? apart > 0 : apart < 0;
}

/** `rows` with `row` in its place; a row already standing keeps its own. */
export function placeRow<R extends Row>(rows: readonly R[], row: R, order: ThreadOrder): readonly R[] {
  if (rows.some((other) => other.id === row.id)) return rows;
  const at = rows.findIndex((other) => standsBefore(row, other, order));
  return at < 0 ? [...rows, row] : [...rows.slice(0, at), row, ...rows.slice(at)];
}

/** Whether the pages read so far reach past `row`'s place, so a further one cannot hold it. */
export function placeReached(rows: readonly Row[], row: Row, order: ThreadOrder): boolean {
  const last = rows.at(-1);
  return last !== undefined && standsBefore(row, last, order);
}

/**
 * The next page behind the rows held. The rows a door placed by hand
 * (`placed`) take their place again over the longer list: one that stood last
 * for want of pages moves down to where it belongs.
 */
export function appendPage<R extends Row>(
  held: readonly R[],
  incoming: readonly R[],
  placed: ReadonlySet<string>,
  order: ThreadOrder,
): readonly R[] {
  const byHand = held.filter((row) => placed.has(row.id));
  if (byHand.length === 0) return appendDeduped(held, incoming);
  const pages = appendDeduped(
    held.filter((row) => !placed.has(row.id)),
    incoming,
  );
  return byHand.reduce((rows, row) => placeRow(rows, row, order), pages);
}

/**
 * A fresh read over the rows held: the read's own rows in its own order, and
 * between them the held rows it left out that `keeps` says still belong, each
 * before the row that followed it. A held row neither served nor kept goes.
 */
export function weave<R extends Row>(
  held: readonly R[],
  served: readonly R[],
  keeps: (row: R) => boolean,
): readonly R[] {
  const brought = new Set(served.map((row) => row.id));
  if (!held.some((row) => !brought.has(row.id) && keeps(row))) return served;
  const rows = [...served];
  const placeOf = (id: string) => rows.findIndex((row) => row.id === id);
  let follower: string | null = null;
  for (let at = held.length - 1; at >= 0; at -= 1) {
    const row = held[at]!;
    if (!brought.has(row.id)) {
      if (!keeps(row)) continue;
      if (follower !== null) {
        rows.splice(placeOf(follower), 0, row);
      } else {
        // Nothing held after it was served: it closes what was held before it.
        const before = held.slice(0, at).findLast((other) => brought.has(other.id));
        rows.splice(before === undefined ? 0 : placeOf(before.id) + 1, 0, row);
      }
    }
    follower = row.id;
  }
  return rows;
}

/** A page of a thread or of a branch, as either read answers it. */
export type RowPage<R> = {
  readonly items: readonly R[];
  readonly endCursor: string | null;
  readonly hasNextPage: boolean;
};

/**
 * Reads a list again from its top, as far as `through`: the last row of the
 * held list the read can be expected to serve (null: the first page is all).
 * `pages` bounds the walk. Null where a page did not answer.
 */
export async function readThrough<P extends RowPage<Row>>(
  page: (after: string | null) => Promise<P | null>,
  through: string | null,
  pages: number,
): Promise<{ readonly rows: RowPage<P["items"][number]>; readonly last: P } | null> {
  let items: readonly P["items"][number][] = [];
  let cursor: string | null = null;
  for (let read = 1; ; read += 1) {
    const last: P | null = await page(cursor);
    if (last === null) return null;
    items = appendDeduped(items, last.items);
    cursor = last.endCursor;
    const reached = through === null || items.some((row) => row.id === through);
    if (reached || !last.hasNextPage || read >= pages) {
      return { rows: { items, endCursor: cursor, hasNextPage: last.hasNextPage }, last };
    }
  }
}
