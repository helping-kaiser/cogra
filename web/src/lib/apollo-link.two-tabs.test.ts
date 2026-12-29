// @vitest-environment jsdom
//
// WHOSE TOKEN A QUERY GOES WITH. The session is storage every tab shares: another
// tab's switch writes the active account at once, and this tab hears of it by a
// `storage` event that comes later. In between it still holds the first
// account's token while the store names the second. The server answers
// as whoever the token names, so a query is not sent on the first one's token
// then, and no such answer is kept. The app's own chain and guard, over a stubbed
// wire.

import { ApolloClient, InMemoryCache } from "@apollo/client";
import { parse } from "graphql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RevokeOtherSessionsDocument } from "@/__generated__/graphql";
import { accessTokenLasting, longAgo } from "@/test/access-token";
import { writeFromAnotherTab } from "@/test/another-tab";
import { logIn, refreshExecutor } from "./api/auth-api";
import { issueDeviceLock } from "./api/device-lock-api";
import { fetchOutcome } from "./api/outcome";
import { hostPublicKey } from "./api/writes-api";
import { ASKED_AS_ACCOUNT, ASKED_AS_NOBODY, EXPLICIT_ACCESS_TOKEN } from "./apollo-link";
import { readAccountFreeze } from "./session/account-freeze";
import { createGuardedClient, guardOf } from "./session/browser-guard";
import { PUBLIC_READ } from "./session/guard";
import { createTokenStore } from "./session/token-store";

const A = "acct-a";
const B = "acct-b";
const tokenOf = (account: string) => accessTokenLasting(900, { sub: account });
const TOKEN_A = tokenOf(A);
const TOKEN_B = tokenOf(B);

// One account's own read. A parsed fixture: the app never sends it, so codegen never sees it.
const OWN = parse("query Own { me { id handle } }");

/** Which account a bearer names; the guest without one, and the raw text of any other. */
function named(authorization: string | undefined): string {
  if (authorization === undefined) return "guest";
  const token = authorization.replace("Bearer ", "");
  return token === TOKEN_A ? A : token === TOKEN_B ? B : token;
}

// What the acts below are answered: each one's own refusal, enough to be an answer.
const refusal = [{ __typename: "UserError", message: "no", code: "FORBIDDEN", field: null }];
const ACTS = {
  logIn: { __typename: "LogInPayload", auth: null, reuseDetectedAt: null, userErrors: refusal },
  issueDeviceLock: { __typename: "IssueDeviceLockPayload", lock: null, userErrors: refusal },
  revokeOtherSessions: { __typename: "RevokeSessionsPayload", revokedCount: null, userErrors: refusal },
};

const FROZEN = { message: "frozen", extensions: { code: "ACCOUNT_FROZEN", accountFreeze: "HOLD" } };

type Sent = readonly [operation: string, as: string];
let sent: Sent[];
/** What the refresh answers: `B`'s pair, or a server fault. */
let refreshes: "rotates" | "fails";
/** Runs as a request arrives, before it is answered. */
let meanwhile: () => void;
/** Whether an act is refused for a frozen account. */
let frozen: boolean;

