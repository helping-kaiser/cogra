// THE COMMENTS SHEET OVER A LIST COMES BACK OVER THAT LIST (PostDetail.md:77: "a
// way back to a screen the reader left with a sheet up finds that sheet up
// again, the state they left it in"; jakob 2026-12-23, record 139, point 1): the
// feed, Saved, History and a profile's posts. The pages are the routes' own.

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetFeed } from "@/app/feed/feed-memory";
import FeedPage from "@/app/feed/page";
import HistoryPage from "@/app/history/page";
import OwnProfilePage from "@/app/profile/page";
import SavedPage from "@/app/saved/page";
import ProfilePage from "@/app/u/[handle]/page";
import { forgetAllProfileViews } from "@/lib/profile/profile-memory";
import { forgetAllOrigins, holdOrigin } from "@/lib/reel/origin-memory";
import { createTokenStore } from "@/lib/session/token-store";
import { backFor } from "@/lib/ui/back-origin";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import { tripByTheAsk } from "@/test/ask-trip";
import { borrowedViewHandler } from "@/test/borrowed-view";
import { byNode } from "@/test/data-node";
import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { gqlLink, startMswServer } from "@/test/msw";
import { profileComment } from "@/test/profile-comment";
import { renderWithProviders } from "@/test/providers";
import { reelPost } from "@/test/reel";
import { stanceHandlers } from "@/test/stance";

import { forgetThread, releaseThread } from "./thread-memory";

const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const router = { push, replace };
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => search,
  usePathname: () => window.location.pathname,
}));
vi.mock("@/lib/apollo-client", () => ({ query: vi.fn() }));

const words = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
const P1 = reelPost("p1", "photo", { viewerBookmarkedAt: "2026-12-20T10:00:00Z" });
const LAST = { __typename: "PageInfo", hasNextPage: false, endCursor: null };
const ADA = {
  __typename: "User",
  id: "u-ada",
  handle: "ada",
  displayName: words("Ada Okonkwo"),
  bio: words(null),
  websiteUrl: words(null),
  avatar: null,
  removal: null,
  viewerBookmarkedAt: null,
};

/** How often the list on screen, and the thread, were read. */
let listReads = 0;
let threadReads = 0;

startMswServer(
  ...stanceHandlers(),
  borrowedViewHandler("ada"),
  gqlLink.query("Me", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "me",
          handle: "me",
          displayName: words(null),
          accountState: "MEMBER",
          hasReciprocated: true,
          vouchBackDismissed: false,
          invitedBy: null,
        },
      },
    }),
  ),
  gqlLink.query("ProfileFigures", () => HttpResponse.json({ data: { user: null } })),
  gqlLink.mutation("MarkSeen", () =>
    HttpResponse.json({ data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } } }),
  ),
  gqlLink.query("PostComments", () => {
    threadReads += 1;
    return HttpResponse.json({
      data: {
        post: {
          __typename: "Post",
          id: "p1",
          comments: {
            __typename: "CommentConnection",
            totalCount: 1,
            edges: [
              {
                __typename: "CommentEdge",
                node: profileComment("c1", { replies: { __typename: "CommentConnection", totalCount: 0 } }),
              },
            ],
            pageInfo: LAST,
          },
        },
      },
    });
  }),
  gqlLink.query("CommentParent", ({ variables }) =>
    HttpResponse.json({
      data: { comment: { __typename: "Comment", id: variables.id, target: { __typename: "Post", id: "p1" } } },
    }),
  ),
  gqlLink.query("FeedRanking", () => {
    listReads += 1;
    return HttpResponse.json({
      data: {
        feedRanking: {
          __typename: "FeedRanking",
          asOfEpoch: 4,
          entries: [{ __typename: "FeedEntry", targetId: "p1", kind: "POST", score: 1, mark: null, newestIndex: 0 }],
          settling: [],
        },
      },
    });
  }),
  gqlLink.query("Feed", () =>
    HttpResponse.json({ data: { feed: { __typename: "FeedConnection", edges: [{ __typename: "FeedEdge", node: P1 }] } } }),
  ),
  gqlLink.query("SavedPage", () => {
    listReads += 1;
    return HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "me",
          bookmarks: {
            __typename: "BookmarkConnection",
            edges: [{ __typename: "BookmarkEdge", cursor: "s1", bookmarkedAt: "2026-12-20T10:00:00Z", node: P1 }],
            pageInfo: LAST,
            hasMorePeople: false,
          },
        },
      },
    });
  }),
  gqlLink.query("HistoryPage", () => {
    listReads += 1;
    return HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "me",
          viewHistory: {
            __typename: "ViewHistoryConnection",
            edges: [{ __typename: "ViewHistoryEdge", cursor: "h1", firstSeenAt: "2026-12-20T10:00:00Z", node: P1 }],
            pageInfo: LAST,
            hasMorePeople: false,
            hasMoreTags: false,
          },
        },
      },
    });
  }),
  gqlLink.query("UserProfile", ({ variables }) =>
    HttpResponse.json({ data: { user: variables.handle === "bob" ? { ...ADA, id: "u-bob", handle: "bob" } : ADA } }),
  ),
  gqlLink.query("MyProfile", () => HttpResponse.json({ data: { me: { ...ADA, id: "me", handle: "me" } } })),
  gqlLink.query("ProfilePosts", ({ variables }) => {
    listReads += 1;
    return HttpResponse.json({
      data: {
        user: {
          __typename: "User",
          id: variables.id,
          posts: {
            __typename: "PostConnection",
            edges: [{ __typename: "PostEdge", cursor: "a1", node: P1 }],
            pageInfo: LAST,
          },
        },
      },
    });
  }),
);

