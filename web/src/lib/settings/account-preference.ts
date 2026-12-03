"use client";

// THE CHOICES THAT FOLLOW THE ACCOUNT ON THIS DEVICE (design/backlog.md item
// 20, point 10: the stance input and the multi-action confirmation are keyed
// by account, as Android keys them; the theme is the device's and stays in
// `device-preference.ts`). Each is a rendering preference with nothing private
// in it, kept on this device under `<prefix>.<account>` — the construction the
// report's kept words and the security notice use (auth.md "Multi-account
// device custody": bound "to the account it belongs to, never to a
// device-global slot"). So another account on a shared browser never finds
// it, a plain sign-out keeps it for its account's return, the don't-remember
// sign-out drops it (`forget`), and Settings' erase takes it with every other
// `cogra.` value. With nobody signed in nothing is read or kept: the default
// stands. The one device-wide slot the first build kept names no account, so
// it is shown to no one and dropped, as the report's is.
//
// `useSyncExternalStore` is React's documented way to read an external store:
// every mounted reader re-renders when the choice changes, in this tab or
// another, and when the active account changes (`useActiveAccountId`).

import { useCallback, useSyncExternalStore } from "react";

import { useActiveAccountId } from "@/lib/session/provider";
import { safeStorage } from "@/lib/safe-storage";

export type AccountPreference<T> = {
  /** `account`'s choice; the default with nobody signed in. */
  read(account: string | null): T;
  /** Keeps `account`'s choice; nothing is kept with nobody signed in. */
  write(account: string | null, value: T): void;
  /** Drops `account`'s choice with its other device material. */
  forget(account: string): void;
  /** The active account's choice, live, and its setter. */
  use(): [T, (next: T) => void];
};

export function accountPreference<T>({
  prefix,
  legacyKey,
  parse,
  serialize,
  fallback,
}: {
  /** `cogra.<name>`; the account's id follows a dot. */
  prefix: string;
  /** The unscoped slot an earlier build kept. */
  legacyKey: string;
  /** The stored string's value, or null when it reads as none. */
  parse(raw: string): T | null;
  serialize(value: T): string;
  fallback: T;
}): AccountPreference<T> {
  const listeners = new Set<() => void>();
  const keyOf = (account: string) => `${prefix}.${account}`;
  const notify = () => [...listeners].forEach((listener) => listener());

  function read(account: string | null): T {
    if (account === null || typeof window === "undefined") return fallback;
    const stored = safeStorage().getItem(keyOf(account));
    return (stored === null ? null : parse(stored)) ?? fallback;
  }

  function write(account: string | null, value: T): void {
    if (account === null || typeof window === "undefined") return;
    safeStorage().setItem(keyOf(account), serialize(value));
    // `storage` fires in OTHER tabs only, so this tab is told directly.
    notify();
  }

  function forget(account: string): void {
    safeStorage().removeItem(keyOf(account));
    notify();
  }

  function subscribe(listener: () => void): () => void {
    safeStorage().removeItem(legacyKey);
    listeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
    };
  }

  function use(): [T, (next: T) => void] {
    const account = useActiveAccountId();
    const value = useSyncExternalStore(
      subscribe,
      () => read(account),
      () => fallback,
    );
    const set = useCallback((next: T) => write(account, next), [account]);
    return [value, set];
  }

  return { read, write, forget, use };
}
