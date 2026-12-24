// The client half of the listing contract (api-spec.md "Pagination is
// Relay cursor connections").
//
// A page is a snapshot, not a live view: refetching is the client's own
// explicit act, and the client neither merges newly pending items into a
// page it already holds nor reconciles a held page against a newer one.
// A refresh therefore replaces the held list outright; appending a
// further page is the one place a held page and a newer read meet.
//
// There they can overlap. Pending entries sort in their own namespace
// above every landed one, so an entry that lands between two fetches
// leaves that namespace for its place in landing order — which can fall
// below the cursor the walk resumes from, and the walk serves it again.
// The held copy wins and the repeat is dropped: keeping both would show
// one node twice, and swapping in the newer copy would be the
// reconciliation the contract rules out.

import { failed, success, type Outcome } from "./outcome";

export function appendDeduped<T extends { id: string }>(
  held: readonly T[],
  incoming: readonly T[],
): readonly T[] {
  const seen = new Set(held.map((item) => item.id));
  const fresh: T[] = [];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    fresh.push(item);
  }
  // Identity is preserved when a page adds nothing, so an all-repeat
  // page costs no re-render.
  return fresh.length === 0 ? held : [...held, ...fresh];
}

/** One page of a connection, as every read of a whole set serves it. */
export type Page<E> = {
  readonly edges: readonly E[];
  readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor?: string | null };
};

/** How many pages a whole set may take before the read gives up (100 rows apiece). */
const MAX_PAGES = 50;

/**
 * Reads a connection to its last page, one page at a time, and answers every
 * edge of it. A set the read could not finish is no answer: a caller counting
 * the rows, or deciding by what is missing from them, must never do it from
 * part of the set. A connection that is not there holds nothing.
 */
export async function readToEnd<E>(
  page: (after: string | null) => Promise<Outcome<Page<E> | undefined>>,
  maxPages: number = MAX_PAGES,
): Promise<Outcome<E[]>> {
  const edges: E[] = [];
  let after: string | null = null;
  for (let index = 0; index < maxPages; index += 1) {
    const fetched = await page(after);
    if (fetched.kind !== "success") return fetched;
    const connection = fetched.value;
    if (connection === undefined) return success(edges);
    edges.push(...connection.edges);
    if (!connection.pageInfo.hasNextPage) return success(edges);
    after = connection.pageInfo.endCursor ?? null;
    if (after === null) break;
  }
  return failed(new Error("the set was not read to its end"));
}