type List = {
  readonly name: string;
  readonly address: string;
  /** The list as an origin, carried on what its thread opens. */
  readonly via: string;
  readonly card: string;
  readonly page: () => ReactNode | Promise<ReactNode>;
};

/** Someone's profile, as its route opens it at the address in `search`. */
const personPage = (handle: string) =>
  ProfilePage({
    params: Promise.resolve({ handle }),
    searchParams: Promise.resolve(Object.fromEntries(search)),
  });

const LISTS: List[] = [
  { name: "the feed", address: "/feed", via: "feed", card: "feed.card", page: () => <FeedPage /> },
  { name: "Saved", address: "/saved", via: "saved", card: "saved.card", page: () => <SavedPage /> },
  { name: "History", address: "/history", via: "history", card: "history.card", page: () => <HistoryPage /> },
  {
    name: "the reader's own posts",
    address: "/profile",
    via: "profile",
    card: "profile.posts.card",
    page: () => <OwnProfilePage />,
  },
  {
    name: "someone's posts, opened from the feed",
    address: "/u/ada?from=feed",
    via: "u:ada/feed",
    card: "profile.posts.card",
    page: () => personPage("ada"),
  },
];
const SHARING_THE_SLOT = LISTS.filter(({ via }) => via === "saved" || via === "history");

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "me" });
  return store;
}

const frame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
const here = () => window.location.pathname + window.location.search;
const isUp = () => screen.queryByTestId("comments-sheet")?.hasAttribute("open") ?? false;

let scroller: HTMLElement;

/** The route at `address`, as the browser opens it. */
async function arrive(list: List, address: string, store = signedIn()) {
  window.history.replaceState(null, "", address);
  search = new URLSearchParams(window.location.search);
  const page = await list.page();
  return renderWithProviders(<ScrollHostProvider value={{ current: scroller }}>{page}</ScrollHostProvider>, { store });
}

/** Raises the thread from the list's card, the reader down both. */
async function raise(list: List) {
  fireEvent.click(await screen.findByTestId(byNode(`${list.card}.actionRow.comments`, "p1")));
  await screen.findByTestId("post-comment-c1");
  scroller.scrollTop = 900;
  fireEvent.scroll(scroller);
  const body = screen.getByTestId("comments-sheet-body");
  body.scrollTop = 320;
  fireEvent.scroll(body);
  await frame();
}

