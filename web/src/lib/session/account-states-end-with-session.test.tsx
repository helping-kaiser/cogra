// WHAT ONE ACCOUNT LEFT IN THIS TAB'S MEMORY NEVER REACHES THE NEXT READER.
// Several accounts share a tab (auth.md "Multi-account device custody"), and a
// session ends or changes without a page load. Each walk here fills a state as
// account A through the surface that fills it, ends or changes the session the
// way a browser does, and asks what stands in A's place.

import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ApolloClient } from "@apollo/client";
import type { ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FeedPostFragmentDoc, type FeedPostFragment } from "@/__generated__/graphql";
import { DeleteAccountPendingView } from "@/app/(app)/settings/delete/pending/delete-account-pending-view";
import { NotificationsScreen } from "@/app/notifications/notifications-view";
import { PostView } from "@/app/posts/[id]/post-view";
import TermsPage from "@/app/terms/page";
import { WalletView } from "@/app/wallet/wallet-view";
import { fetchMe } from "@/lib/api/auth-api";
import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { resetBell } from "@/lib/notifications/bell";
import { resetMarks } from "@/lib/notifications/marks";
import { resetNotificationsOrigin } from "@/lib/notifications/origin";
import { beginTrace, forgetTrace, holdTraceRead, openTrace } from "@/lib/score/trace-session";
import { markSettling } from "@/lib/stance/settling";
import { createStubStanceData } from "@/lib/stance/stub-stance-data";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { CograBand } from "@/lib/ui/cogra-band";
import { StanceControl } from "@/lib/ui/stance-control";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { fakeReveals } from "@/test/key-reveal";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { reelPost } from "@/test/reel";
import { fakeWriteSigner } from "@/test/registration";

import { guardOf } from "./browser-guard";
import { tokenStore } from "./token-store";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams("from=settings"),
  usePathname: () => "/settings",
}));

const A = "acct-a";
const B = "acct-b";

// The refresh token names its account: A's was revoked elsewhere, B's stands.
const server = startMswServer(
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const { refreshToken } = variables.input as { refreshToken: string };
    const stands = refreshToken.startsWith(`refresh-${B}`);
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: stands
            ? {
                __typename: "AuthSession",
                accessToken: `access-${B}-refreshed`,
                refreshToken: `refresh-${B}-refreshed`,
                user: { __typename: "User", id: B },
              }
            : null,
          userErrors: stands
            ? []
            : [{ __typename: "UserError", code: "REFRESH_TOKEN_INVALID", message: "revoked", field: null }],
        },
      },
    });
  }),
);

/** Who a request was sent as: its bearer's account, null for a guest. */
function senderOf(request: Request): string | null {
  const bearer = request.headers.get("authorization") ?? "";
  return [A, B].find((account) => bearer.includes(account)) ?? null;
}

// The app's own store, not one built for the test: what a module keeps for an
// account ends with this one.
function signInAs(account: string, turn = 1): void {
  tokenStore.save({
    accessToken: `access-${account}-${turn}`,
    refreshToken: `refresh-${account}-${turn}`,
    accountId: account,
  });
}

/** Another tab's change of the stored session, one `storage` event per key as a browser sends them. */
function fromAnotherTab(account: string | null): void {
  const keys = [
    ["cogra.activeAccount", account],
    ["cogra.refreshToken", account === null ? null : `refresh-${account}`],
  ] as const;
  const before = keys.map(([key]) => window.localStorage.getItem(key));
  for (const [key, value] of keys) {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  }
  keys.forEach(([key, newValue], at) =>
    window.dispatchEvent(new StorageEvent("storage", { key, oldValue: before[at], newValue })),
  );
}

/** A call refused, then the refresh refused: the session was ended on another device. */
async function endedElsewhere(client: ApolloClient): Promise<void> {
  server.use(gqlLink.query("Me", () => HttpResponse.json({ data: { me: null } })));
  await act(async () => {
    await guardOf(client).run(() => fetchMe(client));
  });
  expect(tokenStore.activeAccountId()).toBeNull();
}

type Way = { readonly way: string; readonly go: (client: ApolloClient) => Promise<void> };

