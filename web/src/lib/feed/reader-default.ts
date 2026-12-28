// THE READER'S DEFAULT (SettingsReading.md; FeedSheet.md:49-51; FeedFilter.jsx
// "THE DEFAULT IS THE READER'S"): the filter a feed opens with where no filter
// committed inside it stands on this device (SettingsReading.md:33;
// `committed-filter.ts`), set in Settings' What your feed shows sheet —
// CoGra's own (`FEED_FILTER_DEFAULT`) until the reader sets theirs.
//
// IT STAYS ON THIS DEVICE (SettingsReading.md: "ALWAYS the reader's saved
// default stays on this device"; ranked-feed packet CD-6: "The default lives
// on the device, so it is never sent"). So it is browser storage, kept per
// account under the `cogra.` prefix Settings' erase clears, beside search's
// committed filter (`search-filter.ts`) — never a `setPreferences` field.
//
// `filter-store.ts` holds how it is kept and read, so the feed's trigger, the
// Settings row and search all re-read the moment Done saves.

import type { FeedOrder, FeedPeople, FeedPeopleSign } from "./derive";
import {
  FEED_ALSO,
  FEED_FILTER_DEFAULT,
  FEED_FORMS,
  FEED_KINDS,
  type FeedAlsoValue,
  type FeedFilterValue,
  type FeedFormValue,
  type FeedKindValue,
} from "./feed-filter";
import { createFilterStore } from "./filter-store";

const PREFIX = "cogra.feed.default.";

function isOneOf<T extends string>(set: readonly { readonly value: T }[], value: unknown): value is T {
  return set.some((entry) => entry.value === value);
}

function listOf<T extends string>(set: readonly { readonly value: T }[], raw: unknown): T[] | null {
  if (!Array.isArray(raw) || !raw.every((value) => isOneOf(set, value))) return null;
  // In the sheet's order, each once.
  return set.map((entry) => entry.value).filter((value) => (raw as unknown[]).includes(value));
}

/** A stored value read back, or null where it is not one this build can hold. */
export function parseReaderDefault(raw: string): FeedFilterValue | null {
  let value: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object") return null;
    value = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const kinds = listOf<FeedKindValue>(FEED_KINDS, value.kinds);
  const forms = listOf<FeedFormValue>(FEED_FORMS, value.forms);
  const also = listOf<FeedAlsoValue>(FEED_ALSO, value.also);
  const order = value.order;
  const people = value.people;
  const sign = value.peopleSign;
  if (kinds === null || forms === null || also === null) return null;
  if (order !== "ranked" && order !== "newest") return null;
  if (typeof value.seen !== "boolean") return null;
  if (people !== "everyone" && people !== "yourPeople") return null;
  if (sign !== "for" && sign !== "against" && sign !== "either") return null;
  return {
    kinds,
    forms,
    order: order satisfies FeedOrder,
    seen: value.seen,
    also,
    people: people satisfies FeedPeople,
    peopleSign: sign satisfies FeedPeopleSign,
  };
}

const store = createFilterStore({
  prefix: PREFIX,
  // A guest has no Settings, so nothing is kept for one.
  keyOf: (account) => (account === null ? null : `${PREFIX}${account}`),
  parse: parseReaderDefault,
  fallback: FEED_FILTER_DEFAULT,
});

/**
 * `account`'s default: theirs where they set one on this device, else
 * CoGra's. A guest has no Settings, so a guest's is always CoGra's.
 */
export function readReaderDefault(account: string | null): FeedFilterValue {
  return store.read(account);
}

/** Saves `value` as `account`'s default on this device (SettingsReading.md, Done). */
export function writeReaderDefault(account: string, value: FeedFilterValue): void {
  store.write(account, value);
}

/** The reader's default, kept current as Settings saves it. */
export function useReaderDefault(account: string | null): FeedFilterValue {
  return store.useValue(account);
}
