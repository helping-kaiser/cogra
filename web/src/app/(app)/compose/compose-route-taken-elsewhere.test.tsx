// A POST SIGNED IN THE COMPOSER AND TAKEN WHILE ITS ACCOUNT IS AWAY
// (SignOutConfirm.md:41, :77). The composer goes as the tab hears of another
// account (`compose-route.tsx`), so what stands here is the whole page: the
// real wizard, in its route, behind the member pages' own gate, in a tab that
// follows the account.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { IDBFactory } from "fake-indexeddb";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { composeDraftStore } from "@/lib/compose/draft-store";
import { emptyWizard } from "@/lib/compose/wizard";
import { settleReaderState, unsettleReaderState } from "@/lib/session/reader-state";
import { TabLanding, TabOpenerContext, useTabFollowsAccount } from "@/lib/session/tab-follows-account";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import AppLayout from "../layout";
import { ComposeRoute } from "./compose-route";

const { push, replace, place } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  place: { path: "/compose", listeners: new Set<() => void>() },
}));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    place.listeners.add(listener);
    return () => void place.listeners.delete(listener);
  };
  const router = { push, replace, prefetch: vi.fn(), back: vi.fn() };
  const params = new URLSearchParams();
  return {
    useRouter: () => router,
    useSearchParams: () => params,
    usePathname: () =>
      useSyncExternalStore(
        subscribe,
        () => place.path,
        () => place.path,
      ),
  };
});

const A = "acct-a";
const B = "acct-b";
const POST = "/posts/post-1?published=1";

startMswServer(
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: `fresh-${id}`,
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id },
          },
          userErrors: [],
        },
      },
    });
  }),
  gqlLink.mutation("PreparePost", () =>
    HttpResponse.json({
      data: {
        preparePost: {
          __typename: "PrepareContentPayload",
          node: "post-1",
          writes: [
            { __typename: "PreparedWrite", id: "w1", family: "PUBLISH", canonicalProposal: "AA==", gcAfterEpochs: 3 },
          ],
          userErrors: [],
        },
      },
    }),
  ),
);

const settle = (ms = 80) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** The gate's part in this: whom the tab's pages stand for, and that a landing takes them away (`account-frozen-gate.tsx`). */
function Tab({ children }: { children: ReactNode }) {
  const { opener, landing } = useTabFollowsAccount();
  if (landing !== null) return <TabLanding presses={landing.presses} />;
  if (place.path !== "/compose") return null;
  return <TabOpenerContext value={opener}>{children}</TabOpenerContext>;
}

const arriveAt = (path: string) =>
  act(() => {
    place.path = path;
    place.listeners.forEach((listener) => listener());
  });

/** The account's own read, as the root layout settles it after each change this tab hears of. */
const read = (account: string | null) => {
  act(() => unsettleReaderState());
  act(() => settleReaderState(account === null ? null : "MEMBER", account));
};
const switchTo = (account: string) => {
  switchInAnotherTab(account);
  read(account);
};
const signOut = () => {
  signOutInAnotherTab();
  read(null);
};

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  push.mockClear();
  replace.mockClear();
  place.path = "/compose";
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});

/** A signs a post, `change` comes while the signing is out, and then its answer. */
async function signedOver(change: () => void, results: WriteResult[] = [{ kind: "done", id: "w1", state: "RELAYING" }]) {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  await composeDraftStore.save({ ...emptyWizard(), mode: "words", words: "Three weekends.", title: "A's post", step: "seal" });
  let answer: () => void = () => {};
  const out = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const sign = vi.fn(async () => (await out, results));
  renderWithProviders(
    <Tab>
      <AppLayout>
        <ComposeRoute store={fakeIdentityStore({ keyOnDevice: true })} />
      </AppLayout>
    </Tab>,
    { store, writeSigner: fakeWriteSigner({ sign }), reader: "MEMBER" },
  );
  fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
  await screen.findByTestId("wizard-seal-acts");
  await settle(250);
  fireEvent.click(screen.getByTestId("wizard-sign"));
  await waitFor(() => expect(sign).toHaveBeenCalledOnce());
  change();
  await act(async () => answer());
  await settle(250);
  return sign;
}

describe("a post taken while its account is away, in the composer's route", () => {
  it("opens once its account is back, a change that took the composer away", async () => {
    await signedOver(() => switchTo(B));
    expect(screen.queryByTestId("wizard-sign")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    switchTo(A);
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
    switchTo(B);
    switchTo(A);
    fireEvent(window, new Event("focus"));
    await settle();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("opens once where the tab was told of no change, as its reader comes back to it", async () => {
    await signedOver(() => void writeFromAnotherTab(B));
    expect(push).not.toHaveBeenCalled();
    writeFromAnotherTab(A);
    fireEvent(window, new Event("focus"));
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
  });

  it("opens nothing while the other account stays", async () => {
    await signedOver(() => switchTo(B));
    read(B);
    await settle();
    expect(push).not.toHaveBeenCalled();
  });

  it("is kept nowhere once the reader presses in the tab under the other account", async () => {
    await signedOver(() => switchTo(B));
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    arriveAt("/");
    switchTo(A);
    await settle();
    // The composer opened anew offers the kept draft, and nothing of the result.
    arriveAt("/compose");
    await screen.findByTestId("wizard-draft-continue");
    await settle();
    expect(push).not.toHaveBeenCalled();
  });

  // The member pages go as the tab hears of a sign-out (`(app)/layout.tsx`).
  it("is kept nowhere once a sign-out took the page and the sign-in stands in its place", async () => {
    await signedOver(signOut);
    expect(replace).toHaveBeenCalledWith("/login");
    arriveAt("/login");
    switchTo(A);
    arriveAt("/compose");
    await screen.findByTestId("wizard-draft-continue");
    await settle();
    expect(push).not.toHaveBeenCalled();
  });

  it("a page lost on its way opens again at Sign in the composer that came back, and nothing more is signed", async () => {
    const sign = await signedOver(() => switchTo(B));
    switchTo(A);
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
    await screen.findByTestId("wizard-seal-acts");
    await settle(250);
    fireEvent.click(screen.getByTestId("wizard-sign"));
    await settle();
    expect(push.mock.calls).toEqual([[POST], [POST]]);
    expect(sign).toHaveBeenCalledOnce();
  });

  it("opens nothing in a tab that landed for the other account, though its own is active by the answer", async () => {
    await signedOver(() => {
      switchTo(B);
      fireEvent.pointerDown(document.body);
      arriveAt("/");
      // The tab is B's from here on.
      arriveAt("/feed");
      switchTo(A);
    });
    expect(push).not.toHaveBeenCalled();
  });

  it("CONTROL: a failed signing opens nothing at the return", async () => {
    await signedOver(() => switchTo(B), [{ kind: "failed", id: "w1", cause: new Error("no answer") }]);
    switchTo(A);
    await settle();
    expect(push).not.toHaveBeenCalled();
  });

  it("CONTROL: with no change the post opens once", async () => {
    await signedOver(() => {});
    fireEvent(window, new Event("focus"));
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
  });
});
