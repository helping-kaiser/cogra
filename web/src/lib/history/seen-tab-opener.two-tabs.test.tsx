// A SEEING IS THE ACCOUNT'S THE TAB WAS OPENED AS. Another tab can change the
// browser's account under a page nobody has touched: the page stands until the
// reader comes back to it (SignOutConfirm.md:77), and the account that is
// active meanwhile opened none of it. The gate that says whom the tab's pages
// stand for is the real one's hook, and every request is read by its token.

import { act, screen } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useRef, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TabLanding, TabOpenerContext, useTabFollowsAccount } from "@/lib/session/tab-follows-account";
import { createTokenStore } from "@/lib/session/token-store";
import { accessTokenLasting } from "@/test/access-token";
import { switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { settleFetches } from "@/test/fetch";
import { intersectEach, setsPageVisibility, whenObserved } from "@/test/media-env";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { resetSeenQueueForTests } from "./seen-queue";
import { seenRecord } from "./seen-record";
import { SEEN_ATTRIBUTE, useSeenOnOpen, useSeenTracker } from "./seen-tracker";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }));
const place = vi.hoisted(() => ({ path: "/u/sol", listeners: new Set<() => void>() }));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    place.listeners.add(listener);
    return () => void place.listeners.delete(listener);
  };
  return {
    useRouter: () => router,
    useSearchParams: () => new URLSearchParams(),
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
const TOKENS: Record<string, string> = {
  [A]: accessTokenLasting(900, { sub: A }),
  [B]: accessTokenLasting(900, { sub: B }),
};

/** Every `markSeen` the server was handed: as whom, and which ids. */
let sent: [as: string, ids: string[]][] = [];

startMswServer(
  gqlLink.mutation("MarkSeen", ({ request, variables }) => {
    const as =
      Object.keys(TOKENS).find((id) => request.headers.get("authorization") === `Bearer ${TOKENS[id]}`) ?? "guest";
    sent.push([as, variables.nodes as string[]]);
    return HttpResponse.json({
      data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } },
    });
  }),
  // A refresh answers for the session whose refresh token it was sent.
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const { refreshToken } = variables.input as { refreshToken: string };
    const id = refreshToken === `refresh-${B}` ? B : A;
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "RefreshSessionPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: TOKENS[id],
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id, accountFreeze: null },
          },
          userErrors: [],
        },
      },
    });
  }),
);

beforeEach(() => {
  resetSeenQueueForTests();
  router.replace.mockClear();
  place.path = "/u/sol";
  sent = [];
});

/** The gate's part in this: it says whom the tab's pages stand for (`account-frozen-gate.tsx`). */
function Tab({ children }: { children: ReactNode }) {
  const { opener, landing } = useTabFollowsAccount();
  if (landing !== null) return <TabLanding presses={landing.presses} />;
  return <TabOpenerContext value={opener}>{children}</TabOpenerContext>;
}

const IDS = ["a", "b", "tall"];

/** A profile's page: the opened profile, and its list of posts. */
function ProfilePage() {
  const list = useRef<HTMLUListElement>(null);
  useSeenOnOpen("u2");
  useSeenTracker({ root: null, list, ids: IDS });
  return (
    <ul ref={list}>
      {IDS.map((id) => (
        <li key={id} data-testid={`card-${id}`} {...{ [SEEN_ATTRIBUTE]: id }}>
          {id}
        </li>
      ))}
    </ul>
  );
}

/** Everything under way has ended: requests, and what their answers go on to do. */
async function settle(): Promise<void> {
  await settleFetches();
  await new Promise((resolve) => setTimeout(resolve, 50));
  await settleFetches();
}

/** A checkpoint: the page is hidden, and shown again to nobody. */
async function checkpoint(): Promise<void> {
  setsPageVisibility("hidden");
  await settle();
}

const card = (id: string) => screen.getByTestId(`card-${id}`);
const standsWhole = (id: string) => intersectEach([{ target: card(id), ratio: 1 }]);

