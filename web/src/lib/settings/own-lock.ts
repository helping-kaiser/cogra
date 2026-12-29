// A DEVICE LOCK IS ISSUED AS THE ACCOUNT WHOSE SLOT IT GOES INTO, OR NOT AT
// ALL. The server's row belongs to whoever's token asked for it, and only that
// account can have its secret back (auth.md "Device lock"): a set sealed under
// another account's lock is a key lost at the next sign-in. Left to itself the
// engine asks with the tab's session, which another tab may have changed by
// then, and again after a refresh of whichever session is stored.
//
// So the hold is asked with the presser's own access token, read here in the
// same step that asks whose session stands, and handed to nothing else. The
// engine does not replay a call that carries its own token, so a refusal is
// answered here: the presser's session settles as for any other read of its
// own, and a token that replaced the refused one asks once more.

import type { ApolloClient } from "@apollo/client";

import { fetchKeyBackedUp } from "@/lib/api/settings-api";
import type { DeviceLockEngine, HoldAnswer } from "@/lib/identity/device-lock";
import { accountOf } from "@/lib/session/access-expiry";
import type { ActPress } from "@/lib/session/act-surface";
import type { AuthGuard } from "@/lib/session/guard";
import type { TokenStore } from "@/lib/session/token-store";

/** The hold's answer, or that another account took the presser's place: nothing may follow then. */
export type OwnHold = HoldAnswer | { readonly kind: "lost" };

const LOST: OwnHold = { kind: "lost" };

export async function holdOwnLock(
  press: ActPress,
  {
    lock,
    client,
    guard,
    tokens,
  }: {
    lock: Pick<DeviceLockEngine, "hold">;
    client: ApolloClient;
    guard: Pick<AuthGuard, "prime">;
    tokens: Pick<TokenStore, "accessToken">;
  },
): Promise<OwnHold> {
  const account = press.by;
  if (account === null) return LOST;

  const ask = async (): Promise<{ answer: HoldAnswer; stale(): boolean } | null> => {
    await guard.prime();
    if (!press.still()) return null;
    const token = tokens.accessToken();
    if (token !== null && (accountOf(token) ?? account) !== account) return null;
    // Without a token the call names nobody and is refused, rather than
    // left to the tab's session. A lock already held needs no call at all.
    const answer = await lock.hold(account, token ?? "");
    return { answer, stale: () => tokens.accessToken() !== token };
  };

  let asked = await ask();
  if (asked?.answer.kind === "notHeld" && asked.answer.fault === "refused" && press.mine()) {
    await press.run(() => fetchKeyBackedUp(client));
    if (press.mine() && asked.stale()) asked = await ask();
  }
  return asked === null || !press.still() ? LOST : asked.answer;
}
