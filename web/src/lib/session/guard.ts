// The auth guard (Android's AuthGuard): on an UNAUTHENTICATED refusal,
// refresh once and replay once. Anything else passes through; a replay
// that is still unauthenticated is surfaced, never looped. Ahead of it
// stands the gate every request waits on, which refreshes a token the tab
// can know is dead before anything is sent with it (Android's SessionGate).

import { hasCode, type Outcome } from "@/lib/api/outcome";
import { accessExpired, accountOf } from "./access-expiry";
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
   * `prime`, for one request about to leave. It rejects with `AskerGone` where
   * the refresh an expired token cost left another session standing than the
   * asker's, or none: what was asked as an account is sent as that account or
   * not at all. A visitor's null, taken for the account's own answer, would say
   * its act is gone. `run` asks a public read again.
   *
   * `asNobody` marks an operation no account asks (`ASKED_AS_NOBODY`): it
   * waits like any other and then goes, whoever stands.
   *
   * `askedBy` marks a read of an account's own things (`ASKED_AS_ACCOUNT`): the
   * account it names, or `true` for the one standing as it is asked. A tab that
   * holds no token cannot be told from a visitor's by its request, so such a
   * read says so itself: it goes with that account's token while that account
   * stands, and is refused otherwise.
   */
  ready(asNobody?: boolean, askedBy?: string | true | null): Promise<void>;
};

/**
 * The refusal to send: the account that asked is not the one standing. The gate's,
 * and the request chain's for a query whose token names another account
 * (`answeredAsSender`, `apollo-link.ts`).
 */
export class AskerGone extends Error {
  constructor(readonly replaced: boolean) {
    super(
      replaced
        ? "the account this was asked as was replaced before it was sent"
        : "the session this was asked in ended before it was sent",
    );
    this.name = "AskerGone";
  }
}

/**
 * The gate's refusal to send an account's own read or act without a token of
 * its session, which still stands: the refresh got no answer. It carries the
 * name a request without an answer carries, so `answerLost` reads it as one.
 */
export class NoTokenToAskWith extends Error {
  constructor() {
    super("the session stands, and no token of it could be had");
    this.name = "AbortError";
  }
}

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
      // The token in hand says so too: storage can already be without the
      // session while this tab has not heard that another one ended it.
      const signedIn = before !== null || store.hasSession();
      const first = await block();
      const stopped = first.kind === "failed" && first.cause instanceof AskerGone ? first.cause : null;
      if (stopped === null) {
        if (!hasCode(first, "UNAUTHENTICATED")) return first;
        if (await refresher.refresh(before)) return block();
      }
      // No session, not merely no token: a tab whose account was switched
      // elsewhere holds none either, and it is no visitor.
      if (!publicRead || !signedIn || stopped?.replaced === true || store.hasSession()) return first;
      store.dropEndedSession();
      return block();
    },

    prime,

    async ready(asNobody = false, askedBy = null) {
      const held = store.accessToken();
      const expired = held !== null && accessExpired(held, store.accessReceivedAt());
      // The token names its account; the stored one can be another tab's change
      // this tab has not heard yet.
      const askedAs = held === null ? null : (accountOf(held) ?? store.activeAccountId());
      const owner = askedBy === true ? (askedAs ?? store.activeAccountId()) : askedBy;
      await prime();
      if (askedBy !== null) {
        const standing = store.activeAccountId();
        if (owner === null || standing !== owner) throw new AskerGone(standing !== null);
        const token = store.accessToken();
        if (token === null) throw new NoTokenToAskWith();
        if ((accountOf(token) ?? standing) !== owner) throw new AskerGone(true);
        return;
      }
      if (!expired || asNobody) return;
      const now = store.activeAccountId();
      if (now !== askedAs) throw new AskerGone(now !== null);
    },

    refresh: (staleAccess) => refresher.refresh(staleAccess),
  };
}
