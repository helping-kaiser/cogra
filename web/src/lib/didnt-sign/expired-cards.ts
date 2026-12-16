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
// KEPT ON THE DEVICE, as the rows were (the browser's `localStorage`, the
// account's own key): a card stands through a reload until it is dismissed,
// as the profile change's does. It holds a row's kind, its name and when it
// expired — the words the card prints — and nothing signed.

import { useSyncExternalStore } from "react";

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

const KEY = (account: string) => `cogra.didntLand.${account}`;
const EMPTY: readonly ExpiredCard[] = [];
const listeners = new Set<() => void>();
const cache = new Map<string, readonly ExpiredCard[]>();

function isCardKind(kind: DidntSignKind): kind is ExpiredCardKind {
  return kind !== "post" && kind !== "profileChange";
}

function read(account: string): readonly ExpiredCard[] {
  const held = cache.get(account);
  if (held !== undefined) return held;
  let cards: readonly ExpiredCard[] = EMPTY;
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(KEY(account));
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    if (Array.isArray(parsed)) cards = parsed as ExpiredCard[];
  } catch {
    cards = EMPTY;
  }
  cache.set(account, cards);
  return cards;
}

function write(account: string, cards: readonly ExpiredCard[]): void {
  cache.set(account, cards);
  try {
    if (cards.length === 0) localStorage.removeItem(KEY(account));
    else localStorage.setItem(KEY(account), JSON.stringify(cards));
  } catch {
    // A browser that keeps nothing keeps the card for this page's life.
  }
  for (const listener of listeners) listener();
}

let sequence = 0;

/** The expired rows of these kinds turn into their cards (ComposeExpired.md:17). */
export function keepExpiredCards(account: string, rows: readonly ExpiredDidntSignRow[]): void {
  const raised = rows
    .filter((row): row is ExpiredDidntSignRow & { kind: ExpiredCardKind } => isCardKind(row.kind))
    .map((row) => {
      sequence += 1;
      return { id: `${row.at}-${sequence}`, kind: row.kind, name: row.name, at: row.at };
    });
  if (raised.length > 0) write(account, [...read(account), ...raised]);
}

/** Dismiss: the card leaves the feed (ComposeExpired.md:11). */
export function dismissExpiredCard(account: string, id: string): void {
  write(
    account,
    read(account).filter((card) => card.id !== id),
  );
}

/**
 * The account's cards go with its other device material at a don't-remember
 * sign-out, as the profile change's notice does (`profile-change-fate.ts`;
 * auth.md "Sign-out"); a remembered sign-out keeps them for its return.
 */
export function forgetExpiredCards(account: string): void {
  write(account, EMPTY);
}

/** The account's cards as they stand. */
export function expiredCardsOf(account: string): readonly ExpiredCard[] {
  return read(account);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The reader's cards of these kinds; none for a guest. */
export function useExpiredCards(account: string | null): readonly ExpiredCard[] {
  return useSyncExternalStore(
    subscribe,
    () => (account === null ? EMPTY : read(account)),
    () => EMPTY,
  );
}

/** Forget every card held in memory — for a test. */
export function resetExpiredCardsForTests(): void {
  cache.clear();
  sequence = 0;
}
