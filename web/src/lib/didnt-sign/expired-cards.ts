// THE DID-NOT-LAND CARDS OF THE ACTS THAT ARE NEITHER A POST NOR A PROFILE
// CHANGE (ComposeExpired.md:13, :17; DidntSign.md:31, :67; round 88 lane D,
// jakob 2026-12-11, backlog 398): a `Didn't sign` row of a comment, an edit,
// an opinion, a vouch, a walk-back or the kept picks' batch that expires
// unlanded leaves the page and turns into its act's card on the feed, titled
// for its family, with Dismiss alone (:15). The post's card rides the feed's
// address (`compose-notice.tsx`) and the profile change's its own fate store
// (`profile-change-fate.ts`); this store holds the rest, per account, until
// each card's Dismiss.
//
// THE ROWS' CUSTODY TIER (`rows.ts`): a card is what a row turned into, and
// it carries the row's name — a post's title, a person's handle — so it is
// kept where the row was, in the compose draft's own IndexedDB store under
// `didntLand:<account>:` keys. `draft-custody.ts` seals that range with the
// rows under `Sign out, keep them locked` and puts it back at the account's
// return (DidntSign.md:67, the rows' rule, the nearest drawn thing); a
// don't-remember sign-out removes it (`forgetExpiredCards`); a remembered one
// keeps it. A card stands through a reload until its Dismiss.
//
// The screen reads a per-account copy held in memory, read from the store
// once per account and page load and written through on every change; an
// account change drops it, so a store that was sealed or restored meanwhile
// is read afresh.

import { useEffect, useSyncExternalStore } from "react";

import { open, STORE } from "@/lib/compose/draft-store";
import { onAccountChange } from "@/lib/session/account-change";

import type { DidntSignKind, ExpiredDidntSignRow } from "./rows";

/** The kinds whose card this store holds. */
export type ExpiredCardKind = Exclude<DidntSignKind, "post" | "profileChange">;

export type ExpiredCard = {
  readonly id: string;
  readonly kind: ExpiredCardKind;
  /** The row's name (DidntSign.md:7): what the act was about. */
  readonly name: string;
  /** When it expired, ms since the epoch: the cards stand newest first (ComposeExpired.md:19). */
  readonly at: number;
};

/** The cards' key prefix in the draft store; `draft-custody.ts` seals the same range. */
export const DIDNT_LAND_PREFIX = "didntLand:";

/** Every card key of `account`, the range `draft-custody.ts` names too. */
export function didntLandRange(account: string): IDBKeyRange {
  return IDBKeyRange.bound(`${DIDNT_LAND_PREFIX}${account}:`, `${DIDNT_LAND_PREFIX}${account}:￿`);
}

const keyOf = (account: string, id: string) => `${DIDNT_LAND_PREFIX}${account}:${id}`;

/** What a card is stored as: the card, and the account it belongs to. */
type CardRecord = ExpiredCard & { readonly v: 1; readonly account: string };

const KINDS: ReadonlySet<string> = new Set(["comment", "edit", "opinion", "walkBack", "vouch", "keptBatch"]);

function cardOf(value: unknown, account: string): ExpiredCard | null {
  const record = value as Partial<CardRecord> | null | undefined;
  if (record === null || record === undefined || record.v !== 1 || record.account !== account) return null;
  if (typeof record.id !== "string" || typeof record.name !== "string" || typeof record.at !== "number") return null;
  if (typeof record.kind !== "string" || !KINDS.has(record.kind)) return null;
  return { id: record.id, kind: record.kind as ExpiredCardKind, name: record.name, at: record.at };
}

function transact<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => () => T): Promise<T> {
  return open(idbFactory()).then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        try {
          const transaction = db.transaction(STORE, mode);
          const result = body(transaction.objectStore(STORE));
          transaction.oncomplete = () => {
            db.close();
            resolve(result());
          };
          transaction.onabort = () => {
            db.close();
            reject(transaction.error ?? new Error("the did-not-land transaction aborted"));
          };
        } catch (e) {
          db.close();
          reject(e);
        }
      }),
  );
}

/** The account's cards as the store holds them, read afresh. */
export function readExpiredCards(account: string): Promise<ExpiredCard[]> {
  return transact("readonly", (store) => {
    const cards: ExpiredCard[] = [];
    const cursor = store.openCursor(didntLandRange(account));
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (at === null) return;
      const card = cardOf(at.value, account);
      if (card !== null) cards.push(card);
      at.continue();
    };
    return () => cards;
  });
}

let idbFactory: () => IDBFactory = () => indexedDB;
const EMPTY: readonly ExpiredCard[] = [];
const listeners = new Set<() => void>();
/** The screen's copy per account; absent until read. */
const cache = new Map<string, readonly ExpiredCard[]>();
const loading = new Map<string, Promise<void>>();

