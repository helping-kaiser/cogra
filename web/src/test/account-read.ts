// THE SESSION'S ACCOUNT READ, ANSWERED FOR WHOEVER IS ACTIVE (`Me`): who is an
// applicant is each account's own, and `hold` keeps the answers back, so a test
// says what comes before them. `asked` names the account each was asked as.

import { HttpResponse } from "msw/http";

import type { ReaderAccountState } from "@/lib/session/reader-state";
import { tokenStore } from "@/lib/session/token-store";

import { gqlLink } from "./gql-link";

export function accountRead(stateOf: (account: string | null) => ReaderAccountState) {
  const asked: (string | null)[] = [];
  let release: () => void = () => {};
  let gate: Promise<void> = Promise.resolve();
  const handler = gqlLink.query("Me", async () => {
    const id = tokenStore.activeAccountId();
    asked.push(id);
    await gate;
    return HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id,
          handle: "sol",
          displayName: { __typename: "ModeratedText", value: "Sol", status: "NORMAL" },
          actorPubkey: null,
          accountState: stateOf(id),
          hasReciprocated: true,
          vouchBackDismissed: false,
          invitedBy: null,
          preferences: null,
        },
      },
    });
  });
  return {
    handler,
    asked,
    hold: () => {
      gate = new Promise((resolve) => (release = resolve));
    },
    answer: () => release(),
  };
}
