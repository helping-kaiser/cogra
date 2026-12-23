// A READER'S UNVEILED POSTS END WITH THEIR SESSION. "The post unveils … for
// the rest of the session" (ShowSensitiveConfirm.md:13), and a guest never
// unveils one (:25, GuestGate.md:3). A sign-out keeps the page and its memory,
// so each walk here unveils a post as account A, ends or changes the account
// the way the app does, and asks what stands in A's place.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsView } from "@/app/(app)/settings/settings-view";
import { fetchMe } from "@/lib/api/auth-api";
import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { BodyRegion, sensitiveSignature } from "@/lib/ui/post-media";
import { forgetReveals } from "@/lib/ui2/media/reveal";
import { VeilGate } from "@/lib/ui2/media/veil-gate";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";

import { guardOf } from "./browser-guard";
import { tokenStore } from "./token-store";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/settings",
}));

const server = startMswServer();

const MARKED = { attachmentsStatus: "SENSITIVE", moderationStatus: "NORMAL" };

// The app's own store, not one built for the test: what a module keeps for an
// account ends with this one.
function signInAs(account: string, turn = 1): void {
  tokenStore.save({
    accessToken: `access-${account}-${turn}`,
    refreshToken: `refresh-${account}-${turn}`,
    accountId: account,
  });
}

function Post() {
  return (
    <BodyRegion veiled testId="post" nodeId="post-1" signature={sensitiveSignature(MARKED)}>
      <p>the body</p>
    </BodyRegion>
  );
}

const veil = () => screen.queryByTestId("post-veil");

/** The post unveiled by A through the window, with `beside` in the same page. */
function unveiledByA(beside: ReactNode = null) {
  signInAs("acct-a");
  const rendered = renderWithProviders(
    <VeilGate>
      <Post />
      {beside}
    </VeilGate>,
    { store: tokenStore },
  );
  fireEvent.click(screen.getByTestId("post-veil-reveal"));
  fireEvent.click(screen.getByTestId(byNode("feed.dialog.show")));
  expect(veil()).toBeNull();
  return rendered;
}

/** Settings beside the post, its key and lock staged. */
function settings({ forget }: { forget: boolean }) {
  server.use(
    gqlLink.query("SettingsAccount", () =>
      HttpResponse.json({
        data: {
          me: {
            __typename: "User",
            id: "acct-a",
            handle: "sol",
            email: "sol@example.org",
            emailVerified: true,
            accountState: "MEMBER",
            actorPubkey: "pk",
            passwordChangedAt: "2026-08-12T10:00:00Z",
            keyBackupCreatedAt: null,
            pendingEmailChange: null,
            preferences: { __typename: "UserPreferences", defaultLicense: null },
            sessions: [],
          },
        },
      }),
    ),
    gqlLink.query("AccountDeletion", () =>
      HttpResponse.json({
        data: { me: { __typename: "User", id: "acct-a", deletionPath: "BY_LINK", accountDeletion: null } },
      }),
    ),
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
  return (
    <AccountDeletionProvider>
      <SettingsView
        store={fakeIdentityStore({ keyOnDevice: true, ephemeral: forget })}
        drafts={{ clear: async () => {} }}
        seals={{ forget: async () => {} }}
        forgetSeenRecord={async () => {}}
        erase={async () => {}}
        leave={() => {}}
        deviceLock={{
          ensureHeld: async () => "held",
          hold: async () => ({ kind: "held" }),
          discard: async () => {},
          lock: async (_account, clear) => {
            clear();
            return true;
          },
        }}
      />
    </AccountDeletionProvider>
  );
}

/** What another tab's change of the stored session looks like from here. */
function fromAnotherTab(account: string | null): void {
  const oldValue = window.localStorage.getItem("cogra.activeAccount");
  if (account === null) {
    window.localStorage.removeItem("cogra.refreshToken");
    window.localStorage.removeItem("cogra.activeAccount");
  } else {
    window.localStorage.setItem("cogra.activeAccount", account);
    window.localStorage.setItem("cogra.refreshToken", `refresh-${account}`);
  }
  window.dispatchEvent(new StorageEvent("storage", { key: "cogra.activeAccount", oldValue, newValue: account }));
}

beforeEach(forgetReveals);

// `setup.ts` empties the storage without a word to this store: the session is
// ended here, so the next test's sign-in is a change of account.
afterEach(() => act(() => tokenStore.clear()));

describe("a guest meets the veil again", () => {
  it("after Settings' sign-out", async () => {
    unveiledByA(settings({ forget: false }));
    await screen.findByTestId("settings.credentials.password.status");
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    await waitFor(() => expect(tokenStore.activeAccountId()).toBeNull());
    expect(veil()).toBeInTheDocument();
  });

  it("after Sign out, keep them locked", async () => {
    unveiledByA(settings({ forget: true }));
    await screen.findByTestId("settings.backup.recovery.status");
    await waitFor(() => expect(screen.getByTestId("settings.leaving.forget")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(screen.getByTestId("settings.leaving.leave"));
    fireEvent.click(await screen.findByTestId("settings.dialog.lock"));
    await waitFor(() => expect(tokenStore.activeAccountId()).toBeNull());
    expect(veil()).toBeInTheDocument();
  });

  it("after the session ended elsewhere and its refresh was refused", async () => {
    server.use(
      gqlLink.query("Me", () => HttpResponse.json({ data: { me: null } })),
      gqlLink.mutation("RefreshSession", () =>
        HttpResponse.json({
          data: {
            refreshSession: {
              __typename: "AuthPayload",
              auth: null,
              userErrors: [
                { __typename: "UserError", code: "REFRESH_TOKEN_INVALID", message: "revoked", field: null },
              ],
            },
          },
        }),
      ),
    );
    const { client } = unveiledByA();
    await act(async () => {
      await guardOf(client).run(() => fetchMe(client));
    });
    expect(tokenStore.activeAccountId()).toBeNull();
    expect(veil()).toBeInTheDocument();
  });

  it("after another tab signed out", () => {
    unveiledByA();
    act(() => fromAnotherTab(null));
    expect(tokenStore.activeAccountId()).toBeNull();
    expect(veil()).toBeInTheDocument();
  });
});

describe("the next account meets the veil", () => {
  it("when it signs in over the session", () => {
    unveiledByA();
    act(() => signInAs("acct-b"));
    expect(veil()).toBeInTheDocument();
  });

  it("when another tab switched to it", () => {
    unveiledByA();
    act(() => fromAnotherTab("acct-b"));
    expect(veil()).toBeInTheDocument();
  });

  it("and so does the same account, back after a sign-out", () => {
    unveiledByA();
    act(() => tokenStore.clear());
    act(() => signInAs("acct-a", 2));
    expect(veil()).toBeInTheDocument();
  });
});

describe("the same session keeps what it unveiled", () => {
  it("through a rotation of its tokens", () => {
    unveiledByA();
    act(() => signInAs("acct-a", 2));
    expect(veil()).toBeNull();
  });
});