beforeEach(() => {
  window.localStorage.clear();
  sent = [];
  refreshes = "rotates";
  meanwhile = () => {};
  frozen = false;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const { operationName } = JSON.parse(init.body as string) as { operationName: string };
      const as = named((init.headers as Record<string, string>).authorization);
      sent.push([operationName, as]);
      meanwhile();
      if (operationName === "RefreshSession") {
        if (refreshes === "fails") return new Response(null, { status: 503 });
        return json({
          refreshSession: {
            __typename: "RefreshSessionPayload",
            auth: {
              __typename: "AuthSession",
              accessToken: TOKEN_B,
              refreshToken: `refresh-${B}`,
              user: { __typename: "User", id: B, accountFreeze: null },
            },
            userErrors: [],
          },
        });
      }
      if (frozen) return answer({ data: null, errors: [FROZEN] });
      return json({ me: as === "guest" ? null : { __typename: "User", id: as, handle: `handle-${as}` }, ...ACTS });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const json = (data: Record<string, unknown>) => answer({ data });

function answer(body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/** A tab signed in as A, its token in memory; `token` replaces it. */
function tabOfA(token: string = TOKEN_A) {
  const store = createTokenStore();
  store.save({ accessToken: token, refreshToken: `refresh-${A}`, accountId: A });
  const client = createGuardedClient(
    store,
    "http://localhost/graphql",
    (link) => new ApolloClient({ cache: new InMemoryCache(), link }),
  );
  const read = (context?: Record<string, unknown>) =>
    client.query({ query: OWN, fetchPolicy: "network-only", context });
  const kept = () => JSON.stringify(client.cache.extract());
  return { store, client, read, kept };
}

/** The other tab's sign-out, written and not heard. */
function signedOutUnheard(): void {
  window.localStorage.removeItem("cogra.refreshToken");
  window.localStorage.removeItem("cogra.activeAccount");
}

describe("a query in a tab that has not heard of another tab's switch", () => {
  it("is not sent with the first account's token, and nothing of that account is kept", async () => {
    const { client, read, kept } = tabOfA();
    writeFromAnotherTab(B);

    const outcome = await fetchOutcome(() => read());

    expect(sent).toEqual([]);
    expect(outcome.kind).toBe("failed");
    expect(kept()).not.toContain(A);
    expect(client.cache.readQuery({ query: OWN })).toBeNull();
  });

  it("goes as the second account once the tab has heard", async () => {
    const { read, kept } = tabOfA();
    const hear = writeFromAnotherTab(B);
    await fetchOutcome(() => read());
    hear();

    expect((await fetchOutcome(() => read())).kind).toBe("success");

    expect(sent).toEqual([
      ["RefreshSession", "guest"],
      ["Own", B],
    ]);
    expect(kept()).toContain(B);
    expect(kept()).not.toContain(A);
  });

  it("fails once under the guard: no refresh and no second asking", async () => {
    const { client, read } = tabOfA();
    writeFromAnotherTab(B);

    const outcome = await guardOf(client).run(() => fetchOutcome(() => read()), PUBLIC_READ);

    expect(outcome.kind).toBe("failed");
    expect(sent).toEqual([]);
  });

  it("is refused where the token is past its life and its refresh gets no answer it can use", async () => {
    refreshes = "fails";
    const { client, store, read } = tabOfA();
    longAgo(1000, () => store.save({ accessToken: TOKEN_A, refreshToken: `refresh-${A}`, accountId: A }));
    writeFromAnotherTab(B);

    const outcome = await guardOf(client).run(() => fetchOutcome(() => read()));

    expect(outcome.kind).toBe("failed");
    expect(sent.map(([operation]) => operation)).toEqual(["RefreshSession"]);
  });

  // A signing reads the host key inside itself, so it stops with its asker: a
  // failed result, which the signer answers and keeps its material on.
  it("refuses the host key a signing asks for, and sends nothing for it", async () => {
    const { client } = tabOfA();
    writeFromAnotherTab(B);
    expect((await hostPublicKey(client)).kind).toBe("failed");
    expect(sent).toEqual([]);
  });

  it("has its answer refused where the switch falls while it is out", async () => {
    const { read, kept } = tabOfA();
    meanwhile = () => void writeFromAnotherTab(B);

    const outcome = await fetchOutcome(() => read());

    expect(sent).toEqual([["Own", A]]);
    expect(outcome.kind).toBe("failed");
    expect(kept()).not.toContain(A);
  });
});

describe("a query in a tab that has not heard of another tab's sign-out", () => {
  it("is asked once more as the visitor where a visitor is served it too", async () => {
    const { client, store, read } = tabOfA();
    signedOutUnheard();

    const outcome = await guardOf(client).run(() => fetchOutcome(() => read()), PUBLIC_READ);

    expect(outcome.kind).toBe("success");
    expect(sent).toEqual([["Own", "guest"]]);
    expect(store.accessToken()).toBeNull();
  });

  it("fails, and is not asked again, where it is the account's own", async () => {
    const { client, read } = tabOfA();
    signedOutUnheard();

    const outcome = await guardOf(client).run(() => fetchOutcome(() => read()));

    expect(outcome.kind).toBe("failed");
    expect(sent).toEqual([]);
  });
});

describe("what goes as it did, the switch unheard", () => {
  it("an act goes with the token of the account that pressed it, and is answered", async () => {
    const { client } = tabOfA();
    writeFromAnotherTab(B);
    const act = await fetchOutcome(() => client.mutate({ mutation: RevokeOtherSessionsDocument }));
    expect(sent).toEqual([["RevokeOtherSessions", A]]);
    expect(act.kind).toBe("success");
  });

  it("the sign-in", async () => {
    const { client } = tabOfA();
    writeFromAnotherTab(B);
    await logIn(client, "a@example.test", "p", null);
    expect(sent).toEqual([["LogIn", A]]);
  });

  it("a read no account asks", async () => {
    const { read } = tabOfA();
    writeFromAnotherTab(B);
    const open = await fetchOutcome(() => read({ [ASKED_AS_NOBODY]: true }));
    expect(sent).toEqual([["Own", A]]);
    expect(open.kind).toBe("success");
  });

  it("a call that carries its own token, the device lock's and a read's", async () => {
    const { client, read } = tabOfA();
    writeFromAnotherTab(B);
    await issueDeviceLock(client, TOKEN_A);
    const own = await fetchOutcome(() => read({ [EXPLICIT_ACCESS_TOKEN]: TOKEN_A }));
    expect(sent).toEqual([
      ["IssueDeviceLock", A],
      ["Own", A],
    ]);
    expect(own.kind).toBe("success");
  });

  it("the refresh", async () => {
    const { client } = tabOfA();
    writeFromAnotherTab(B);
    const refreshed = await refreshExecutor(client)(`refresh-${B}`);
    expect(sent).toEqual([["RefreshSession", A]]);
    expect(refreshed.kind).toBe("success");
  });

  it("a read marked as its account's is refused by the gate", async () => {
    const { read } = tabOfA();
    writeFromAnotherTab(B);
    for (const askedBy of [true, A, B]) {
      expect((await fetchOutcome(() => read({ [ASKED_AS_ACCOUNT]: askedBy }))).kind).toBe("failed");
    }
    expect(sent).toEqual([]);
  });

  it("a query whose token does not say whose it is", async () => {
    const { read } = tabOfA("opaque");
    writeFromAnotherTab(B);
    expect((await fetchOutcome(() => read())).kind).toBe("success");
    expect(sent).toEqual([["Own", "opaque"]]);
  });
});

describe("where the token names the account that stands", () => {
  it("a query goes with it and its answer is kept", async () => {
    const { read, kept } = tabOfA();
    expect((await fetchOutcome(() => read())).kind).toBe("success");
    expect((await fetchOutcome(() => read({ [ASKED_AS_ACCOUNT]: true }))).kind).toBe("success");
    expect(sent).toEqual([
      ["Own", A],
      ["Own", A],
    ]);
    expect(kept()).toContain(A);
  });

  it("a visitor's read goes without one", async () => {
    const { store, read } = tabOfA();
    store.clear();
    expect((await fetchOutcome(() => read())).kind).toBe("success");
    expect(sent).toEqual([["Own", "guest"]]);
  });
});

// auth.md "A frozen account": the refusal is about the account the act went out as.
describe("an act refused for a frozen account", () => {
  const act = (client: ApolloClient) =>
    fetchOutcome(() => client.mutate({ mutation: RevokeOtherSessionsDocument }));

  it("says nothing of the account that stands, where the first one's token carried it", async () => {
    const { client } = tabOfA();
    frozen = true;
    writeFromAnotherTab(B);
    expect((await act(client)).kind).toBe("failed");
    expect(sent).toEqual([["RevokeOtherSessions", A]]);
    expect(readAccountFreeze(B)).toBeNull();
    expect(readAccountFreeze(A)).toBeNull();
  });

  it("is heard in the account's own turn", async () => {
    const { client } = tabOfA();
    frozen = true;
    expect((await act(client)).kind).toBe("failed");
    expect(readAccountFreeze(A)).toBe("HOLD");
  });
});