/** B takes the tab with A's session still standing. */
const SWITCHES: readonly Way[] = [
  { way: "B takes A's place with no sign-out", go: async () => act(() => signInAs(B)) },
  { way: "another tab switches to B", go: async () => act(() => fromAnotherTab(B)) },
];

/** Every way from A's session to B's. */
const TO_B: readonly Way[] = [
  {
    way: "A signs out and B signs in",
    go: async () => {
      act(() => tokenStore.clear());
      act(() => signInAs(B));
    },
  },
  {
    way: "A's session is ended elsewhere and B signs in",
    go: async (client) => {
      await endedElsewhere(client);
      act(() => signInAs(B));
    },
  },
  {
    way: "another tab signs A out and B in",
    go: async () => {
      act(() => fromAnotherTab(null));
      act(() => fromAnotherTab(B));
    },
  },
  ...SWITCHES,
];

/** A leaves and is back: with a render between the two, and within one. */
const BACK_TO_A: readonly Way[] = [
  {
    way: "A signs out and in again",
    go: async () => {
      act(() => tokenStore.clear());
      act(() => signInAs(A, 2));
    },
  },
  {
    way: "A signs out and in again before the page renders",
    go: async () =>
      act(() => {
        tokenStore.clear();
        signInAs(A, 2);
      }),
  },
];

/** Every way A's session ends and leaves a guest. */
const TO_GUEST: readonly Way[] = [
  { way: "A signs out", go: async () => act(() => tokenStore.clear()) },
  { way: "A's session is ended elsewhere", go: endedElsewhere },
  { way: "another tab signs A out", go: async () => act(() => fromAnotherTab(null)) },
];

