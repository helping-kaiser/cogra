"use client";

// What became of a profile change after it was taken — the feed's source for
// `Your profile change didn't land` (ProfileEdit.md:109: "WHEN a change that
// was taken never lands -> the did-not-land card Your profile change didn't
// land arrives in the feed, ComposeExpired's family"; ComposeExpired.md:13).
//
// TAKEN IS NOT LANDED. A change is taken once its approval is relaying, and a
// relaying write can still be collected unlanded epochs later (api-spec.md
// "StagedWriteState": EXPIRED, "garbage-collected without landing"). Nothing
// on the profile says so — the server serves the change from its signature on
// — so the device that signed it keeps the ids of its unlanded writes and asks
// `stagedWrite(id)` after them, the way the composer asks after a sealed
// post's writes (`compose/sealed-draft.ts`, the same `fateOf` reading: a null
// read is a write the server reaped, which it does only to expired rows).
//
// ASKED WHEN THE FEED OPENS, where the card arrives: one read per waiting
// write, nothing at all when none waits, and a read that does not answer
// decides nothing. A change that landed is dropped; one that expired is
// dropped and raises its card.
//
// THE CARD IS NOT KEPT HERE. It stands in the did-not-land cards' store
// (`didnt-sign/expired-cards.ts`), sealed with the rows under `Sign out, keep
// them locked` (SignOutConfirm.md:19; ComposeExpired.md:23), in the profile
// change's one slot, the newest arrival taking it. Only the WATCH is kept
// here: the ids of the writes still waiting, under
// `cogra.profileChangeFate.<account>` — the `cogra.` prefix Settings' erase
// clears — read only while that account is active, gone with a forgetting
// account's device material at sign-out, as the security notice is
// (`session/security-notices.ts`). A browser that refuses storage keeps it
// for the page (`safe-storage.ts`).
//
// A CARD AN EARLIER BUILD KEPT HERE (`expiredAt`, or `expired: true` with no
// time) moves into the cards' store once (`migrate`, run as the feed opens):
// written there first, and only then dropped from here, so it is never lost.
// Until then every write here carries it along untouched.

import type { StagedFate } from "@/lib/compose/sealed-draft";
import { raiseExpiredCard } from "@/lib/didnt-sign/expired-cards";
import { safeStorage, type SafeStorage } from "@/lib/safe-storage";
import { tokenStore, type TokenStore } from "@/lib/session/token-store";

export type ProfileChangeFates = {
  /** Keeps a taken change's unlanded writes for `account`, the account that signed it. */
  watch(account: string, writes: readonly string[]): void;
  /**
   * Asks after every waiting change of the active account: a landed one is
   * dropped, an expired one is dropped and raises the card, anything still
   * open (or unanswered) waits.
   */
  settle(fate: (writeId: string) => Promise<StagedFate>): Promise<void>;
  /**
   * Raises `account`'s card for a change that expired before its signing
   * was taken (ProfileEditSeal.md, jakob 2026-12-04 question 14).
   */
  raise(account: string): void;
  /** Moves a card an earlier build kept here into the cards' store, once. */
  migrate(account: string): Promise<void>;
  /** Drops `account`'s watch (and any card an earlier build kept here) with its other device material. */
  forget(account: string): void;
};

type Kept = {
  /** One entry per taken change: the ids of its writes that had not landed. */
  readonly watching: readonly (readonly string[])[];
  /** A card an earlier build kept here, not yet moved: when it arrived. */
  readonly legacyAt: number | null;
};

const PREFIX = "cogra.profileChangeFate.";
const keyOf = (account: string) => `${PREFIX}${account}`;
const EMPTY: Kept = { watching: [], legacyAt: null };

/** A shape this build does not read is nothing waiting, never a card. */
function parse(stored: string | null): Kept {
  if (stored === null || stored === "") return EMPTY;
  try {
    const value: unknown = JSON.parse(stored);
    if (typeof value !== "object" || value === null) return EMPTY;
    const { watching, expired, expiredAt } = value as Record<string, unknown>;
    const changes = Array.isArray(watching)
      ? watching.filter(
          (change): change is string[] =>
            Array.isArray(change) && change.length > 0 && change.every((id) => typeof id === "string"),
        )
      : [];
    // A card kept by an earlier build with no time is the oldest.
    const at = typeof expiredAt === "number" && Number.isFinite(expiredAt) ? expiredAt : expired === true ? 0 : null;
    return { watching: changes, legacyAt: at };
  } catch {
    return EMPTY;
  }
}

/**
 * The change's verdict from its writes' fates. A profile change is one
 * record, so ANY expired write means it did not land.
 */
function verdictOf(fates: readonly StagedFate[]): "expired" | "landed" | "wait" {
  if (fates.some((fate) => fate === "expired")) return "expired";
  if (fates.length > 0 && fates.every((fate) => fate === "landed")) return "landed";
  return "wait";
}

export function createProfileChangeFates({
  storage = safeStorage(),
  accounts = tokenStore,
  now = Date.now,
  raiseCard = (account, at) => raiseExpiredCard(account, "profileChange", at),
}: {
  storage?: SafeStorage;
  accounts?: Pick<TokenStore, "activeAccountId">;
  now?: () => number;
  /** Puts `account`'s profile change card in its slot; resolves once the store holds it. */
  raiseCard?: (account: string, at: number) => Promise<void>;
} = {}): ProfileChangeFates {
  const read = (account: string) => parse(storage.getItem(keyOf(account)));
  const write = (account: string, kept: Kept) => {
    if (kept.watching.length === 0 && kept.legacyAt === null) storage.removeItem(keyOf(account));
    else {
      // The earlier build's field name, so a card not yet moved stays readable to it.
      const legacy = kept.legacyAt === null ? {} : { expiredAt: kept.legacyAt };
      storage.setItem(keyOf(account), JSON.stringify({ watching: kept.watching, ...legacy }));
    }
  };
  const raise = (account: string) => {
    void raiseCard(account, now()).catch(() => {});
  };

  return {
    watch(account, writes) {
      if (writes.length === 0) return;
      const kept = read(account);
      write(account, { ...kept, watching: [...kept.watching, [...writes]] });
    },

    async settle(fate) {
      const account = accounts.activeAccountId();
      if (account === null) return;
      const decided = new Map<string, "expired" | "landed">();
      for (const change of read(account).watching) {
        const fates: StagedFate[] = [];
        for (const id of change) fates.push(await fate(id));
        const verdict = verdictOf(fates);
        if (verdict !== "wait") decided.set(change[0] ?? "", verdict);
      }
      if (decided.size === 0) return;
      // Read again before writing: a change taken while the reads were out is
      // kept, never overwritten by the list as it stood before them.
      const current = read(account);
      write(account, { ...current, watching: current.watching.filter((change) => !decided.has(change[0] ?? "")) });
      if ([...decided.values()].includes("expired")) raise(account);
    },

    raise,

    async migrate(account) {
      const { legacyAt } = read(account);
      if (legacyAt === null) return;
      await raiseCard(account, legacyAt);
      // Read again: a change watched while the card was written stays.
      write(account, { ...read(account), legacyAt: null });
    },

    forget(account) {
      storage.removeItem(keyOf(account));
    },
  };
}

export const profileChangeFates: ProfileChangeFates = createProfileChangeFates();
