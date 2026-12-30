// @vitest-environment jsdom
//
// A PRESS BY NOBODY CARRIES NO ACCOUNT'S TOKEN (SignOutConfirm.md:79). Another
// tab's sign-out can leave this tab a token its session no longer stands behind.
// The real store, guard and request chain run here, and the server records whose
// token each request carries.

import { ApolloClient, InMemoryCache } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signOutKeepingLocked } from "@/app/(app)/settings/sign-out-locked";
import { unhideActor } from "@/lib/api/hidden-api";
import { hasCode } from "@/lib/api/outcome";
import { revokeSession } from "@/lib/api/settings-api";
import { accessTokenLasting, longAgo } from "@/test/access-token";
import { writeFromAnotherTab } from "@/test/another-tab";
import { accountOf } from "./access-expiry";
import { pressAs, useActPress } from "./act-surface";
import { createGuardedClient, guardOf } from "./browser-guard";
import { SessionProvider } from "./provider";
import { AuthRuntimeProvider } from "./runtime";
import { createTokenStore } from "./token-store";

const A = "acct-a";
const B = "acct-b";

/** Each request this tab sent, with the account its token names; `nobody` without a token. */
let sent: string[];
/** How the server meets a refresh. */
let refreshing: "answered" | "unanswered" | "ended";
/** What happens elsewhere while a refresh is out. */
let meanwhile: () => void;
/** What the server's answer to a refresh of A's waits on. */
let answersA: Promise<void> | undefined;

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
  meanwhile = () => {};
  answersA = undefined;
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
        meanwhile();
        if (account === A) await answersA;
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
      return bearer === undefined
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

/** This tab: A's with its token in hand, A's as a reload leaves it, or a guest's. */
function tab(as: "signedIn" | "reloaded" | "guest" = "signedIn") {
  if (as === "reloaded") {
    window.localStorage.setItem("cogra.activeAccount", A);
    window.localStorage.setItem("cogra.refreshToken", `refresh-${A}`);
  }
  const store = createTokenStore();
  if (as === "signedIn") store.save({ ...sessionOf(A), accountId: A });
  const client = createGuardedClient(
    store,
    "http://localhost/graphql",
    (link) => new ApolloClient({ cache: new InMemoryCache(), link }),
  );
  const guard = guardOf(client);
  const act = () => unhideActor(client, "actor-1");
  return { store, client, guard, act, press: (by: string | null) => pressAs(store, guard, by).run(act) };
}

/** Another tab's sign-out, stored and not heard here. */
function signedOutUnheard(): void {
  window.localStorage.removeItem("cogra.refreshToken");
  window.localStorage.removeItem("cogra.activeAccount");
}

describe("a press by nobody, after a sign-out this tab has not heard", () => {
  it("goes out as nobody, and its refusal is the answer", async () => {
    const { press, store } = tab();
    signedOutUnheard();
    expect(accountOf(store.accessToken()!)).toBe(A);
    expect(hasCode(await press(null), "UNAUTHENTICATED")).toBe(true);
    expect(sent).toEqual(["UnhideActor as nobody"]);
  });

  it("does so from a page that was drawn again meanwhile", async () => {
    const { store, client, act } = tab();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SessionProvider store={store}>
        <ApolloProvider client={client}>
          <AuthRuntimeProvider>{children}</AuthRuntimeProvider>
        </ApolloProvider>
      </SessionProvider>
    );
    const { result, rerender } = renderHook(() => useActPress(), { wrapper });
    signedOutUnheard();
    rerender();
    const press = result.current();
    expect(press?.by).toBeNull();
    expect(hasCode(await press!.run(act), "UNAUTHENTICATED")).toBe(true);
    expect(sent).toEqual(["UnhideActor as nobody"]);
  });
});