/** One screen of the app at a time, the providers around it standing as the root layout's do. */
function screens(first: ReactNode) {
  let shown = first;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  function Current() {
    return <>{useSyncExternalStore(subscribe, () => shown)}</>;
  }
  return {
    current: <Current />,
    show(next: ReactNode) {
      shown = next;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
}

function held() {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release: () => release() };
}

/** Long enough for a late answer to land. */
const landed = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

beforeEach(() => {
  router.push.mockClear();
  router.replace.mockClear();
});

// `setup.ts` empties the storage without a word to this store: the session is
// ended here, so the next test's sign-in is a change of account. The page goes
// first: one left standing would read again as the guest, into the next test.
afterEach(() => {
  cleanup();
  act(() => tokenStore.clear());
  resetBell();
  resetMarks();
  resetNotificationsOrigin();
  forgetTrace();
});

describe("the bell's dot", () => {
  /** A's bell is lit; B's own ask gets no answer. */
  function bells() {
    const asked = { byB: 0 };
    server.use(
      gqlLink.query("NotificationBell", ({ request }) => {
        if (senderOf(request) !== A) {
          asked.byB += 1;
          return HttpResponse.error();
        }
        return HttpResponse.json({ data: { me: { __typename: "User", id: A, hasUnreadNotifications: true } } });
      }),
    );
    return asked;
  }
  const dot = () => screen.queryByTestId("wallet.band.bell.dot");

  it.each(TO_B)("is not A's on B's root once $way", async ({ go }) => {
    const asked = bells();
    signInAs(A);
    const app = screens(<WalletView />);
    const { client } = renderWithProviders(app.current, { store: tokenStore });
    await waitFor(() => expect(dot()).toBeInTheDocument());

    app.show(null);
    await go(client);
    app.show(<WalletView />);
    expect(screen.getByTestId("wallet.band.bell")).toBeInTheDocument();
    expect(dot()).toBeNull();
    await waitFor(() => expect(asked.byB).toBe(1));
    await landed();
    expect(dot()).toBeNull();
  });

  it("stays through a rotation of A's tokens", async () => {
    bells();
    signInAs(A);
    renderWithProviders(<WalletView />, { store: tokenStore });
    await waitFor(() => expect(dot()).toBeInTheDocument());
    act(() => signInAs(A, 2));
    expect(dot()).toBeInTheDocument();
  });
});

describe("the read marks still owed", () => {
  const moderated = (value: string) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
  const LATE = "2026-12-20T10:00:00.000Z";
  const EARLY = "2026-12-01T10:00:00.000Z";

  function rowOf(id: string, createdAt: string) {
    return {
      __typename: "Notification",
      id,
      kind: "APPLICATION_APPROVED",
      createdAt,
      readAt: null,
      actor: { __typename: "User", id: "u-mira", handle: "mira", displayName: moderated("Mira Voss"), avatar: null },
      subject: null,
      context: null,
      record: null,
      application: null,
    };
  }

  /** Each account's own list, and every mark that reached the server while it was up. */
  function notifications() {
    const marks: { mark: string; as: string | null }[] = [];
    const network = { up: false };
    server.use(
      gqlLink.query("Notifications", ({ request }) => {
        const who = senderOf(request);
        const node = who === A ? rowOf("note-of-a", LATE) : rowOf("note-of-b", EARLY);
        return HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: who,
              notifications: {
                __typename: "NotificationConnection",
                edges: [{ __typename: "NotificationEdge", cursor: "c", node }],
                pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
              },
            },
          },
        });
      }),
      gqlLink.mutation("MarkNotificationsSeen", ({ variables, request }) => {
        if (!network.up) return HttpResponse.error();
        marks.push({ mark: `seen ${String(variables.through)}`, as: senderOf(request) });
        return HttpResponse.json({ data: { markNotificationsSeen: { hasUnreadNotifications: false, userErrors: [] } } });
      }),
      gqlLink.mutation("MarkNotificationRead", ({ variables, request }) => {
        if (!network.up) return HttpResponse.error();
        marks.push({ mark: `read ${String(variables.notification)}`, as: senderOf(request) });
        return HttpResponse.json({
          data: {
            markNotificationRead: {
              notification: { __typename: "Notification", id: variables.notification, readAt: LATE },
              userErrors: [],
            },
          },
        });
      }),
    );
    return { marks, network };
  }

  /** A opened the list and one row, and neither mark went through. */
  async function owedByA() {
    const { marks, network } = notifications();
    signInAs(A);
    const app = screens(<NotificationsScreen from="feed" />);
    const { client } = renderWithProviders(app.current, { store: tokenStore });
    fireEvent.click(await screen.findByTestId("notification-note-of-a-open"));
    await landed();
    app.show(null);
    return { app, client, marks, network };
  }

  it.each(TO_B)("never go out as B's once $way", async ({ go }) => {
    const { app, client, marks, network } = await owedByA();
    await go(client);
    network.up = true;
    app.show(<NotificationsScreen from="feed" />);
    await waitFor(() => expect(marks).toContainEqual({ mark: `seen ${EARLY}`, as: B }));
    act(() => void window.dispatchEvent(new Event("online")));
    await landed();
    expect(marks.filter((sent) => !(sent.as === B && sent.mark === `seen ${EARLY}`))).toEqual([]);
  });

  it.each(TO_GUEST)("never go out as a guest's once $way", async ({ go }) => {
    const { client, marks, network } = await owedByA();
    await go(client);
    network.up = true;
    act(() => void window.dispatchEvent(new Event("online")));
    await landed();
    expect(marks).toEqual([]);
  });

  it("go out as A's through a rotation of its tokens", async () => {
    const { marks, network } = await owedByA();
    act(() => signInAs(A, 2));
    network.up = true;
    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(() =>
      expect(marks).toEqual([
        { mark: `seen ${LATE}`, as: A },
        { mark: "read note-of-a", as: A },
      ]),
    );
  });
});

describe("the kept picks just signed", () => {
  const TARGET = { id: "p1", kind: "post", label: "this post" } as const;
  const opinion = <StanceControl target={TARGET} testIdPrefix="stance" />;
  const settling = () => screen.queryByTestId("stance-settling");

  function signedByA() {
    signInAs(A);
    markSettling([TARGET]);
    const app = screens(opinion);
    const rendered = renderWithProviders(app.current, {
      store: tokenStore,
      stanceData: createStubStanceData({
        seed: { p1: { records: [{ pDirected: 0.55, pInterest: 0.2 }] } },
        unorderedRecords: 1,
      }),
    });
    return { app, ...rendered };
  }

  it.each(TO_B)("never settle on B's opinion once $way", async ({ go }) => {
    const { app, client } = signedByA();
    expect(await screen.findByTestId("stance-settling")).toHaveTextContent("Still settling");
    app.show(null);
    await go(client);
    app.show(opinion);
    await landed();
    expect(settling()).toBeNull();
  });

  it("still settle through a rotation of A's tokens", async () => {
    signedByA();
    await screen.findByTestId("stance-settling");
    act(() => signInAs(A, 2));
    await landed();
    expect(settling()).toBeInTheDocument();
  });
});

