"use client";

// An erase and nothing else: this browser may hold a value of a retired
// setting, kept per account, or in the one slot that named no account. A
// sign-out that clears the account's device material takes both.

import { safeStorage } from "@/lib/safe-storage";

const KEY = "cogra.confirmMultiActionSubmits";

/** Drops what this browser holds of the retired setting for `account`. */
export function forgetConfirmMultiAction(account: string): void {
  safeStorage().removeItem(`${KEY}.${account}`);
  safeStorage().removeItem(KEY);
}
