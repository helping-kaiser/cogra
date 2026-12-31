// WHO READS, ASKED BY A PRESS (`ask-reader.ts`): a known reader costs nothing,
// an unknown one is asked about once, and no account's answer is another's.

import { act, renderHook } from "@testing-library/react";
import { ApolloClient, InMemoryCache } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { HttpResponse } from "msw/http";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";

import { accountRead } from "@/test/account-read";
import { gqlLink, startMswServer } from "@/test/msw";
import { knownReader, useAskReader } from "./ask-reader";
import { createGuardedClient } from "./browser-guard";
import { SessionProvider } from "./provider";
import { readerState, settleReaderState, unsettleReaderState, type ReaderAccountState } from "./reader-state";
import { AuthRuntimeProvider } from "./runtime";
import { createTokenStore, type TokenStore } from "./token-store";

const A = "acct-a";
const B = "acct-b";

const server = startMswServer();

const save = (store: TokenStore, id: string) =>
  store.save({ accessToken: `access-${id}`, refreshToken: `refresh-${id}`, accountId: id });

let store: TokenStore;
beforeEach(() => {
  store = createTokenStore();
  save(store, A);
});

function asking() {
  const client = createGuardedClient(
    store,
    "http://localhost/graphql",
    (link) => new ApolloClient({ cache: new InMemoryCache(), link }),
  );
  const { result } = renderHook(() => useAskReader(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <SessionProvider store={store}>
        <ApolloProvider client={client}>
          <AuthRuntimeProvider>{children}</AuthRuntimeProvider>
        </ApolloProvider>
      </SessionProvider>
    ),
  });
  return result.current;
}

describe("knownReader", () => {
  it.each([
    ["APPLICANT", "applicant"],
    ["MEMBER", "member"],
    // Reserved, and no applicant: the server answers for it (schema.graphql `AccountState`).
    ["GUEST", "member"],
    [null, null],
  ] as const)("a state settled as %s reads as %s", (state, known) => {
    settleReaderState(state, A);
    expect(knownReader(A)).toBe(known);
  });

  it("knows nobody before the state is settled, nor by another account's", () => {
    unsettleReaderState();
    expect(knownReader(A)).toBeNull();
    settleReaderState("MEMBER", B);
    expect(knownReader(A)).toBeNull();
  });

  it("has nothing to ask of nobody", () => {
    unsettleReaderState();
    expect(knownReader(null)).toBe("member");
  });
});

describe("asking who reads", () => {
  it("answers a known reader with no request", async () => {
    const me = accountRead(() => "APPLICANT");
    server.use(me.handler);
    settleReaderState("MEMBER", A);
    expect(await asking()(A)).toBe("member");
    expect(me.asked).toEqual([]);
  });

  it.each([
    ["APPLICANT", "applicant"],
    ["MEMBER", "member"],
  ] as const)("settles the state from an answer of %s, and is not asked twice", async (state, reader) => {
    const me = accountRead(() => state);
    server.use(me.handler);
    settleReaderState(null, A);
    const ask = asking();
    expect(await ask(A)).toBe(reader);
    expect(readerState()).toEqual({ settled: true, accountState: state, account: A });
    expect(await ask(A)).toBe(reader);
    expect(me.asked).toEqual([A]);
  });

  it("a member known for one account is asked about for the next", async () => {
    const me = accountRead((account) => (account === A ? "MEMBER" : "APPLICANT"));
    server.use(me.handler);
    const ask = asking();
    expect(await ask(A)).toBe("member");
    act(() => save(store, B));
    expect(await ask(B)).toBe("applicant");
    expect(readerState().account).toBe(B);
  });

  it.each([
    ["no answer comes", () => HttpResponse.error()],
    ["the answer is a fault", () => HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] })],
  ])("is unanswered where %s, and settles nothing", async (_what, reply) => {
    server.use(gqlLink.query("Me", () => reply()));
    unsettleReaderState();
    expect(await asking()(A)).toBe("unanswered");
    expect(readerState().settled).toBe(false);
  });

  it("is unanswered where the asking itself throws", async () => {
    unsettleReaderState();
    expect(await asking()(A, () => Promise.reject(new Error("the browser refused its lock")))).toBe("unanswered");
  });

  it("settles nothing of an account that is no longer the active one", async () => {
    const me = accountRead((account): ReaderAccountState => (account === A ? "APPLICANT" : "MEMBER"));
    server.use(me.handler);
    unsettleReaderState();
    me.hold();
    const asked = asking()(A);
    await expect.poll(() => me.asked).toEqual([A]);
    act(() => save(store, B));
    me.answer();
    expect(await asked).toBe("unanswered");
    expect(readerState().accountState).toBeNull();
  });

  it("takes what the landing said meanwhile over an answer from before it", async () => {
    const me = accountRead(() => "APPLICANT");
    server.use(me.handler);
    settleReaderState("APPLICANT", B);
    me.hold();
    const asked = asking()(A);
    await expect.poll(() => me.asked).toEqual([A]);
    settleReaderState("MEMBER", A);
    me.answer();
    expect(await asked).toBe("member");
    expect(readerState().accountState).toBe("MEMBER");
  });
});
