// A TAB THAT HOLDS ANOTHER ACCOUNT'S TOKEN, the change that brought it never
// heard: B's token is in hand, while other tabs stored a session since whose
// `storage` event does not come. It drives the browser's one token store, as the
// app does: the account holds listen to that one (`account-hold.ts`).

import { act } from "@testing-library/react";
import { HttpResponse } from "msw/http";

import { accountOf } from "@/lib/session/access-expiry";
import { tokenStore } from "@/lib/session/token-store";
import { accessTokenLasting, longAgo } from "./access-token";
import { writeFromAnotherTab } from "./another-tab";
import { gqlLink } from "./gql-link";
import type { startMswServer } from "./msw";

export const A = "acct-a";
export const B = "acct-b";

/** `account` signed in in this tab, its token in hand and one that says whose it is. */
export function signIn(account: string): void {
  tokenStore.save({
    accessToken: accessTokenLasting(900, { sub: account }),
    refreshToken: `refresh-${account}`,
    accountId: account,
  });
}

/** Each refresh answered with a token of the account whose session it spends. */
export const refreshes = gqlLink.mutation("RefreshSession", ({ variables }) => {
  const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
  return HttpResponse.json({
    data: {
      refreshSession: {
        __typename: "AuthPayload",
        auth: {
          __typename: "AuthSession",
          accessToken: accessTokenLasting(900, { sub: id }),
          refreshToken: `refresh-${id}`,
          user: { __typename: "User", id },
        },
        userErrors: [],
      },
    },
  });
});

/** A refresh the server refuses for now; the session stands. */
export const refreshRefused = gqlLink.mutation("RefreshSession", () =>
  HttpResponse.json({
    data: {
      refreshSession: {
        __typename: "AuthPayload",
        auth: null,
        userErrors: [{ __typename: "UserError", code: "INTERNAL", message: "no", field: null }],
      },
    },
  }),
);

/** Every request a surface sends in this tab, with the account its token names, until `stop`. */
export function recordSent(server: ReturnType<typeof startMswServer>) {
  const sent: string[] = [];
  const listener = ({ request }: { request: Request }) => {
    const bearer = request.headers.get("authorization")?.replace("Bearer ", "");
    void request
      .clone()
      .text()
      .then((body) => {
        const name = /"operationName":"(\w+)"/.exec(body)?.[1] ?? "unnamed";
        // The app around a surface reads the hidden set for whoever is active.
        if (name === "HiddenActorsPage") return;
        const spent = /"refreshToken":"refresh-([\w-]+)"/.exec(body)?.[1];
        sent.push(
          name === "RefreshSession"
            ? `${name} of ${spent}`
            : `${name} as ${bearer === undefined ? "nobody" : accountOf(bearer)}`,
        );
      })
      .catch(() => {});
  };
  server.events.on("request:start", listener);
  return { sent, stop: () => server.events.removeListener("request:start", listener) };
}

/** What other tabs stored since: `account`'s session, or nobody's. Never heard here. */
export function storeUnheard(account: string | null): void {
  if (account !== null) {
    writeFromAnotherTab(account);
    return;
  }
  window.localStorage.removeItem("cogra.refreshToken");
  window.localStorage.removeItem("cogra.activeAccount");
}

export const settle = (ms = 80) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/**
 * B's token comes to hand, `expired` or not, and `stored`'s session is stored
 * unheard. A's is stored as that token arrives, so the page is drawn for A still.
 */
export async function holdBs(stored: string | null, { expired = false } = {}): Promise<void> {
  act(() => {
    if (expired) longAgo(1000, () => signIn(B));
    else signIn(B);
    storeUnheard(A);
  });
  await settle();
  if (stored !== A) storeUnheard(stored);
}

/** The token in hand goes and the account stays: the second half of a change away and back, heard alone. */
export function dropToken(): void {
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: "cogra.activeAccount", oldValue: B, newValue: A }));
  });
}

/**
 * For the answer that refuses a token: another tab signs B in, so the refresh it
 * costs brings B's token, and A's session is stored again as that one arrives.
 */
export function bsTokenOnTheReplay(): void {
  storeUnheard(B);
  const stop = tokenStore.subscribe(() => {
    const token = tokenStore.accessToken();
    if (token === null || accountOf(token) !== B) return;
    stop();
    storeUnheard(A);
  });
}

/** The active account at each word the tab is told of the session, from now on. */
export function wordsTold(): (string | null)[] {
  const told: (string | null)[] = [];
  tokenStore.subscribe(() => told.push(tokenStore.activeAccountId()));
  return told;
}

/** Whose token this tab holds; null without one. */
export function tokenInHand(): string | null {
  const token = tokenStore.accessToken();
  return token === null ? null : accountOf(token);
}
