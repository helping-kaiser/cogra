// The trip through a legal page the guest's ask opened, for a screen's own test of
// what it brings back (GuestGate.md:35). The ask and its doors are tested in
// `app/returned-ask.test.tsx`.

import { act } from "@testing-library/react";

import { leaveByAsk } from "@/lib/legal/left-screen";

import { historyHolds } from "./history-beneath";

/** Leaves the screen at `address` by a door of the ask, and goes Back to it. The test mounts it again. */
export function tripByTheAsk(address: string, unmount: () => void): void {
  historyHolds(address);
  act(() => leaveByAsk());
  unmount();
  historyHolds(address, "/terms");
  historyHolds(address);
}
