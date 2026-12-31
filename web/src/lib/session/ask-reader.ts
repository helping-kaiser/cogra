"use client";

// WHO READS IS KNOWN BEFORE ANYTHING IS STAGED (auth.md "Account states";
// ApplicantFeed.md:75, :77; ReplyEntry.md:25). An applicant reads and does not
// act, and every door that says so rests on the session's one account read. A
// surface that stood open before that read answered can still be pressed, so a
// press that would stage an act asks here first, ahead of its first prepare or
// upload.
//
// A READER ALREADY KNOWN COSTS NOTHING: the settled answer is taken as it
// stands, with no request. One not known is asked about through the press's own
// guard, and the answer settles the state for every door on the page.
//
// NO ACCOUNT'S ANSWER IS EVER ANOTHER'S. What is known counts only for the
// account it was settled for, and an answer that finds another one active
// settles nothing and is no answer to the press.

import { useCallback } from "react";
import { useApolloClient } from "@apollo/client/react";

import { fetchMe } from "@/lib/api/auth-api";
import { failed, type Outcome } from "@/lib/api/outcome";
import { pressAs } from "./act-surface";
import { useTokenStore } from "./provider";
import { readerState, settleReaderState, type ReaderAccountState } from "./reader-state";
import { useAuthGuard } from "./runtime";

/**
 * What a press goes by. `applicant` stages nothing; `member` goes on, as does
 * whoever else the server itself answers.
 */
export type KnownReader = "member" | "applicant";

const readAs = (state: ReaderAccountState): KnownReader => (state === "APPLICANT" ? "applicant" : "member");

/**
 * What is known of `by` now, or null where the server has to be asked. Nobody
 * signed in is no applicant, and has no account to ask about.
 */
export function knownReader(by: string | null): KnownReader | null {
  if (by === null) return "member";
  const { settled, account, accountState } = readerState();
  return settled && account === by && accountState !== null ? readAs(accountState) : null;
}

/** One request sent as the presser or not at all, as `ActPress.run` sends it. */
type RunAsPresser = <T>(send: () => Promise<Outcome<T>>) => Promise<Outcome<T>>;

/**
 * Asks who `by` is where that is not known: `unanswered` where the server did
 * not say, or said it once another account was active. A press with a guard of
 * its own hands it over (`run`); any other is held to its presser here.
 */
export function useAskReader(): (by: string | null, run?: RunAsPresser) => Promise<KnownReader | "unanswered"> {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const store = useTokenStore();
  return useCallback(
    async (by, run) => {
      const known = knownReader(by);
      if (known !== null) return known;
      const send: RunAsPresser = run ?? pressAs(store, guard, by).run;
      const read = await send(() => fetchMe(client)).catch((cause: unknown) => failed(cause));
      if (store.activeAccountId() !== by) return "unanswered";
      // Said meanwhile by the landing or by another read: no less an answer.
      const meanwhile = knownReader(by);
      if (meanwhile !== null) return meanwhile;
      const state = read.kind === "success" ? (read.value.accountState ?? null) : null;
      if (state === null) return "unanswered";
      settleReaderState(state, by);
      return readAs(state);
    },
    [client, guard, store],
  );
}
