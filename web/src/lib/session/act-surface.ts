"use client";

// A SURFACE OVER AN ACT BELONGS TO THE ACCOUNT THAT OPENED IT
// (SignOutConfirm.md:39-43). Another tab can change this device's account while
// a dialog stands: it then closes as its Close closes it, an act already
// pressed goes on under its presser, and nothing is sent as the account that
// came after.
//
// THE STORE IS ASKED AT THE PRESS, NOT THE RENDER. The session is storage every
// tab shares, and the `storage` event reaches this one after the write: in
// between, the first account's dialog still stands while the store already
// names the second. So the opener is kept from the opening and compared with
// the store at the press, and again before each sending: the guard's replay
// refreshes first (`guard.ts`), by then with whichever session is stored.

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

import { failed, type Outcome } from "@/lib/api/outcome";
import type { AuthGuard } from "./guard";
import { useActiveAccountId, useTokenStore } from "./provider";
import { useAuthGuard } from "./runtime";
import type { TokenStore } from "./token-store";

/** One pressed act, held to the account that pressed it. */
export type ActPress = {
  readonly by: string | null;
  /**
   * Whether no other account has taken the presser's place: what a sending or a
   * clearing asks, and a failure's line in the presser's own dialog. A session
   * that ended passes: it is no other account.
   */
  still(): boolean;
  /**
   * Whether the presser is the account signed in: what a result asks before it
   * is said or laid where a guest or another account would read it.
   */
  mine(): boolean;
  /** `guard.run`, sending only while no other account is signed in, its replay included. */
  run<T>(send: () => Promise<Outcome<T>>): Promise<Outcome<T>>;
};

export function pressAs(
  store: Pick<TokenStore, "activeAccountId">,
  guard: Pick<AuthGuard, "run" | "prime">,
  by: string | null,
): ActPress {
  const still = () => {
    const now = store.activeAccountId();
    return now === null || now === by;
  };
  return {
    by,
    still,
    mine: () => by !== null && store.activeAccountId() === by,
    run: (send) =>
      guard.run(async () => {
        // The session settles first, so no refresh stands between the check
        // and the request reading its token.
        await guard.prime();
        return still() ? send() : failed(new Error("the account changed before the act was sent"));
      }),
  };
}

/** A press on what stands at rest: the account it was drawn for, or null once the store names another. */
export function useActPress(): () => ActPress | null {
  const guard = useAuthGuard();
  const store = useTokenStore();
  const account = useActiveAccountId();
  return () => (store.activeAccountId() === account ? pressAs(store, guard, account) : null);
}

/**
 * What did not go through, one for each account: it shows under the account
 * that pressed alone, and is there again when that one returns
 * (SignOutConfirm.md:41). Null while the active account has none.
 */
export function useOwnFailure<T>(): [T | null, (by: string | null, failure: T | null) => void] {
  const account = useActiveAccountId();
  const [failures, setFailures] = useState<ReadonlyMap<string | null, T>>(() => new Map());
  const put = useCallback((by: string | null, failure: T | null) => {
    setFailures((current) => {
      const next = new Map(current);
      if (failure === null) next.delete(by);
      else next.set(by, failure);
      return next;
    });
  }, []);
  return [failures.get(account) ?? null, put];
}

/**
 * Holds a dialog or sheet to its opener. `close` closes it, an act in flight
 * or not; `focus` runs once it is gone, since the page under an open modal
 * dialog is inert. Answers the press: null where another account is signed in,
 * and the press then does nothing. With nobody signed in the act still goes
 * out, and its refusal is the answer the reader gets.
 */
export function useActSurface(
  open: boolean,
  { close, focus }: { close: () => void; focus?: () => void },
): () => ActPress | null {
  const guard = useAuthGuard();
  const store = useTokenStore();
  const account = useActiveAccountId();
  const opener = useRef<{ readonly by: string | null } | null>(null);
  const changed = useRef(false);
  const onChange = useEffectEvent(close);
  const onGone = useEffectEvent(() => focus?.());

  useEffect(() => {
    if (!open) {
      opener.current = null;
      if (changed.current) {
        changed.current = false;
        onGone();
      }
      return;
    }
    // No account is a session still resolving: the one it settles on opened it.
    if (opener.current === null || opener.current.by === null) {
      opener.current = { by: account };
      return;
    }
    // Signed out is no other account either; its screens leave by their own gate.
    if (account === null || opener.current.by === account) return;
    changed.current = true;
    onChange();
  }, [open, account]);

  return () => {
    const kept = opener.current;
    if (kept === null) return null;
    const press = pressAs(store, guard, kept.by);
    return press.still() ? press : null;
  };
}
