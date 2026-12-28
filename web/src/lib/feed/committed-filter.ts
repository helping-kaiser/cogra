// THE FILTER COMMITTED IN THE FEED LASTS ON THIS DEVICE (FeedSheet.md:55-57;
// round 25's ruling): what the sheet's Done applied stands until the reader
// changes it — through a reload, a restart and a cold launch alike — and the
// feed opens with it. It never travels to another device and never changes
// the reader's saved default (`reader-default.ts`): a feed opens with the
// saved default only where no filter committed inside it stands here
// (SettingsReading.md:33).
//
// Browser storage, kept per account — a guest's under the guest key — under
// the `cogra.` prefix Settings' erase clears, beside search's committed filter
// (`search-filter.ts`). A value kept by an earlier build with a topic in it
// reads back without one: the filter has no topic (round 88).
//
// `filter-store.ts` holds how it is kept and read, as for the reader's default.

import type { FeedFilterValue } from "./feed-filter";
import { createFilterStore } from "./filter-store";
import { parseReaderDefault } from "./reader-default";

const PREFIX = "cogra.feed.committed.";

/** A stored value read back, or null where it is not one this build can hold. */
export function parseCommittedFilter(raw: string): FeedFilterValue | null {
  return parseReaderDefault(raw);
}

const store = createFilterStore({
  prefix: PREFIX,
  keyOf: (account) => `${PREFIX}${account ?? "guest"}`,
  parse: parseCommittedFilter,
  fallback: null,
});

/** The filter `account` last committed in the feed on this device, or null. */
export function readCommittedFeedFilter(account: string | null): FeedFilterValue | null {
  return store.read(account);
}

/** Keeps `value` as the filter `account` committed in the feed (FeedSheet.md:55, Done). */
export function writeCommittedFeedFilter(account: string | null, value: FeedFilterValue): void {
  store.write(account, value);
}

/**
 * Lets the committed filter go, so the feed follows the saved default again —
 * FeedNothing's `Show posts again` ("the filter returns to its default").
 */
export function forgetCommittedFeedFilter(account: string | null): void {
  store.forget(account);
}

/** The filter committed in the feed on this device, kept current; null where none stands. */
export function useCommittedFeedFilter(account: string | null): FeedFilterValue | null {
  return store.useValue(account);
}
