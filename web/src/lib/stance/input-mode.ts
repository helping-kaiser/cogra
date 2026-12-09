"use client";

// Which input the stance control offers (design.md §8.6): the pad by
// default, or one of the two alternates — paired sliders and direct
// entry. They are the same machinery on a different surface, and they are
// also the ACCESSIBLE path: the pad is a drag gesture, and design.md §10
// requires a drag to always have a non-drag equivalent. Screen-reader and
// switch users get the full range through ordinary, well-supported
// controls rather than a degraded version of the gesture.
//
// The choice replaces the pad everywhere, not per-screen (§8.6), so it is
// a stored preference rather than component state. It is the account's
// choice kept on this device (design/backlog.md item 20, point 10; Android
// keys it by account too), so `account-preference.ts` holds it under
// `cogra.stanceInputMode.<account>` — no server round-trip.

import { accountPreference } from "@/lib/settings/account-preference";

export type StanceInputMode = "pad" | "sliders" | "entry";

export const STANCE_INPUT_MODES: readonly StanceInputMode[] = ["pad", "sliders", "entry"];

export const DEFAULT_STANCE_INPUT_MODE: StanceInputMode = "pad";

const isMode = (value: string): value is StanceInputMode =>
  (STANCE_INPUT_MODES as readonly string[]).includes(value);

const stanceInputMode = accountPreference<StanceInputMode>({
  prefix: "cogra.stanceInputMode",
  legacyKey: "cogra.stanceInputMode",
  parse: (raw) => (isMode(raw) ? raw : null),
  serialize: (mode) => mode,
  fallback: DEFAULT_STANCE_INPUT_MODE,
});

export const readStanceInputMode = stanceInputMode.read;
export const writeStanceInputMode = stanceInputMode.write;
export const forgetStanceInputMode = stanceInputMode.forget;
export const useStanceInputMode = stanceInputMode.use;
