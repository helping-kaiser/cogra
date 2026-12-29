// @vitest-environment jsdom
//
// F3-5 (web): the boot race, asserted at the boundary where it was lost.
// A reloaded tab keeps its refresh token and loses its access token, so what
// this file proves is what leaves the tab first — a refresh, then the read
// carrying what the refresh minted — and that a tab with nothing to refresh
// with pays no round trip for the privilege.

import { ApolloClient, ApolloLink, InMemoryCache } from "@apollo/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BorrowedViewDocument,
  MarkNotificationReadDocument,
  MeDocument,
  SettingsAccountDocument,
} from "@/__generated__/graphql";
import { fetchBorrowedView, logIn } from "@/lib/api/auth-api";
import { fetchMyProfileStanding } from "@/lib/api/edit-standing-api";
import { answerLost } from "@/lib/api/outcome";
import { fetchMyProfile } from "@/lib/api/profile-api";
import { fetchStagedWrite, fetchViewerStagedWrites, hostPublicKey } from "@/lib/api/writes-api";
import { writeFateOf } from "@/lib/didnt-sign/rows";
import { accessTokenLasting, longAgo } from "@/test/access-token";
import { writeFromAnotherTab } from "@/test/another-tab";
import { createGuardedClient, guardOf } from "./browser-guard";
import { takeSessionEnded } from "./ended-session";
import { createTokenStore, type TokenStore } from "./token-store";

type Sent = { readonly operation: string; readonly authorization: string | undefined };

