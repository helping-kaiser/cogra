// Single-flight refresh (Android's SessionRefresher, extended for tabs).
//
// In-tab: concurrent callers serialize on a promise-chain mutex; a caller
// that finds the access token already rotated skips the network and replays
// with the winner's pair. Cross-tab: the network call runs under a Web Lock
// and re-reads the stored refresh token first, so a consumed token is never
// spent twice — accidental reuse would revoke every session. Web Locks needs
// a secure context; where navigator.locks is absent the in-tab mutex still
// holds and multi-tab safety degrades gracefully.
//
// A REFRESH WHOSE ANSWER WAS LOST IS RETRIED WITH THE SAME TOKEN. The server
// may have rotated it already; for 10 s after a rotation it answers a replay
// of the consumed token with the same successor (auth.md "Rotation grace"),
// and past that it reads the replay as theft. Keeping the old token for a
// later refresh is what turned a dropped answer into the security notice.
// The retries stay under the lock (no tab spends the token meanwhile) and
// start only in the grace's first half — the other half is the retry's own
// way to the server. A thief gains nothing: the retry presents only the token
// this device already holds, and the server's window is its own.

import { answerLost, hasCode, type Outcome } from "@/lib/api/outcome";
import type { SessionAuth, TokenStore } from "./token-store";

export type RefreshExecutor = (refreshToken: string) => Promise<Outcome<SessionAuth>>;

export type Refresher = {
  /**
   * Rotate the pair once; true when the caller should replay. Only a
   * REFRESH_TOKEN_INVALID refusal signs the device out — a transport
   * failure or any other refusal keeps the session.
   */
  refresh(staleAccess: string | null): Promise<boolean>;
};

const LOCK_NAME = "cogra-session-refresh";

/** `ROTATION_GRACE_SECONDS` in `crates/api/src/auth.rs`. */
const ROTATION_GRACE_MS = 10_000;
/** No retry starts later than this after the first attempt started. */
const RETRY_WINDOW_MS = ROTATION_GRACE_MS / 2;
/** Exponential backoff, at most three retries (1.75 s of waiting in all). */
const RETRY_DELAYS_MS = [250, 500, 1000];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function withWebLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks !== undefined) {
    return await navigator.locks.request(LOCK_NAME, fn);
  }
  return fn();
}

export function createRefresher(
  store: TokenStore,
  exec: RefreshExecutor,
  /**
   * Runs at an invalidation, while the dying session's account is still
   * active — the "don't remember me" custody hook (auth.md "Sign-out";
   * sign-out-custody §3.6). It is handed the clear, because a device lock
   * clears the tokens BEFORE it reads the custody set, so that no tab writes
   * the account's custody after the read; the refresher clears again after
   * it either way.
   */
  onSessionInvalidated?: (clearTokens: () => void) => Promise<void>,
): Refresher {
  let chain: Promise<unknown> = Promise.resolve();

  const withMutex = <T,>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  return {
    refresh(staleAccess) {
      return withMutex(async () => {
        if (store.refreshToken() === null) return false;
        if (staleAccess !== null && store.accessToken() !== staleAccess) return true;
        return withWebLock(async () => {
          // Re-read under the lock: another tab may have rotated meanwhile.
          const current = store.refreshToken();
          if (current === null) return false;
          // Date.now, not performance.now: a tab asleep in its backoff
          // must count the sleep, or it would retry past the grace.
          const started = Date.now();
          let outcome = await exec(current);
          for (const delay of RETRY_DELAYS_MS) {
            if (!answerLost(outcome)) break;
            await sleep(delay);
            if (store.refreshToken() !== current) break;
            if (Date.now() - started > RETRY_WINDOW_MS) break;
            outcome = await exec(current);
          }
          // A sign-out, or a sign-in over it, while the call was out: the
          // answer belongs to a session this device no longer holds, and
          // must neither sign it back in nor end the one it holds now.
          if (store.refreshToken() !== current) return false;
          switch (outcome.kind) {
            case "success":
              store.save(outcome.value);
              return true;
            case "refused":
              if (hasCode(outcome, "REFRESH_TOKEN_INVALID")) {
                try {
                  await onSessionInvalidated?.(() => store.clear());
                } catch {
                  // A failed custody step must never keep a dead session
                  // alive; an unfinished lock completes at the next start.
                }
                store.clear();
              }
              return false;
            case "failed":
              return false;
          }
        });
      });
    },
  };
}
