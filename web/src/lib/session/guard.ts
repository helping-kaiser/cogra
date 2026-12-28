// The auth guard (Android's AuthGuard): on an UNAUTHENTICATED refusal,
// refresh once and replay once. Anything else passes through; a replay
// that is still unauthenticated is surfaced, never looped. Ahead of it
// stands the gate every request waits on, which refreshes a token the tab
// can know is dead before anything is sent with it (Android's SessionGate).

import { hasCode, type Outcome } from "@/lib/api/outcome";
import { accessExpired } from "./access-expiry";
import type { Refresher } from "./refresher";
import type { TokenStore } from "./token-store";

export type AuthGuard = {
  run<T>(block: () => Promise<Outcome<T>>): Promise<Outcome<T>>;
  /**
   * Settle this tab's session: a token in hand that its own claim does not
   * call expired, or the knowledge that there is none to have. Resolving is
   * the whole contract — settled is not signed in, and an anonymous tab
   * settles as anonymous.
   *
   * `run` discovers a missing token from the server's answer, which is the
   * right shape for a request whose cost is a round trip and the wrong one
   * for two kinds of call. For a request whose cost is a file: the body is
   * transferred in full before the refusal comes back, so the replay sends it
   * a SECOND time. And for a read the server answers rather than refuses: a
   * tab's access token lives in memory alone, so a freshly loaded page sends
   * every mount-time read without one, and viewer-shaped nulls come back as
   * success — the guest's view, with no refusal for `run` to replay and
   * nothing to refetch when the token lands.
   *
   * So this runs ahead of both: the whole browser chain waits on it
   * (`apollo-link.ts`), and the uploads ask for it by name before they build
   * their bytes. Nothing here replaces `run` — a token that expires mid-call
   * is still the replay's job, and so is one whose session was ended elsewhere.
   *
   * A refresh that gets no answer leaves the session and its old token
   * standing, and the request goes out with it: the server decides.
   */
  prime(): Promise<void>;
  /**
   * Rotate the pair once, for a caller that sends without an `Outcome` for
   * `run` to read — the part route answers a bare HTTP 401. True when the
   * caller should send again; `staleAccess` is the token that was refused.
   * The same refresher `run` uses, so the two share one single-flight domain.
   */
  refresh(staleAccess: string | null): Promise<boolean>;
};

export function createGuard(store: TokenStore, refresher: Refresher): AuthGuard {
  // One refresh for however many callers arrive at once — the page's whole
  // first wave of reads, or ten pictures starting together. The refresher
  // serializes its callers, but a queue of primes each passing a null stale
  // token would rotate the pair once per caller — and rotating a refresh
  // token more often than needed is exactly what reuse detection watches for.
  //
  // It is shared by the callers that found the SAME token: one that finds
  // another account's session after a switch asks for that session's refresh.
  let priming: { readonly held: string | null; readonly done: Promise<unknown> } | null = null;

  const prime = async (): Promise<void> => {
    const held = store.accessToken();
    if (held !== null && !accessExpired(held)) return;
    if (priming === null || priming.held !== held) {
      // A signed-out tab has no refresh token either; `refresh` answers false
      // and the call goes out anonymous, to be refused as it should be.
      const flight = { held, done: refresher.refresh(held) };
      priming = flight;
      const landed = () => {
        if (priming === flight) priming = null;
      };
      flight.done.then(landed, landed);
    }
    await priming.done;
  };

  return {
    async run(block) {
      const before = store.accessToken();
      const first = await block();
      if (!hasCode(first, "UNAUTHENTICATED")) return first;
      return (await refresher.refresh(before)) ? block() : first;
    },

    prime,

    refresh: (staleAccess) => refresher.refresh(staleAccess),
  };
}
