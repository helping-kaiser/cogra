// ONE FEED FILTER PER ACCOUNT, KEPT IN THIS BROWSER: what the reader's default
// (`reader-default.ts`) and the filter committed in the feed
// (`committed-filter.ts`) both stand on. Read through `useSyncExternalStore`
// (React's documented hook for a browser store), so every reader of the value
// re-reads the moment it changes: in this tab by the store's own notice, in
// another by the `storage` event.

import { useSyncExternalStore } from "react";

import type { FeedFilterValue } from "./feed-filter";

type FilterStoreSpec<F> = {
  /** The keys' own prefix, under the `cogra.` one Settings' erase clears. */
  readonly prefix: string;
  /** The key of an account's value; null where this store keeps none for it. */
  readonly keyOf: (account: string | null) => string | null;
  /** A stored value read back, or null where it is not one this build can hold. */
  readonly parse: (raw: string) => FeedFilterValue | null;
  /** What stands where nothing readable is kept, and on the server: storage is the browser's. */
  readonly fallback: F;
};

export type FilterStore<F> = {
  read(account: string | null): FeedFilterValue | F;
  write(account: string | null, value: FeedFilterValue): void;
  forget(account: string | null): void;
  /** The value, kept current. A hook. */
  useValue(account: string | null): FeedFilterValue | F;
};

export function createFilterStore<F extends FeedFilterValue | null>({
  prefix,
  keyOf,
  parse,
  fallback,
}: FilterStoreSpec<F>): FilterStore<F> {
  // One parsed value per raw string, so the snapshot is stable between reads
  // of the same storage (React requires it of `useSyncExternalStore`).
  const parsedFor = new Map<string, FeedFilterValue | null>();
  const listeners = new Set<() => void>();

  const read = (account: string | null): FeedFilterValue | F => {
    const key = keyOf(account);
    if (key === null || typeof window === "undefined") return fallback;
    let raw: string | null;
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      return fallback;
    }
    if (raw === null) return fallback;
    if (!parsedFor.has(raw)) parsedFor.set(raw, parse(raw));
    return parsedFor.get(raw) ?? fallback;
  };

  /** One change to the account's key, then every reader told, whether or not storage took it. */
  const change = (account: string | null, step: (storage: Storage, key: string) => void): void => {
    const key = keyOf(account);
    if (key === null || typeof window === "undefined") return;
    try {
      step(window.localStorage, key);
    } catch {
      // A full or blocked storage keeps nothing new; readers read what stands.
    }
    for (const listener of [...listeners]) listener();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(prefix)) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  };

  return {
    read,
    write: (account, value) => change(account, (storage, key) => storage.setItem(key, JSON.stringify(value))),
    forget: (account) => change(account, (storage, key) => storage.removeItem(key)),
    useValue: (account) => useSyncExternalStore(subscribe, () => read(account), () => fallback),
  };
}
