// The auth guard (Android's AuthGuard): on an UNAUTHENTICATED refusal,
// refresh once and replay once. Anything else passes through; a replay
// that is still unauthenticated is surfaced, never looped. Ahead of it
// stands the gate every request waits on, which refreshes a token the tab
// can know is dead before anything is sent with it (Android's SessionGate).

import { hasCode, type Outcome } from "@/lib/api/outcome";
import { accessExpired } from "./access-expiry";
import type { Refresher } from "./refresher";
import type { TokenStore } from "./token-store";

export type RunOptions = {
  /** The block only reads, and what it reads is served to a visitor too. */
  readonly publicRead?: boolean;
};

/**
 * What a public read hands `run`: should the refusal turn out to be the end
 * of the session, the read is asked once more as the visitor the tab then is.
 * The caller says so because `run` sees a block and cannot tell a read from a
 * write, and a write is never sent again as nobody. Never on a mutation.
 */
export const PUBLIC_READ: RunOptions = { publicRead: true };

export type AuthGuard = {
  run<T>(block: () => Promise<Outcome<T>>, options?: RunOptions): Promise<Outcome<T>>;
  /**
   * Settle this tab's session: a token in hand that is not past the lifetime
   * it names, or the knowledge that there is none to have. Resolving is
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

/** The guard as the request chain holds it (`browser-guard.ts`). */
export type SessionGate = {
  /**
   * `prime`, for one request about to leave. It rejects where another account
   * took the old one's place during the refresh that an expired token cost:
   * what was asked as one account is never sent as another. A session that
   * simply ended lets the request go, as the visitor's.
   */
  ready(): Promise<void>;
};

export function createGuard(store: TokenStore, refresher: Refresher): AuthGuard & SessionGate {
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
    if (held !== null && !accessExpired(held, store.accessReceivedAt())) return;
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
    async run(block, { publicRead = false } = {}) {
      const before = store.accessToken();
      const signedIn = store.hasSession();
      const first = await block();
      if (!hasCode(first, "UNAUTHENTICATED")) return first;
      if (await refresher.refresh(before)) return block();
      // No session, not merely no token: a tab whose account was switched
      // elsewhere holds none either, and it is no visitor.
      return publicRead && signedIn && !store.hasSession() ? block() : first;
    },

    prime,

    async ready() {
      const held = store.accessToken();
      const expired = held !== null && accessExpired(held, store.accessReceivedAt());
      const askedAs = store.activeAccountId();
      await prime();
      const now = store.activeAccountId();
      if (expired && now !== null && now !== askedAs) {
        throw new Error("the account this was asked as was replaced before it was sent");
      }
    },

    refresh: (staleAccess) => refresher.refresh(staleAccess),
  };
}
