// What a sign-out leaves behind it when one of its steps fails: the exit still
// happens, every later step still runs, and the step that failed is named.

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";

import type { IdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { useSignOut, type SignOutStores } from "./use-sign-out";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

startMswServer(
  gqlLink.mutation("RevokeSession", () =>
    HttpResponse.json({
      data: {
        revokeSession: {
          __typename: "RevokeSessionPayload",
          session: { __typename: "Session", id: "s1" },
          userErrors: [],
        },
      },
    }),
  ),
);

afterEach(() => vi.restoreAllMocks());

function Host({ forget = true, ...stores }: SignOutStores & { forget?: boolean }) {
  const opener = useRef<HTMLButtonElement>(null);
  const { signOut, dialogs } = useSignOut({ forget, backedUp: true, opener, ...stores });
  return (
    <>
      <button ref={opener} data-testid="leave" onClick={() => void signOut()} />
      {dialogs}
    </>
  );
}

it("signs out past every step that fails, in their order, and names each without what it carries", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const ran: string[] = [];
  const failing = (step: string) => async () => {
    ran.push(step);
    throw new DOMException("acct-1 secret-key", "AbortError");
  };
  const store: IdentityStore = { ...fakeIdentityStore({ ephemeral: true }), purgeIfEphemeral: failing("key") };
  const tokens = createTokenStore();
  tokens.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  renderWithProviders(
    <Host
      store={store}
      drafts={{ clear: failing("draft") }}
      seals={{ forget: failing("sealed copy") }}
      carried={{ forget: failing("carried") }}
      forgetKept={failing("kept picks")}
      forgetDidntSign={failing("rows")}
      forgetSeenRecord={failing("seen")}
      deviceLock={{ ensureHeld: vi.fn(), hold: vi.fn(), lock: vi.fn(), discard: failing("lock") }}
    />,
    { store: tokens },
  );
  fireEvent.click(screen.getByTestId("leave"));
  await waitFor(() => expect(tokens.accessToken()).toBeNull());
  expect(ran).toEqual(["lock", "key", "draft", "sealed copy", "carried", "kept picks", "rows", "seen"]);
  expect(warn.mock.calls.flat().filter((line) => String(line).includes("sign-out"))).toEqual([
    "cogra: sign-out: discarding the device lock failed (AbortError)",
    "cogra: sign-out: purging the key failed (AbortError)",
    "cogra: sign-out: clearing the draft failed (AbortError)",
    "cogra: sign-out: dropping the sealed copy failed (AbortError)",
    "cogra: sign-out: dropping the carried expectation failed (AbortError)",
    "cogra: sign-out: dropping the kept picks failed (AbortError)",
    "cogra: sign-out: dropping the Didn't sign rows failed (AbortError)",
    "cogra: sign-out: dropping the seen record failed (AbortError)",
  ]);
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/acct-1|secret/);
});

// The approval marks name no account (signing/approval-marks.ts), so the
// switch takes them all, and their word with them.
it.each<[string, boolean, string[]]>([
  ["with Don't remember me leaves no approval mark and no start word", true, []],
  [
    "without it leaves both",
    false,
    ["cogra.approvalStarted.w1", "cogra.approvalStarted.w2", "cogra.approvalWord"],
  ],
])("a sign-out %s", async (_what, forget, left) => {
  localStorage.setItem("cogra.approvalWord", "a word");
  localStorage.setItem("cogra.approvalStarted.w1", String(Date.now()));
  localStorage.setItem("cogra.approvalStarted.w2", String(Date.now()));
  const tokens = createTokenStore();
  tokens.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  const done = async () => {};
  renderWithProviders(
    <Host
      forget={forget}
      store={fakeIdentityStore({ ephemeral: forget })}
      drafts={{ clear: done }}
      seals={{ forget: done }}
      carried={{ forget: done }}
      forgetKept={done}
      forgetDidntSign={done}
      forgetSeenRecord={done}
      deviceLock={{ ensureHeld: vi.fn(), hold: vi.fn(), lock: vi.fn(), discard: done }}
    />,
    { store: tokens },
  );
  fireEvent.click(screen.getByTestId("leave"));
  await waitFor(() => expect(tokens.accessToken()).toBeNull());
  expect(Object.keys({ ...localStorage }).filter((key) => key.startsWith("cogra.approval")).sort()).toEqual(left);
});
