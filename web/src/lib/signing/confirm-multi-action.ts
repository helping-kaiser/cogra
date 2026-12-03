"use client";

// Whether a submit that stages MORE THAN ONE signed action stops to
// confirm first (F4). Every act is priced separately, so a submit that
// quietly signs four of them is exactly the surprise this asks about —
// and the reader can switch the asking off from the dialog itself, or
// back on in settings.
//
// It is the account's choice kept on this device (design/backlog.md item
// 20, point 10; Android keys it by account too), so
// `account-preference.ts` holds it under
// `cogra.confirmMultiActionSubmits.<account>` — no server round-trip. Every
// read and write goes through `safe-storage.ts`: losing a preference must
// never take the composer down with it.

import { accountPreference } from "@/lib/settings/account-preference";

/** Asking is the default: the cost of a batch should not arrive unannounced. */
export const DEFAULT_CONFIRM_MULTI_ACTION = true;

const confirmMultiAction = accountPreference<boolean>({
  prefix: "cogra.confirmMultiActionSubmits",
  legacyKey: "cogra.confirmMultiActionSubmits",
  parse: (raw) => (raw === "true" ? true : raw === "false" ? false : null),
  serialize: String,
  fallback: DEFAULT_CONFIRM_MULTI_ACTION,
});

export const readConfirmMultiAction = confirmMultiAction.read;
export const writeConfirmMultiAction = confirmMultiAction.write;
export const forgetConfirmMultiAction = confirmMultiAction.forget;
export const useConfirmMultiAction = confirmMultiAction.use;
