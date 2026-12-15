"use client";

// What became of a profile change after it was taken — the feed's source for
// `Your profile change didn't land` (ProfileEdit.md:103: "WHEN a change that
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
// dropped and leaves the notice standing until its Dismiss.
//
// KEPT ON THIS DEVICE FOR THE SIGNING ACCOUNT (auth.md "Multi-account device
// custody"): under `cogra.profileChangeFate.<account>` — the `cogra.` prefix
// Settings' erase clears — read only while that account is active, so it
// stands through a reload until Dismiss, and goes with a forgetting account's
// device material at sign-out, as the security notice does
// (`session/security-notices.ts`). A browser that refuses storage keeps it
// for the page (`safe-storage.ts`).

import { useSyncExternalStore } from "react";

import type { StagedFate } from "@/lib/compose/sealed-draft";
import { safeStorage, type SafeStorage } from "@/lib/safe-storage";
import { tokenStore, type TokenStore } from "@/lib/session/token-store";

export type ProfileChangeFates = {
  /** Keeps a taken change's unlanded writes for `account`, the account that signed it. */
  watch(account: string, writes: readonly string[]): void;
  /**
   * Asks after every waiting change of the active account: a landed one is
   * dropped, an expired one is dropped and raises the notice, anything still
   * open (or unanswered) waits.
   */
  settle(fate: (writeId: string) => Promise<StagedFate>): Promise<void>;
  /**
   * Raises `account`'s notice for a change that expired before its signing
   * was taken (ProfileEditSeal.md, jakob 2026-12-04 question 14).
   */
  raise(account: string): void;
  /** Whether the active account's notice stands. */
  expired(): boolean;
  /**
   * When the active account's notice arrived (ms since the epoch), so the
   * did-not-land cards stand newest first (ComposeExpired.md:17); null with none.
   */
  expiredAt(): number | null;
  /** `Dismiss`: the notice leaves the feed. */
  dismiss(): void;
  /** Drops `account`'s watch and notice with its other device material. */
  forget(account: string): void;
  subscribe(listener: () => void): () => void;
};

type Kept = {
  /** One entry per taken change: the ids of its writes that had not landed. */
  readonly watching: readonly (readonly string[])[];
  /** When the notice arrived; null while none stands. */
  readonly expiredAt: number | null;
};

const PREFIX = "cogra.profileChangeFate.";
const keyOf = (account: string) => `${PREFIX}${account}`;
const EMPTY: Kept = { watching: [], expiredAt: null };

/** A shape this build does not read is nothing waiting, never a notice. */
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
    // A notice kept by an earlier build carries no time: it is the oldest.
    const at = typeof expiredAt === "number" && Number.isFinite(expiredAt) ? expiredAt : expired === true ? 0 : null;
    return { watching: changes, expiredAt: at };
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
}: {
  storage?: SafeStorage;
  accounts?: Pick<TokenStore, "activeAccountId" | "subscribe">;
  now?: () => number;
} = {}): ProfileChangeFates {
  const listeners = new Set<() => void>();
  const notify = () => [...listeners].forEach((listener) => listener());

  const read = (account: string) => parse(storage.getItem(keyOf(account)));
  const write = (account: string, kept: Kept) => {
    if (kept.watching.length === 0 && kept.expiredAt === null) storage.removeItem(keyOf(account));
    else storage.setItem(keyOf(account), JSON.stringify(kept));
    notify();
  };
  /** A notice already standing keeps its arrival; a new one arrives now. */
  const arrived = (kept: Kept) => kept.expiredAt ?? now();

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
      write(account, {
        watching: current.watching.filter((change) => !decided.has(change[0] ?? "")),
        expiredAt: [...decided.values()].includes("expired") ? arrived(current) : current.expiredAt,
      });
    },

    raise(account) {
      const kept = read(account);
      write(account, { ...kept, expiredAt: arrived(kept) });
    },

    expired() {
      const account = accounts.activeAccountId();
      return account !== null && read(account).expiredAt !== null;
    },

    expiredAt() {
      const account = accounts.activeAccountId();
      return account === null ? null : read(account).expiredAt;
    },

    dismiss() {
      const account = accounts.activeAccountId();
      if (account === null) return;
      write(account, { ...read(account), expiredAt: null });
    },

    forget(account) {
      storage.removeItem(keyOf(account));
      notify();
    },

    subscribe(listener) {
      listeners.add(listener);
      const unsubscribeAccounts = accounts.subscribe(listener);
      // Fires only in the OTHER tabs; a null key is a wholesale clear.
      const onStorage = (event: StorageEvent) => {
        if (event.key === null || event.key.startsWith(PREFIX)) listener();
      };
      if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        unsubscribeAccounts();
        if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
      };
    },
  };
}

export const profileChangeFates: ProfileChangeFates = createProfileChangeFates();

/** Whether the active account's `Your profile change didn't land` stands. */
export function useProfileChangeExpired(fates: ProfileChangeFates = profileChangeFates): boolean {
  return useSyncExternalStore(fates.subscribe, fates.expired, () => false);
}

/** When the active account's `Your profile change didn't land` arrived; null with none. */
export function useProfileChangeExpiredAt(fates: ProfileChangeFates = profileChangeFates): number | null {
  return useSyncExternalStore(fates.subscribe, fates.expiredAt, () => null);
}