/** Follows the comment's author out of the thread, and answers the origin the page it opens carries. */
function followAuthor(): string {
  const door = within(screen.getByTestId("comments-sheet"))
    .getAllByRole("link")
    .find((link) => link.getAttribute("href")?.startsWith("/u/ada?"))!;
  fireEvent.click(door);
  return new URLSearchParams(door.getAttribute("href")!.split("?")[1]).get("from")!;
}

/** The list left through its thread; answers the way back of the page that opened. */
async function leaveThroughTheThread(list: List) {
  const left = await arrive(list, list.address);
  await raise(list);
  const back = backFor(followAuthor());
  left.unmount();
  scroller.scrollTop = 0;
  return back;
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
  replace.mockReset();
  listReads = 0;
  threadReads = 0;
  forgetFeed();
  forgetThread();
  forgetAllOrigins();
  forgetAllProfileViews();
  scroller = document.createElement("div");
  document.body.append(scroller);
});

afterEach(() => {
  scroller.remove();
  historyUnknown();
  window.history.replaceState(null, "", "/");
});

describe.each(LISTS)("a thread over $name", (list) => {
  const onThePost = `/posts/p1?comment=c1&from=${encodeURIComponent(list.via)}`;

  it("comes back over it by the arrow, both as the reader left them", async () => {
    const back = await leaveThroughTheThread(list);
    expect(back.label).toBe("Back to the comments");
    expect(back.href.startsWith(list.address)).toBe(true);
    const readsBefore = listReads;

    await arrive(list, back.href);
    expect(isUp()).toBe(true);
    expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("Words of c1");
    expect(screen.getByTestId(byNode(list.card, "p1"))).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("comments-sheet-body").scrollTop).toBe(320));
    expect(scroller.scrollTop).toBe(900);
    await settled();
    expect(threadReads).toBe(1);
    expect(listReads).toBe(readsBefore);
    expect(replace).not.toHaveBeenCalled();
    // The address is the list's own again: a reload opens the list.
    expect(here()).toBe(list.address);
  });

  it("comes back over it after another person's page stood between", async () => {
    const back = await leaveThroughTheThread(list);
    window.history.replaceState(null, "", "/u/bob");
    search = new URLSearchParams();
    const between = renderWithProviders(await personPage("bob"), { store: signedIn() });
    await screen.findByTestId(byNode("profile.posts.card", "p1"));
    between.unmount();

    await arrive(list, back.href);
    expect(isUp()).toBe(true);
    await waitFor(() => expect(screen.getByTestId("comments-sheet-body").scrollTop).toBe(320));
    expect(scroller.scrollTop).toBe(900);
    expect(threadReads).toBe(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it("comes back over it by the browser's own Back, once", async () => {
    historyHolds(list.address);
    await leaveThroughTheThread(list);
    historyHolds(list.address, "/u/ada");
    historyHolds(list.address);
    const back = await arrive(list, list.address);
    expect(isUp()).toBe(true);
    await waitFor(() => expect(screen.getByTestId("comments-sheet-body").scrollTop).toBe(320));
    expect(threadReads).toBe(1);
    back.unmount();

    await arrive(list, list.address);
    await screen.findByTestId(byNode(list.card, "p1"));
    await settled();
    expect(isUp()).toBe(false);
  });

  it("stays down where the list is opened anew, or the browser reports no entry", async () => {
    historyHolds(list.address);
    await leaveThroughTheThread(list);
    // A press renders the page it opens while the entry beneath is on screen.
    historyHolds(list.address, "/u/ada");
    const anew = await arrive(list, list.address);
    await screen.findByTestId(byNode(list.card, "p1"));
    await settled();
    expect(isUp()).toBe(false);
    anew.unmount();

    historyUnknown();
    await arrive(list, list.address);
    await screen.findByTestId(byNode(list.card, "p1"));
    await settled();
    expect(isUp()).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it("opens on the post's page where nothing is held", async () => {
    const back = await leaveThroughTheThread(list);
    forgetFeed();
    forgetThread();
    forgetAllOrigins();
    forgetAllProfileViews();
    await arrive(list, back.href);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(onThePost));
    expect(isUp()).toBe(false);
  });

  it("opens on the post's page where the list no longer holds the post", async () => {
    const back = await leaveThroughTheThread(list);
    await arrive(list, back.href.replace("p1", "p9"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith(onThePost.replace("p1", "p9")));
    expect(isUp()).toBe(false);
  });

  it("is read again over the list where something was signed in it meanwhile", async () => {
    const back = await leaveThroughTheThread(list);
    releaseThread("p1");
    await arrive(list, back.href);
    expect(isUp()).toBe(true);
    expect(await screen.findByTestId("post-comment-c1")).toHaveTextContent("Words of c1");
    expect(threadReads).toBe(2);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe.each(SHARING_THE_SLOT)("the one slot $name shares", (list) => {
  it("taken by another list, the way back opens on the post's page", async () => {
    const back = await leaveThroughTheThread(list);
    holdOrigin({ key: "tag:coast:", reader: "me", held: null, place: { offset: 0, anchorId: null, anchorTop: 0 } });
    await arrive(list, back.href);
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(`/posts/p1?comment=c1&from=${encodeURIComponent(list.via)}`),
    );
    expect(isUp()).toBe(false);
  });

  it("held by its thread, is not the list a fresh opening shows", async () => {
    await leaveThroughTheThread(list);
    expect(listReads).toBe(1);
    await arrive(list, list.address);
    await waitFor(() => expect(listReads).toBe(2));
    expect(scroller.scrollTop).toBe(0);
  });
});

// GuestGate.md:35: the ask comes back over the screen the reader was on, and a
// sheet they had closed is not on it.
it("a thread closed after its way back stays closed under a guest's ask", async () => {
  const list = LISTS[0]!;
  const guest = createTokenStore();
  const left = await arrive(list, list.address, guest);
  await raise(list);
  const { href } = backFor(followAuthor());
  left.unmount();
  const back = await arrive(list, href, guest);
  expect(isUp()).toBe(true);
  // Escape: the platform closes the dialog itself.
  act(() => screen.getByTestId<HTMLDialogElement>("comments-sheet").close());
  await waitFor(() => expect(isUp()).toBe(false));
  const address = here();
  tripByTheAsk(address, back.unmount);
  await arrive(list, address, guest);
  await screen.findByTestId(byNode(list.card, "p1"));
  await settled();
  expect(isUp()).toBe(false);
});

// Next keeps a page's state when only its search params change, so a person's page
// opened out of the thread over that same person's posts, and the way back to it,
// are pages of their own only by their key.
it("a person's page opened out of a thread over their own posts opens anew, both ways", async () => {
  const list = LISTS.at(-1)!;
  function Pages({ pages }: { pages: readonly ReactNode[] }) {
    const [at, setAt] = useState(0);
    return (
      <>
        <button onClick={() => setAt(at + 1)}>on</button>
        {pages[at]}
      </>
    );
  }
  const goTo = (address: string) => {
    window.history.replaceState(null, "", address);
    search = new URLSearchParams(window.location.search);
    return personPage("ada");
  };
  const origin = "comments-list:p1:c1:u:ada/feed";
  const opened = `/u/ada?from=${encodeURIComponent(origin)}`;
  const back = "/u/ada?from=feed&thread=p1&comment=c1";
  const pages = [await goTo(list.address), await goTo(opened), await goTo(back)];
  await goTo(list.address);
  renderWithProviders(
    <ScrollHostProvider value={{ current: scroller }}>
      <Pages pages={pages} />
    </ScrollHostProvider>,
    { store: signedIn() },
  );
  await raise(list);
  expect(followAuthor()).toBe(origin);
  await goTo(opened);
  fireEvent.click(screen.getByText("on"));
  await screen.findByTestId(byNode(list.card, "p1"));
  expect(isUp()).toBe(false);
  await goTo(back);
  fireEvent.click(screen.getByText("on"));
  await waitFor(() => expect(isUp()).toBe(true));
  await waitFor(() => expect(screen.getByTestId("comments-sheet-body").scrollTop).toBe(320));
  expect(threadReads).toBe(1);
  expect(here()).toBe(list.address);
});
