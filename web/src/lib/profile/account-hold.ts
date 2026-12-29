import { failed, type Outcome } from "@/lib/api/outcome";
import { onAccountChange } from "@/lib/session/account-change";
import { tokenStore } from "@/lib/session/token-store";

/** The account something was begun as, and whether it stayed the active one since. */
export type AccountHold = {
  readonly owner: string | null;
  /** False once the active account changed at all, back again included. */
  still(): boolean;
  release(): void;
};

/**
 * Holds the active account from now until `release`. AWAY AND BACK IS A
 * CHANGE: what was asked in between was asked as another account (auth.md
 * "Multi-account device custody"), though the owner is the active one again
 * by the time it is read.
 *
 * Another tab may have gone away and back before this one is told of either;
 * the store then reads the owner at both notices, so the notice's own values
 * are read too (HTML Standard, `StorageEvent`: `oldValue`, `newValue`).
 */
export function holdAccount(): AccountHold {
  const owner = tokenStore.activeAccountId();
  let moved = false;
  const move = () => {
    moved = true;
  };
  const unsubscribe = onAccountChange(move);
  const elsewhere = (event: StorageEvent) => {
    if (owner !== null && event.oldValue === owner && event.newValue !== owner) move();
  };
  window.addEventListener("storage", elsewhere);
  return {
    owner,
    still: () => !moved && tokenStore.activeAccountId() === owner,
    release() {
      unsubscribe();
      window.removeEventListener("storage", elsewhere);
    },
  };
}

/**
 * One sending inside `guard.run`, asked for as `theirs` says. The guard runs
 * its block again after a refresh, and the session it refreshed may be
 * another account's by then: it answers `failed`, nothing sent.
 */
export async function sentAsTheirs<T>(theirs: () => boolean, send: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  return theirs() ? send() : failed(new Error("the act is another account's"));
}