describe("the account's deletion", () => {
  const DAY = 86_400_000;
  const grace = (days: number) => ({
    __typename: "AccountDeletion",
    scheduledFor: new Date(Date.now() + days * DAY).toISOString(),
    includesContent: false,
  });
  const standingOf = (id: string, accountDeletion: unknown) =>
    HttpResponse.json({ data: { me: { __typename: "User", id, deletionPath: "BY_LINK", accountDeletion } } });
  const band = () => screen.queryByTestId("feed.deletionBand");

  async function deletingA(days: number, answerB: () => Response) {
    server.use(
      gqlLink.query("AccountDeletion", ({ request }) =>
        senderOf(request) === A ? standingOf(A, grace(days)) : answerB(),
      ),
    );
    signInAs(A);
    const rendered = renderWithProviders(
      <AccountDeletionProvider>
        <CograBand deletionBandNode={{ path: "feed.deletionBand" }} />
      </AccountDeletionProvider>,
      { store: tokenStore },
    );
    await screen.findByTestId("feed.deletionBand");
    return rendered;
  }

  it.each(TO_B)("never stands over B's feed once $way", async ({ go }) => {
    const { client } = await deletingA(6, () => HttpResponse.error());
    await go(client);
    expect(band()).toBeNull();
    await landed();
    expect(band()).toBeNull();
  });

  it.each(SWITCHES)("is not what B's own sign-out tells once $way", async ({ go }) => {
    const { client } = await deletingA(-1, () => HttpResponse.error());
    await go(client);
    await landed();
    act(() => tokenStore.clear());
    await landed();
    expect(screen.queryByText("Your account is deleted.")).toBeNull();
  });

  // The least a plain session end must keep (FeedDeleting.md:23).
  it.each(TO_GUEST)("is still told at its deadline once $way", async ({ go }) => {
    const { client } = await deletingA(-1, () => HttpResponse.error());
    await go(client);
    expect(await screen.findByText("Your account is deleted.")).toBeInTheDocument();
  });

  it.each(SWITCHES)("leaves no failed Cancel on B's own band once $way", async ({ go }) => {
    server.use(gqlLink.mutation("CancelAccountDeletion", () => HttpResponse.error()));
    const { client } = await deletingA(6, () => standingOf(B, grace(3)));
    fireEvent.click(screen.getByTestId("feed.deletionBand.cancel"));
    await screen.findByTestId("feed.deletionBand.fault");
    await go(client);
    await waitFor(() => expect(screen.getByTestId("feed.deletionBand.line")).toHaveTextContent("in 3 days"));
    expect(screen.queryByTestId("feed.deletionBand.fault")).toBeNull();
  });

  /** A Cancel whose answer waits for the test. */
  function heldCancel() {
    const answer = held();
    const cancel = { sent: 0, release: answer.release };
    server.use(
      gqlLink.mutation("CancelAccountDeletion", async () => {
        cancel.sent += 1;
        await answer.gate;
        return HttpResponse.json({
          data: { cancelAccountDeletion: { __typename: "AccountDeletionPayload", accountDeletion: null, userErrors: [] } },
        });
      }),
    );
    return cancel;
  }

  it.each(TO_B)("answers A's Cancel to nobody else once $way", async ({ go }) => {
    const cancel = heldCancel();
    const { client } = await deletingA(6, () => standingOf(B, null));
    fireEvent.click(screen.getByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(cancel.sent).toBe(1));
    await go(client);
    cancel.release();
    await landed();
    expect(screen.queryByText("Canceled — your account stays.")).toBeNull();
  });

  it.each(BACK_TO_A)("takes A's Cancel again after the first got no answer once $way", async ({ go }) => {
    const answer = held();
    let sent = 0;
    server.use(
      gqlLink.mutation("CancelAccountDeletion", async () => {
        sent += 1;
        await answer.gate;
        return HttpResponse.error();
      }),
    );
    const { client } = await deletingA(6, () => HttpResponse.error());
    fireEvent.click(screen.getByTestId("feed.deletionBand.cancel"));
    await waitFor(() => expect(sent).toBe(1));
    await go(client);
    answer.release();
    await landed();
    // The band that saw the fault offers Retry in Cancel's place.
    fireEvent.click(
      screen.queryByTestId("feed.deletionBand.fault.retry") ?? screen.getByTestId("feed.deletionBand.cancel"),
    );
    await waitFor(() => expect(sent).toBe(2));
  });

  it.each([...TO_GUEST, ...TO_B])("moves nobody else to settings for A's Cancel once $way", async ({ go }) => {
    const cancel = heldCancel();
    server.use(
      gqlLink.query("AccountDeletion", ({ request }) =>
        senderOf(request) === A ? standingOf(A, grace(6)) : HttpResponse.error(),
      ),
    );
    signInAs(A);
    const { client } = renderWithProviders(
      <AccountDeletionProvider>
        <DeleteAccountPendingView store={fakeIdentityStore({ keyOnDevice: false, seed: null })} backup={fakeReveals()} />
      </AccountDeletionProvider>,
      { store: tokenStore },
    );
    fireEvent.click(await screen.findByTestId("deleteAccount.cancel"));
    await waitFor(() => expect(cancel.sent).toBe(1));
    await go(client);
    cancel.release();
    await landed();
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("Terms accepted.", () => {
  const version = (number: number, body: string) => ({
    __typename: "LegalVersion",
    version: number,
    texts: [{ __typename: "LegalText", language: "en", body }],
  });
  const legalDocument = { __typename: "LegalDocument", kind: "TERMS", inForce: version(1, "The text in force.") };

  /** A pressed Accept and its answer is still out. `waitsFor`: whose Terms wait. */
  async function pressedByA(waitsFor: readonly string[] = [A]) {
    const answer = held();
    const sent: (string | null)[] = [];
    server.use(
      gqlLink.query("LegalDocument", () => HttpResponse.json({ data: { legalDocument } })),
      gqlLink.query("TermsForAccount", ({ request }) => {
        const who = senderOf(request);
        const termsToAccept = who !== null && waitsFor.includes(who) ? version(2, "The announced text.") : null;
        return HttpResponse.json({ data: { legalDocument, me: { __typename: "User", id: who, termsToAccept } } });
      }),
      gqlLink.mutation("AcceptTerms", async ({ request }) => {
        sent.push(senderOf(request));
        await answer.gate;
        return HttpResponse.json({
          data: {
            acceptTerms: {
              __typename: "AcceptTermsPayload",
              user: { __typename: "User", id: A, termsToAccept: null },
              userErrors: [],
            },
          },
        });
      }),
    );
    signInAs(A);
    const { client } = renderWithProviders(
      <>
        <TermsPage />
        <CarriedSnackbar />
      </>,
      { store: tokenStore },
    );
    fireEvent.click(await screen.findByTestId("terms.text.consent"));
    await waitFor(() => expect(sent).toEqual([A]));
    return { answer, client, sent };
  }

  it.each([...TO_GUEST, ...TO_B])("is said to nobody else once $way", async ({ go }) => {
    const { answer, client } = await pressedByA();
    await go(client);
    answer.release();
    await landed();
    expect(screen.queryByText("Terms accepted.")).toBeNull();
  });

  it.each(TO_B)("leaves B's own Accept free to press once $way", async ({ go }) => {
    const { answer, client, sent } = await pressedByA([A, B]);
    // Past the moment a slow press says so.
    await screen.findByText("Accepting…");
    await go(client);
    const free = async () => {
      const accept = await screen.findByTestId("terms.text.consent");
      expect(accept).toHaveTextContent(/^Accept$/);
      expect(accept).not.toHaveAttribute("aria-disabled");
      return accept;
    };
    await free();
    answer.release();
    await landed();
    fireEvent.click(await free());
    await waitFor(() => expect(sent).toEqual([A, B]));
  });

  it.each(TO_GUEST)("leaves a guest no Accept once $way", async ({ go }) => {
    const { answer, client } = await pressedByA();
    await go(client);
    answer.release();
    await screen.findByText("The text in force.");
    expect(screen.queryByTestId("terms.text.consent")).toBeNull();
    expect(screen.queryByTestId("terms.text.fault")).toBeNull();
  });

  it("is said to A through a rotation of its tokens", async () => {
    const { answer } = await pressedByA();
    act(() => signInAs(A, 2));
    answer.release();
    expect(await screen.findByText("Terms accepted.")).toBeInTheDocument();
  });
});

describe("the last read copy of a post", () => {
  const KEPT = "2026-12-01T08:00:00Z";
  type Copy = { readonly kept: string | null; readonly updatedAt?: string };

  const postOf = ({ kept, updatedAt = "2026-10-28T10:00:00Z" }: Copy) =>
    reelPost("p1", "photo", {
      attachments: [],
      references: [],
      viewerBookmarkedAt: kept,
      updatedAt,
      comments: {
        __typename: "CommentConnection",
        totalCount: 0,
        edges: [],
        pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
      },
    });

  /** The post as each reader's own read finds it; everyone but A waits for `answer`. */
  function posts(ofA: Copy, ofOthers: Copy) {
    const answer = held();
    const reads: (string | null)[] = [];
    server.use(
      gqlLink.query("PostDetail", async ({ request }) => {
        const who = senderOf(request);
        reads.push(who);
        if (who !== A) await answer.gate;
        return HttpResponse.json({ data: { post: postOf(who === A ? ofA : ofOthers) } });
      }),
    );
    return { answer, reads };
  }

  const page = <PostView postId="p1" />;
  const providers = () => ({ store: tokenStore, writeSigner: fakeWriteSigner() });
  const menuDot = () => screen.findByTestId(byNode("postDetail.header.menu"));
  const saveRow = () => screen.getByTestId("postDetail.menuSheet.save");
  const NEWER = "Edited since you opened it";

  it.each([...TO_GUEST, ...TO_B])("is not what the next reader's page opens on once $way", async ({ go }) => {
    const { answer } = posts({ kept: KEPT }, { kept: null, updatedAt: "2026-11-11T10:00:00Z" });
    signInAs(A);
    const app = screens(null);
    const { client } = renderWithProviders(app.current, providers());
    // What A's feed read left in the cache, which the page paints first.
    client.writeFragment({
      fragment: FeedPostFragmentDoc,
      fragmentName: "FeedPost",
      id: "Post:p1",
      variables: { includePending: true },
      data: { ...postOf({ kept: KEPT }), comments: { __typename: "CommentConnection", totalCount: 0 } } as unknown as FeedPostFragment,
    });
    app.show(page);
    expect(screen.getByTestId(byNode("postDetail.header.menu"))).toBeInTheDocument();
    await landed();

    app.show(null);
    await go(client);
    app.show(page);
    expect(screen.getByTestId("post-loading")).toBeInTheDocument();
    answer.release();
    fireEvent.click(await menuDot());
    expect(saveRow()).toHaveTextContent(/^Save$/);
    expect(screen.queryByText(NEWER)).toBeNull();
  });

  // Another account closes the menu A opened (SignOutConfirm.md:39); a sign-out leaves it.
  it.each([
    ...TO_GUEST.map((way) => ({ ...way, closesMenu: false })),
    ...SWITCHES.map((way) => ({ ...way, closesMenu: true })),
  ])("wears no save of A's on a page left standing once $way", async ({ go, closesMenu }) => {
    const { answer, reads } = posts({ kept: KEPT }, { kept: null });
    signInAs(A);
    const { client } = renderWithProviders(page, providers());
    fireEvent.click(await menuDot());
    expect(saveRow()).toHaveTextContent("Unsave");

    await go(client);
    if (closesMenu) {
      expect(screen.queryByTestId("postDetail.menuSheet.save")).not.toBeInTheDocument();
      fireEvent.click(await menuDot());
    }
    // While the new reader's own read is out, and once it answered.
    expect(saveRow()).toHaveTextContent(/^Save$/);
    answer.release();
    await waitFor(() => expect(reads.filter((who) => who !== A)).toHaveLength(1));
    await landed();
    expect(saveRow()).toHaveTextContent(/^Save$/);
  });

  it.each(SWITCHES)("gives way to B's own save on a page left standing once $way", async ({ go }) => {
    const { answer } = posts({ kept: null }, { kept: KEPT });
    signInAs(A);
    const { client } = renderWithProviders(page, providers());
    fireEvent.click(await menuDot());
    await go(client);
    expect(screen.queryByTestId("postDetail.menuSheet.save")).not.toBeInTheDocument();
    fireEvent.click(await menuDot());
    answer.release();
    await waitFor(() => expect(saveRow()).toHaveTextContent("Unsave"));
  });

  it("keeps A's save through a rotation of its tokens, with no second read", async () => {
    const { reads } = posts({ kept: KEPT }, { kept: null });
    signInAs(A);
    renderWithProviders(page, providers());
    fireEvent.click(await menuDot());
    act(() => signInAs(A, 2));
    await landed();
    expect(saveRow()).toHaveTextContent("Unsave");
    expect(reads).toEqual([A]);
  });

  /** A saved the post, unsaved it before the first answer came, and left. */
  async function savedAndUnsavedByA(answers: { firstGoesThrough: boolean }) {
    posts({ kept: null }, { kept: null }).answer.release();
    const first = held();
    const sent: { verb: string; as: string | null }[] = [];
    server.use(
      gqlLink.mutation("SetBookmark", async ({ request }) => {
        sent.push({ verb: "save", as: senderOf(request) });
        await first.gate;
        if (!answers.firstGoesThrough) return HttpResponse.error();
        return HttpResponse.json({
          data: {
            setBookmark: {
              __typename: "SetBookmarkPayload",
              bookmark: { __typename: "BookmarkEdge", cursor: "c", bookmarkedAt: KEPT },
              userErrors: [],
            },
          },
        });
      }),
      gqlLink.mutation("RemoveBookmark", ({ request }) => {
        sent.push({ verb: "unsave", as: senderOf(request) });
        return HttpResponse.json({
          data: { removeBookmark: { __typename: "RemoveBookmarkPayload", ok: true, userErrors: [] } },
        });
      }),
    );
    signInAs(A);
    const app = screens(page);
    const { client } = renderWithProviders(app.current, providers());
    fireEvent.click(await menuDot());
    fireEvent.click(saveRow());
    await waitFor(() => expect(sent).toHaveLength(1));
    return { app, client, first, sent };
  }

  it.each(TO_B)("takes no unsent tap of A's to the server as B's once $way", async ({ go }) => {
    const { app, client, first, sent } = await savedAndUnsavedByA({ firstGoesThrough: true });
    fireEvent.click(await menuDot());
    fireEvent.click(saveRow());
    app.show(null);
    await go(client);
    first.release();
    await landed();
    expect(sent).toEqual([{ verb: "save", as: A }]);
  });

  it.each(TO_B)("carries no failed save of A's to B's page once $way", async ({ go }) => {
    const { app, client, first } = await savedAndUnsavedByA({ firstGoesThrough: false });
    app.show(null);
    await go(client);
    first.release();
    await landed();
    app.show(page);
    await menuDot();
    expect(screen.queryByText(/That didn't go through/)).toBeNull();
  });
});

describe("an open score trace", () => {
  it.each(TO_B)("is a cold arrival for B once $way", async ({ go }) => {
    signInAs(A);
    const { client } = renderWithProviders(null, { store: tokenStore });
    beginTrace("p1", null, A);
    holdTraceRead("p1", { kind: "failed", offline: true });
    await go(client);
    expect(openTrace("p1")).toMatchObject({ viewer: null, read: { kind: "idle" } });
  });

  it("is still held through a rotation of A's tokens", () => {
    signInAs(A);
    beginTrace("p1", null, A);
    holdTraceRead("p1", { kind: "failed", offline: true });
    signInAs(A, 2);
    expect(openTrace("p1").read.kind).toBe("failed");
  });
});
