// The gate of the reader's own pages: what stands, and where a signed-out
// reader is sent.

import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SessionProvider } from "./provider";
import { useSignedInOnly } from "./signed-in-only";
import { createTokenStore, type TokenStore } from "./token-store";

const replace = vi.fn<(href: string) => void>();
const router = { replace };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

function Page() {
  return useSignedInOnly() ? <p>the reader&apos;s own</p> : null;
}

function mounted(store: TokenStore) {
  return render(
    <SessionProvider store={store}>
      <Page />
    </SessionProvider>,
  );
}

describe("useSignedInOnly", () => {
  beforeEach(() => replace.mockReset());

  it("draws the page while a session stands, and sends nobody away", () => {
    const store = createTokenStore();
    store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
    mounted(store);
    expect(screen.getByText("the reader's own")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("draws nothing for a signed-out arrival and replaces it with the sign-in screen", () => {
    mounted(createTokenStore());
    expect(screen.queryByText("the reader's own")).toBeNull();
    expect(replace).toHaveBeenCalledExactlyOnceWith("/login");
  });

  it("does the same when the session ends under the page", () => {
    const store = createTokenStore();
    store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
    mounted(store);
    act(() => store.clear());
    expect(screen.queryByText("the reader's own")).toBeNull();
    expect(replace).toHaveBeenCalledExactlyOnceWith("/login");
  });
});
