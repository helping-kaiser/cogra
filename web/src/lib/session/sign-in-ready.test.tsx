// The sign-in route held while a session stands (finding 1.1.8): an offline
// sign-out lands on the sign-in screen, never on the browser's own offline page.

import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "./provider";
import { SIGN_IN_ROUTE, useSignInPrefetched } from "./sign-in-ready";
import { createTokenStore, type TokenStore } from "./token-store";

type Prefetch = (href: string, options?: { onInvalidate?: () => void }) => void;
const prefetch = vi.fn<Prefetch>();
const router = { prefetch };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

function Shell() {
  useSignInPrefetched();
  return null;
}

function signedIn(): TokenStore {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

/** The invalidation handed to the `n`-th prefetch. */
const invalidationOf = (n: number) => prefetch.mock.calls[n]![1]!.onInvalidate!;

describe("useSignInPrefetched", () => {
  beforeEach(() => prefetch.mockReset());

  it("prefetches the sign-in route while a session stands", () => {
    render(
      <SessionProvider store={signedIn()}>
        <Shell />
      </SessionProvider>,
    );
    expect(SIGN_IN_ROUTE).toBe("/login");
    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch.mock.calls[0]![0]).toBe("/login");
  });

  it("prefetches again each time Next says the held copy may be stale", () => {
    render(
      <SessionProvider store={signedIn()}>
        <Shell />
      </SessionProvider>,
    );
    act(() => invalidationOf(0)());
    expect(prefetch).toHaveBeenCalledTimes(2);
    act(() => invalidationOf(1)());
    expect(prefetch).toHaveBeenCalledTimes(3);
    expect(prefetch.mock.calls.every(([href]) => href === "/login")).toBe(true);
  });

  it("asks again on coming back online, and the chain before it falls silent", () => {
    render(
      <SessionProvider store={signedIn()}>
        <Shell />
      </SessionProvider>,
    );
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(prefetch).toHaveBeenCalledTimes(2);
    act(() => invalidationOf(0)());
    expect(prefetch).toHaveBeenCalledTimes(2);
    act(() => invalidationOf(1)());
    expect(prefetch).toHaveBeenCalledTimes(3);
  });

  it("holds nothing without a session, and stops asking once the session ends", () => {
    const store = createTokenStore();
    render(
      <SessionProvider store={store}>
        <Shell />
      </SessionProvider>,
    );
    expect(prefetch).not.toHaveBeenCalled();

    act(() =>
      store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" }),
    );
    expect(prefetch).toHaveBeenCalledTimes(1);
    act(() => store.clear());
    act(() => invalidationOf(0)());
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(prefetch).toHaveBeenCalledTimes(1);
  });
});
