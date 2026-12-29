// WHAT IS SENT FOR ONE ACCOUNT, sent as that account or not at all (auth.md
// "Multi-account device custody"). A tab settles its session before anything
// leaves it, and the refresh that costs can end the session or find another
// account's in its place: whoever read the active account before it says
// nothing of who the request then goes as. So the account is asked about
// once the session has settled, which is as late as a caller can ask.

import { failed } from "@/lib/api/outcome";
import { accessExpired, accountOf } from "./access-expiry";
import { NoTokenToAskWith, type AuthGuard } from "./guard";
import { tokenStore, type TokenStore } from "./token-store";

/**
 * `ready`: a token of the owner's, within its life, is in hand. `unsettled`:
 * the owner's session stands and no such token could be had. `gone`: another
 * account's session stands, or none.
 */
export type Standing = "ready" | "unsettled" | "gone";

/** Settles this tab's session, and says whether `owner` can be sent for now. */
export async function settledAs(
  guard: Pick<AuthGuard, "prime">,
  owner: string,
  store: TokenStore = tokenStore,
): Promise<Standing> {
  await guard.prime();
  if (store.activeAccountId() !== owner) return "gone";
  const token = store.accessToken();
  if (token === null || accessExpired(token, store.accessReceivedAt())) return "unsettled";
  // Another account's token beside this one's session is a change of accounts
  // this tab has not heard yet: the notice drops it, and a refresh follows.
  return (accountOf(token) ?? owner) === owner ? "ready" : "unsettled";
}

/**
 * `guard`, whose every block runs as `owner` or not at all, the replay after a
 * refresh included. A block that may not run answers `failed`: as no answer
 * where only the token is wanting.
 */
export function guardAs(guard: AuthGuard, owner: string, store: TokenStore = tokenStore): AuthGuard {
  return {
    ...guard,
    run: (block, options) =>
      guard.run(async () => {
        const standing = await settledAs(guard, owner, store);
        if (standing === "ready") return block();
        return failed(standing === "unsettled" ? new NoTokenToAskWith() : new Error("the act is another account's"));
      }, options),
  };
}