/** Shows a card taller than the window by its top edge, then by its bottom one. */
function scrollsThrough(id: string): void {
  const height = window.innerHeight * 2;
  const at = (top: number) => {
    card(id).getBoundingClientRect = () => ({ top, bottom: top + height, height }) as DOMRect;
  };
  at(10);
  intersectEach([{ target: card(id), ratio: 0.4 }]);
  at(window.innerHeight - 10 - height);
  window.dispatchEvent(new Event("scroll"));
}

const sentAs = (account: string) => sent.filter(([as]) => as === account).flatMap(([, ids]) => ids);

/** Which of the page's things this browser's own record holds for `account`. */
async function recorded(account: string): Promise<string[]> {
  await seenRecord.use(account);
  return ["u2", ...IDS].filter((id) => seenRecord.has(id));
}

/** A's profile page, its opening sent. */
async function profileOpenedAsA() {
  const store = createTokenStore();
  store.save({ accessToken: TOKENS[A], refreshToken: `refresh-${A}`, accountId: A });
  renderWithProviders(
    <Tab>
      <ProfilePage />
    </Tab>,
    { store },
  );
  await whenObserved(await screen.findByTestId("card-a"));
  await settle();
  expect(sent).toEqual([[A, ["u2"]]]);
}

describe("a page that stands since before another tab changed the account", () => {
  it.each([
    ["the account key is heard first", false],
    ["the refresh key is heard first", true],
  ])("does not report its open profile as the second account: %s", async (_, signedOutFirst) => {
    await profileOpenedAsA();
    const hear = writeFromAnotherTab(B, { signedOutFirst });
    hear(1);
    await settle();
    hear();
    await checkpoint();
    expect(sent).toEqual([[A, ["u2"]]]);
    expect(await recorded(B)).toEqual([]);
  });

  it("does not report the cards still fully on screen as the second account", async () => {
    await profileOpenedAsA();
    standsWhole("a");
    await checkpoint();
    expect(sentAs(A)).toEqual(["u2", "a"]);
    switchInAnotherTab(B);
    // The browser tells a fresh observer of every card that stands there already.
    standsWhole("a");
    await checkpoint();
    expect(sentAs(B)).toEqual([]);
    expect(await recorded(B)).toEqual([]);
  });

  it("does not report a card that comes on screen afterwards as the second account", async () => {
    await profileOpenedAsA();
    switchInAnotherTab(B);
    standsWhole("b");
    scrollsThrough("tall");
    await checkpoint();
    expect(sentAs(B)).toEqual([]);
    expect(await recorded(B)).toEqual([]);
  });

  it("goes on for its own account once that one is active again", async () => {
    await profileOpenedAsA();
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    standsWhole("b");
    scrollsThrough("tall");
    await checkpoint();
    expect(sentAs(A)).toEqual(expect.arrayContaining(["b", "tall"]));
    expect(sentAs(B)).toEqual([]);
  });

  // A control: the page that comes for the second account is that one's own.
  it("gives way to the second account's page, whose seeings go out as that account", async () => {
    await profileOpenedAsA();
    switchInAnotherTab(B);
    await settle();
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(router.replace).toHaveBeenCalledWith("/");
    expect(screen.queryByTestId("card-a")).toBeNull();
    act(() => {
      place.path = "/";
      place.listeners.forEach((listener) => listener());
    });
    await whenObserved(card("a"));
    standsWhole("a");
    scrollsThrough("tall");
    await checkpoint();
    expect(sentAs(B)).toEqual(["u2", "a", "tall"]);
    expect(await recorded(B)).toEqual(["u2", "a", "tall"]);
    expect(sentAs(A)).toEqual(["u2"]);
  });

  // A control: what was seen before the change is its own account's still.
  it("sends what it saw before the change as its own account, or not at all", async () => {
    await profileOpenedAsA();
    standsWhole("a");
    // Written and not heard: the token in hand is the first account's.
    const hear = writeFromAnotherTab(B);
    await checkpoint();
    expect(sent).toEqual([
      [A, ["u2"]],
      [A, ["a"]],
    ]);
    standsWhole("b");
    hear();
    await checkpoint();
    expect(sentAs(A)).toEqual(["u2", "a"]);
    expect(await recorded(A)).toEqual(["u2", "a", "b"]);
  });
});
