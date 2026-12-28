// ANOTHER TAB SIGNS A SECOND ACCOUNT IN. The session is browser storage every
// tab shares, and a tab hears of a change by a `storage` event that arrives
// after the write (HTML Standard, "The storage event"). The two halves are
// told apart here, so a test can press between them.

import { act } from "@testing-library/react";

const ACCOUNT_KEY = "cogra.activeAccount";
const REFRESH_KEY = "cogra.refreshToken";

/** Writes `account`'s session as another tab does; the answer lets this tab hear of it. */
export function writeFromAnotherTab(account: string): () => void {
  const pairs = [
    [ACCOUNT_KEY, account],
    [REFRESH_KEY, `refresh-${account}`],
  ] as const;
  const before = pairs.map(([key]) => window.localStorage.getItem(key));
  for (const [key, value] of pairs) window.localStorage.setItem(key, value);
  return () =>
    act(() => {
      pairs.forEach(([key, newValue], at) =>
        window.dispatchEvent(new StorageEvent("storage", { key, oldValue: before[at], newValue })),
      );
    });
}

/** The whole of it: written, and heard. */
export function switchInAnotherTab(account: string): void {
  writeFromAnotherTab(account)();
}
