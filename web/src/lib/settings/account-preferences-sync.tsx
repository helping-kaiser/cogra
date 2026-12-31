"use client";

// Reads the account's cross-device preferences into this tab whenever the
// signed-in account changes (settings packet §3.1a: "the apps read
// `me.preferences`, never a local copy that could disagree"). Mounted once,
// in the root layout, so every veil the app draws — the feed's cards, a
// post's detail, the comments sheet — answers the account's choice without
// each surface asking for it. Signed out, it forgets: a guest reads veiled.
//
// THE SAME ONE READ CARRIES THE READER'S ACCOUNT STATE (`reader-state.ts`):
// every door into the post composer asks whether the reader is an applicant,
// and none of them asks the server for it. Any other `me` read the session
// makes says it too, through the cache (`watchFresherReads`), whether this one
// has answered, failed or is still out.
//
// A READ THAT GOT NO ANSWER IS ASKED AGAIN, a few times and further apart each
// time: until one answers, no door knows an applicant. A press that cannot
// wait for it asks by itself (`ask-reader.ts`).

import { useEffect } from "react";
import type { ApolloClient } from "@apollo/client";
import { useApolloClient } from "@apollo/client/react";

import { ReaderAccountStateFragmentDoc } from "@/__generated__/graphql";
import { fetchMe } from "@/lib/api/auth-api";
import { failed } from "@/lib/api/outcome";
import { useActiveAccountId, useAuthPhase } from "@/lib/session/provider";
import {
  readerState,
  settleReaderState,
  unsettleReaderState,
  type ReaderAccountState,
} from "@/lib/session/reader-state";
import { useAuthGuard } from "@/lib/session/runtime";
import { setAccountFilterLevel } from "./sensitive-content";

/** How long after each unanswered read the next one goes; past the last, only another surface's read answers. */
export const READ_AGAIN_AFTER_MS: readonly number[] = [2_000, 10_000, 60_000];

/** Runs `run` once `ms` have passed, unless the answer is called first. */
type Later = (run: () => void, ms: number) => () => void;

const onTheClock: Later = (run, ms) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export function AccountPreferencesSync({
  later = onTheClock,
}: {
  /** Test injection: the clock the unanswered read waits on. */
  later?: Later;
} = {}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const phase = useAuthPhase();
  const account = useActiveAccountId();

  useEffect(() => {
    if (phase === "resolving") return;
    // A new account (or none) starts from the default veil until its own
    // read answers; nothing of the previous account's choice carries over.
    setAccountFilterLevel(null);
    if (phase !== "signedIn") {
      settleReaderState(null, null);
      return;
    }
    unsettleReaderState();
    let cancelled = false;
    let standDown: () => void = () => {};
    // From the first moment: a surface's own read can answer before this one,
    // or where this one never does.
    let watching = account === null ? null : watchFresherReads(client, account, null, account);
    const read = async (attempt: number) => {
      const outcome = await guard.run(() => fetchMe(client)).catch((cause: unknown) => failed(cause));
      if (cancelled) return;
      if (outcome.kind === "success") {
        const state = outcome.value.accountState ?? null;
        setAccountFilterLevel(outcome.value.preferences?.contentFilteringSeverityLevel ?? null);
        settleReaderState(state, account);
        watching?.unsubscribe();
        watching = watchFresherReads(client, outcome.value.id, state, account);
        return;
      }
      // No answer unsays what another read of the account has answered.
      if (!readerState().settled) settleReaderState(null, account);
      const wait = READ_AGAIN_AFTER_MS[attempt];
      if (wait === undefined) return;
      standDown = later(() => {
        if (!cancelled) void read(attempt + 1);
      }, wait);
    };
    void read(0);
    return () => {
      cancelled = true;
      standDown();
      watching?.unsubscribe();
    };
  }, [phase, account, client, guard, later]);

  return null;
}

/**
 * ANOTHER `me` READ SAYS WHO THE READER IS AS WELL, and a later one is
 * fresher: an applicant let in mid-session finds the doors open once any
 * surface's account read (the feed's, the profile's) answers member, with no
 * reload, and one nobody had read yet finds them shut. Every `fetchMe` is `network-only`,
 * whose result Apollo stores in the cache (Apollo Client docs, "Queries" ›
 * fetch policies), and `watchFragment` on this account's own entry delivers
 * each change of it (API reference, `ApolloClient.watchFragment`) — no read of
 * its own, no poll. The entry, not `me`: the root field is any `me`-rooted
 * read's to re-point.
 *
 * Only a CHANGE of the cached `accountState` publishes: a write that leaves
 * it alone re-delivers the old value, which must not undo what the landing
 * settled (`signing/provider.tsx`). An entry that holds no state says nothing.
 */
function watchFresherReads(
  client: ApolloClient,
  account: string,
  answered: ReaderAccountState | null,
  settledFor: string | null,
): { unsubscribe(): void } {
  let seen = answered;
  return client
    .watchFragment({ fragment: ReaderAccountStateFragmentDoc, from: { __typename: "User", id: account } })
    .subscribe({
      next: (result) => {
        if (!result.complete) return;
        const state = result.data.accountState ?? null;
        if (state === null || state === seen) return;
        seen = state;
        settleReaderState(state, settledFor);
      },
    });
}