/** Records every request the chain makes, and answers each in its own shape. */
function captureFetch() {
  const sent: Sent[] = [];
  const fetchStub = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { operationName: string };
    const headers = init.headers as Record<string, string>;
    sent.push({ operation: body.operationName, authorization: headers.authorization });
    return new Response(JSON.stringify({ data: answerTo(body.operationName) }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchStub);
  return sent;
}

function answerTo(operation: string): unknown {
  if (operation === "RefreshSession") {
    return {
      refreshSession: {
        auth: {
          accessToken: "minted-access",
          refreshToken: "rotated-refresh",
          user: { id: "acct-1" },
        },
        userErrors: [],
      },
    };
  }
  if (operation === "BorrowedView") return { borrowedView: null };
  if (operation === "StagedWrite") return { stagedWrite: null };
  if (operation === "LogIn") {
    return {
      logIn: {
        auth: { accessToken: "ninth-access", refreshToken: "ninth-refresh", user: { id: "acct-9" } },
        reuseDetectedAt: null,
        userErrors: [],
      },
    };
  }
  return { me: null };
}

function clientOver(store: TokenStore) {
  return createGuardedClient(
    store,
    "http://localhost/graphql",
    (link) => new ApolloClient({ cache: new InMemoryCache(), link }),
  );
}

/** A reload: the refresh token survived in localStorage, the access token did not. */
function reloadedTab(): TokenStore {
  window.localStorage.setItem("cogra.activeAccount", "acct-1");
  window.localStorage.setItem("cogra.refreshToken", "stored-refresh");
  return createTokenStore();
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the session gate on a page's first requests", () => {
  it("refreshes first, then sends the read with the token it minted", async () => {
    const sent = captureFetch();
    const client = clientOver(reloadedTab());

    await client.query({ query: MeDocument, fetchPolicy: "network-only" });

    expect(sent.map((call) => call.operation)).toEqual(["RefreshSession", "Me"]);
    // The refresh carries no bearer — it is what mints one, and waiting for
    // readiness inside the thing that produces readiness would deadlock.
    expect(sent[0]!.authorization).toBeUndefined();
    expect(sent[1]!.authorization).toBe("Bearer minted-access");
  });

  it("sends a signed-out tab's read straight out, with no refresh and no header", async () => {
    const sent = captureFetch();
    const client = clientOver(createTokenStore());

    await client.query({ query: MeDocument, fetchPolicy: "network-only" });

    // Settled is not signed in: nothing to refresh with is an answer, and a
    // guest pays no round trip to hear it.
    expect(sent.map((call) => call.operation)).toEqual(["Me"]);
    expect(sent[0]!.authorization).toBeUndefined();
  });

  it("spends one refresh on the whole first wave of reads", async () => {
    const sent = captureFetch();
    const client = clientOver(reloadedTab());

    // Three distinct operations, so query deduplication cannot be what makes
    // the count come out right.
    await Promise.all([
      client.query({ query: MeDocument, fetchPolicy: "network-only" }),
      client.query({ query: BorrowedViewDocument, fetchPolicy: "network-only" }),
      client.query({ query: SettingsAccountDocument, fetchPolicy: "network-only" }),
    ]);

    const refreshes = sent.filter((call) => call.operation === "RefreshSession");
    // Rotating the pair once per read would spend two refresh tokens for
    // nothing — and reuse of a rotated token is what a session's replay
    // detection treats as theft (auth.md "Reuse detection").
    expect(refreshes).toHaveLength(1);
    expect(sent.filter((call) => call.operation !== "RefreshSession")).toHaveLength(3);
    for (const call of sent.filter((call) => call.operation !== "RefreshSession")) {
      expect(call.authorization).toBe("Bearer minted-access");
    }
  });

  it("shares its single flight with the guard the surfaces prime", async () => {
    const sent = captureFetch();
    const store = reloadedTab();
    const client = clientOver(store);

    // What an upload does before it builds its bytes, and what the chain does
    // before it sends anything: one guard, so one refresh between them.
    await Promise.all([
      guardOf(client).prime(),
      client.query({ query: MeDocument, fetchPolicy: "network-only" }),
    ]);

    expect(sent.filter((call) => call.operation === "RefreshSession")).toHaveLength(1);
    expect(store.accessToken()).toBe("minted-access");
  });

  it("sends the read anyway when the refresh cannot be made", async () => {
    const sent = captureFetch();
    const store = reloadedTab();
    const client = clientOver(store);
    // A refusal that is not REFRESH_TOKEN_INVALID keeps the session and
    // settles as anonymous — offline never signs a tab out, and never leaves
    // a read waiting on a token that is not coming.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(init.body as string) as { operationName: string };
        const headers = init.headers as Record<string, string>;
        sent.push({ operation: body.operationName, authorization: headers.authorization });
        if (body.operationName === "RefreshSession") {
          return new Response("", { status: 503 });
        }
        return new Response(JSON.stringify({ data: { me: null } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    await client.query({ query: MeDocument, fetchPolicy: "network-only" });

    expect(sent.map((call) => call.operation)).toEqual(["RefreshSession", "Me"]);
    expect(sent[1]!.authorization).toBeUndefined();
    // The tokens stay: a transport failure is not a sign-out.
    expect(store.refreshToken()).toBe("stored-refresh");
  });

  // SignInExpired.md: a session answered REFRESH_TOKEN_INVALID mid-use opens
  // the sign-in with its signed-out sentence; a transport failure does not.
  it("marks an invalidated session for the sign-in to say so, and only that", async () => {
    window.sessionStorage.clear();
    const store = reloadedTab();
    const client = clientOver(store);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(init.body as string) as { operationName: string };
        const data =
          body.operationName === "RefreshSession"
            ? {
                refreshSession: {
                  auth: null,
                  userErrors: [{ code: "REFRESH_TOKEN_INVALID", message: "revoked", field: null }],
                },
              }
            : { me: null };
        return new Response(JSON.stringify({ data }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    await client.query({ query: MeDocument, fetchPolicy: "network-only" });

    expect(store.refreshToken()).toBeNull();
    expect(takeSessionEnded()).toBe(true);
    expect(takeSessionEnded()).toBe(false);
  });

  it("refuses a client it did not build", () => {
    const stranger = new ApolloClient({ cache: new InMemoryCache(), link: ApolloLink.empty() });
    expect(() => guardOf(stranger)).toThrow(/carries no guard/);
  });
});

// A TAB LEFT OPEN PAST ITS TOKEN'S FIFTEEN MINUTES holds a token it can know
// is dead. Asserted on the wire: what leaves, in which order, as whom.
describe("the session gate on an old tab's next requests", () => {
  function oldTab(): TokenStore {
    const store = createTokenStore();
    longAgo(960, () =>
      store.save({ accessToken: accessTokenLasting(900), refreshToken: "stored-refresh", accountId: "acct-1" }),
    );
    return store;
  }

  /** Answers the refresh as `answer` says and every read with nobody. */
  function serverAnswering(refresh: () => Response): Sent[] {
    const sent: Sent[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(init.body as string) as { operationName: string };
        const headers = init.headers as Record<string, string>;
        sent.push({ operation: body.operationName, authorization: headers.authorization });
        if (body.operationName === "RefreshSession") return refresh();
        return json({ data: answerTo(body.operationName) });
      }),
    );
    return sent;
  }

  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

  it("refreshes once for the whole wave, and the dead token goes with none of it", async () => {
    const sent = captureFetch();
    const client = clientOver(oldTab());

    await Promise.all([
      client.query({ query: MeDocument, fetchPolicy: "network-only" }),
      client.query({ query: BorrowedViewDocument, fetchPolicy: "network-only" }),
      client.query({ query: SettingsAccountDocument, fetchPolicy: "network-only" }),
      guardOf(client).prime(),
    ]);

    // The refresh itself rides with whatever the tab holds: it is open to a
    // token that no longer holds (auth.md), and it is what replaces it.
    expect(sent[0]!.operation).toBe("RefreshSession");
    expect(sent.filter((call) => call.operation === "RefreshSession")).toHaveLength(1);
    expect(sent.slice(1).map((call) => call.authorization)).toEqual(Array(3).fill("Bearer minted-access"));
  });

  describe("where the refresh ends the session", () => {
    const ended = () =>
      json({
        data: {
          refreshSession: {
            auth: null,
            userErrors: [{ code: "REFRESH_TOKEN_INVALID", message: "revoked", field: null }],
          },
        },
      });

    // A visitor's null would read as the act's fate, "gone", and take the
    // reader's row with it.
    it("sends no viewer's own read: a staged write's fate stays unknown", async () => {
      const sent = serverAnswering(ended);
      const store = oldTab();
      const client = clientOver(store);
      const read = await guardOf(client).run(() => fetchStagedWrite(client, "w-1"));
      expect(writeFateOf(read)).toBe("unknown");
      expect(sent.map((call) => call.operation)).toEqual(["RefreshSession"]);
      expect(store.hasSession()).toBe(false);
    });

    it("sends no write", async () => {
      const sent = serverAnswering(ended);
      const client = clientOver(oldTab());
      await expect(
        client.mutate({ mutation: MarkNotificationReadDocument, variables: { notification: "n-1" } }),
      ).rejects.toThrow("ended");
      expect(sent.map((call) => call.operation)).toEqual(["RefreshSession"]);
    });

    it("sends a public read once, as the visitor, and it is answered", async () => {
      const sent = serverAnswering(ended);
      const client = clientOver(oldTab());
      const read = await guardOf(client).run(() => fetchBorrowedView(client), { publicRead: true });
      expect(read).toEqual({ kind: "success", value: null });
      expect(sent.slice(1)).toEqual([{ operation: "BorrowedView", authorization: undefined }]);
    });

    it("sends a sign-in once, and it is answered", async () => {
      const sent = serverAnswering(ended);
      const client = clientOver(oldTab());
      const signedIn = await logIn(client, "a@example.org", "correct horse", null);
      expect(signedIn).toMatchObject({ kind: "success", value: { auth: { accountId: "acct-9" } } });
      expect(sent.map((call) => call.operation)).toEqual(["RefreshSession", "LogIn"]);
    });
  });

  it("sends a sign-in where another account took over meanwhile", async () => {
    const store = oldTab();
    const sent = serverAnswering(() => {
      store.save({ accessToken: "second-access", refreshToken: "second-refresh", accountId: "acct-2" });
      return json({ data: answerTo("RefreshSession") });
    });
    expect((await logIn(clientOver(store), "a@example.org", "correct horse", null)).kind).toBe("success");
    expect(sent.map((call) => call.operation)).toEqual(["RefreshSession", "LogIn"]);
  });

  it("sends the token it has when the refresh was refused with the session standing", async () => {
    const sent = serverAnswering(() => new Response("", { status: 503 }));
    const store = oldTab();
    const dead = store.accessToken();

    await clientOver(store).query({ query: MeDocument, fetchPolicy: "network-only" });

    // The server decides: never an anonymous request from a signed-in tab.
    expect(sent.map((call) => call.operation)).toEqual(["RefreshSession", "Me"]);
    expect(sent[1]!.authorization).toBe(`Bearer ${dead}`);
    expect(store.refreshToken()).toBe("stored-refresh");
  });

  // The server gives the host key to anyone, but an account signs with it: the
  // signing stops here, not at an approval sent as the other account.
  it("does not ask the host key for a signing whose account was replaced", async () => {
    const store = oldTab();
    const sent = serverAnswering(() => {
      store.save({ accessToken: "second-access", refreshToken: "second-refresh", accountId: "acct-2" });
      return json({ data: answerTo("RefreshSession") });
    });
    expect((await hostPublicKey(clientOver(store))).kind).toBe("failed");
    expect(sent.map((call) => call.operation)).toEqual(["RefreshSession"]);
  });

  // What was asked as one account is never sent as another: the refresh this
  // gate starts is the wait in which the account can change.
  it.each([
    ["a write", (client: ApolloClient) => client.mutate({ mutation: MarkNotificationReadDocument, variables: { notification: "n-1" } })],
    ["a read", (client: ApolloClient) => client.query({ query: MeDocument, fetchPolicy: "network-only" })],
  ])("never sends %s of the old account as the one that signed in over it", async (_, ask) => {
    const store = oldTab();
    // While the old account's refresh is out, another account signs in here.
    const sent = serverAnswering(() => {
      store.save({ accessToken: "second-access", refreshToken: "second-refresh", accountId: "acct-2" });
      return json({ data: answerTo("RefreshSession") });
    });
    const client = clientOver(store);

    await expect(ask(client)).rejects.toThrow();

    expect(sent.map((call) => call.operation)).toEqual(["RefreshSession"]);
    // The account that stands is untouched, and its own next call goes out.
    expect(store.activeAccountId()).toBe("acct-2");
    await client.query({ query: MeDocument, fetchPolicy: "network-only" });
    expect(sent.at(-1)).toEqual({ operation: "Me", authorization: "Bearer second-access" });
  });
});

// A TAB THAT HOLDS NO TOKEN has no expired one to judge a request by, so what
// is asked after an account's own things says so itself: it leaves with that
// account's token or not at all. A visitor's null would be read as the
// account's own answer.
describe("what is asked as an account, from a tab that holds no token", () => {
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

  function serverAnswering(refresh: () => Response): Sent[] {
    const sent: Sent[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(init.body as string) as { operationName: string };
        const headers = init.headers as Record<string, string>;
        sent.push({ operation: body.operationName, authorization: headers.authorization });
        if (body.operationName === "RefreshSession") return refresh();
        return json({ data: answerTo(body.operationName) });
      }),
    );
    return sent;
  }

  const unanswered = () => new Response("", { status: 503 });
  const ended = () =>
    json({
      data: {
        refreshSession: {
          auth: null,
          userErrors: [{ code: "REFRESH_TOKEN_INVALID", message: "revoked", field: null }],
        },
      },
    });
  const overtaken = (store: TokenStore) => () => {
    store.save({ accessToken: "second-access", refreshToken: "second-refresh", accountId: "acct-2" });
    return unanswered();
  };

  const WAYS: readonly [string, (store: TokenStore) => () => Response][] = [
    ["got no answer", () => unanswered],
    ["ended the session", () => ended],
    ["was overtaken by another account", overtaken],
  ];

  it.each(WAYS)("a staged write's fate stays unknown where the refresh %s", async (_, answer) => {
    const store = reloadedTab();
    const sent = serverAnswering(answer(store));
    const client = clientOver(store);
    const read = await guardOf(client).run(() => fetchStagedWrite(client, "w-1"));
    expect(writeFateOf(read)).toBe("unknown");
    expect(sent.map((call) => call.operation)).toEqual(["RefreshSession"]);
  });

  it.each(WAYS)("the account's own staged writes are not read where the refresh %s", async (_, answer) => {
    const store = reloadedTab();
    const sent = serverAnswering(answer(store));
    const client = clientOver(store);
    expect((await fetchViewerStagedWrites(client)).kind).toBe("failed");
    expect(sent.map((call) => call.operation)).toEqual(["RefreshSession"]);
  });

  it.each(WAYS)("the own profile is no answered null where the refresh %s", async (_, answer) => {
    const store = reloadedTab();
    const sent = serverAnswering(answer(store));
    const client = clientOver(store);
    expect((await guardOf(client).run(() => fetchMyProfile(client))).kind).toBe("failed");
    expect(sent.map((call) => call.operation)).toEqual(["RefreshSession"]);
  });

  it.each(WAYS)("nor is its standing where the refresh %s", async (_, answer) => {
    const store = reloadedTab();
    const sent = serverAnswering(answer(store));
    const client = clientOver(store);
    expect((await guardOf(client).run(() => fetchMyProfileStanding(client))).kind).toBe("failed");
    expect(sent.map((call) => call.operation)).toEqual(["RefreshSession"]);
  });

  // The words follow: a surface that reads this failure says no answer came.
  it("reads as no answer where the refresh got none, the session standing", async () => {
    serverAnswering(unanswered);
    const store = reloadedTab();
    const client = clientOver(store);
    const read = await guardOf(client).run(() => fetchStagedWrite(client, "w-1"));
    expect(answerLost(read)).toBe(true);
    expect(store.hasSession()).toBe(true);
  });

  it("is not sent once no session stands at all", async () => {
    const sent = serverAnswering(unanswered);
    const client = clientOver(createTokenStore());
    expect(writeFateOf(await fetchStagedWrite(client, "w-1"))).toBe("unknown");
    expect(sent).toEqual([]);
  });

  it("goes with the token the refresh minted, and its null is the account's own answer", async () => {
    const sent = captureFetch();
    const client = clientOver(reloadedTab());
    const read = await guardOf(client).run(() => fetchStagedWrite(client, "w-1", "acct-1"));
    expect(writeFateOf(read)).toBe("expired");
    expect(sent.at(-1)).toEqual({ operation: "StagedWrite", authorization: "Bearer minted-access" });
  });

  // The act names its account: another one's session, whole and settled, is
  // still not the one to ask.
  it("is not asked as the account that stands when it names another", async () => {
    const sent = captureFetch();
    const store = createTokenStore();
    store.save({ accessToken: "second-access", refreshToken: "second-refresh", accountId: "acct-2" });
    const client = clientOver(store);
    const guard = guardOf(client);
    expect(writeFateOf(await guard.run(() => fetchStagedWrite(client, "w-1", "acct-1")))).toBe("unknown");
    expect((await guard.run(() => fetchViewerStagedWrites(client, "acct-1"))).kind).toBe("failed");
    expect(sent).toEqual([]);
  });

  // Apollo joins two reads of one write whoever asks: the second account's
  // null must not come back as the first one's answer.
  it("does not share the request another account's read has out", async () => {
    const sent = captureFetch();
    const store = createTokenStore();
    store.save({ accessToken: "second-access", refreshToken: "second-refresh", accountId: "acct-2" });
    const client = clientOver(store);
    const theirs = fetchStagedWrite(client, "w-1");
    const mine = fetchStagedWrite(client, "w-1", "acct-1");
    expect(writeFateOf(await theirs)).toBe("expired");
    expect(writeFateOf(await mine)).toBe("unknown");
    expect(sent.map((call) => call.operation)).toEqual(["StagedWrite"]);
  });

  // Another tab's sign-in this one has not heard: the token in hand is still
  // the first account's, the stored session is not.
  it("is not sent with a token whose account is no longer the stored one", async () => {
    const sent = captureFetch();
    const store = createTokenStore();
    store.save({ accessToken: accessTokenLasting(900), refreshToken: "r", accountId: "acct-1" });
    const client = clientOver(store);
    writeFromAnotherTab("acct-2");
    for (const owner of [undefined, "acct-1", "acct-2"]) {
      expect(writeFateOf(await fetchStagedWrite(client, "w-1", owner))).toBe("unknown");
    }
    expect(sent).toEqual([]);
  });

  // The start-up reads a visitor gets too are nobody's own.
  it("a public read still goes where the refresh got no answer", async () => {
    const sent = serverAnswering(unanswered);
    const client = clientOver(reloadedTab());
    expect(await guardOf(client).run(() => fetchBorrowedView(client))).toEqual({ kind: "success", value: null });
    expect(sent.at(-1)).toEqual({ operation: "BorrowedView", authorization: undefined });
  });
});
