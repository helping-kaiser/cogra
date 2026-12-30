// TWO ACCOUNTS AND ONE DELETION ACT, for the suites that prove whose act it
// stays (SignOutConfirm.md:41, :77, :79). Each request is recorded as the
// account whose token it carried, and a refresh answers with the session of
// the refresh token it was sent, as the server's does.

import { act } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { onTestFinished } from "vitest";

import { accountOf as namedBy } from "@/lib/session/access-expiry";
import { createTokenStore } from "@/lib/session/token-store";

import { writeFromAnotherTab } from "./another-tab";
import { gqlLink } from "./msw";

export const FIRST = "acct-1";
export const SECOND = "acct-2";

/** What the server answers each act that went through. */
export const DONE = {
  DeleteApplicantAccount: {
    deleteApplicantAccount: { __typename: "DeleteApplicantAccountPayload", ok: true, userErrors: [] },
  },
  RequestAccountDeletion: {
    requestAccountDeletion: { __typename: "AccountDeletionPayload", accountDeletion: null, userErrors: [] },
  },
  CancelAccountDeletion: {
    cancelAccountDeletion: { __typename: "AccountDeletionPayload", accountDeletion: null, userErrors: [] },
  },
} as const;
export type DeletionAct = keyof typeof DONE;

/** What a held act is answered with: its data, or the code that refuses it. */
export type Answer = Record<string, unknown> | string;

/** A request answered while a deletion was confirmed meanwhile: that deletion, unchanged. */
export const CONFIRMED_MEANWHILE = {
  requestAccountDeletion: {
    __typename: "AccountDeletionPayload",
    accountDeletion: { __typename: "AccountDeletion", scheduledFor: "2030-01-01T00:00:00Z", includesContent: false },
    userErrors: [],
  },
};

/** An access token that says whose it is, as the server's do (`access-expiry.ts`). */
export function tokenOf(account: string): string {
  const iat = Math.floor(Date.now() / 1000);
  return `e30.${btoa(JSON.stringify({ sub: account, iat, exp: iat + 900 })).replaceAll("=", "")}.x`;
}

/** The account whose token `request` carried; null without one. */
export const accountOf = (request: Request) => {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? null;
  return token === null ? null : (namedBy(token) ?? token.replace(/^access-/, ""));
};

const says = (data: Record<string, unknown>) => HttpResponse.json<{ data: Record<string, unknown> }>({ data });
const refuses = (code: string) =>
  HttpResponse.json<{ data: null; errors: { message: string; extensions: { code: string } }[] }>({
    data: null,
    errors: [{ message: "x", extensions: { code } }],
  });

export function signedInAsFirst() {
  const store = createTokenStore();
  store.save({ accessToken: `access-${FIRST}`, refreshToken: `refresh-${FIRST}`, accountId: FIRST });
  return store;
}

/** The session every tab shares, as it is stored. */
export const storedSession = () => [
  window.localStorage.getItem("cogra.activeAccount"),
  window.localStorage.getItem("cogra.refreshToken"),
];

/** The refresh of whichever session is stored. */
export function refreshes() {
  return gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return says({
      refreshSession: {
        __typename: "RefreshSessionPayload",
        auth: {
          __typename: "AuthSession",
          accessToken: `access-${id}`,
          refreshToken: `refresh-${id}`,
          user: { __typename: "User", id },
        },
        userErrors: [],
      },
    });
  });
}

/**
 * `operation`, its first sending refused for its token, with `stored` the
 * session another tab wrote by then. Any later sending goes through.
 */
export function refusedOnce(operation: DeletionAct, stored: string) {
  const sentAs: (string | null)[] = [];
  const handler = gqlLink.mutation(operation, ({ request }) => {
    sentAs.push(accountOf(request));
    if (sentAs.length > 1) return says(DONE[operation]);
    if (stored !== FIRST) writeFromAnotherTab(stored);
    return refuses("UNAUTHENTICATED");
  });
  return { sentAs, handler };
}

/** `operation`, answered only when the test says so: with data, or refused under a code. */
export function heldAct(operation: DeletionAct) {
  const sentAs: (string | null)[] = [];
  let release: (answer: Answer) => void = () => {};
  const handler = gqlLink.mutation(operation, async ({ request }) => {
    sentAs.push(accountOf(request));
    const answer = await new Promise<Answer>((resolve) => {
      release = resolve;
    });
    return typeof answer === "string" ? refuses(answer) : says(answer);
  });
  return {
    sentAs,
    handler,
    answers: async (answer: Answer) => {
      release(answer);
      // Renders wait for the end of an `act`, so what one of them sends shows after it.
      await settled();
      await settled();
    },
  };
}

/** `operation`, done for any account and refused without a token, each sending recorded. */
export function recorded(operation: DeletionAct) {
  const sentAs: (string | null)[] = [];
  const handler = gqlLink.mutation(operation, ({ request }) => {
    const account = accountOf(request);
    sentAs.push(account);
    return account === null ? refuses("UNAUTHENTICATED") : says(DONE[operation]);
  });
  return { sentAs, handler };
}

/**
 * The next `times` refreshes bring no session and end none, the later ones
 * going on to `refreshes`. Answered with a fault, which the refresher takes as
 * it takes a lost answer once its own retries are spent, without their wait.
 */
export function failedRefreshes(times: number) {
  let left = times;
  return gqlLink.mutation("RefreshSession", () => {
    if (left === 0) return undefined;
    left -= 1;
    return refuses("INTERNAL");
  });
}

/**
 * This tab's token goes while its account stands: another tab signed the
 * second account in and the first back before either was heard here.
 */
export function losesItsToken(): void {
  const second = writeFromAnotherTab(SECOND);
  const first = writeFromAnotherTab(FIRST);
  second();
  first();
}

/** The lock every tab's refresh waits for: `waits[n]` runs while the nth refresh from here on does. */
export function refreshLock(...waits: (() => void)[]): void {
  let asked = 0;
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: async (name: string, ...rest: unknown[]) => {
        if (name === "cogra-session-refresh") waits[asked++]?.();
        return (rest.at(-1) as (lock: { name: string }) => unknown)({ name });
      },
    },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, "locks");
  });
}

/** Long enough for what must not happen to show. */
export const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
