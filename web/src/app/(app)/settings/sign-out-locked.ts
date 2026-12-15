// SIGN OUT, KEEP THEM LOCKED (behavior/SignOutConfirm.md:19; auth.md "Device
// lock"): the dialog's third answer. The session ends and the key, the draft
// and any picks kept pending stay in this browser, sealed under the device
// lock until this account signs in here again, online, with its current
// credentials. The sealing is the engine's LOCK (`device-lock.ts`, §3.5);
// this is only its caller, in the order the engine needs:
//
// 1. the lock must be HELD first — normally it already is (a forget-on
//    account holds one while signed in), else one is obtained now, through
//    the engine's sectioned hold (#751). Without one nothing can be sealed,
//    so the reader stays signed in and nothing is touched;
// 2. the session is revoked, best effort, while a token still names it (an
//    unreachable server never blocks a sign-out, auth.md "Sign-out");
// 3. the `Didn't sign` rows a backed key's purge leaves unsignable are marked
//    (`didnt-sign/key-leaving.ts`), so they are sealed marked;
// 4. LOCK: the engine clears the tokens and seals the set in one section.

import type { DeviceLockEngine } from "@/lib/identity/device-lock";

/**
 * Why the reader is still here (NetworkError.md:67-69; copy-voice
 * `RATE_LIMITED`): no answer, an answered refusal, or the server's limit on
 * locks. The engine's hold answers only `held` or `failed`
 * (`device-lock.ts:257-268`), so no answer and a refusal from the server read
 * alike, as no answer, and the limit cannot be told yet; a refusal the
 * device makes itself — a store or key that will not work — reads as an
 * answered refusal (NetworkError.md:7).
 */
export type LockFault = "noAnswer" | "refused" | "limited";

/** Whether the reader left: signed out with the set sealed, or still signed in with nothing touched. */
export type LockedSignOut = { kind: "signedOut" } | { kind: "stayed"; fault: LockFault };

export async function signOutKeepingLocked({
  account,
  lock,
  revoke,
  clearTokens,
  keyLeaving,
}: {
  account: string;
  lock: Pick<DeviceLockEngine, "ensureHeld" | "lock">;
  /** The session's own revocation; its failure never stops the sign-out. */
  revoke: () => Promise<unknown>;
  clearTokens: () => void;
  /**
   * Marks the `Didn't sign` rows a backed key's purge leaves with no way to
   * sign (`didnt-sign/key-leaving.ts`), before the lock seals them; its
   * failure never stops the sign-out.
   */
  keyLeaving?: (account: string) => Promise<void>;
}): Promise<LockedSignOut> {
  let held: "held" | "failed";
  try {
    held = await lock.ensureHeld(account);
  } catch {
    return { kind: "stayed", fault: "refused" };
  }
  if (held !== "held") return { kind: "stayed", fault: "noAnswer" };
  try {
    await revoke();
  } catch {
    // best effort, as every sign-out
  }
  try {
    await keyLeaving?.(account);
  } catch {
    // the rows stay as they are; the lock is what must not fail
  }
  let cleared = false;
  try {
    await lock.lock(account, () => {
      cleared = true;
      clearTokens();
    });
  } catch {
    // Past the tokens the reader is signed out, and the slot's pending mark
    // lets the next start finish the lock (`recover`); before them, nothing
    // was sealed or cleared and the reader is still here — a refusal the
    // device made itself.
    return cleared ? { kind: "signedOut" } : { kind: "stayed", fault: "refused" };
  }
  return { kind: "signedOut" };
}
