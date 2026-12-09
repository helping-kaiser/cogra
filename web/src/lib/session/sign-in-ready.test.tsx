// The sign-in route held while a session stands (finding 1.1.8): an offline
// sign-out lands on the sign-in screen, never on the browser's own offline page.

import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "./provider";
import { SIGN_IN_PREFETCH_EVERY_MS, SIGN_IN_ROUTE, useSignInPrefetched } from "./sign-in-ready";
import { createTokenStore, type TokenStore } from "./token-store";

const prefetch = vi.fn<(href: string) => void>();
const router = { prefetch };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

function Shell() {
  useSignInPrefetched();
  return null;
}

function signIn(store: TokenStore) {
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
}

function mounted(store: TokenStore) {
  return render(
    <SessionProvider store={store}>
      <Shell />
    </SessionProvider>,
  );
}

describe("useSignInPrefetched", () => {
  beforeEach(() => {
    prefetch.mockReset();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("prefetches the sign-in route while a session stands", () => {
    const store = createTokenStore();
    signIn(store);
    mounted(store);
    expect(SIGN_IN_ROUTE).toBe("/login");
    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch).toHaveBeenLastCalledWith("/login");
  });

  it("asks again well inside the static period, so a held copy never runs out", () => {
    const store = createTokenStore();
    signIn(store);
    mounted(store);
    // The client cache holds a prefetched static route for 5 minutes
    // (`staleTimes.static`); the hold is asked again before that ends.
    expect(SIGN_IN_PREFETCH_EVERY_MS).toBeLessThan(5 * 60_000);
    act(() => vi.advanceTimersByTime(SIGN_IN_PREFETCH_EVERY_MS));
    expect(prefetch).toHaveBeenCalledTimes(2);
    act(() => vi.advanceTimersByTime(SIGN_IN_PREFETCH_EVERY_MS));
    expect(prefetch).toHaveBeenCalledTimes(3);
  });

  it("asks again on coming back online", () => {
    const store = createTokenStore();
    signIn(store);
    mounted(store);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(prefetch).toHaveBeenCalledTimes(2);
  });

  it("holds nothing without a session, and stops asking once the session ends", () => {
    const store = createTokenStore();
    mounted(store);
    expect(prefetch).not.toHaveBeenCalled();

    act(() => signIn(store));
    expect(prefetch).toHaveBeenCalledTimes(1);
    act(() => store.clear());
    act(() => {
      vi.advanceTimersByTime(SIGN_IN_PREFETCH_EVERY_MS * 3);
      window.dispatchEvent(new Event("online"));
    });
    expect(prefetch).toHaveBeenCalledTimes(1);
  });
});
