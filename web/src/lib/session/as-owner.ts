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

/** What one press of an account's keeps, so that the tab hears of the switch that stopped it. */
export type PressHearing = {
  /** `guard` for the press's own requests: one that fails is asked about as `refused` says. */
  watch(guard: AuthGuard): AuthGuard;
  /** The press may not go on: kept where another account's token is in hand. */
  refused(): void;
  /** The press is over, every request of it: the tab hears of the switch where one was kept. */
  over(): void;
};

/**
 * For a press whose requests run one by one through `guardAs`, which refuses
 * them for another account's token and tells nobody (`pressAs`, `act-surface.ts`,
 * hears by itself). The event of the switch behind that token can be lost, and
 * every later press would be refused too. HEARD ONCE THE PRESS IS OVER, never in
 * between, so that nothing of the refused press goes out after all. An expired
 * token keeps nothing: the next press refreshes it. Not for a read that no
 * press asked for.
 */
export function pressHearing(owner: string | null, store: TokenStore = tokenStore): PressHearing {
  let kept = false;
  const anothersInHand = () => {
    const token = store.accessToken();
    if (owner === null || token === null || accessExpired(token, store.accessReceivedAt())) return false;
    return (accountOf(token) ?? owner) !== owner;
  };
  const refused = () => {
    if (anothersInHand()) kept = true;
  };
  return {
    refused,
    watch: (guard) => ({
      ...guard,
      run: async (block, options) => {
        const outcome = await guard.run(block, options);
        if (outcome.kind === "failed") refused();
        return outcome;
      },
    }),
    over() {
      if (kept && anothersInHand()) store.hearSwitch();
      kept = false;
    },
  };
}
