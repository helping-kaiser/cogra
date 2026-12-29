// @vitest-environment jsdom
//
// A PRESS IS SENT WITH ITS PRESSER'S TOKEN, OR NOT AT ALL. "ALWAYS no press in
// a web tab acts for an account other than the one the tab shows"
// (SignOutConfirm.md:79). The real store, guard and request chain run here, and
// the server records whose token each request carries: a stored account that
// reads right says nothing of the token beside it.

import { ApolloClient, InMemoryCache } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signOutKeepingLocked } from "@/app/(app)/settings/sign-out-locked";
import { unhideActor } from "@/lib/api/hidden-api";
import { answerLost, hasCode } from "@/lib/api/outcome";
import { revokeSession } from "@/lib/api/settings-api";
import { accessTokenLasting, longAgo } from "@/test/access-token";
import { switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { accountOf } from "./access-expiry";
import { pressAs, useActPress, useActSurface } from "./act-surface";
import { createGuardedClient, guardOf } from "./browser-guard";
import { SessionProvider } from "./provider";
import { AuthRuntimeProvider } from "./runtime";
import { createTokenStore, type TokenStore } from "./token-store";

const A = "acct-a";
const B = "acct-b";
const CHANGED = "the account changed before the act was sent";

/** Each request this tab sent, with the account its token names; `nobody` without a token. */
let sent: string[];
/** How the server meets a refresh. */
let refreshing: "answered" | "unanswered" | "ended";
/** What the server does with the act; true refuses its token. */
let refuses: () => boolean;

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

const sessionOf = (account: string) => ({
  accessToken: accessTokenLasting(900, { sub: account }),
  refreshToken: `refresh-${account}`,
});

beforeEach(() => {
  window.localStorage.clear();
  sent = [];
  refreshing = "answered";
  refuses = () => false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as {
        operationName: string;
        variables: { input?: { refreshToken?: string } };
      };
      if (body.operationName === "RefreshSession") {
        const account = String(body.variables.input?.refreshToken).replace(/^refresh-/, "");
        sent.push(`RefreshSession of ${account}`);
        if (refreshing === "unanswered") return new Response("", { status: 503 });
        const userErrors = [{ code: "REFRESH_TOKEN_INVALID", message: "revoked", field: null }];
        return json({
          data: {
            refreshSession:
              refreshing === "ended"
                ? { auth: null, userErrors }
                : { auth: { ...sessionOf(account), user: { id: account } }, userErrors: [] },
          },
        });
      }
      const bearer = (init.headers as Record<string, string>).authorization?.replace("Bearer ", "");
      sent.push(`${body.operationName} as ${bearer === undefined ? "nobody" : accountOf(bearer)}`);
      return bearer === undefined || refuses()
        ? json({ data: null, errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }] })
        : json({
            data:
              body.operationName === "RevokeSession"
                ? { revokeSession: { session: { id: "s1" }, userErrors: [] } }
                : { unhideActor: { ok: true, userErrors: [] } },
          });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A's tab: with its token in hand, or as a reload leaves it, with the stored session alone. */
function tab({ reloaded = false } = {}) {
  if (reloaded) {
    window.localStorage.setItem("cogra.activeAccount", A);
    window.localStorage.setItem("cogra.refreshToken", `refresh-${A}`);
  }
  const store = createTokenStore();
  if (!reloaded) store.save({ ...sessionOf(A), accountId: A });
  const client = createGuardedClient(
    store,
    "http://localhost/graphql",
    (link) => new ApolloClient({ cache: new InMemoryCache(), link }),
  );
  const guard = guardOf(client);
  return {
    store,
    client,
    guard,
    press: (by: string | null) => pressAs(store, guard, by).run(() => unhideActor(client, "actor-1")),
  };
}

/** A's tab hears the switch to B and refreshes as B, then does not hear A's return. */
async function returnedUnheard() {
  const at = tab();
  switchInAnotherTab(B);
  await at.guard.prime();
  writeFromAnotherTab(A);
  expect(at.store.activeAccountId()).toBe(A);
  expect(accountOf(at.store.accessToken()!)).toBe(B);
  sent = [];
  return at;
}

/** Runs `then` once, as soon as `account`'s token is in this tab's hand. */
function onceHolding(store: TokenStore, account: string, then: () => void): void {
  let done = false;
  store.subscribe(() => {
    const token = store.accessToken();
    if (done || token === null || accountOf(token) !== account) return;
    done = true;
    then();
  });
}

/** Another tab's sign-out, stored and not heard here. */
function signedOutUnheard(): void {
  window.localStorage.removeItem("cogra.refreshToken");
  window.localStorage.removeItem("cogra.activeAccount");
}

describe("SignOutConfirm.md:79 another account's token beside the presser's session", () => {
  it("is dropped, and the act goes out with the presser's own", async () => {
    const { press } = await returnedUnheard();
    expect((await press(A)).kind).toBe("success");
    expect(sent).toEqual([`RefreshSession of ${A}`, `UnhideActor as ${A}`]);
  });

  it("sends nothing where the refresh gets no answer", async () => {
    const { press } = await returnedUnheard();
    refreshing = "unanswered";
    const outcome = await press(A);
    expect(sent).toEqual([`RefreshSession of ${A}`]);
    expect(outcome.kind).toBe("failed");
    expect(answerLost(outcome)).toBe(true);
  });

  it("sends nothing where the account changes again meanwhile, and settles no third time", async () => {
    const { press, store } = await returnedUnheard();
    onceHolding(store, A, () => writeFromAnotherTab(B));
    const outcome = await press(A);
    expect(sent).toEqual([`RefreshSession of ${A}`]);
    expect(outcome).toEqual({ kind: "failed", cause: new Error(CHANGED) });
  });

  it("is dropped on the replay after a refused token too", async () => {
    const { press, store } = tab();
    let first = true;
    refuses = () => {
      if (!first) return false;
      first = false;
      writeFromAnotherTab(B);
      return true;
    };
    onceHolding(store, B, () => writeFromAnotherTab(A));
    expect((await press(A)).kind).toBe("success");
    expect(sent).toEqual([
      `UnhideActor as ${A}`,
      `RefreshSession of ${B}`,
      `RefreshSession of ${A}`,
      `UnhideActor as ${A}`,
    ]);
  });
});

describe("a press no token of its account can be had for", () => {
  it("sends nothing after asking twice, and reads as no answer", async () => {
    const { press, store } = tab({ reloaded: true });
    refreshing = "unanswered";
    const outcome = await press(A);
    expect(sent).toEqual([`RefreshSession of ${A}`, `RefreshSession of ${A}`]);
    expect(answerLost(outcome)).toBe(true);
    expect(store.hasSession()).toBe(true);
  });
});

describe("with nobody signed in, no account's token rides along", () => {
  it("a guest's press goes out as nobody, and its refusal is the answer", async () => {
    const { press } = tab();
    signedOutUnheard();
    expect(hasCode(await press(null), "UNAUTHENTICATED")).toBe(true);
    expect(sent).toEqual(["UnhideActor as nobody"]);
  });

  it("so does the press of an account whose session ended, another's token in hand", async () => {
    const { press } = await returnedUnheard();
    signedOutUnheard();
    expect(hasCode(await press(A), "UNAUTHENTICATED")).toBe(true);
    expect(sent).toEqual(["UnhideActor as nobody"]);
  });
});

describe("controls: what one account's press does, and a change the store already names", () => {
  it("control: one account sends once, with its token and no refresh", async () => {
    const { press } = tab();
    expect((await press(A)).kind).toBe("success");
    expect(sent).toEqual([`UnhideActor as ${A}`]);
  });

  it("control: a token past its lifetime is refreshed once, then the act goes out once", async () => {
    const { press } = longAgo(3600, () => tab());
    expect((await press(A)).kind).toBe("success");
    expect(sent).toEqual([`RefreshSession of ${A}`, `UnhideActor as ${A}`]);
  });

  it("control: a reloaded tab refreshes once, then sends once", async () => {
    const { press } = tab({ reloaded: true });
    expect((await press(A)).kind).toBe("success");
    expect(sent).toEqual([`RefreshSession of ${A}`, `UnhideActor as ${A}`]);
  });

  it("control: the presser's own old token still goes where the refresh gets no answer: the server decides", async () => {
    const { press } = longAgo(3600, () => tab());
    refreshing = "unanswered";
    expect((await press(A)).kind).toBe("success");
    expect(sent.at(-1)).toBe(`UnhideActor as ${A}`);
    expect(sent.filter((request) => request.startsWith("UnhideActor"))).toHaveLength(1);
  });

  // The revocation is best effort; the session in this browser ends whatever became of it.
  it.each([
    ["a live token", () => tab(), "answered"],
    ["an old token and no answer to its refresh", () => longAgo(3600, () => tab()), "unanswered"],
    ["no token and no answer to its refresh", () => tab({ reloaded: true }), "unanswered"],
    ["a refresh that ends the session", () => tab({ reloaded: true }), "ended"],
  ] as const)("control: a locked sign-out ends the session here with %s", async (_, open, answer) => {
    const { store, client, guard } = open();
    refreshing = answer;
    const lock = vi.fn(async (_account: string, clear: () => void) => {
      clear();
      return true;
    });
    const outcome = await signOutKeepingLocked({
      press: pressAs(store, guard, A),
      hold: async () => ({ kind: "held" }),
      lock: { lock },
      revoke: () => revokeSession(client, null),
      clearTokens: () => store.clear(),
    });
    expect(outcome).toEqual({ kind: "signedOut" });
    expect(lock.mock.calls.map(([account]) => account)).toEqual([A]);
    expect(store.hasSession()).toBe(false);
    expect(store.accessToken()).toBeNull();
  });

  it("control: a refused token is refreshed and the act replayed once", async () => {
    const { press } = tab();
    const answers = [true, false];
    refuses = () => answers.shift() ?? false;
    expect((await press(A)).kind).toBe("success");
    expect(sent).toEqual([`UnhideActor as ${A}`, `RefreshSession of ${A}`, `UnhideActor as ${A}`]);
  });

  it("control: another account signed in stops the act", async () => {
    const { press } = tab();
    writeFromAnotherTab(B);
    expect(await press(A)).toEqual({ kind: "failed", cause: new Error(CHANGED) });
    expect(sent).toEqual([]);
  });

  it("control: an account that signed in over a refused token stops the replay", async () => {
    const { press } = tab();
    refuses = () => {
      writeFromAnotherTab(B);
      return true;
    };
    expect(await press(A)).toEqual({ kind: "failed", cause: new Error(CHANGED) });
    expect(sent).toEqual([`UnhideActor as ${A}`, `RefreshSession of ${B}`]);
  });

  it("control: where another account is signed in, the press itself answers null", () => {
    const { store, client } = tab();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(
        SessionProvider,
        { store, children: createElement(ApolloProvider, { client, children: createElement(AuthRuntimeProvider, null, children) }) },
      );
    const { result } = renderHook(
      () => ({ row: useActPress(), dialog: useActSurface(true, { close: () => {} }) }),
      { wrapper },
    );
    expect(result.current.row()?.by).toBe(A);
    expect(result.current.dialog()?.by).toBe(A);
    const hear = writeFromAnotherTab(B);
    expect(result.current.row()).toBeNull();
    expect(result.current.dialog()).toBeNull();
    hear();
    expect(result.current.dialog()).toBeNull();
  });
});
