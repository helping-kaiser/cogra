// ANOTHER TAB SIGNS A SECOND ACCOUNT IN. The session is browser storage every
// tab shares, and a tab hears of a change by a `storage` event that arrives
// after the write (HTML Standard, "The storage event"). The two halves are
// told apart here, so a test can press between them.

import { act } from "@testing-library/react";

const ACCOUNT_KEY = "cogra.activeAccount";
const REFRESH_KEY = "cogra.refreshToken";

type Write = readonly [key: string, value: string | null];

/** A sign-out's writes, in the token store's order. */
const SIGN_OUT: readonly Write[] = [
  [REFRESH_KEY, null],
  [ACCOUNT_KEY, null],
];

/** Lets this tab hear of the writes: the next `events` of them, or all that are left. */
export type Hear = (events?: number) => void;

/**
 * Writes `account`'s session as another tab does; the answer lets this tab hear
 * of it. `signedOutFirst` has that tab end the first session before: all of it
 * is stored before the first event is heard, and that event is the refresh key's.
 */
export function writeFromAnotherTab(account: string, { signedOutFirst = false } = {}): Hear {
  return write([
    ...(signedOutFirst ? SIGN_OUT : []),
    [ACCOUNT_KEY, account],
    [REFRESH_KEY, `refresh-${account}`],
  ]);
}

/** The session ended by another tab, and heard: the store names nobody. */
export function signOutInAnotherTab(): void {
  write(SIGN_OUT)();
}

function write(writes: readonly Write[]): Hear {
  const events = writes.map(([key, newValue]) => {
    const oldValue = window.localStorage.getItem(key);
    if (newValue === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, newValue);
    return { key, oldValue, newValue };
  });
  return (count = events.length) =>
    act(() => {
      for (const event of events.splice(0, count)) window.dispatchEvent(new StorageEvent("storage", event));
    });
}

/** The whole of it: written, and heard. */
export function switchInAnotherTab(account: string): void {
  writeFromAnotherTab(account)();
}
