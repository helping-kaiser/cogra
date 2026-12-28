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
// 3. LOCK: the engine clears the tokens and seals the set in one section.
//
// THE PRESSER'S ALONE (SignOutConfirm.md:39-43). Until the revoke has left,
// another account signed in meanwhile stops it, with nothing sealed and both
// accounts as they were. Once it has left, the presser's session is ended and
// the act goes on under them: their set is sealed under their own lock.

import type { Outcome } from "@/lib/api/outcome";
import type { DeviceLockEngine, HoldFault } from "@/lib/identity/device-lock";
import type { ActPress } from "@/lib/session/act-surface";
import type { OwnHold } from "@/lib/settings/own-lock";

/**
 * Why the reader is still here (SignOutConfirm.md:27, :29, :31): no answer,
 * an answered refusal, or the server's limit on locks — the engine's own
 * reading of its hold (`hold`). A refusal the device makes itself — a store
 * or key that will not work — reads as an answered refusal (NetworkError.md:7).
 */
export type LockFault = HoldFault;

/**
 * Whether the reader left: signed out with the set sealed, or still signed in
 * with nothing touched; `lost` where another account took their place first.
 */
export type LockedSignOut = { kind: "signedOut" } | { kind: "stayed"; fault: LockFault } | { kind: "lost" };

export async function signOutKeepingLocked({
  press,
  hold,
  lock,
  revoke,
  clearTokens,
}: {
  press: ActPress;
  /** The presser's own hold (`lib/settings/own-lock.ts`). */
  hold: () => Promise<OwnHold>;
  lock: Pick<DeviceLockEngine, "lock">;
  /** The session's own revocation, sent as the presser; its failure never stops the sign-out. */
  revoke: () => Promise<Outcome<unknown>>;
  clearTokens: () => void;
}): Promise<LockedSignOut> {
  const account = press.by;
  if (account === null) return { kind: "lost" };
  let held: OwnHold;
  try {
    held = await hold();
  } catch {
    return press.still() ? { kind: "stayed", fault: "refused" } : { kind: "lost" };
  }
  if (held.kind === "lost") return held;
  if (held.kind !== "held") return { kind: "stayed", fault: held.fault };
  let left = false;
  try {
    await press.run(() => {
      left = true;
      return revoke();
    });
  } catch {
    // best effort, as every sign-out
  }
  if (!left && !press.still()) return { kind: "lost" };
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
