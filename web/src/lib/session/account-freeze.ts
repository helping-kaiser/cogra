"use client";

// THE FREEZE STANDING ON THE ACCOUNT, AS THIS DEVICE LAST HEARD IT (auth.md
// "A frozen account"; behavior/AccountFrozen.md, AccountFrozenHold.md). The
// server says it two ways, and both land here: `User.accountFreeze` on the
// sign-in's, the refresh's and the account's own reads, and the refusal
// ACCOUNT_FROZEN of any write, which names the kind beside the code. The one
// reader that decides anything is the gate in front of the shell
// (`app/account-frozen-gate.tsx`).
//
// KEPT PER ACCOUNT IN `localStorage`, so a second tab hears it through the
// `storage` event, a reload opens on the right screen before its refresh has
// answered, and a tab that was never told decides its sign-out on what the
// DEVICE knows (AccountFrozen.md: "the device deciding at the press from what
// it knows"). It goes when the account's session ends here
// (`browser-guard.ts`); the next sign-in's answer says it again.
//
// A LATE ANSWER NEVER UNDOES A NEWER ONE. Answers arrive out of order: a read
// sent before the freeze can land after the refusal that announced it. Every
// request that may carry the freeze takes a number as it leaves (`watchFreeze`),
// and an answer is heard only if no later-sent one has been.

import { useSyncExternalStore } from "react";

import { useActiveAccountId } from "@/lib/session/provider";
import { safeStorage } from "@/lib/safe-storage";

/** The kinds of the contract's `AccountFreeze`. */
export type Freeze = "ORDINARY" | "HOLD";

export const ACCOUNT_FROZEN = "ACCOUNT_FROZEN";

const PREFIX = "cogra.accountFreeze.";
const listeners = new Set<() => void>();
const heardAt = new Map<string, number>();
let sent = 0;

/**
 * A freeze as the wire spells it: undefined where the answer says nothing. A
 * kind this build does not know reads as the hold, the one that clears nothing
 * and says least.
 */
function freezeOf(value: unknown): Freeze | null | undefined {
  if (value === undefined || value === null) return value;
  return value === "ORDINARY" ? "ORDINARY" : "HOLD";
}

export function readAccountFreeze(account: string | null): Freeze | null {
  if (account === null || typeof window === "undefined") return null;
  return freezeOf(safeStorage().getItem(PREFIX + account)) ?? null;
}

function keep(account: string, freeze: Freeze | null): void {
  if (readAccountFreeze(account) === freeze) return;
  if (freeze === null) safeStorage().removeItem(PREFIX + account);
  else safeStorage().setItem(PREFIX + account, freeze);
  // `storage` fires in other tabs only, so this tab is told directly.
  for (const listener of [...listeners]) listener();
}

/** The account's session ended here: what the server says next is asked afresh. */
export function forgetAccountFreeze(account: string): void {
  keep(account, null);
}

/** What one request may say about a freeze, numbered as it leaves. */
export type FreezeWatch = {
  /** `account`'s own `accountFreeze`; undefined says nothing. */
  told(account: string, value: unknown): void;
  /** An ACCOUNT_FROZEN answered to `account`, with the kind it named. */
  refused(account: string, value: unknown): void;
};

export function watchFreeze(): FreezeWatch {
  const at = ++sent;
  const hear = (account: string, freeze: Freeze | null) => {
    if ((heardAt.get(account) ?? 0) > at) return;
    heardAt.set(account, at);
    keep(account, freeze);
  };
  return {
    told(account, value) {
      const freeze = freezeOf(value);
      if (freeze !== undefined) hear(account, freeze);
    },
    // A refusal always means frozen; one naming no kind keeps the kind known.
    refused(account, value) {
      hear(account, freezeOf(value) ?? readAccountFreeze(account) ?? "HOLD");
    },
  };
}

function subscribe(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    // Another tab's news is as new as anything sent from here so far.
    if (event.key?.startsWith(PREFIX)) heardAt.set(event.key.slice(PREFIX.length), ++sent);
    listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The signed-in account's freeze, live in every tab; null while it is not frozen. */
export function useAccountFreeze(): Freeze | null {
  const account = useActiveAccountId();
  return useSyncExternalStore(
    subscribe,
    () => readAccountFreeze(account),
    () => null,
  );
}