function publish(account: string, cards: readonly ExpiredCard[]): void {
  cache.set(account, cards);
  for (const listener of listeners) listener();
}

/**
 * THE ONE MOVE OUT OF `localStorage`: this store's first build on the round
 * branch kept the cards under `cogra.didntLand.<account>`. A card there is
 * read once, written to the draft store, and the old key removed, so it keeps
 * its life until Dismiss (ComposeExpired.md:11) and nothing readable stays
 * outside the custody tier.
 */
async function moveLegacy(account: string): Promise<void> {
  let raw: string | null = null;
  try {
    raw = typeof localStorage === "undefined" ? null : localStorage.getItem(`cogra.didntLand.${account}`);
  } catch {
    return;
  }
  if (raw === null) return;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const cards = Array.isArray(parsed)
    ? parsed.map((value) => cardOf({ ...(value as object), v: 1, account }, account)).filter((card) => card !== null)
    : [];
  if (cards.length > 0) await put(account, cards);
  localStorage.removeItem(`cogra.didntLand.${account}`);
}

function put(account: string, cards: readonly ExpiredCard[]): Promise<void> {
  return transact("readwrite", (store) => {
    for (const card of cards) store.put({ ...card, v: 1, account } satisfies CardRecord, keyOf(account, card.id));
    return () => undefined;
  });
}

/** Reads the account's cards into the screen's copy, once per page load. */
function load(account: string): Promise<void> {
  const running = loading.get(account);
  if (running !== undefined) return running;
  const run = moveLegacy(account)
    .catch(() => {})
    .then(() => readExpiredCards(account))
    .then((cards) => {
      // What the screen holds already (a card raised while the read was out)
      // stands beside what the store holds, once each.
      const held = cache.get(account) ?? EMPTY;
      const known = new Set(held.map((card) => card.id));
      publish(account, [...held, ...cards.filter((card) => !known.has(card.id))]);
    })
    .catch(() => {
      if (!cache.has(account)) publish(account, EMPTY);
    });
  loading.set(account, run);
  return run;
}

let sequence = 0;

/** The expired rows of these kinds turn into their cards (ComposeExpired.md:17). */
export function keepExpiredCards(account: string, rows: readonly ExpiredDidntSignRow[]): void {
  const raised: ExpiredCard[] = [];
  for (const row of rows) {
    if (row.kind === "post" || row.kind === "profileChange") continue;
    sequence += 1;
    raised.push({ id: `${row.at}-${sequence}`, kind: row.kind, name: row.name, at: row.at });
  }
  if (raised.length === 0) return;
  const read = cache.has(account);
  publish(account, [...(cache.get(account) ?? EMPTY), ...raised]);
  // Not yet read this load: the cards the store held already join once these are written.
  void put(account, raised)
    .then(() => {
      if (read) return undefined;
      loading.delete(account);
      return load(account);
    })
    .catch(() => {});
}

/** Dismiss: the card leaves the feed (ComposeExpired.md:11). */
export function dismissExpiredCard(account: string, id: string): void {
  publish(
    account,
    (cache.get(account) ?? EMPTY).filter((card) => card.id !== id),
  );
  void transact("readwrite", (store) => {
    store.delete(keyOf(account, id));
    return () => undefined;
  }).catch(() => {});
}

/**
 * The account's cards go with its other device material at a don't-remember
 * sign-out, as the rows do (`forgetDidntSignRows`); a remembered sign-out
 * keeps them for its return.
 */
export async function forgetExpiredCards(account: string): Promise<void> {
  publish(account, EMPTY);
  try {
    localStorage.removeItem(`cogra.didntLand.${account}`);
  } catch {
    // a browser that keeps nothing kept nothing here
  }
  await transact("readwrite", (store) => {
    store.delete(didntLandRange(account));
    return () => undefined;
  });
}

/** The account's cards as the screen holds them (empty until read). */
export function expiredCardsOf(account: string): readonly ExpiredCard[] {
  return cache.get(account) ?? EMPTY;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The reader's cards; none for a guest. */
export function useExpiredCards(account: string | null): readonly ExpiredCard[] {
  useEffect(() => {
    if (account !== null && !cache.has(account)) void load(account);
  }, [account]);
  return useSyncExternalStore(
    subscribe,
    () => (account === null ? EMPTY : (cache.get(account) ?? EMPTY)),
    () => EMPTY,
  );
}

// A sealed or restored custody is read afresh under the next account.
onAccountChange(() => {
  cache.clear();
  loading.clear();
});

/** A fresh, empty memory over `factory` — for a test, as a page load. */
export function resetExpiredCardsForTests(factory?: () => IDBFactory): void {
  if (factory !== undefined) idbFactory = factory;
  cache.clear();
  loading.clear();
  sequence = 0;
}