describe("a press by nobody, while a refresh of the ended session is still out", () => {
  /** The press, its leftover token dropped and A's refresh unanswered until `answer`; `ahead` runs before it. */
  async function pressedBehindRefresh(ahead: (at: ReturnType<typeof tab>) => void = () => {}) {
    const at = tab();
    let answer = () => {};
    answersA = new Promise((resolve) => {
      answer = resolve;
    });
    const refreshed = at.guard.refresh(at.store.accessToken());
    await vi.waitFor(() => expect(sent).toEqual([`RefreshSession of ${A}`]));
    signedOutUnheard();
    ahead(at);
    const outcome = at.press(null);
    await vi.waitFor(() => expect(at.store.accessToken()).toBeNull());
    return { ...at, outcome, answer, refreshed };
  }

  it("is not sent as the account that signs in before that refresh ends", async () => {
    const { outcome, answer } = await pressedBehindRefresh();
    writeFromAnotherTab(B);
    answer();
    const { kind } = await outcome;
    expect(sent).toEqual([`RefreshSession of ${A}`, `RefreshSession of ${B}`]);
    expect(kind).toBe("failed");
  });

  it("is not sent with the token of an account that signed in and out again meanwhile", async () => {
    const { outcome, answer, store } = await pressedBehindRefresh(({ store: tokens, guard }) => {
      // Another request of this tab waits for a token ahead of the press, and gets B's.
      void guard.refresh(null);
      const stop = tokens.subscribe(() => {
        const token = tokens.accessToken();
        if (token === null || accountOf(token) !== B) return;
        stop();
        signedOutUnheard();
      });
    });
    writeFromAnotherTab(B);
    answer();
    const { kind } = await outcome;
    expect(sent).toEqual([`RefreshSession of ${A}`, `RefreshSession of ${B}`]);
    expect(kind).toBe("failed");
    expect(store.activeAccountId()).toBeNull();
  });

  it("control: goes out as nobody where nobody signs in", async () => {
    const { outcome, answer, refreshed, store } = await pressedBehindRefresh();
    answer();
    expect(await refreshed).toBe(false);
    expect(hasCode(await outcome, "UNAUTHENTICATED")).toBe(true);
    expect(sent).toEqual([`RefreshSession of ${A}`, "UnhideActor as nobody"]);
    expect(store.hasSession()).toBe(false);
  });
});

describe("controls: what stays as it was", () => {
  it("control: a guest's press settles the session once, with no request of its own", async () => {
    const { store, guard, act } = tab("guest");
    const prime = vi.fn(() => guard.prime());
    await pressAs(store, { run: guard.run, prime }, null).run(act);
    expect(prime).toHaveBeenCalledTimes(1);
    expect(sent).toEqual(["UnhideActor as nobody"]);
  });

  it("control: a guest's press goes out once, as nobody", async () => {
    const { press } = tab("guest");
    expect(hasCode(await press(null), "UNAUTHENTICATED")).toBe(true);
    expect(sent).toEqual(["UnhideActor as nobody"]);
  });

  it("control: a guest's press is not sent once an account is signed in, whose session stays", async () => {
    const { press, store } = tab();
    expect((await press(null)).kind).toBe("failed");
    expect(sent).toEqual([]);
    expect(accountOf(store.accessToken()!)).toBe(A);
  });

  it("control: an account's own press still goes with its own token after its sign-out elsewhere", async () => {
    const { press } = tab();
    signedOutUnheard();
    expect((await press(A)).kind).toBe("success");
    expect(sent).toEqual([`UnhideActor as ${A}`]);
  });

  /** A's locked sign-out, over an engine whose lock always seals. */
  async function lockedSignOut({ store, client, guard }: ReturnType<typeof tab>) {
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
    return { outcome, sealed: lock.mock.calls.map(([account]) => account) };
  }

  it.each([
    ["a live token", () => tab(), "answered"],
    ["an old token and no answer to its refresh", () => longAgo(3600, () => tab()), "unanswered"],
    ["no token and no answer to its refresh", () => tab("reloaded"), "unanswered"],
    ["a refresh that ends the session", () => tab("reloaded"), "ended"],
  ] as const)("control: a locked sign-out ends the session here with %s", async (_, open, answer) => {
    const at = open();
    refreshing = answer;
    expect(await lockedSignOut(at)).toEqual({ outcome: { kind: "signedOut" }, sealed: [A] });
    expect(at.store.hasSession()).toBe(false);
    expect(at.store.accessToken()).toBeNull();
  });

  it("control: a locked sign-out seals nothing where another account signs in before its revoke leaves", async () => {
    const at = tab("reloaded");
    refreshing = "unanswered";
    meanwhile = () => {
      if (sent.length === 2) writeFromAnotherTab(B);
    };
    expect(await lockedSignOut(at)).toEqual({ outcome: { kind: "lost" }, sealed: [] });
    expect(at.store.activeAccountId()).toBe(B);
  });
});
