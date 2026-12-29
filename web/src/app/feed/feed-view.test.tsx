import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useLayoutEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { securityNotices } from "@/lib/session/security-notices";
import { settleReaderState } from "@/lib/session/reader-state";
import { profileChangeFates } from "@/lib/profile/profile-change-fate";
import {
  addDidntSignRow,
  listDidntSignRows,
  markDidntSignInFlight,
  type NewDidntSignRow,
} from "@/lib/didnt-sign/rows";
import { buttonClassName } from "@/lib/ui/button";
import { createTokenStore } from "@/lib/session/token-store";
import { toBase64 } from "@/lib/crypto/bytes";
import { tripByTheAsk } from "@/test/ask-trip";
import { historyUnknown } from "@/test/history-beneath";
import { settleFetches } from "@/test/fetch";
import { FAKE_SLOT_PUBLIC_KEY, fakeIdentityStore } from "@/test/identity";
import { meAttachedElsewhere, meHandler as sharedMeHandler } from "@/test/invites";
import {
  backupAnswers,
  forgetTheLostLock,
  KEY_GONE_LAW,
  KEY_GONE_LINE_LAW,
  KEY_GONE_TITLE_LAW,
  loseTheLock,
} from "@/test/key-gone";
import { gqlLink, startMswServer } from "@/test/msw";
import { refreshEnds, refreshOvertaken, refreshUnanswered, tabWithoutToken } from "@/test/no-token-tab";
import { renderWithProviders } from "@/test/providers";
import { stanceHandlers } from "@/test/stance";
import {
  intersect,
  intersectEach,
  pullsAtTop,
  setsPageVisibility,
  whenObserved,
} from "@/test/media-env";
import { FeedView, FIRST_LOADING_AFTER_MS } from "./feed-view";
import { announceFeedDone } from "@/lib/feed/feed-done";
import { FEED_FILTER_DEFAULT } from "@/lib/feed/feed-filter";
import { resetSeenQueueForTests } from "@/lib/history/seen-queue";
import { seenRecord } from "@/lib/history/seen-record";
import { forgetFeed, recallFeed } from "./feed-memory";
import { PULL_THRESHOLD } from "@/lib/ui/pull-to-refresh";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import type { RegistrationFlow } from "@/lib/signing/registration-flow";
import type { RegistrationProgress } from "@/lib/signing/registration-signer";
import { byNode } from "@/test/data-node";
import { raiseExpiredCard, readExpiredCards, resetExpiredCardsForTests } from "@/lib/didnt-sign/expired-cards";
import { announceStanceSigned } from "@/lib/stance/signed-events";

/** A behavior sidecar, read whole, so a test pins its words to the law's own bytes. */
const lawOf = (board: string) =>
  readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "behavior", `${board}.md`), "utf8");
/** Feed.md:17, :21 — the feed's no-answer line, copied from the sidecar. */
const FEED_FAULT_LAW = "Can't reach the server — the feed can't load right now.";

// The feed moves a post card an earlier build carried in `?compose=` into the
// cards' store and drops it from the URL. One router for the page's life, as
// Next.js keeps it.
const replace = vi.fn();
const push = vi.fn();
const router = { replace, push };
let searchParams = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => searchParams,
}));

/**
 * Whose view the reader borrows. Every viewer of this feed asks, so the
 * genesis moderator is the default and the tests that care override it.
 */
function borrowedViewHandler(
  vantage: {
    id: string;
    handle: string;
    displayName: string | null;
    avatarUrl?: string;
  } | null = {
    id: "genesis-id",
    handle: "genesis_mod",
    displayName: "Genesis Moderator",
  },
) {
  return gqlLink.query("BorrowedView", () =>
    HttpResponse.json({
      data: {
        borrowedView:
          vantage === null
            ? null
            : {
                __typename: "User",
                id: vantage.id,
                handle: vantage.handle,
                displayName: { __typename: "ModeratedText", value: vantage.displayName },
                avatar:
                  vantage.avatarUrl === undefined
                    ? null
                    : { __typename: "MediaAttachment", url: vantage.avatarUrl },
              },
      },
    }),
  );
}

// Every signed-in card reads its own standing, so the read is a default
// rather than something each test remembers: an unhandled one degrades
// the control silently instead of failing the test.
const server = startMswServer(...stanceHandlers(), borrowedViewHandler());

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

/**
 * The status banners ride the signed-in feed and read the viewer, and so
 * does the band — the account state is what picks its wording.
 */
function meHandler(accountState: "MEMBER" | "APPLICANT" = "MEMBER") {
  return gqlLink.query("Me", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "acct-1",
          handle: "ada",
          displayName: { __typename: "ModeratedText", value: null },
          accountState,
          hasReciprocated: true,
          vouchBackDismissed: false,
          invitedBy: null,
        },
      },
    }),
  );
}

function moderated(value: string | null) {
  return { __typename: "ModeratedText", value, status: "NORMAL" };
}

function topicClaim(name: string) {
  return {
    __typename: "TopicClaim",
    hashtag: { __typename: "Hashtag", id: `ht-${name}`, name: moderated(name) },
    relevance: 0.1,
    confidence: 1,
    pending: false,
  };
}

function post(
  id: string,
  title: string,
  pending = false,
  topics: ReturnType<typeof topicClaim>[] = [],
  comments = 0,
) {
  return {
    __typename: "Post",
    id,
    comments: { __typename: "CommentConnection", totalCount: comments },
    title: moderated(title),
    description: moderated(null),
    content: moderated(`body of ${id}`),
    attachments: [] as unknown[],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: {
      __typename: "User",
      id: "u1",
      handle: "alice",
      displayName: { __typename: "ModeratedText", value: "Alice" },
      avatar: null,
    },
    createdAt: "2026-08-12T10:00:00Z",
    updatedAt: "2026-08-12T10:00:00Z",
    landing: { __typename: "Landing", state: pending ? "PENDING" : "LANDED" },
    moderationStatus: "NORMAL",
    // No removal: the node stands (api-spec.md `Post.removal`).
    removal: null,
    genesisRecordId: "rec-genesis",
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics,
    referenceCount: 0,
  };
}

type PostNode = { id: string; __typename: string };

/** What the ranked feed's two reads were asked: the viewer per ranking, the ids per window. */
type FeedReads = { ranks: string[]; windows: string[][] };

function feedReads(): FeedReads {
  return { ranks: [], windows: [] };
}

/** A ranking of `nodes`, in the order given, with nothing settling. */
function rankingOf(nodes: readonly PostNode[]) {
  return {
    feedRanking: {
      __typename: "FeedRanking",
      asOfEpoch: 4,
      entries: nodes.map((node, index) => ({
        __typename: "FeedEntry",
        targetId: node.id,
        kind: "POST",
        score: 1 - index / 100,
        mark: null,
        newestIndex: index,
      })),
      settling: [],
    },
  };
}

/** A hydrated window: the nodes behind the ids handed, in their order. */
function windowOf(nodes: readonly PostNode[], ids: readonly string[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return {
    feed: {
      __typename: "FeedConnection",
      edges: ids
        .filter((id) => byId.has(id))
        .map((id) => ({ __typename: "FeedEdge", node: byId.get(id) })),
    },
  };
}

/**
 * The ranked feed's two reads over `nodes` (ranked-feed packet §4.1, §4.4):
 * one ranking of them all, in the order given, and windows hydrated from it.
 * `nodes` may be a function, read at each ranking, for a feed that changes
 * between asks. `failWindow` faults the hydration of the given window call.
 */
function rankedFeed(
  nodes: readonly PostNode[] | (() => readonly PostNode[]),
  reads: FeedReads = feedReads(),
  {
    failWindow,
    holdWindow,
  }: { failWindow?: (call: number) => boolean; holdWindow?: (call: number) => Promise<void> | undefined } = {},
) {
  let current: readonly PostNode[] = typeof nodes === "function" ? [] : nodes;
  return [
    gqlLink.query("FeedRanking", ({ variables }) => {
      reads.ranks.push(variables.viewer as string);
      if (typeof nodes === "function") current = nodes();
      return HttpResponse.json({ data: rankingOf(current) });
    }),
    gqlLink.query("Feed", async ({ variables }) => {
      const ids = variables.orderedIds as string[];
      reads.windows.push(ids);
      const call = reads.windows.length;
      await holdWindow?.(call);
      if (failWindow?.(call)) return HttpResponse.error();
      return HttpResponse.json({ data: windowOf(current, ids) });
    }),
  ];
}

/** `count` posts, p1 first: more than one window's worth past 20. */
function posts(count: number) {
  return Array.from({ length: count }, (_, i) => post(`p${i + 1}`, `Post ${i + 1}`));
}

describe("FeedView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    searchParams = new URLSearchParams();
    replace.mockClear();
    push.mockClear();
    // The feed's memory is module scope, which is the point of it — so each
    // test starts from a reader who has not been here yet.
    forgetFeed();
  });

  it("lists posts newest-first as served and links the composer when signed in", async () => {
    server.use(
      ...rankedFeed([post("p1", "First")]),
    );
    server.use(meHandler());
    renderWithProviders(<FeedView />, { store: signedInStore() });
    expect(await screen.findByTestId(byNode("feed.card", "p1"))).toHaveTextContent("First");
    expect(screen.queryByTestId("feed-borrowed-view-action")).not.toBeInTheDocument();
    expect(screen.getByTestId("feed-post-p1-link")).toHaveAttribute("href", "/posts/p1");
    expect(screen.queryByTestId(byNode("feed.empty"))).not.toBeInTheDocument();
  });

  // A FEED POST IS A FULL-WIDTH CONTAINER with 8px of surface as the seam
  // (design/readme.md, "Feed containers — rounded full-width cards"): the list
  // leaves the gutter its neighbours keep, so a card runs edge to edge.
  it("runs its cards edge to edge with the ruled 8px seam", async () => {
    server.use(
      ...rankedFeed([post("p1", "First")]),
    );
    renderWithProviders(<FeedView />);
    const list = await screen.findByTestId("feed-list");
    expect(list.className).toContain("gap-2");
    expect(list.className).not.toContain("px-6");
  });

  // The card's own header line: the author, and the post's age beside it.
  it("carries the post's age on the card", async () => {
    server.use(
      ...rankedFeed([post("p1", "First")]),
    );
    renderWithProviders(<FeedView />);
    const stamp = await screen.findByTestId(byNode("feed.card.timestamp", "p1"));
    expect(stamp).toHaveAttribute("datetime", "2026-08-12T10:00:00Z");
    expect(stamp.textContent).toMatch(/^(now|\d+[mhd])$/);
  });

  // The affordance row: stance, then the comment count, then share — one
  // line, glyph plus number, the count spoken by the accessible name.
  //
  // THE COUNT RAISES THE THREAD, it does not travel to it (jakob 2026-09-15):
  // the sheet is the one comments surface, over this list, so the card's own
  // tap is what still opens the post.
  it("raises the thread from the comments affordance, over the feed", async () => {
    server.use(
      ...rankedFeed([post("p1", "First", false, [], 2)]),
      gqlLink.query("PostComments", () =>
        HttpResponse.json({
          data: {
            post: {
              __typename: "Post",
              id: "p1",
              comments: {
                __typename: "CommentConnection",
                totalCount: 0,
                edges: [],
                pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
              },
            },
          },
        }),
      ),
    );
    renderWithProviders(<FeedView />);
    const comments = await screen.findByTestId(byNode("feed.card.actionRow.comments", "p1"));
    expect(comments).toHaveAccessibleName("2 comments");
    expect(comments).toHaveTextContent("2");
    // A control, not a link: its destination is a layer over this surface.
    expect(comments).not.toHaveAttribute("href");
    fireEvent.click(comments);
    const sheet = await screen.findByTestId("comments-sheet");
    expect(sheet).toBeVisible();
    expect(sheet).toHaveAccessibleName("Comments");
    // ...and the feed is still underneath it, pages and all.
    expect(screen.getByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
  });

  // GuestGate.md:35, :11: the ask over a thread over the feed.
  it("brings the thread back over the feed on the way back of the ask raised over it", async () => {
    let threadReads = 0;
    server.use(
      ...rankedFeed([post("p1", "First", false, [], 2)]),
      gqlLink.query("PostComments", () => {
        threadReads += 1;
        return HttpResponse.json({
          data: {
            post: {
              __typename: "Post",
              id: "p1",
              comments: {
                __typename: "CommentConnection",
                totalCount: 0,
                edges: [],
                pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
              },
            },
          },
        });
      }),
    );
    const first = renderWithProviders(<FeedView />);
    fireEvent.click(await screen.findByTestId(byNode("feed.card.actionRow.comments", "p1")));
    await waitFor(() => expect(screen.queryByTestId("comments-loading")).not.toBeInTheDocument());
    expect(threadReads).toBe(1);
    tripByTheAsk("/feed", first.unmount);
    renderWithProviders(<FeedView />);
    expect(screen.getByTestId("comments-sheet")).toHaveAttribute("open");
    expect(screen.getByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(threadReads).toBe(1);
    historyUnknown();
  });

  // THE SHEET IS A LAYER, NOT A DESTINATION. The feed is never left, so its
  // pages and the reader's place in them stand through a raise, a dismissal,
  // and the composer the thread opens on top of it.
  it("keeps the reader's place in the feed through the thread and its composer", async () => {
    server.use(
      ...rankedFeed([post("p1", "First", false, [], 1)]),
      gqlLink.query("PostComments", () =>
        HttpResponse.json({
          data: {
            post: {
              __typename: "Post",
              id: "p1",
              comments: {
                __typename: "CommentConnection",
                totalCount: 0,
                edges: [],
                pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
              },
            },
          },
        }),
      ),
      meHandler(),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    const host = { current: scroller };
    renderWithProviders(
      <ScrollHostProvider value={host}>
        <FeedView store={fakeIdentityStore({ keyOnDevice: true })} />
      </ScrollHostProvider>,
      { store: signedInStore() },
    );
    await screen.findByTestId(byNode("feed.card", "p1"));
    scroller.scrollTop = 1240;
    fireEvent.scroll(scroller);
    await waitFor(() => expect(recallFeed("acct-1")?.place.offset).toBe(1240));

    fireEvent.click(screen.getByTestId(byNode("feed.card.actionRow.comments", "p1")));
    const sheet = await screen.findByTestId("comments-sheet");
    // The same full-function thread the detail raises: its own composer door.
    fireEvent.click(await screen.findByTestId("comment-add"));
    await screen.findByTestId("reply-wizard");
    await waitFor(() => expect(sheet).not.toBeVisible());
    fireEvent.click(screen.getByTestId("header-back"));
    await waitFor(() => expect(screen.getByTestId("comments-sheet")).toBeVisible());
    fireEvent.keyDown(sheet, { key: "Escape" });

    expect(scroller.scrollTop).toBe(1240);
    expect(recallFeed("acct-1")?.place.offset).toBe(1240);
    scroller.remove();
  });

  // THE FEED'S ONE STAGE (Feed.md:3–55), driven through the real list: the
  // host around it, the cards' frames on it, and the thread over it.
  describe("the feed's stage", () => {
    const clipPost = (id: string, comments = 0) => ({
      ...post(id, `Clip ${id}`, false, [], comments),
      attachments: [
        {
          __typename: "MediaAttachment",
          id: `m-${id}`,
          url: `https://media.test/${id}.mp4`,
          altText: null,
          status: "NORMAL",
          mimeType: "video/mp4",
          options: { __typename: "MediaOptions", aspectRatio: "9:16", durationMs: 12_000 },
          coverMedia: null,
          coverTaken: false,
        },
      ],
    });
    const frameOf = (postId: string) =>
      screen
        .getByTestId(byNode("feed.card.media.frame", `${postId}/1`))
        .querySelector("video") as HTMLVideoElement;
    const emptyThread = gqlLink.query("PostComments", () =>
      HttpResponse.json({
        data: {
          post: {
            __typename: "Post",
            id: "p1",
            comments: {
              __typename: "CommentConnection",
              totalCount: 0,
              edges: [],
              pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
            },
          },
        },
      }),
    );

    it("plays one clip, the topmost of those that qualify (F01 Feed.md:3, F08 Feed.md:17)", async () => {
      server.use(
        ...rankedFeed([clipPost("p1"), clipPost("p2")]),
      );
      renderWithProviders(<FeedView />);
      await screen.findByTestId(byNode("feed.card.media.frame", "p2/1"));
      // The stage watches its clips from a passive effect; report their places
      // only once it does (`whenObserved`).
      await whenObserved(frameOf("p1"), frameOf("p2"));
      act(() =>
        intersectEach([
          { target: frameOf("p2"), ratio: 1 },
          { target: frameOf("p1"), ratio: 0.8 },
        ]),
      );
      expect(frameOf("p1").paused).toBe(false);
      expect(frameOf("p2").paused).toBe(true);
    });

    // F13 Feed.md:31 — the thread over the feed stops its clip. SL-1 flag c —
    // the thread then yields to its composer and takes the screen back; the
    // feed beneath never reads the moment between as the suspension lifting,
    // so its clip does not start until the reader drops the thread for real
    // (F15 Feed.md:35).
    it("stops under the thread, starts nothing through the composer's handover, and decides again once the thread drops", async () => {
      server.use(
        ...rankedFeed([clipPost("p1", 1)]),
        emptyThread,
        meHandler(),
      );
      renderWithProviders(<FeedView store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: signedInStore(),
      });
      await screen.findByTestId(byNode("feed.card.media.frame", "p1/1"));
      const video = frameOf("p1");
      await whenObserved(video);
      act(() => intersectEach([{ target: video, ratio: 1 }]));
      expect(video.paused).toBe(false);

      fireEvent.click(screen.getByTestId(byNode("feed.card.actionRow.comments", "p1")));
      const sheet = await screen.findByTestId("comments-sheet");
      expect(video.paused).toBe(true);

      let starts = 0;
      video.addEventListener("play", () => {
        starts += 1;
      });
      fireEvent.click(await screen.findByTestId("comment-add"));
      await screen.findByTestId("reply-wizard");
      await waitFor(() => expect(sheet).not.toBeVisible());
      fireEvent.click(screen.getByTestId("header-back"));
      await waitFor(() => expect(screen.getByTestId("comments-sheet")).toBeVisible());
      expect(starts).toBe(0);
      expect(video.paused).toBe(true);

      fireEvent(sheet, new Event("close"));
      await waitFor(() => expect(video.paused).toBe(false));
    });

    // CONTINUITY (FeedCover.md:9/13): a played clip keeps its reached frame
    // for the reading session — until the list holding it refreshes.
    it("a pull at the top re-stills the list: its played clip wears its stored still again (C18 FeedCover.md:13)", async () => {
      const COVER = "https://media.test/p1-cover.webp";
      const coveredClip = () => {
        const base = clipPost("p1");
        return {
          ...base,
          attachments: [
            {
              ...base.attachments[0],
              coverMedia: {
                __typename: "MediaAttachment",
                id: "c-p1",
                url: COVER,
                status: "NORMAL",
                options: { __typename: "MediaOptions", aspectRatio: "9:16" },
              },
            },
          ],
        };
      };
      const reads = feedReads();
      server.use(...rankedFeed([coveredClip()], reads));
      const scroller = document.createElement("div");
      document.body.append(scroller);
      renderWithProviders(
        <ScrollHostProvider value={{ current: scroller }}>
          <FeedView store={fakeIdentityStore()} />
        </ScrollHostProvider>,
      );
      await screen.findByTestId(byNode("feed.card.media.frame", "p1/1"));
      const played = frameOf("p1");
      expect(played).toHaveAttribute("poster", COVER);
      await whenObserved(played);
      act(() => intersectEach([{ target: played, ratio: 1 }]));
      expect(played.paused).toBe(false);
      played.currentTime = 4;

      const touch = (type: string, clientY: number) => {
        const event = new Event(type, { bubbles: true });
        const points = [{ clientY }];
        Object.defineProperty(event, "touches", { value: points });
        Object.defineProperty(event, "changedTouches", { value: points });
        return event;
      };
      fireEvent(scroller, touch("touchstart", 100));
      fireEvent(scroller, touch("touchmove", 100 + PULL_THRESHOLD));
      fireEvent(scroller, touch("touchend", 100 + PULL_THRESHOLD));

      // The refreshed list lands with its clip built anew, on its stored still.
      await waitFor(() => expect(frameOf("p1")).not.toBe(played));
      expect(reads.ranks).toHaveLength(2);
      expect(frameOf("p1")).toHaveAttribute("poster", COVER);
      expect(frameOf("p1").currentTime).toBe(0);
      scroller.remove();
    });
  });

  it("shows the comments glyph alone where there are none", async () => {
    server.use(
      ...rankedFeed([post("p1", "First")]),
    );
    renderWithProviders(<FeedView />);
    const comments = await screen.findByTestId(byNode("feed.card.actionRow.comments", "p1"));
    expect(comments).toHaveAccessibleName("0 comments");
    expect(comments).toHaveTextContent("");
  });

  // THE SCORE SLOT IS A DOOR (score-readout §8; FeedKinds.md:3-7): the card
  // wears the figure its feed fetch found — the held ranking's own entry —
  // and the tap opens that thing's live trace, whose back arrow names the
  // feed. The ⋮ beside it is drawn — `PostCard.jsx:262` puts it on every
  // non-detail card — and the rows it holds are read on the card's own suite.
  it("the_card_score_opens_the_live_trace_of_its_thing", async () => {
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second")]),
    );
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p2"));
    const score = screen.getByTestId(byNode("feed.card.actionRow.score", "p1"));
    expect(score).toHaveAccessibleName("Feed score 1.00");
    expect(screen.getByTestId(byNode("feed.card.actionRow.score.value", "p2"))).toHaveTextContent("0.99");
    expect(score).toHaveAttribute("href", "/trace/p1?from=feed&kind=post");
    expect(screen.getByTestId(byNode("feed.card.menu", "p1"))).toHaveAccessibleName("More on this post");
  });

  // A SETTLING ROW'S SLOT STANDS BARE beside its pending mark, and is still a
  // door — to the trace that makes no fetch (FeedKinds.md:15; SR-G2(b)).
  it("every_settling_slot_opens_the_no_fetch_settling_trace", async () => {
    server.use(
      ...rankedFeed([post("p1", "First", true)]),
    );
    renderWithProviders(<FeedView />);
    const score = await screen.findByTestId(byNode("feed.card.actionRow.score", "p1"));
    expect(screen.queryByTestId(byNode("feed.card.actionRow.score.value", "p1"))).not.toBeInTheDocument();
    expect(score).toHaveAttribute("href", "/trace/p1?from=feed&kind=post&settling=1");
  });

  // TagPage.md:35: "… Back to feed from the feed in any of its states" — the
  // chip carries the feed as its origin, where a cold page reads Back to Explore.
  it("carries the post's topics on one line, each chip navigating to its topic route", async () => {
    server.use(
      ...rankedFeed([post("p1", "First", false, [topicClaim("rust")])]),
    );
    renderWithProviders(<FeedView />);
    expect(await screen.findByTestId(byNode("feed.card.tagsLine.tag", "p1/rust"))).toBeInTheDocument();
    expect(screen.getByTestId("feed-post-p1-topic-rust-link")).toHaveAttribute(
      "href",
      "/topics/rust?from=feed",
    );
  });

  it("carries a stance control on every post card", async () => {
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second")]),
    );
    server.use(meHandler());
    renderWithProviders(<FeedView />, { store: signedInStore() });
    // Part of the post card's inventory (design.md §6) — and outside the
    // link, since it acts rather than navigates.
    expect(await screen.findByTestId(byNode("feed.card.actionRow.stance.anchor", "p1"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.card.actionRow.stance.anchor", "p2"))).toBeInTheDocument();
    expect(screen.getByTestId("feed-post-p1-link")).not.toContainElement(
      screen.getByTestId(byNode("feed.card.actionRow.stance.anchor", "p1")),
    );
  });

  it("wears the viewer's own standing on each card it has one for", async () => {
    // §8.3: at rest the target shows the standing — face, words, and the
    // folded pair — for every card the viewer has a bundle toward.
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second")]),
    );
    server.use(
      meHandler(),
      ...stanceHandlers({ p1: { pDirected: 0.55, pInterest: 0.2, recordCount: 2 } }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await waitFor(() =>
      expect(screen.getByTestId(byNode("feed.card.actionRow.stance.anchor", "p1"))).toHaveAccessibleName(/Like this/),
    );
    expect(screen.getByTestId(byNode("feed.card.actionRow.stance.anchor", "p1"))).toHaveTextContent("😊");
    expect(screen.getByTestId(byNode("feed.card.actionRow.stance.anchor.exact", "p1"))).toHaveTextContent("+0.55 / +0.20");
    // A card the viewer has no bundle toward keeps the affordance — a
    // muted face outside the table, never a bare word and never the
    // shrug a zero standing owns (design.md §8.3, §8.4).
    expect(screen.getByTestId(byNode("feed.card.actionRow.stance.anchor", "p2"))).toHaveTextContent("🫥");
    expect(screen.getByTestId(byNode("feed.card.actionRow.stance.anchor", "p2"))).not.toHaveTextContent("🤷");
    // Never a bare word: the word rides the accessible name only.
    expect(screen.getByTestId(byNode("feed.card.actionRow.stance.anchor", "p2"))).not.toHaveTextContent("No opinion yet");
    expect(screen.getByTestId(byNode("feed.card.actionRow.stance.anchor", "p2"))).toHaveAccessibleName("Give your opinion on this post");
  });

  it("offers a guest the stance control, which asks them to join", async () => {
    server.use(
      ...rankedFeed([post("p1", "First")]),
    );
    renderWithProviders(<FeedView />);
    fireEvent.click(await screen.findByTestId(byNode("feed.card.actionRow.stance.anchor", "p1")));
    expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
  });

  // The chats affordance (jakob 2026-09-01). A signed-out tap opens the
  // guest gate, the edge the canvas draws (`graph.json` "FeedBare" →
  // `GuestGate`) — ask, never bounce.
  it("asks a guest to join when they tap the band's chats affordance", async () => {
    server.use(
      ...rankedFeed([]),
    );
    renderWithProviders(<FeedView />);
    fireEvent.click(await screen.findByTestId(byNode("feed.band.chats")));
    expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalledWith("/chats");
  });

  // A signed-in tap reaches the coming-soon destination (`graph.json`
  // "Feed" → `ChatsComingSoon`, backlog item 68).
  it("sends a signed-in reader to the coming-soon screen", async () => {
    server.use(
      ...rankedFeed([]),
    );
    server.use(meHandler(), borrowedViewHandler(null));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    fireEvent.click(await screen.findByTestId(byNode("feed.band.chats")));
    expect(push).toHaveBeenCalledWith("/chats");
  });

  it("collapses the restore card into the header for a keyless member", async () => {
    server.use(
      ...rankedFeed([]),
    );
    server.use(meHandler());
    renderWithProviders(<FeedView store={fakeIdentityStore({})} />, {
      store: signedInStore(),
    });
    const restore = await screen.findByTestId("feed.keyCard.restore");
    expect(screen.getByTestId("collapsing-top")).toContainElement(restore);
  });

  // W-HUSK-COMPARE-ATTACHED, KeyElsewhere.md:3 ("signed in on a device the key
  // is not on"): a member whose slot holds a key the account has NOT attached
  // gets the key card; the attached key in the slot gets none.
  it.each([
    ["holds a key the account has not attached", true],
    ["holds the account's attached key", false],
  ])("a member whose browser %s: key card %s", async (_, elsewhere) => {
    server.use(...rankedFeed([post("p1", "First")]));
    server.use(
      elsewhere
        ? meAttachedElsewhere("MEMBER", "acct-1")
        : sharedMeHandler("MEMBER", "acct-1", "ada", toBase64(FAKE_SLOT_PUBLIC_KEY)),
    );
    renderWithProviders(<FeedView store={fakeIdentityStore({ keyOnDevice: true })} />, { store: signedInStore() });
    expect(await screen.findByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
    if (elsewhere) {
      expect(await screen.findByTestId("feed.keyCard.restore")).toHaveAttribute("href", "/restore?from=%2Ffeed");
    } else {
      await waitFor(() => expect(screen.queryByTestId("feed.keyCard.restore")).not.toBeInTheDocument());
    }
  });

  it("names the genesis moderator's view to a signed-out reader, with the way in", async () => {
    server.use(
      ...rankedFeed([post("p1", "First")]),
    );
    renderWithProviders(<FeedView />);
    expect(await screen.findByTestId(byNode("feed.card", "p1"))).toHaveTextContent("First");

    // The band subsumes the guest notice: it says whose view this is and
    // carries the one sign-in-or-join entry, riding the collapsing top.
    // The guest's band is FeedBare's registered one: band, avatar, line and
    // action wear their node paths.
    const band = await screen.findByTestId("feed.borrowedViewBand");
    expect(screen.getByTestId("collapsing-top")).toContainElement(band);
    expect(band).toContainElement(screen.getByTestId("feed.borrowedViewBand.avatar"));
    expect(screen.getByTestId("feed.borrowedViewBand.line")).toHaveTextContent(
      "Browsing from @genesis_mod's view — join to build your own.",
    );
    expect(screen.queryByTestId("feed-borrowed-view")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("feed.borrowedViewBand.action"));
    expect(push).toHaveBeenCalledWith("/login");
  });

  // The account exists from the moment the invite link is spent, before
  // either proof is in — and the band must name the vantage from then.
  it("names the inviter's view to an applicant whose email is not verified yet", async () => {
    server.use(
      ...rankedFeed([]),
    );
    server.use(
      meHandler("APPLICANT"),
      borrowedViewHandler({ id: "inv-1", handle: "mira", displayName: "Mira Voss" }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });

    expect(await screen.findByTestId("feed-borrowed-view-line")).toHaveTextContent(
      "Browsing from @mira's view.",
    );
    // The applicant can do nothing about the borrowing, so no action.
    expect(screen.queryByTestId("feed-borrowed-view-action")).not.toBeInTheDocument();
  });

  // Landing grants membership; the member's FIRST SIGNED OPINION, toward
  // anyone, is what gives them a view of their own (VouchBack.md:13, :21).
  // Until then the band names the vantage and asks for nothing (:17).
  it("the landed member's band says the first opinion starts their own", async () => {
    server.use(
      ...rankedFeed([]),
    );
    server.use(
      meHandler(),
      borrowedViewHandler({ id: "inv-1", handle: "mira", displayName: "Mira Voss" }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });

    // The member's band is the registered one (VouchBack board).
    expect(await screen.findByTestId("feed.borrowedViewBand.line")).toHaveTextContent(
      "Browsing from @mira's view — your first opinion starts your own.",
    );
    // The members band carries no action.
    expect(screen.queryByTestId("feed-borrowed-view-action")).not.toBeInTheDocument();
    expect(screen.getByTestId("feed.borrowedViewBand").querySelector("button")).toBeNull();
  });

  // The vouch card is the list's first item (VouchBack.jsx) and not a post:
  // it carries no seen id, so the history tracker never reports it seen.
  it("puts the vouch card first in the list, outside the seen tracker", async () => {
    server.use(
      ...rankedFeed([post("p1", "First")]),
      gqlLink.query("Me", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "acct-1",
              handle: "noa",
              displayName: { __typename: "ModeratedText", value: null },
              accountState: "MEMBER",
              hasReciprocated: false,
              vouchBackDismissed: false,
              invitedBy: {
                __typename: "User",
                id: "inv-1",
                handle: "mira",
                displayName: { __typename: "ModeratedText", value: "Mira Voss" },
                avatar: null,
              },
            },
          },
        }),
      ),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const card = await screen.findByTestId("feed.vouchCard");
    const list = screen.getByTestId("feed-list");
    const item = card.closest("li");
    expect(item?.parentElement).toBe(list);
    // Only the security notice's row stands before it, empty with no notice.
    const noticeRow = screen.getByTestId("feed-security-notice");
    expect(list.firstElementChild).toBe(noticeRow);
    expect(noticeRow).toBeEmptyDOMElement();
    expect(noticeRow.nextElementSibling).toBe(item);
    expect(item).not.toHaveAttribute("data-seen-id");
    expect(card.querySelector("[data-seen-id]")).toBeNull();
  });

  // VouchBack.md:58: the security notice stands first, then the vouch card.
  it("stands the security notice above the vouch card", async () => {
    server.use(
      ...rankedFeed([post("p1", "First")]),
      gqlLink.query("Me", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "acct-1",
              handle: "noa",
              displayName: { __typename: "ModeratedText", value: null },
              accountState: "MEMBER",
              hasReciprocated: false,
              vouchBackDismissed: false,
              invitedBy: {
                __typename: "User",
                id: "inv-1",
                handle: "mira",
                displayName: { __typename: "ModeratedText", value: "Mira Voss" },
                avatar: null,
              },
            },
          },
        }),
      ),
    );
    securityNotices.post("2026-08-10T09:30:00Z", "acct-1");
    try {
      renderWithProviders(<FeedView />, { store: signedInStore() });
      const card = await screen.findByTestId("feed.vouchCard");
      const notice = await screen.findByTestId("security_notice");
      const list = screen.getByTestId("feed-list");
      const head = screen.getByTestId("feed-security-notice");
      expect(list.firstElementChild).toBe(head);
      expect(head).toContainElement(notice);
      expect(head.nextElementSibling).toBe(card.closest("li"));
      expect(screen.getByRole("region", { name: "Account status" })).toBeEmptyDOMElement();
    } finally {
      securityNotices.dismiss();
    }
  });

  // The band wears the vantage's own face (`... on User { avatar }`).
  it("the band shows the vantage's face", async () => {
    server.use(
      ...rankedFeed([]),
    );
    server.use(
      meHandler(),
      borrowedViewHandler({
        id: "inv-1",
        handle: "mira",
        displayName: "Mira Voss",
        avatarUrl: "https://media.example/mira.jpg",
      }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });

    const avatar = await screen.findByTestId("feed.borrowedViewBand.avatar");
    expect(avatar.querySelector("img")?.getAttribute("src")).toContain("mira.jpg");
  });

  // A signing taken anywhere re-reads the band, and the server's null takes
  // it away at once — with no reload of the feed under the reader (:21).
  it("an opinion signed anywhere takes the band away", async () => {
    let borrowing = true;
    const reads = feedReads();
    server.use(...rankedFeed([post("p1", "First")], reads));
    server.use(meHandler());
    server.use(
      gqlLink.query("BorrowedView", () =>
        HttpResponse.json({
          data: {
            borrowedView: borrowing
              ? {
                  __typename: "User",
                  id: "inv-1",
                  handle: "mira",
                  displayName: { __typename: "ModeratedText", value: "Mira Voss" },
                  avatar: null,
                }
              : null,
          },
        }),
      ),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    expect(await screen.findByTestId("feed.borrowedViewBand")).toBeInTheDocument();
    // The borrowed view is the one ranked (CD-5).
    await waitFor(() => expect(reads.ranks).toEqual(["inv-1"]));

    borrowing = false;
    act(() => announceStanceSigned());
    await waitFor(() =>
      expect(screen.queryByTestId("feed.borrowedViewBand")).not.toBeInTheDocument(),
    );
    expect(reads.ranks).toHaveLength(1);
  });

  // An Affinity never ends the borrowing (:25): the signing is announced like
  // any other, the contract still answers the vantage, and the band stands.
  it("an affinity leaves the band standing", async () => {
    let reads = 0;
    server.use(
      ...rankedFeed([]),
    );
    server.use(meHandler());
    server.use(
      gqlLink.query("BorrowedView", () => {
        reads += 1;
        return HttpResponse.json({
          data: {
            borrowedView: {
              __typename: "User",
              id: "inv-1",
              handle: "mira",
              displayName: { __typename: "ModeratedText", value: "Mira Voss" },
              avatar: null,
            },
          },
        });
      }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    expect(await screen.findByTestId("feed.borrowedViewBand")).toBeInTheDocument();
    // The band's read and the ranking's own viewer read (Apollo may answer
    // both with one request when they are in flight together).
    await screen.findByTestId(byNode("feed.empty"));
    const before = reads;

    act(() => announceStanceSigned());
    await waitFor(() => expect(reads).toBe(before + 1));
    expect(screen.getByTestId("feed.borrowedViewBand")).toBeInTheDocument();
  });

  // A first opinion that expired with nothing landed brings the borrowing
  // back (:23); the feed's next refresh is where the band reads it.
  it("an expired first opinion brings the band back", async () => {
    let borrowing = false;
    server.use(
      ...rankedFeed([post("p1", "First")]),
    );
    server.use(meHandler());
    server.use(
      gqlLink.query("BorrowedView", () =>
        HttpResponse.json({
          data: {
            borrowedView: borrowing
              ? {
                  __typename: "User",
                  id: "inv-1",
                  handle: "mira",
                  displayName: { __typename: "ModeratedText", value: "Mira Voss" },
                  avatar: null,
                }
              : null,
          },
        }),
      ),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <FeedView store={fakeIdentityStore({ keyOnDevice: true })} />
      </ScrollHostProvider>,
      { store: signedInStore() },
    );
    await screen.findByTestId(byNode("feed.card", "p1"));
    expect(screen.queryByTestId("feed.borrowedViewBand")).not.toBeInTheDocument();

    borrowing = true;
    const touch = (type: string, clientY: number) => {
      const event = new Event(type, { bubbles: true });
      const points = [{ clientY }];
      Object.defineProperty(event, "touches", { value: points });
      Object.defineProperty(event, "changedTouches", { value: points });
      return event;
    };
    fireEvent(scroller, touch("touchstart", 100));
    fireEvent(scroller, touch("touchmove", 100 + PULL_THRESHOLD));
    fireEvent(scroller, touch("touchend", 100 + PULL_THRESHOLD));
    expect(await screen.findByTestId("feed.borrowedViewBand.line")).toHaveTextContent(
      "Browsing from @mira's view — your first opinion starts your own.",
    );
    scroller.remove();
  });

  it("shows no band to a reader whose view is their own", async () => {
    server.use(
      ...rankedFeed([]),
    );
    server.use(meHandler(), borrowedViewHandler(null));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    expect(await screen.findByTestId(byNode("feed.empty"))).toBeInTheDocument();
    expect(screen.queryByTestId("feed-borrowed-view")).not.toBeInTheDocument();
    expect(screen.queryByTestId("feed.borrowedViewBand")).not.toBeInTheDocument();
  });

  it("carries no back arrow — the feed is a tab root for every viewer", async () => {
    server.use(
      ...rankedFeed([]),
    );
    renderWithProviders(<FeedView />);
    expect(await screen.findByTestId(byNode("feed.empty"))).toBeInTheDocument();
    expect(screen.queryByTestId("feed-back")).not.toBeInTheDocument();
  });

  it("shows the empty copy when nothing has landed", async () => {
    server.use(
      ...rankedFeed([]),
    );
    renderWithProviders(<FeedView />);
    expect(await screen.findByTestId(byNode("feed.empty"))).toBeInTheDocument();
  });

  // THE NEXT PAGE ARRIVES BECAUSE THE READER KEPT GOING (design readme §13,
  // the audit states): no Show more, no page numbers, nothing drawn at rest.
  // The watch reaches the reader before the end of the list does.
  // The next window of the held ranking (CD-2): a hydration, never a second
  // ranking, at most a page of ids at a time.
  it("loads the next page from the cursor as the reader nears the tail", async () => {
    const reads = feedReads();
    server.use(...rankedFeed(posts(25), reads));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    expect(screen.queryByTestId(byNode("feed.card", "p21"))).not.toBeInTheDocument();
    expect(screen.queryByTestId("feed-load-more")).not.toBeInTheDocument();

    intersect(true);
    expect(await screen.findByTestId(byNode("feed.card", "p21"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
    expect(reads.ranks).toHaveLength(1);
    expect(reads.windows.map((ids) => [ids[0], ids.length])).toEqual([
      ["p1", 20],
      ["p21", 5],
    ]);
  });

  it("the_feed_hydrates_by_windows_of_at_most_100", async () => {
    const reads = feedReads();
    server.use(...rankedFeed(posts(25), reads));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    intersect(true);
    await screen.findByTestId(byNode("feed.card", "p25"));
    for (const ids of reads.windows) expect(ids.length).toBeLessThanOrEqual(100);
  });

  it("stops asking once the last page has landed", async () => {
    const reads = feedReads();
    server.use(...rankedFeed(posts(25), reads));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    intersect(true);
    await screen.findByTestId(byNode("feed.card", "p21"));

    intersect(true);
    await waitFor(() => expect(reads.windows).toHaveLength(2));
    expect(reads.ranks).toHaveLength(1);
  });

  // A page that did not arrive is the one thing the boards draw here, and the
  // way back is the reader's — a watch that re-asked on its own would spend
  // the failure in a loop.
  it("leaves a failed page to its Retry rather than asking again", async () => {
    const reads = feedReads();
    server.use(...rankedFeed(posts(25), reads, { failWindow: (call) => call > 1 }));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    intersect(true);
    expect(await screen.findByTestId(byNode("feed.moreFault"))).toBeInTheDocument();

    intersect(true);
    await waitFor(() => expect(reads.windows).toHaveLength(2));
    expect(screen.getByTestId(byNode("feed.moreFault.retry"))).toBeInTheDocument();
  });

  // HT-2. The restore ask and the key ceremony are different accounts'
  // problems, and no board carries both: `KeyElsewhere` is for a key that
  // exists somewhere else, `KeyCeremony` for one that does not exist yet.
  describe("the key ask above the feed", () => {
    function flowAt(progress: RegistrationProgress | null): RegistrationFlow {
      return {
        progress: () => progress,
        subscribe: () => () => {},
        ensureAdvancing: () => {},
        consumeLanded: () => false,
        reset: () => {},
      };
    }

    function renderFeed(progress: RegistrationProgress | null) {
      server.use(...rankedFeed([post("p1", "First")]));
      return renderWithProviders(<FeedView store={fakeIdentityStore()} />, {
        store: signedInStore(),
        flow: flowAt(progress),
      });
    }

    it("offers nothing to restore to an account whose key was never made", async () => {
      renderFeed({
        kind: "awaitingApproval",
        emailVerified: false,
        keyAttached: false,
        keyOnDevice: false,
      });
      expect(await screen.findByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.queryByTestId("feed.keyCard.restore")).not.toBeInTheDocument(),
      );
    });

    it("asks an account whose key is attached elsewhere to restore it", async () => {
      renderFeed({
        kind: "awaitingApproval",
        emailVerified: true,
        keyAttached: true,
        keyOnDevice: false,
      });
      expect(await screen.findByTestId("feed.keyCard.restore")).toHaveAttribute("href", "/restore?from=%2Ffeed");
    });

    // ApplicantFeed.jsx: the applicant's task cards are `FeedList`'s first
    // children, full width above the first post — never the banners' gutter.
    it("stands_the_applicants_cards_at_the_head_of_the_list", async () => {
      server.use(meHandler("APPLICANT"));
      renderFeed({
        kind: "awaitingApproval",
        emailVerified: false,
        keyAttached: true,
        keyOnDevice: true,
      });
      const first = await screen.findByTestId(byNode("feed.card", "p1"));
      const verify = await screen.findByTestId("feed.verifyCard");
      const list = screen.getByTestId("feed-list");
      const head = screen.getByTestId("feed-applicant-cards");
      expect(verify.parentElement).toBe(head);
      expect(head.parentElement).toBe(list);
      // Only the security notice's row stands before it, empty with no notice.
      const noticeRow = screen.getByTestId("feed-security-notice");
      expect(list.firstElementChild).toBe(noticeRow);
      expect(noticeRow).toBeEmptyDOMElement();
      expect(noticeRow.nextElementSibling).toBe(head);
      expect(head.nextElementSibling).toContainElement(first);
      expect(screen.getByRole("region", { name: "Account status" })).toBeEmptyDOMElement();
    });

    // FeedSecurityNotice.jsx:35-46: the notice is `FeedList`'s first child,
    // above an applicant's cards too (FeedSecurityNotice.md:5) — never the
    // banners' gutter.
    it("stands_the_security_notice_first_above_the_applicants_cards", async () => {
      server.use(meHandler("APPLICANT"));
      securityNotices.post("2026-08-10T09:30:00Z", "acct-1");
      try {
        renderFeed({
          kind: "awaitingApproval",
          emailVerified: false,
          keyAttached: true,
          keyOnDevice: true,
        });
        const notice = await screen.findByTestId("security_notice");
        const verify = await screen.findByTestId("feed.verifyCard");
        const list = screen.getByTestId("feed-list");
        const head = screen.getByTestId("feed-security-notice");
        expect(head.parentElement).toBe(list);
        expect(list.firstElementChild).toBe(head);
        expect(head).toContainElement(notice);
        expect(head.nextElementSibling).toBe(screen.getByTestId("feed-applicant-cards"));
        expect(screen.getByTestId("feed-applicant-cards")).toContainElement(verify);
        expect(screen.getByRole("region", { name: "Account status" })).toBeEmptyDOMElement();

        fireEvent.click(screen.getByTestId("security_notice_dismiss"));
        expect(screen.queryByTestId("security_notice")).not.toBeInTheDocument();
        expect(head).toBeEmptyDOMElement();
      } finally {
        securityNotices.dismiss();
      }
    });

    // A member's loop never reports, so a null progress must not withhold the
    // one card that tells them why they cannot act.
    it("keeps asking a member with no key here, progress or none", async () => {
      renderFeed(null);
      expect(await screen.findByTestId("feed.keyCard.restore")).toBeInTheDocument();
    });
  });

  // HT-1. Opening a post unmounts the feed, so a re-mount used to start at
  // page one and the top. Both halves come back from the feed's own memory,
  // and they come back on the FIRST render — the pages have to be there
  // before the offset means anything.
  describe("coming back to it", () => {
    function pagedPosts(reads: FeedReads) {
      return rankedFeed(posts(25), reads);
    }

    it("lands the reader back on every page they had loaded", async () => {
      const reads = feedReads();
      server.use(...pagedPosts(reads));
      const first = renderWithProviders(<FeedView />);
      await screen.findByTestId(byNode("feed.card", "p1"));
      intersect(true);
      expect(await screen.findByTestId(byNode("feed.card", "p21"))).toBeInTheDocument();
      first.unmount();

      renderWithProviders(<FeedView />);
      // Synchronously, on the first render: no `find`, no await.
      expect(screen.getByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
      expect(screen.getByTestId(byNode("feed.card", "p21"))).toBeInTheDocument();
      // And nothing was re-fetched — a fresh ranking would have answered
      // with page one and dropped page two.
      await waitFor(() =>
        expect(reads.windows.map((ids) => `${ids[0]}:${ids.length}`)).toEqual(["p1:20", "p21:5"]),
      );
      expect(reads.ranks).toHaveLength(1);
    });

    it("restores the scroller's offset before anything is painted", async () => {
      const reads = feedReads();
      server.use(...pagedPosts(reads));
      const scroller = document.createElement("div");
      document.body.append(scroller);
      const host = { current: scroller };

      const first = renderWithProviders(
        <ScrollHostProvider value={host}>
          <FeedView />
        </ScrollHostProvider>,
      );
      await screen.findByTestId(byNode("feed.card", "p1"));
      scroller.scrollTop = 1240;
      fireEvent.scroll(scroller);
      await waitFor(() => expect(recallFeed(null)?.place.offset).toBe(1240));
      first.unmount();

      scroller.scrollTop = 0;
      renderWithProviders(
        <ScrollHostProvider value={host}>
          <FeedView />
        </ScrollHostProvider>,
      );
      expect(scroller.scrollTop).toBe(1240);
      scroller.remove();
    });

    // FX-6 (jakob's hand test 2026-10-09): opening a post and coming back
    // landed at the top. The scroller is the shell's, and the page drawn next
    // moves it in its own first commit — Next's navigation scrolls a fresh page
    // to its top from a layout-phase lifecycle — while the leaving feed's passive
    // cleanup has not run yet. A feed still listening then recorded the detail's
    // top, anchored to nothing, over the reader's place. The swap here is one
    // root, as a navigation is: the feed leaves and the next page arrives in the
    // same commit, and the next page's scroll lands before any passive cleanup.
    it("keeps the reader's place through the next page scrolling the shared scroller on its way in", async () => {
      const reads = feedReads();
      server.use(...pagedPosts(reads));
      const scroller = document.createElement("div");
      document.body.append(scroller);
      const host = { current: scroller };
      // The detail page's arrival, as far as the shared scroller sees it.
      function NextPage() {
        useLayoutEffect(() => {
          scroller.scrollTop = 0;
          fireEvent.scroll(scroller);
        }, []);
        return <p data-testid="next-page">Post</p>;
      }
      let navigate: (feed: boolean) => void = () => {};
      function Route() {
        const [feed, setFeed] = useState(true);
        navigate = setFeed;
        return <ScrollHostProvider value={host}>{feed ? <FeedView /> : <NextPage />}</ScrollHostProvider>;
      }

      renderWithProviders(<Route />);
      await screen.findByTestId(byNode("feed.card", "p1"));
      scroller.scrollTop = 1240;
      fireEvent.scroll(scroller);
      await waitFor(() => expect(recallFeed(null)?.place.offset).toBe(1240));

      act(() => navigate(false));
      expect(screen.getByTestId("next-page")).toBeInTheDocument();
      // A measurement the leaving feed scheduled would land within a frame.
      await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      expect(recallFeed(null)?.place.offset).toBe(1240);

      act(() => navigate(true));
      // Synchronously, on the first render — and with nothing re-fetched.
      expect(screen.getByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
      expect(screen.queryByTestId(byNode("feed.loading"))).not.toBeInTheDocument();
      expect(scroller.scrollTop).toBe(1240);
      expect(reads.ranks).toHaveLength(1);
      expect(reads.windows).toHaveLength(1);
      scroller.remove();
    });

    // F3-1: the restored offset landing before paint is not enough on its
    // own — the collapsing header is `position: sticky`, so at any offset
    // above 0 it paints pinned at the top regardless, until its own scroll
    // listener catches up and hides it. That listener only runs after a real
    // scroll event, which is a frame too late for the first paint — so the
    // header itself must already be told to start gone, synchronously, the
    // same way the offset itself is (`collapsing-top.tsx`'s `initiallyHidden`).
    it("starts the collapsing header already gone when landing away from the top", async () => {
      const reads = feedReads();
      server.use(...pagedPosts(reads));
      const scroller = document.createElement("div");
      document.body.append(scroller);
      const host = { current: scroller };

      const first = renderWithProviders(
        <ScrollHostProvider value={host}>
          <FeedView />
        </ScrollHostProvider>,
      );
      await screen.findByTestId(byNode("feed.card", "p1"));
      scroller.scrollTop = 1240;
      fireEvent.scroll(scroller);
      await waitFor(() => expect(recallFeed(null)?.place.offset).toBe(1240));
      first.unmount();

      scroller.scrollTop = 0;
      renderWithProviders(
        <ScrollHostProvider value={host}>
          <FeedView />
        </ScrollHostProvider>,
      );
      // Synchronously, on the first render: no `find`, no await — a header
      // that is still shown at this point already flashed.
      expect(screen.getByTestId("collapsing-top").className).toContain("-translate-y-");
      scroller.remove();
    });

    it("starts over for a reader who has not been here this load", async () => {
      const reads = feedReads();
      server.use(...pagedPosts(reads));
      renderWithProviders(<FeedView />);
      expect(await screen.findByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
      expect(reads.ranks).toHaveLength(1);
    });

    // THE MEMORY IS ONE READER'S: the held ranking is cut by its reader's
    // seen record, so another reader never comes back to it.
    it("starts over for a different reader", async () => {
      const reads = feedReads();
      server.use(...pagedPosts(reads));
      const guest = renderWithProviders(<FeedView />);
      await screen.findByTestId(byNode("feed.card", "p1"));
      guest.unmount();

      server.use(meHandler());
      renderWithProviders(<FeedView />, { store: signedInStore() });
      await waitFor(() => expect(reads.ranks).toHaveLength(2));
    });
  });

  // The feed's second refresh route (design readme §13, the bottom bar's
  // re-tap ladder). The browser's own gesture cannot fire here — the document
  // is pinned and closed, so it has no overscroll to give (`shell.tsx`) — so
  // the pull is read off the touch stream, and it belongs to every viewer:
  // reading needs no account, and neither does asking for newer posts.
  describe("pulling down at the top", () => {
    // One object, not one per read: the progress rides `useSyncExternalStore`,
    // and a fresh snapshot every call is an endless render.
    const applicantProgress: RegistrationProgress = {
      kind: "awaitingApproval",
      emailVerified: true,
      keyAttached: true,
      keyOnDevice: true,
    };
    const applicantFlow: RegistrationFlow = {
      progress: () => applicantProgress,
      subscribe: () => () => {},
      ensureAdvancing: () => {},
      consumeLanded: () => false,
      reset: () => {},
    };

    function touch(type: string, clientY: number): Event {
      const event = new Event(type, { bubbles: true });
      const points = [{ clientY }];
      Object.defineProperty(event, "touches", { value: points });
      Object.defineProperty(event, "changedTouches", { value: points });
      return event;
    }

    function pull(scroller: HTMLElement, travel = PULL_THRESHOLD) {
      fireEvent(scroller, touch("touchstart", 100));
      fireEvent(scroller, touch("touchmove", 100 + travel));
      fireEvent(scroller, touch("touchend", 100 + travel));
    }

    function feedIn(options: Parameters<typeof renderWithProviders>[1]) {
      const scroller = document.createElement("div");
      document.body.append(scroller);
      renderWithProviders(
        <ScrollHostProvider value={{ current: scroller }}>
          <FeedView store={fakeIdentityStore()} />
        </ScrollHostProvider>,
        options,
      );
      return scroller;
    }

    function servePosts(calls: { n: number }) {
      server.use(
        ...rankedFeed(() => {
          calls.n += 1;
          return [post(`p${calls.n}`, `Page ${calls.n}`)];
        }),
      );
    }

    it("asks the server again for a signed-in reader", async () => {
      const calls = { n: 0 };
      servePosts(calls);
      server.use(meHandler());
      const scroller = feedIn({ store: signedInStore() });
      await screen.findByTestId(byNode("feed.card", "p1"));

      pull(scroller);
      expect(await screen.findByTestId(byNode("feed.card", "p2"))).toBeInTheDocument();
      scroller.remove();
    });

    it("asks the server again for an applicant", async () => {
      const calls = { n: 0 };
      servePosts(calls);
      server.use(meHandler());
      const scroller = feedIn({ store: signedInStore(), flow: applicantFlow });
      await screen.findByTestId(byNode("feed.card", "p1"));

      pull(scroller);
      expect(await screen.findByTestId(byNode("feed.card", "p2"))).toBeInTheDocument();
      scroller.remove();
    });

    it("asks the server again for a guest", async () => {
      const calls = { n: 0 };
      servePosts(calls);
      const scroller = feedIn(undefined);
      await screen.findByTestId(byNode("feed.card", "p1"));

      pull(scroller);
      expect(await screen.findByTestId(byNode("feed.card", "p2"))).toBeInTheDocument();
      scroller.remove();
    });

    // Feed.md:119-123: a pull's wait is the platform's own indicator, and
    // the system draws none of its own; `feed.loading` is the first page's,
    // in the posts' place (:15), never over posts already on screen.
    it("draws no wait of its own over the posts on screen", async () => {
      const calls = { n: 0 };
      servePosts(calls);
      const scroller = feedIn(undefined);
      await screen.findByTestId(byNode("feed.card", "p1"));
      let seen = false;
      const observer = new MutationObserver(() => {
        if (document.querySelector('[data-testid="feed.loading"]') !== null) seen = true;
      });
      observer.observe(document.body, { childList: true, subtree: true });

      pull(scroller);
      await screen.findByTestId(byNode("feed.card", "p2"));
      observer.disconnect();
      expect(seen).toBe(false);
      scroller.remove();
    });

    it("takes a short tug for what it is — a scroll, not an ask", async () => {
      const calls = { n: 0 };
      servePosts(calls);
      const scroller = feedIn(undefined);
      await screen.findByTestId(byNode("feed.card", "p1"));

      pull(scroller, PULL_THRESHOLD - 1);
      await waitFor(() => expect(calls.n).toBe(1));
      scroller.remove();
    });

    it("ignores a pull that starts anywhere but the top", async () => {
      const calls = { n: 0 };
      servePosts(calls);
      const scroller = feedIn(undefined);
      await screen.findByTestId(byNode("feed.card", "p1"));

      scroller.scrollTop = 900;
      pull(scroller);
      await waitFor(() => expect(calls.n).toBe(1));
      scroller.remove();
    });
  });

  it("marks a pending post and leaves a landed one unmarked", async () => {
    server.use(...rankedFeed([post("p1", "Settling", true), post("p2", "Final")]));
    renderWithProviders(<FeedView />);
    expect(await screen.findByTestId("feed-post-p1-pending")).toHaveTextContent("Still settling");
    expect(screen.queryByTestId("feed-post-p2-pending")).not.toBeInTheDocument();
    // Shown in full, never held back (design.md §9).
    expect(screen.getByTestId(byNode("feed.card", "p1"))).toHaveTextContent("Settling");
  });

  // The pod down is the server's INTERNAL (§4.5): the house fault, and no
  // other listing standing in for the ranking.
  it("renders the transport error on a fault", async () => {
    const listing = vi.fn();
    server.use(
      gqlLink.query("FeedRanking", () => HttpResponse.error()),
      gqlLink.query("Posts", () => {
        listing();
        return HttpResponse.error();
      }),
    );
    renderWithProviders(<FeedView />);
    expect(await screen.findByTestId("feed-transport-error")).toBeInTheDocument();
    expect(listing).not.toHaveBeenCalled();
  });

  // Feed.md:17 WHEN the feed's first page does not arrive GIVEN nothing is on
  // screen -> feed.fault ... reading Can't reach the server — the feed can't
  // load right now. over feed.fault.retry, outlined AND NEVER the line names posts.
  it(":17 nothing_on_screen_says_the_feed_line_over_an_outlined_retry", async () => {
    expect(lawOf("Feed")).toContain(`reading ${FEED_FAULT_LAW} over feed.fault.retry, outlined`);
    server.use(gqlLink.query("FeedRanking", () => HttpResponse.error()));
    renderWithProviders(<FeedView />);
    const fault = await screen.findByTestId(byNode("feed.fault"));
    expect(fault).toHaveTextContent(FEED_FAULT_LAW);
    expect(fault.textContent).not.toMatch(/posts/i);
    // Over, not beside: the line and Retry stack in one column.
    expect(fault.className).toContain("flex-col");
    const retry = within(fault).getByTestId(byNode("feed.fault.retry"));
    expect(retry).toHaveTextContent("Retry");
    expect(retry.className).toContain("border-outline");
    expect(screen.queryByTestId(byNode("feed.refreshFault"))).toBeNull();
  });

  // Feed.md:25 WHEN the feed's next page does not arrive -> the posts on
  // screen stay AND feed.moreFault ends the list, reading Couldn't load more
  // with feed.moreFault.retry, Retry ... AND NEVER the line takes the error colour.
  it(":25 a next page that did not arrive ends the list with the quiet Couldn't load more and its Retry", async () => {
    expect(lawOf("Feed")).toContain(
      "feed.moreFault ends the list, reading Couldn't load more with feed.moreFault.retry, Retry",
    );
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    expect(Object.keys(registry.screens.Feed!.nodes)).toEqual(
      expect.arrayContaining(["feed.moreFault", "feed.moreFault.retry"]),
    );
    server.use(...rankedFeed(posts(25), feedReads(), { failWindow: (call) => call > 1 }));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    intersect(true);
    const fault = await screen.findByTestId(byNode("feed.moreFault"));
    expect(fault).toHaveTextContent(/^Couldn't load more — Retry$/);
    expect(fault.className).toContain("text-on-surface-variant");
    expect(fault.className).not.toContain("text-error");
    const retry = within(fault).getByTestId(byNode("feed.moreFault.retry"));
    expect(retry).toHaveTextContent("Retry");
    // Inline, never the outlined button the whole list's fault wears.
    expect(retry.className).not.toContain("border-outline");
    // It ends the list: after the last post on screen, never at the top.
    const last = screen.getByTestId(byNode("feed.card", "p20"));
    expect(last.compareDocumentPosition(fault) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("feed-transport-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId(byNode("feed.refreshFault"))).toBeNull();
    // The posts on screen stay.
    expect(screen.getByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
  });

  // Feed.md:27 WHEN tap feed.moreFault.retry -> the next page is asked for
  // again AND Loading… stands in the row's place once the read is 200ms late.
  it(":27 a Retry asks the page again, and Loading… takes the row's place only once the read is 200ms late", async () => {
    expect(lawOf("Feed")).toContain(
      "WHEN tap feed.moreFault.retry -> the next page is asked for again AND Loading… stands in the row's place once the read is 200ms late",
    );
    const reads = feedReads();
    let release: () => void = () => {};
    server.use(
      ...rankedFeed(posts(25), reads, {
        failWindow: (call) => call > 1,
        holdWindow: (call) =>
          call === 3
            ? new Promise<void>((resolve) => {
                release = resolve;
              })
            : undefined,
      }),
    );
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    intersect(true);
    await screen.findByTestId(byNode("feed.moreFault"));
    fireEvent.click(screen.getByTestId(byNode("feed.moreFault.retry")));
    await waitFor(() => expect(reads.windows).toHaveLength(3));
    expect(reads.windows[2]).toEqual(reads.windows[1]);
    // Inside the first 200ms the row holds: a quick answer never flashes it.
    expect(screen.getByTestId(byNode("feed.moreFault"))).toBeInTheDocument();
    expect(screen.queryByTestId("feed-loading-more")).not.toBeInTheDocument();
    // Past 200ms Loading… stands in the row's place.
    expect(await screen.findByTestId("feed-loading-more", {}, { timeout: 1000 })).toHaveTextContent("Loading…");
    expect(screen.queryByTestId(byNode("feed.moreFault"))).not.toBeInTheDocument();
    // A second failure brings the row back, the posts still standing.
    act(() => release());
    expect(await screen.findByTestId(byNode("feed.moreFault"))).toBeInTheDocument();
    expect(screen.queryByTestId("feed-loading-more")).not.toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
  });

  it("holds the banner through a failed retry instead of flashing", async () => {
    server.use(gqlLink.query("FeedRanking", () => HttpResponse.error()));
    renderWithProviders(<FeedView />);
    await screen.findByTestId("feed-transport-error");
    fireEvent.click(screen.getByTestId(byNode("feed.fault.retry")));
    // The flag reflects the last completed fetch: still set the moment
    // the retry starts, still set once the retry has also failed.
    expect(screen.getByTestId("feed-transport-error")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId(byNode("feed.loading"))).not.toBeInTheDocument());
    expect(screen.getByTestId("feed-transport-error")).toBeInTheDocument();
  });

  // Feed.md:15 WHEN the feed's first page has not arrived 200ms after it was
  // asked for -> feed.loading stands in the posts' place, reading Loading… AND
  // NEVER an empty line stands meanwhile; :19 WHEN tap feed.fault.retry -> …
  // feed.loading stands in the fault's place once the read is 200ms late.
  describe("the first page's wait (Feed.md:15, :19)", () => {
    /** A first page held until the test lets it go. */
    function heldFirstPage(nodes: readonly PostNode[], failFirst = false) {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      server.use(
        ...rankedFeed(nodes, feedReads(), {
          holdWindow: (call) => (call === (failFirst ? 2 : 1) ? held : undefined),
          failWindow: (call) => failFirst && call === 1,
        }),
      );
      return () => act(() => release());
    }

    it("the sidecar rules it", () => {
      const law = readFileSync(
        join(process.cwd(), "..", "design", "designs", "canonical", "behavior", "Feed.md"),
        "utf8",
      );
      expect(law).toContain(
        "WHEN the feed's first page has not arrived 200ms after it was asked for -> feed.loading stands in the posts' place, reading Loading… AND NEVER an empty line stands meanwhile AND NEVER a skeleton card or a spinner appears",
      );
      expect(law).toContain(
        "WHEN tap feed.fault.retry -> the first page is read again AND feed.loading stands in the fault's place once the read is 200ms late",
      );
      expect(FIRST_LOADING_AFTER_MS).toBe(200);
    });

    it("shows nothing for 199ms, then Loading… at 200ms, never the empty line", async () => {
      const release = heldFirstPage([post("p1", "First")]);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        renderWithProviders(<FeedView />);
        await act(async () => void (await vi.advanceTimersByTimeAsync(FIRST_LOADING_AFTER_MS - 1)));
        expect(screen.queryByTestId(byNode("feed.loading"))).toBeNull();
        expect(screen.queryByTestId(byNode("feed.empty"))).toBeNull();
        await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
        expect(screen.getByTestId(byNode("feed.loading"))).toHaveTextContent(/^Loading…$/);
        expect(screen.queryByTestId(byNode("feed.empty"))).toBeNull();
        release();
        await act(async () => void (await vi.advanceTimersByTimeAsync(50)));
      } finally {
        // A timer started under the fake clock is run out before the real one
        // comes back: dropped, it would hold up the tests after this one.
        await act(async () => void (await vi.runOnlyPendingTimersAsync()));
        vi.useRealTimers();
      }
      await screen.findByTestId(byNode("feed.card", "p1"));
      expect(screen.queryByTestId(byNode("feed.loading"))).toBeNull();
    });

    it("a first page answered inside 200ms never shows Loading…", async () => {
      server.use(...rankedFeed([post("p1", "First")]));
      let seen = false;
      const observer = new MutationObserver(() => {
        if (document.querySelector('[data-testid="feed.loading"]') !== null) seen = true;
      });
      observer.observe(document.body, { childList: true, subtree: true });
      renderWithProviders(<FeedView />);
      await screen.findByTestId(byNode("feed.card", "p1"));
      await new Promise((resolve) => setTimeout(resolve, FIRST_LOADING_AFTER_MS + 50));
      observer.disconnect();
      expect(seen).toBe(false);
    });

    it("a Retry of the empty feed's fault holds the fault, then Loading… takes its place once 200ms late", async () => {
      const release = heldFirstPage([post("p1", "First")], true);
      renderWithProviders(<FeedView />);
      await screen.findByTestId(byNode("feed.fault"));
      fireEvent.click(screen.getByTestId(byNode("feed.fault.retry")));
      expect(screen.getByTestId(byNode("feed.fault"))).toBeInTheDocument();
      expect(screen.queryByTestId(byNode("feed.loading"))).toBeNull();
      expect(await screen.findByTestId(byNode("feed.loading"), {}, { timeout: 1000 })).toHaveTextContent("Loading…");
      expect(screen.queryByTestId(byNode("feed.fault"))).toBeNull();
      release();
      await screen.findByTestId(byNode("feed.card", "p1"));
      expect(screen.queryByTestId(byNode("feed.loading"))).toBeNull();
    });
  });

  // Feed.md:13 ALWAYS the feed's own lines, its wait, its faults and its empty
  // line, stand below every head card ... in the posts' place (jakob
  // 2026-11-30, 16e; `FeedFirstPage` draws every line under the head cards).
  describe("the feed's own lines stand below the head cards (Feed.md:13)", () => {
    // One object: `useSyncExternalStore` reads a new snapshot as a change.
    const applying: RegistrationProgress = {
      kind: "awaitingApproval",
      emailVerified: false,
      keyAttached: true,
      keyOnDevice: true,
    };
    const applicantFlow: RegistrationFlow = {
      progress: () => applying,
      subscribe: () => () => {},
      ensureAdvancing: () => {},
      consumeLanded: () => false,
      reset: () => {},
    };

    function renderApplicant() {
      server.use(meHandler("APPLICANT"));
      return renderWithProviders(<FeedView store={fakeIdentityStore()} />, {
        store: signedInStore(),
        flow: applicantFlow,
      });
    }

    /** Each head in turn stands before `line`, which stands in the list. */
    function expectBelow(line: HTMLElement, heads: readonly HTMLElement[]) {
      expect(screen.getByTestId("feed-list")).toContainElement(line);
      for (const head of heads) {
        expect(head.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
    }

    it("the sidecar and the registry rule it", () => {
      expect(lawOf("Feed")).toContain(
        "ALWAYS the feed's own lines, its wait, its faults and its empty line, stand below every head card, the security notice, the applicant's cards, the vouch card, a notice card and feed.didntSign, in the posts' place",
      );
      const registry = JSON.parse(
        readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
      ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
      expect(Object.keys(registry.screens.Feed!.nodes)).toEqual(
        expect.arrayContaining(["feed.loading", "feed.fault", "feed.fault.retry", "feed.refreshFault", "feed.empty"]),
      );
    });

    it("Loading… stands under the applicant's cards, never above them", async () => {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      server.use(...rankedFeed([post("p1", "First")], feedReads(), { holdWindow: (call) => (call === 1 ? held : undefined) }));
      renderApplicant();
      const loading = await screen.findByTestId(byNode("feed.loading"), {}, { timeout: 1000 });
      const verify = await screen.findByTestId("feed.verifyCard");
      expectBelow(loading, [
        screen.getByTestId("feed-security-notice"),
        screen.getByTestId("feed-applicant-cards"),
        verify,
      ]);
      act(() => release());
      await screen.findByTestId(byNode("feed.card", "p1"));
    });

    it("the first page's fault stands under the applicant's cards", async () => {
      server.use(gqlLink.query("FeedRanking", () => HttpResponse.error()));
      renderApplicant();
      const fault = await screen.findByTestId(byNode("feed.fault"));
      const verify = await screen.findByTestId("feed.verifyCard");
      expectBelow(fault, [
        screen.getByTestId("feed-security-notice"),
        screen.getByTestId("feed-applicant-cards"),
        verify,
      ]);
    });

    it("the empty line stands under the did-not-land card", async () => {
      await raiseExpiredCard("acct-1", "post", Date.now());
      server.use(...rankedFeed([]), meHandler());
      renderWithProviders(<FeedView />, { store: signedInStore() });
      const empty = await screen.findByTestId(byNode("feed.empty"));
      expect(empty).toHaveTextContent(/^Nothing here yet — write the first post\.$/);
      expectBelow(empty, [screen.getByTestId("feed-security-notice"), await screen.findByTestId("compose-expired")]);
    });
  });

  // Feed.md:31 ALWAYS feed.empty reads Nothing here yet. GIVEN the reader is an
  // applicant, who cannot post; ApplicantFeed.md:19 the line alone.
  describe("an applicant's empty feed (Feed.md:31, ApplicantFeed.md:19)", () => {
    it("the sidecars rule it", () => {
      expect(lawOf("Feed")).toContain("ALWAYS feed.empty reads Nothing here yet. GIVEN the reader is an applicant, who cannot post");
      expect(lawOf("ApplicantFeed")).toContain(
        "ALWAYS feed.empty reads Nothing here yet., the line alone, GIVEN the feed's first page holds nothing and the seen tail admits no row",
      );
    });

    it("reads Nothing here yet. alone, never asking an applicant for a post", async () => {
      settleReaderState("APPLICANT");
      server.use(...rankedFeed([]), meHandler("APPLICANT"));
      renderWithProviders(<FeedView />, { store: signedInStore() });
      const empty = await screen.findByTestId(byNode("feed.empty"));
      expect(empty).toHaveTextContent(/^Nothing here yet\.$/);
      expect(empty).not.toHaveTextContent("write the first post");
      expect(within(empty).queryByRole("button")).toBeNull();
      expect(within(empty).queryByRole("link")).toBeNull();
    });

    it("a member's empty feed still asks for the first post", async () => {
      settleReaderState("MEMBER");
      server.use(...rankedFeed([]), meHandler());
      renderWithProviders(<FeedView />, { store: signedInStore() });
      expect(await screen.findByTestId(byNode("feed.empty"))).toHaveTextContent(
        /^Nothing here yet — write the first post\.$/,
      );
    });

    it("the line follows the reader's state when it settles to applicant after the feed stood", async () => {
      server.use(...rankedFeed([]), meHandler("APPLICANT"));
      renderWithProviders(<FeedView />, { store: signedInStore() });
      const empty = await screen.findByTestId(byNode("feed.empty"));
      act(() => settleReaderState("APPLICANT"));
      expect(empty).toHaveTextContent(/^Nothing here yet\.$/);
    });
  });

  it("a retried next page that arrives takes the row away and stands its posts", async () => {
    server.use(...rankedFeed(posts(25), feedReads(), { failWindow: (call) => call === 2 }));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    intersect(true);
    await screen.findByTestId(byNode("feed.moreFault"));
    fireEvent.click(screen.getByTestId(byNode("feed.moreFault.retry")));
    expect(await screen.findByTestId(byNode("feed.card", "p21"))).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("feed.moreFault"))).not.toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
  });
});

// THE RANKED FEED'S DATA PATH (ranked-feed packet §4.12, §14.3; RF-5): one
// ranking held, the list derived from it on the device, re-derived without a
// ranking whenever only device axes change. Test names are the packet's.
describe("FeedView's ranked data path", () => {
  beforeEach(() => {
    resetSeenQueueForTests();
    window.localStorage.clear();
    searchParams = new URLSearchParams();
    forgetFeed();
  });

  const marked: unknown[] = [];
  const markSeenOk = gqlLink.mutation("MarkSeen", ({ variables }) => {
    marked.push(variables.nodes);
    return HttpResponse.json({
      data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } },
    });
  });

  /** Cards on screen, in order — above the seen line and under it alike. */
  function cardIds(): string[] {
    return [...document.querySelectorAll("[data-scroll-anchor]")].map(
      (card) => card.getAttribute("data-scroll-anchor") ?? "",
    );
  }

  /** The cards drawn under `feed.seenSeparator`, in order. */
  function tailIds(): string[] {
    const separator = screen.queryByTestId("feed.seenSeparator");
    if (separator === null) return [];
    const tail: string[] = [];
    for (let row = separator.nextElementSibling; row !== null; row = row.nextElementSibling) {
      const id = row.getAttribute("data-scroll-anchor");
      if (id !== null) tail.push(id);
    }
    return tail;
  }

  it("the_feed_ranks_once_per_open", async () => {
    const reads = feedReads();
    server.use(...rankedFeed([post("p1", "First"), post("p2", "Second")], reads));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p2"));
    expect(cardIds()).toEqual(["p1", "p2"]);
    // The guest ranks the genesis vantage their band names (CD-5).
    expect(reads.ranks).toEqual(["genesis-id"]);
  });

  it("a_borrowing_reader_ranks_the_lenders_view", async () => {
    const reads = feedReads();
    server.use(
      ...rankedFeed([post("p1", "First")], reads),
      meHandler("APPLICANT"),
      borrowedViewHandler({ id: "inv-1", handle: "mira", displayName: "Mira Voss" }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p1"));
    expect(reads.ranks).toEqual(["inv-1"]);
  });

  it("ranks the reader's own view once nothing is borrowed", async () => {
    const reads = feedReads();
    server.use(
      ...rankedFeed([post("p1", "First")], reads),
      meHandler(),
      borrowedViewHandler(null),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p1"));
    expect(reads.ranks).toEqual(["acct-1"]);
  });

  it("newest_never_reads_the_global_posts_listing", async () => {
    const listing = vi.fn();
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second")]),
      gqlLink.query("Posts", () => {
        listing();
        return HttpResponse.error();
      }),
    );
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p2"));
    act(() => announceFeedDone({ ...FEED_FILTER_DEFAULT, order: "newest" }));
    await waitFor(() => expect(cardIds()).toEqual(["p1", "p2"]));
    expect(listing).not.toHaveBeenCalled();
  });

  // jakob's scenario (PR-48), under the seen tail (PR-80): fetch, scroll
  // Ranked until rows are seen, switch to Newest with a local Done — the newly
  // seen rows stand under the separator, and nothing was asked of the ranker.
  it("a_switch_to_newest_stands_what_ranked_scrolling_made_seen_under_the_separator", async () => {
    const reads = feedReads();
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second"), post("p3", "Third")], reads),
      meHandler(),
      borrowedViewHandler(null),
      markSeenOk,
    );
    marked.length = 0;
    const { unmount } = renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p3"));
    const [first, second] = ["p1", "p2"].map(
      (id) => document.querySelector(`[data-seen-id="${id}"]`) as HTMLElement,
    );
    await whenObserved(first, second);
    act(() =>
      intersectEach([
        { target: first, ratio: 1 },
        { target: second, ratio: 1 },
      ]),
    );
    // W-6: scrolling never moves the rows under the reader, nor raises the line.
    expect(cardIds()).toEqual(["p1", "p2", "p3"]);
    expect(screen.queryByTestId("feed.seenSeparator")).not.toBeInTheDocument();

    act(() => announceFeedDone({ ...FEED_FILTER_DEFAULT, order: "newest" }));
    await waitFor(() => expect(cardIds()).toEqual(["p3", "p1", "p2"]));
    expect(tailIds()).toEqual(["p1", "p2"]);
    expect(reads.ranks).toHaveLength(1);
    // p3 was hydrated with the first window: the re-derive asked for nothing.
    expect(reads.windows).toHaveLength(1);
    // The list leaving sends the seeing — inside this test, while its
    // handler is still the one answering.
    unmount();
    await waitFor(() => expect(marked).toEqual([["p1", "p2"]]));
  });

  it("done_with_only_device_side_changes_never_ranks_and_rederives", async () => {
    const reads = feedReads();
    server.use(
      gqlLink.query("FeedRanking", ({ variables }) => {
        reads.ranks.push(variables.viewer as string);
        return HttpResponse.json({
          data: {
            feedRanking: {
              __typename: "FeedRanking",
              asOfEpoch: 4,
              entries: [
                { __typename: "FeedEntry", targetId: "p1", kind: "POST", score: 0.9, mark: "FOR", newestIndex: 1 },
                { __typename: "FeedEntry", targetId: "p2", kind: "POST", score: 0.5, mark: null, newestIndex: 0 },
              ],
              settling: [],
            },
          },
        });
      }),
      gqlLink.query("Feed", ({ variables }) => {
        reads.windows.push(variables.orderedIds as string[]);
        return HttpResponse.json({
          data: windowOf([post("p1", "First"), post("p2", "Second")], variables.orderedIds as string[]),
        });
      }),
    );
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p2"));
    expect(cardIds()).toEqual(["p1", "p2"]);

    act(() => announceFeedDone({ ...FEED_FILTER_DEFAULT, order: "newest" }));
    await waitFor(() => expect(cardIds()).toEqual(["p2", "p1"]));
    act(() =>
      announceFeedDone({ ...FEED_FILTER_DEFAULT, order: "newest", people: "yourPeople", peopleSign: "for" }),
    );
    await waitFor(() => expect(cardIds()).toEqual(["p1"]));
    expect(reads.ranks).toHaveLength(1);
  });

  it("done_with_a_kinds_or_topic_change_ranks_once", async () => {
    const reads = feedReads();
    const kinds: unknown[] = [];
    // First in the list, so it answers before the shared handler would.
    server.use(
      gqlLink.query("FeedRanking", ({ variables }) => {
        reads.ranks.push(variables.viewer as string);
        kinds.push(variables.kinds);
        return HttpResponse.json({ data: rankingOf([post("p1", "First")]) });
      }),
      ...rankedFeed([post("p1", "First")], reads),
    );
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    act(() => announceFeedDone({ ...FEED_FILTER_DEFAULT, kinds: ["posts", "comments"] }));
    await waitFor(() => expect(reads.ranks).toHaveLength(2));
    expect(kinds).toEqual([["POST"], ["POST", "COMMENT"]]);
  });

  it("every_kind_off_shows_the_empty_state_and_never_ranks", async () => {
    const reads = feedReads();
    server.use(...rankedFeed([post("p1", "First")], reads));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    act(() => announceFeedDone({ ...FEED_FILTER_DEFAULT, kinds: [] }));
    // FeedNothing.md:5 — the empty state that says everything is switched off.
    expect(await screen.findByTestId(byNode("feed.nothing"))).toBeInTheDocument();
    expect(reads.ranks).toHaveLength(1);
  });

  it("a_failed_refresh_keeps_the_held_snapshot", async () => {
    let ranks = 0;
    server.use(
      gqlLink.query("FeedRanking", () => {
        ranks += 1;
        return ranks === 1
          ? HttpResponse.json({ data: rankingOf([post("p1", "First")]) })
          : HttpResponse.error();
      }),
      gqlLink.query("Feed", ({ variables }) =>
        HttpResponse.json({ data: windowOf([post("p1", "First")], variables.orderedIds as string[]) }),
      ),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <FeedView store={fakeIdentityStore()} />
      </ScrollHostProvider>,
    );
    await screen.findByTestId(byNode("feed.card", "p1"));
    pullsAtTop(scroller, PULL_THRESHOLD);
    expect(await screen.findByTestId("feed-transport-error")).toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
    // Feed.md:21 — the same line, never `posts`, with feed.refreshFault.retry.
    expect(lawOf("Feed")).toContain(`reading ${FEED_FAULT_LAW} with feed.refreshFault.retry`);
    const fault = screen.getByTestId(byNode("feed.refreshFault"));
    expect(fault).toHaveTextContent(FEED_FAULT_LAW);
    expect(fault.textContent).not.toMatch(/posts/i);
    expect(within(fault).getByTestId(byNode("feed.refreshFault.retry"))).toHaveTextContent("Retry");
    expect(screen.queryByTestId(byNode("feed.fault"))).toBeNull();
    // Directly above the first post (Feed.md:21): the list's row before it.
    expect(fault.closest("li")?.nextElementSibling).toContainElement(screen.getByTestId(byNode("feed.card", "p1")));
    scroller.remove();
  });

  // PR-55 (i): a fully-closed app reopened ranks again on its first feed view.
  // On the web a cold start is a new page load, which starts with no memory.
  it("a_cold_start_always_refetches_the_ranking", async () => {
    const reads = feedReads();
    server.use(...rankedFeed([post("p1", "First")], reads));
    const before = renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    before.unmount();
    // The page load ends.
    forgetFeed();

    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p1"));
    await waitFor(() => expect(reads.ranks).toHaveLength(2));
  });

  // PR-55 (ii): a backgrounded app returns in the state it was left in,
  // however long the absence — nothing ranks, nothing moves.
  it("a_return_from_background_keeps_the_held_feed_unfetched", async () => {
    const reads = feedReads();
    server.use(...rankedFeed([post("p1", "First"), post("p2", "Second")], reads));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p2"));

    act(() => setsPageVisibility("hidden"));
    act(() => {
      setsPageVisibility("visible");
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("pageshow"));
    });
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(reads.ranks).toHaveLength(1);
    expect(reads.windows).toHaveLength(1);
    expect(cardIds()).toEqual(["p1", "p2"]);
    expect(screen.queryByTestId(byNode("feed.loading"))).not.toBeInTheDocument();
  });

  // §4.3: the record is the reader's, on the reader's device — a borrowing
  // applicant's own seeing forms the tail of the lender's ranking.
  it("a_borrowing_readers_own_seeing_forms_the_tail_of_the_lenders_ranking", async () => {
    await seenRecord.use("acct-1");
    await seenRecord.add("acct-1", ["p1"]);
    const reads = feedReads();
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second")], reads),
      meHandler("APPLICANT"),
      borrowedViewHandler({ id: "inv-1", handle: "mira", displayName: "Mira Voss" }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p2"));
    expect(reads.ranks).toEqual(["inv-1"]);
    expect(cardIds()).toEqual(["p2", "p1"]);
    expect(tailIds()).toEqual(["p1"]);
  });

  it("a_session_less_reader_cuts_nothing_for_seen", async () => {
    await seenRecord.use("acct-1");
    await seenRecord.add("acct-1", ["p1"]);
    server.use(...rankedFeed([post("p1", "First"), post("p2", "Second")]));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card", "p2"));
    expect(cardIds()).toEqual(["p1", "p2"]);
    expect(screen.queryByTestId("feed.seenSeparator")).not.toBeInTheDocument();
  });

  it("a_restart_keeps_the_devices_seen_record", async () => {
    // A seeing from before the restart, already on disk under the account.
    await seenRecord.add("acct-1", ["p1"]);
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second")]),
      meHandler(),
      borrowedViewHandler(null),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p2"));
    expect(cardIds()).toEqual(["p2", "p1"]);
    expect(tailIds()).toEqual(["p1"]);
  });

  // THE SEEN TAIL (PR-80; FeedSeenTail.md, ranked-feed packet §21). The
  // separator stands under the last unseen card and reads Already seen.
  it("the_separator_stands_under_the_last_unseen_card", async () => {
    await seenRecord.add("acct-1", ["p1"]);
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second"), post("p3", "Third")]),
      meHandler(),
      borrowedViewHandler(null),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const separator = await screen.findByTestId("feed.seenSeparator");
    expect(screen.getByTestId("feed.seenSeparator.label")).toHaveTextContent("Already seen");
    expect(separator.previousElementSibling?.getAttribute("data-scroll-anchor")).toBe("p3");
    expect(tailIds()).toEqual(["p1"]);
    // The separator carries no control.
    expect(separator.querySelector("button, a, [role='button']")).toBeNull();
  });

  // PR-80's named device test: the reader scrolls and reads the cards under
  // the separator, and NEVER anything is recorded — only the card above the
  // line goes out when the list leaves.
  it("reading_the_tail_records_nothing", async () => {
    await seenRecord.add("acct-1", ["p1"]);
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second")]),
      meHandler(),
      borrowedViewHandler(null),
      markSeenOk,
    );
    marked.length = 0;
    const { unmount } = renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId("feed.seenSeparator");
    expect(tailIds()).toEqual(["p1"]);
    // The tail card never names itself to the seen tracker.
    const tailCard = document.querySelector('[data-scroll-anchor="p1"]') as HTMLElement;
    expect(tailCard.hasAttribute("data-seen-id")).toBe(false);
    const unseen = document.querySelector('[data-seen-id="p2"]') as HTMLElement;
    await whenObserved(unseen);
    act(() => intersectEach([{ target: unseen, ratio: 1 }]));
    unmount();
    await waitFor(() => expect(marked).toEqual([["p2"]]));
  });

  // PR-80's named device test: nothing the filter admits is unseen, and it
  // admits seen rows — the feed opens at the separator, the seen cards under
  // it, and the empty state never stands.
  it("nothing_unseen_opens_the_feed_at_the_separator", async () => {
    await seenRecord.add("acct-1", ["p1", "p2"]);
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second")]),
      meHandler(),
      borrowedViewHandler(null),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId("feed.seenSeparator");
    expect(tailIds()).toEqual(["p1", "p2"]);
    expect(cardIds()).toEqual(["p1", "p2"]);
    expect(screen.queryByTestId(byNode("feed.empty"))).not.toBeInTheDocument();
  });

  // PR-83's named device test (jakob, seam 199: "seen list is
  // placement-only"): Show what you've already seen is a pure device
  // re-partition of the held answer — never a fetch, never a re-sort. The held
  // order m z a (newest z a m) disagrees with every sort the device could
  // reach for — by id a m z, by score z a m — and each toggle reads that held
  // permutation, split or whole.
  it("toggling_show_seen_re_partitions_without_a_fetch_or_a_sort", async () => {
    await seenRecord.add("acct-1", ["z"]);
    const reads = feedReads();
    const nodes = [post("m", "Em"), post("z", "Zed"), post("a", "Ay")];
    server.use(
      gqlLink.query("FeedRanking", ({ variables }) => {
        reads.ranks.push(variables.viewer as string);
        return HttpResponse.json({
          data: {
            feedRanking: {
              __typename: "FeedRanking",
              asOfEpoch: 4,
              entries: [
                { __typename: "FeedEntry", targetId: "m", kind: "POST", score: 0.1, mark: null, newestIndex: 2 },
                { __typename: "FeedEntry", targetId: "z", kind: "POST", score: 0.9, mark: null, newestIndex: 0 },
                { __typename: "FeedEntry", targetId: "a", kind: "POST", score: 0.5, mark: null, newestIndex: 1 },
              ],
              settling: [],
            },
          },
        });
      }),
      gqlLink.query("Feed", ({ variables }) => {
        reads.windows.push(variables.orderedIds as string[]);
        return HttpResponse.json({ data: windowOf(nodes, variables.orderedIds as string[]) });
      }),
      meHandler(),
      borrowedViewHandler(null),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId("feed.seenSeparator");
    expect(cardIds()).toEqual(["m", "a", "z"]);
    expect(tailIds()).toEqual(["z"]);

    act(() => announceFeedDone({ ...FEED_FILTER_DEFAULT, seen: true }));
    await waitFor(() => expect(cardIds()).toEqual(["m", "z", "a"]));
    expect(screen.queryByTestId("feed.seenSeparator")).not.toBeInTheDocument();

    act(() => announceFeedDone({ ...FEED_FILTER_DEFAULT, seen: false }));
    await waitFor(() => expect(tailIds()).toEqual(["z"]));
    expect(cardIds()).toEqual(["m", "a", "z"]);

    act(() => announceFeedDone({ ...FEED_FILTER_DEFAULT, order: "newest", seen: true }));
    await waitFor(() => expect(cardIds()).toEqual(["z", "a", "m"]));
    act(() => announceFeedDone({ ...FEED_FILTER_DEFAULT, order: "newest", seen: false }));
    await waitFor(() => expect(cardIds()).toEqual(["a", "m", "z"]));
    expect(tailIds()).toEqual(["z"]);

    // One ranking, the open's — and one window: the toggles re-read the rows
    // already hydrated and asked the wire for nothing.
    expect(reads.ranks).toHaveLength(1);
    expect(reads.windows).toHaveLength(1);
  });

  // Toggle on: one list, the seen cards ranked in among the rest, no separator.
  it("show_seen_on_stands_one_list_with_no_separator", async () => {
    await seenRecord.add("acct-1", ["p1"]);
    server.use(
      ...rankedFeed([post("p1", "First"), post("p2", "Second")]),
      meHandler(),
      borrowedViewHandler(null),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId("feed.seenSeparator");
    act(() => announceFeedDone({ ...FEED_FILTER_DEFAULT, seen: true }));
    await waitFor(() => expect(cardIds()).toEqual(["p1", "p2"]));
    expect(screen.queryByTestId("feed.seenSeparator")).not.toBeInTheDocument();
  });
});

// THE SEEN TRACKER RIDES THE FEED LIST (History.md:5; `seen-tracker.ts`): a
// post wholly on screen joins History as itself — its id alone, never its
// author's or its tags' — and the list leaving the screen sends it.
describe("FeedView's seen tracker", () => {
  beforeEach(() => {
    resetSeenQueueForTests();
    window.localStorage.clear();
    searchParams = new URLSearchParams();
    forgetFeed();
  });

  it("marks a post seen once it stands wholly in view, and nothing else", async () => {
    const marked: unknown[] = [];
    server.use(
      ...rankedFeed([post("p1", "First", false, [topicClaim("salt")]), post("p2", "Second")]),
      meHandler(),
      gqlLink.mutation("MarkSeen", ({ variables }) => {
        marked.push(variables.nodes);
        return HttpResponse.json({
          data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } },
        });
      }),
    );
    const { unmount } = renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p2"));
    const [first, second] = ["p1", "p2"].map(
      (id) => document.querySelector(`[data-seen-id="${id}"]`) as HTMLElement,
    );
    await whenObserved(first, second);
    intersectEach([
      { target: first, ratio: 1 },
      { target: second, ratio: 0.5 },
    ]);
    unmount();
    await waitFor(() => expect(marked).toEqual([["p1"]]));
  });

  // History.md:7 — "the reader's own posts and comments join History as
  // anything else does" (finding 1.3.15). The trace: an own card, landed or
  // still settling, wholly in view in the tracked list, is queued and sent like
  // any other card.
  it.each([
    ["landed", false],
    ["settling", true],
  ])("queues and sends the reader's own %s post once it stands wholly in view", async (_, pending) => {
    const marked: unknown[] = [];
    const own = {
      ...post("p-own", "Mine", pending),
      author: {
        __typename: "User",
        id: "acct-1",
        handle: "ada",
        displayName: { __typename: "ModeratedText", value: null },
        avatar: null,
      },
    };
    server.use(
      ...rankedFeed([own, post("p2", "Theirs")]),
      meHandler(),
      gqlLink.mutation("MarkSeen", ({ variables }) => {
        marked.push(variables.nodes);
        return HttpResponse.json({
          data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } },
        });
      }),
    );
    const { unmount } = renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p2"));
    const [mine, theirs] = ["p-own", "p2"].map(
      (id) => document.querySelector(`[data-seen-id="${id}"]`) as HTMLElement,
    );
    expect(mine).not.toBeNull();
    await whenObserved(mine, theirs);
    intersectEach([
      { target: mine, ratio: 1 },
      { target: theirs, ratio: 1 },
    ]);
    unmount();
    await waitFor(() => expect(marked).toEqual([["p-own", "p2"]]));
  });
});

// THE STREAM ON THE FEED IT NARROWS (Reel.md:3; ranked-feed-api §4.12 BD-4):
// a portrait clip's tap opens the stream over the derived list as drawn, in
// its order, and asks the relay for nothing more.
describe("FeedView's stream door (RL-1)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    searchParams = new URLSearchParams();
    forgetFeed();
  });

  const clip = (id: string, ratio: string) => ({
    ...post(id, `Clip ${id}`),
    attachments: [
      {
        __typename: "MediaAttachment",
        id: `m-${id}`,
        url: `https://media.test/${id}.mp4`,
        altText: null,
        status: "NORMAL",
        mimeType: "video/mp4",
        options: { __typename: "MediaOptions", aspectRatio: ratio, durationMs: 12_000 },
        coverMedia: null,
        coverTaken: false,
      },
    ],
  });

  it("a portrait clip's tap opens the stream over the feed's derived list, narrowed in order, never ranking again", async () => {
    const { forgetStream, heldStream, streamBack } = await import("@/lib/reel/stream-session");
    forgetStream();
    const reads = feedReads();
    server.use(...rankedFeed([clip("c1", "9:16"), clip("w1", "16:9"), post("t1", "Words"), clip("c2", "4:5")], reads));
    renderWithProviders(<FeedView />);
    await screen.findByTestId(byNode("feed.card.media.frame", "c2/1"), undefined, { timeout: 5000 });
    const door = screen.getByTestId("feed-post-c2-stream-link");
    expect(door).toHaveAttribute("href", "/reel/c2");
    expect(screen.queryByTestId("feed-post-w1-stream-link")).toBeNull();
    expect(screen.getByTestId("feed-post-w1-link")).toHaveAttribute("href", "/posts/w1");
    const ranks = reads.ranks.length;
    fireEvent.click(door);
    const stream = heldStream();
    expect(stream?.snapshot.clips.map((row) => row.id)).toEqual(["c1", "c2"]);
    expect(stream?.snapshot.index).toBe(1);
    expect(streamBack(stream!.snapshot.origin)).toEqual({ href: "/feed", label: "Back to feed" });
    expect(reads.ranks.length).toBe(ranks);
    forgetStream();
  });
});

// ProfileEdit.md:109, ComposeExpired.md:13, :15: a taken profile change that
// never lands arrives in the feed as the did-not-land card of its family,
// read off the waiting write's own `stagedWrite` as the feed opens.
describe("a profile change that did not land", () => {
  const stagedWriteIs = (state: string | null) =>
    gqlLink.query("StagedWrite", ({ variables }) =>
      HttpResponse.json({
        data: {
          stagedWrite:
            state === null
              ? null
              : {
                  __typename: "StagedWrite",
                  id: variables.id,
                  state,
                  carried: false,
                  family: "REGISTRATION",
                  canonicalProposal: "AA==",
                  verifiedAct: null,
                  record: null,
                },
        },
      }),
    );

  beforeEach(() => {
    window.localStorage.removeItem("cogra.profileChangeFate.acct-1");
    searchParams = new URLSearchParams();
  });

  it.each([
    ["EXPIRED", "EXPIRED"],
    ["reaped", null],
  ])("stands the profile family's notice when its write comes back %s, and Dismiss takes it away", async (_, state) => {
    server.use(...rankedFeed([post("p1", "First")]), meHandler(), stagedWriteIs(state));
    profileChangeFates.watch("acct-1", ["w-profile"]);
    renderWithProviders(<FeedView />, { store: signedInStore() });

    const card = await screen.findByTestId("compose-expired-profile");
    expect(within(card).getByRole("heading", { name: "Your profile change didn't land" })).toBeInTheDocument();
    expect(card).toHaveTextContent("Your profile change couldn't finish settling. Nothing was signed.");
    // The post family is not raised by it.
    expect(screen.queryByTestId("compose-expired")).not.toBeInTheDocument();
    // In the list, above the posts.
    const list = screen.getByTestId("feed-list");
    const first = await screen.findByTestId(byNode("feed.card", "p1"));
    expect(card.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(list).toContainElement(card);

    fireEvent.click(within(card).getByTestId(byNode("feed.didntLand.dismiss")));
    await waitFor(() => expect(screen.queryByTestId("compose-expired-profile")).not.toBeInTheDocument());
    expect(window.localStorage.getItem("cogra.profileChangeFate.acct-1")).toBeNull();
    // The card lived in the sealed cards' store, and its Dismiss empties it there.
    await waitFor(async () => expect(await readExpiredCards("acct-1")).toEqual([]));
  });

  it.each(["RELAYING", "LANDED"])("stands nothing while its write reads %s", async (state) => {
    let asked = 0;
    server.use(
      ...rankedFeed([post("p1", "First")]),
      meHandler(),
      gqlLink.query("StagedWrite", ({ variables }) => {
        asked += 1;
        return HttpResponse.json({
          data: {
            stagedWrite: {
              __typename: "StagedWrite",
              id: variables.id,
              state,
              carried: false,
              family: "REGISTRATION",
              canonicalProposal: "AA==",
              verifiedAct: null,
              record: null,
            },
          },
        });
      }),
    );
    profileChangeFates.watch("acct-1", ["w-profile"]);
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p1"));
    await waitFor(() => expect(asked).toBe(1));
    expect(screen.queryByTestId("compose-expired-profile")).not.toBeInTheDocument();
  });

  it("asks nothing when no profile change waits", async () => {
    const asked = vi.fn();
    server.use(
      ...rankedFeed([post("p1", "First")]),
      meHandler(),
      gqlLink.query("StagedWrite", () => {
        asked();
        return HttpResponse.json({ data: { stagedWrite: null } });
      }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p1"));
    expect(asked).not.toHaveBeenCalled();
    expect(screen.queryByTestId("compose-expired-profile")).not.toBeInTheDocument();
  });

  it("stands both families together when a post and a profile change did not land", async () => {
    await raiseExpiredCard("acct-1", "post", 1_000);
    server.use(...rankedFeed([post("p1", "First")]), meHandler(), stagedWriteIs("EXPIRED"));
    profileChangeFates.watch("acct-1", ["w-profile"]);
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const profile = await screen.findByTestId("compose-expired-profile");
    const postNotice = screen.getByTestId("compose-expired");
    expect(within(postNotice).getByRole("heading", { name: "Your post didn't land" })).toBeInTheDocument();
    // The profile change's card arrived as this feed opened: the newer, above.
    expect(profile.compareDocumentPosition(postNotice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(profile).getByTestId(byNode("feed.didntLand.dismiss")));
    await waitFor(() => expect(screen.queryByTestId("compose-expired-profile")).not.toBeInTheDocument());
    expect(screen.getByTestId("compose-expired")).toBeInTheDocument();
  });

  // ComposeExpired.md:19 ALWAYS the did-not-land cards stand newest first, as
  // the rows on DidntSign stand, GIVEN two or more stand at once (jakob
  // 2026-12-04, question 13).
  describe("newest first (ComposeExpired.md:19)", () => {
    it("the sidecar rules it", () => {
      expect(
        readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "behavior", "ComposeExpired.md"), "utf8"),
      ).toContain(
        "ALWAYS the did-not-land cards stand newest first, as the rows on DidntSign stand, GIVEN two or more stand at once (jakob 2026-12-04, question 13)",
      );
    });

    // An earlier build carried the post's card in the address and the profile
    // change's in localStorage: both move into the cards' store once, arrival kept.
    it("a profile change that did not land after the post stands above the post's card", async () => {
      searchParams = new URLSearchParams("compose=expired&at=1000");
      server.use(...rankedFeed([post("p1", "First")]), meHandler());
      window.localStorage.setItem(
        "cogra.profileChangeFate.acct-1",
        JSON.stringify({ watching: [], expiredAt: 2000 }),
      );
      renderWithProviders(<FeedView />, { store: signedInStore() });
      const profile = await screen.findByTestId("compose-expired-profile");
      const postNotice = screen.getByTestId("compose-expired");
      expect(profile.compareDocumentPosition(postNotice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(replace).toHaveBeenCalledWith("/feed", { scroll: false });
      await waitFor(async () =>
        expect((await readExpiredCards("acct-1")).map((card) => [card.kind, card.at]).sort()).toEqual([
          ["post", 1000],
          ["profileChange", 2000],
        ]),
      );
      await waitFor(() => expect(window.localStorage.getItem("cogra.profileChangeFate.acct-1")).toBeNull());
    });

    it("a post that did not land after the profile change stands above the profile's card", async () => {
      await raiseExpiredCard("acct-1", "post", 3000);
      server.use(...rankedFeed([post("p1", "First")]), meHandler());
      window.localStorage.setItem(
        "cogra.profileChangeFate.acct-1",
        JSON.stringify({ watching: [], expiredAt: 2000 }),
      );
      renderWithProviders(<FeedView />, { store: signedInStore() });
      const profile = await screen.findByTestId("compose-expired-profile");
      const postNotice = screen.getByTestId("compose-expired");
      expect(postNotice.compareDocumentPosition(profile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  // ComposeExpired.md:11, :23: the post's card stands through a reload until
  // its Dismiss, the account's own, kept where the lock seals the rows.
  it("compose_expired_md_11_the_post_card_stands_through_a_reload_until_its_dismiss", async () => {
    await raiseExpiredCard("acct-1", "post", 1_000);
    server.use(...rankedFeed([post("p1", "First")]), meHandler());
    const first = renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId("compose-expired");
    first.unmount();
    // A reload: nothing held in memory, the store read afresh.
    resetExpiredCardsForTests();
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const card = await screen.findByTestId("compose-expired");
    fireEvent.click(within(card).getByTestId(byNode("feed.didntLand.dismiss")));
    await waitFor(() => expect(screen.queryByTestId("compose-expired")).toBeNull());
    await waitFor(async () => expect(await readExpiredCards("acct-1")).toEqual([]));
  });

  it("compose_expired_md_23_another_account's_post_card_stands_not_on_this_feed", async () => {
    await raiseExpiredCard("acct-2", "post", 1_000);
    server.use(...rankedFeed([post("p1", "First")]), meHandler());
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p1"));
    expect(screen.queryByTestId("compose-expired")).toBeNull();
  });
});

// Feed.md:3-11, ApplicantFeed.md:3: the door to `Didn't sign` — the reader's
// own rows counted in the title, `Review` opening the page, the last head
// card, and no control that dismisses it (`didnt-sign/rows.ts`).
describe("the Didn't sign door card (Feed.md:3)", () => {
  const ROW: NewDidntSignRow = {
    kind: "opinion",
    name: "A post about rivers",
    mark: { kind: "cover", url: null },
    pressedAt: Date.now(),
    retry: { kind: "none" },
  };
  const staged = (writeId: string, kind: NewDidntSignRow["kind"] = "opinion"): NewDidntSignRow => ({
    ...ROW,
    kind,
    retry: { kind: "staged", writeIds: [writeId], expectation: { kind: "expectation", writes: [], netting: [] } },
  });
  const stagedWrites = (states: Record<string, string | null>, asked: string[] = []) =>
    gqlLink.query("StagedWrite", ({ variables }) => {
      asked.push(variables.id as string);
      const state = states[variables.id as string];
      return HttpResponse.json({
        data: {
          stagedWrite:
            state === null || state === undefined
              ? null
              : {
                  __typename: "StagedWrite",
                  id: variables.id,
                  state,
                  carried: false,
                  family: "STANCE",
                  canonicalProposal: "AA==",
                  verifiedAct: null,
                  record: null,
                },
        },
      });
    });

  beforeEach(() => {
    searchParams = new URLSearchParams();
    replace.mockReset();
    window.localStorage.removeItem("cogra.profileChangeFate.acct-1");
  });

  it("the sidecars and the registry name it", () => {
    expect(lawOf("Feed")).toContain(
      "ALWAYS feed.didntSign stands at the feed's head, titled 1 thing didn't sign. or {n} things didn't sign., GIVEN the Didn't sign page holds at least one row, and no control dismisses it",
    );
    expect(lawOf("Feed")).toContain(
      "ALWAYS feed.didntSign is the last of the head cards, after the security notice, the applicant's cards and the vouch card, directly above the feed's own lines and posts",
    );
    expect(lawOf("ApplicantFeed")).toContain(
      "ALWAYS feed.didntSign stands under the applicant's own cards, the last of the head cards, as on the member's feed",
    );
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    for (const board of ["Feed", "ApplicantFeed"]) {
      expect(Object.keys(registry.screens[board]!.nodes)).toEqual(
        expect.arrayContaining(["feed.didntSign", "feed.didntSign.title", "feed.didntSign.review"]),
      );
    }
  });

  it("stands nothing while no row stands", async () => {
    server.use(...rankedFeed([post("p1", "First")]), meHandler());
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p1"));
    expect(screen.queryByTestId(byNode("feed.didntSign"))).toBeNull();
  });

  it("reads 1 thing didn't sign. with Review opening the page, and no dismiss", async () => {
    await addDidntSignRow("acct-1", ROW);
    server.use(...rankedFeed([post("p1", "First")]), meHandler());
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const card = await screen.findByTestId(byNode("feed.didntSign"));
    expect(within(card).getByTestId(byNode("feed.didntSign.title"))).toHaveTextContent(/^1 thing didn't sign\.$/);
    expect(within(card).getByRole("heading", { name: "1 thing didn't sign." })).toBeInTheDocument();
    const review = within(card).getByTestId(byNode("feed.didntSign.review"));
    expect(review).toHaveTextContent(/^Review$/);
    expect(review).toHaveAttribute("href", "/didnt-sign");
    // Small and filled, `Open the draft`'s place (Feed.md:9).
    expect(review.className).toBe(buttonClassName({ size: "sm" }));
    // No control dismisses it: Review is its one control.
    expect(within(card).getAllByRole("link")).toHaveLength(1);
    expect(within(card).queryAllByRole("button")).toHaveLength(0);
  });

  it("counts every row: {n} things didn't sign.", async () => {
    await addDidntSignRow("acct-1", ROW);
    await addDidntSignRow("acct-1", ROW);
    await addDidntSignRow("acct-1", ROW);
    server.use(...rankedFeed([post("p1", "First")]), meHandler());
    renderWithProviders(<FeedView />, { store: signedInStore() });
    expect(await screen.findByTestId(byNode("feed.didntSign.title"))).toHaveTextContent(/^3 things didn't sign\.$/);
  });

  it("counts the reader's own rows alone: another account's stay hidden (SignOutConfirm.md:41)", async () => {
    await addDidntSignRow("acct-2", ROW);
    server.use(...rankedFeed([post("p1", "First")]), meHandler());
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p1"));
    expect(screen.queryByTestId(byNode("feed.didntSign"))).toBeNull();
  });

  it("stands no in-flight act: its wait stands where it lands, not here", async () => {
    await markDidntSignInFlight("acct-1", ROW);
    server.use(...rankedFeed([post("p1", "First")]), meHandler());
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p1"));
    expect(screen.queryByTestId(byNode("feed.didntSign"))).toBeNull();
  });

  it("is the last head card: under the security notice, the applicant's cards and the did-not-land card, over the posts", async () => {
    await raiseExpiredCard("acct-1", "post", Date.now());
    await addDidntSignRow("acct-1", ROW);
    server.use(...rankedFeed([post("p1", "First")]), meHandler());
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const card = await screen.findByTestId(byNode("feed.didntSign"));
    const first = await screen.findByTestId(byNode("feed.card", "p1"));
    for (const head of [
      screen.getByTestId("feed-security-notice"),
      screen.getByTestId("feed-applicant-cards"),
      screen.getByTestId("compose-expired"),
    ]) {
      expect(head.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(card.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("feed-list")).toContainElement(card);
  });

  it("goes when the last row leaves (Feed.md:11)", async () => {
    await addDidntSignRow("acct-1", staged("w-taken"));
    server.use(...rankedFeed([post("p1", "First")]), meHandler(), stagedWrites({ "w-taken": "RELAYING" }));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p1"));
    // The sweep reads the act taken: the row leaves, and the card with it.
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
    await waitFor(() => expect(screen.queryByTestId(byNode("feed.didntSign"))).toBeNull());
  });

  it("sweeps on open: a waiting row stays, an expired profile change becomes its did-not-land card", async () => {
    await addDidntSignRow("acct-1", staged("w-open"));
    await addDidntSignRow("acct-1", staged("w-gone", "profileChange"));
    const asked: string[] = [];
    server.use(
      ...rankedFeed([post("p1", "First")]),
      meHandler(),
      stagedWrites({ "w-open": "AWAITING_APPROVAL", "w-gone": "EXPIRED" }, asked),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId("compose-expired-profile");
    await waitFor(() => expect(screen.getByTestId(byNode("feed.didntSign.title"))).toHaveTextContent("1 thing didn't sign."));
    expect(asked.sort()).toEqual(["w-gone", "w-open"]);
    // The did-not-land card stands above the door card.
    const profile = screen.getByTestId("compose-expired-profile");
    const card = screen.getByTestId(byNode("feed.didntSign"));
    expect(profile.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("carries an expired post's row to the post's did-not-land card, as the wizard does", async () => {
    await addDidntSignRow("acct-1", staged("w-post", "post"));
    server.use(...rankedFeed([post("p1", "First")]), meHandler(), stagedWrites({ "w-post": null }));
    renderWithProviders(<FeedView />, { store: signedInStore() });
    // Into the post's own card, in the cards' store, never into the address.
    expect(await screen.findByTestId("compose-expired")).toBeInTheDocument();
    await waitFor(async () => expect((await readExpiredCards("acct-1")).map((card) => card.kind)).toEqual(["post"]));
    expect(replace).not.toHaveBeenCalled();
  });

  // A tab that holds no token asks its refresh first. Where that leaves it
  // without one of the reader's, the sweep has no word of any act: the null a
  // visitor is answered took the row, and with it the one way back to the act.
  describe("from a tab that holds no token", () => {
    /** Past every read the feed's opening starts, and the custody writes behind them. */
    async function opened() {
      await screen.findByTestId(byNode("feed.card", "p1"));
      await act(async () => {
        await settleFetches();
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
    }

    /** A profile change taken earlier, whose landing the feed asks after as it opens. */
    const WATCHED = JSON.stringify({ watching: [["w-taken"]] });

    it.each([
      ["gets no answer", refreshUnanswered],
      ["ends the session", refreshEnds],
    ])("keeps the row and raises no card where its refresh %s", async (_, refresh) => {
      window.localStorage.setItem("cogra.profileChangeFate.acct-1", WATCHED);
      await addDidntSignRow("acct-1", staged("w-1", "post"));
      const refreshed = vi.fn();
      server.use(...rankedFeed([post("p1", "First")]), meHandler(), stagedWrites({}), refresh(refreshed));
      renderWithProviders(<FeedView />, { store: tabWithoutToken() });
      await opened();
      expect(refreshed).toHaveBeenCalled();
      expect((await listDidntSignRows("acct-1")).map((row) => row.state)).toEqual(["failed"]);
      expect(await readExpiredCards("acct-1")).toEqual([]);
      expect(window.localStorage.getItem("cogra.profileChangeFate.acct-1")).toBe(WATCHED);
    });

    it("keeps the row where another account signs in while the refresh is out", async () => {
      await addDidntSignRow("acct-1", staged("w-1", "post"));
      const store = tabWithoutToken();
      server.use(...rankedFeed([post("p1", "First")]), meHandler(), stagedWrites({}), refreshOvertaken(store));
      renderWithProviders(<FeedView />, { store });
      await opened();
      expect(store.activeAccountId()).toBe("acct-2");
      expect(await listDidntSignRows("acct-1")).toHaveLength(1);
      expect(await readExpiredCards("acct-1")).toEqual([]);
    });
  });

  // The sweep asks one write after the other, and the account can change
  // between two of them: the next is asked with the new account's own live
  // token, whose null says nothing of the first account's act.
  it("keeps the rows the sweep had not asked after yet when another account signs in", async () => {
    await addDidntSignRow("acct-1", staged("w-second", "post"));
    await addDidntSignRow("acct-1", staged("w-first", "post"));
    const store = signedInStore();
    const asked: string[] = [];
    server.use(
      ...rankedFeed([post("p1", "First")]),
      meHandler(),
      gqlLink.query("StagedWrite", ({ variables }) => {
        asked.push(variables.id as string);
        store.save({ accessToken: "access-2", refreshToken: "refresh-2", accountId: "acct-2" });
        return HttpResponse.json({ data: { stagedWrite: null } });
      }),
    );
    renderWithProviders(<FeedView />, { store });
    await waitFor(() => expect(asked).toHaveLength(1));
    await act(async () => {
      await settleFetches();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(await listDidntSignRows("acct-1")).toHaveLength(2);
    expect(await readExpiredCards("acct-1")).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  it("asks the server nothing for a row with nothing staged, and keeps it inside its hour", async () => {
    const asked = vi.fn();
    await addDidntSignRow("acct-1", ROW);
    server.use(
      ...rankedFeed([post("p1", "First")]),
      meHandler(),
      gqlLink.query("StagedWrite", () => {
        asked();
        return HttpResponse.json({ data: { stagedWrite: null } });
      }),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.didntSign"));
    await screen.findByTestId(byNode("feed.card", "p1"));
    expect(asked).not.toHaveBeenCalled();
  });

  it("stands under the applicant's own cards on the applicant's feed (ApplicantFeed.md:3)", async () => {
    const applying: RegistrationProgress = {
      kind: "awaitingApproval",
      emailVerified: false,
      keyAttached: true,
      keyOnDevice: true,
    };
    const flow: RegistrationFlow = {
      progress: () => applying,
      subscribe: () => () => {},
      ensureAdvancing: () => {},
      consumeLanded: () => false,
      reset: () => {},
    };
    await addDidntSignRow("acct-1", ROW);
    server.use(...rankedFeed([post("p1", "First")]), meHandler("APPLICANT"));
    renderWithProviders(<FeedView store={fakeIdentityStore()} />, { store: signedInStore(), flow });
    const verify = await screen.findByTestId("feed.verifyCard");
    const card = await screen.findByTestId(byNode("feed.didntSign"));
    expect(screen.getByTestId("feed-applicant-cards")).toContainElement(verify);
    expect(verify.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card).toHaveTextContent("1 thing didn't sign.");
  });
});

// ComposeExpired.md:13, :17, :19 (round 88 lane D): another family's card on
// the feed, newest first beside the profile change's, until its Dismiss.
describe("another family's did-not-land card", () => {
  it("compose_expired_md_19_a_vouch_card_newer_than_the_profile_change_stands_above_it", async () => {
    resetExpiredCardsForTests();
    server.use(...rankedFeed([post("p1", "First")]), meHandler());
    window.localStorage.setItem("cogra.profileChangeFate.acct-1", JSON.stringify({ watching: [], expiredAt: 2000 }));
    window.localStorage.setItem(
      "cogra.didntLand.acct-1",
      JSON.stringify([{ id: "v1", kind: "vouch", name: "@rafa", at: 3000 }]),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    const vouch = await screen.findByTestId("compose-expired-vouch");
    expect(vouch).toHaveTextContent("Your vouch didn't land");
    const profile = screen.getByTestId("compose-expired-profile");
    expect(vouch.compareDocumentPosition(profile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(vouch).getByTestId(byNode("feed.didntLand.dismiss")));
    await waitFor(() => expect(screen.queryByTestId("compose-expired-vouch")).toBeNull());
    expect(window.localStorage.getItem("cogra.didntLand.acct-1")).toBeNull();
  });

  // ComposeExpired, KEY_RULES.didntLand (round 88 lane H, H4): each card and
  // every node in it is keyed by its place among the cards, newest first,
  // from 1, whatever the kinds: two of one kind are told apart.
  it("compose_expired_key_rule_the_cards_are_keyed_by_place_newest_first_two_of_a_kind_apart", async () => {
    resetExpiredCardsForTests();
    server.use(...rankedFeed([post("p1", "First")]), meHandler());
    window.localStorage.setItem("cogra.profileChangeFate.acct-1", JSON.stringify({ watching: [], expiredAt: 2000 }));
    window.localStorage.setItem(
      "cogra.didntLand.acct-1",
      JSON.stringify([
        { id: "v1", kind: "vouch", name: "@rafa", at: 1000 },
        { id: "v2", kind: "vouch", name: "@ada", at: 3000 },
      ]),
    );
    renderWithProviders(<FeedView />, { store: signedInStore() });
    await waitFor(() => expect(screen.getAllByTestId(byNode("feed.didntLand"))).toHaveLength(3));
    const cards = screen.getAllByTestId(byNode("feed.didntLand"));
    expect(cards.map((card) => card.getAttribute("data-testid-key"))).toEqual(["1", "2", "3"]);
    // Newest first: @ada's vouch, the profile change, @rafa's vouch.
    expect(cards[0]).toHaveTextContent("@ada");
    expect(cards[1]).toHaveTextContent("profile change");
    expect(cards[2]).toHaveTextContent("@rafa");
    // Every node inside a card wears its card's key.
    for (const [index, card] of cards.entries()) {
      for (const tail of ["title", "body", "dismiss"]) {
        expect(within(card).getByTestId(byNode(`feed.didntLand.${tail}`))).toHaveAttribute("data-testid-key", String(index + 1));
      }
    }
  });
});

// FeedLockLost.md:27-:35, given an account that can never sign again: its key
// went with a lock here AND the server holds no backup.
describe("the standing card of an account that can never sign again", () => {
  beforeEach(() => {
    window.localStorage.clear();
    searchParams = new URLSearchParams();
    push.mockClear();
    forgetFeed();
  });

  async function keylessFeed(backup: "none" | "one" | "failed", lost = true) {
    server.use(...rankedFeed([post("p1", "First")]), meHandler(), backupAnswers(backup));
    if (lost) loseTheLock("acct-1");
    renderWithProviders(<FeedView store={fakeIdentityStore({})} />, { store: signedInStore() });
    await screen.findByTestId(byNode("feed.card", "p1"));
  }
  const settled = () => act(() => settleFetches());

  it("says it under the notice, in the drawn words, with Delete account alone", async () => {
    await keylessFeed("none");
    const card = await screen.findByTestId(byNode("feed.keyCard", "none"));
    expect(screen.getByTestId(byNode("feed.keyCard.title", "none")).textContent).toBe(KEY_GONE_TITLE_LAW);
    expect(screen.getByTestId(byNode("feed.keyCard.body", "none")).textContent).toBe(KEY_GONE_LINE_LAW);
    const controls = [...card.querySelectorAll("a, button")];
    expect(controls).toEqual([screen.getByTestId(byNode("feed.keyCard.deleteAccount", "none"))]);
    expect(controls[0]).toHaveTextContent(/^Delete account$/);
    expect(controls[0]).toHaveAttribute("href", "/settings/delete");
    // One key card, and never the restore.
    expect(screen.queryByText("Your key isn't on this browser")).not.toBeInTheDocument();
    expect(screen.queryByTestId("feed.keyCard.restore")).not.toBeInTheDocument();
    // FeedLockLost.md:9: the notice first; the post after both.
    const notice = await screen.findByTestId("feed.lockLostNotice");
    expect(notice.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const first = screen.getByTestId(byNode("feed.card", "p1"));
    expect(card.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the feed card's ground, never the notice's olive", async () => {
    await keylessFeed("none");
    const card = await screen.findByTestId(byNode("feed.keyCard", "none"));
    expect(card.getAttribute("style")).not.toContain("tertiary-container");
    expect((await screen.findByTestId("feed.lockLostNotice")).getAttribute("style")).toContain("tertiary-container");
  });

  it("stands after Got it", async () => {
    await keylessFeed("none");
    await screen.findByTestId(byNode("feed.keyCard", "none"));
    fireEvent.click(await screen.findByTestId("feed.lockLostNotice.dismiss"));
    expect(screen.queryByTestId("feed.lockLostNotice")).not.toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.keyCard", "none"))).toHaveTextContent(KEY_GONE_LAW);
  });

  it("wears every path the registry gives the board's two cards", async () => {
    await keylessFeed("none");
    await screen.findByTestId(byNode("feed.keyCard", "none"));
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    const cards = Object.entries(registry.screens.FeedLockLost!.nodes).filter(([path]) =>
      /^feed\.(keyCard|lockLostNotice)(\.|$)/.test(path),
    );
    expect(cards).toHaveLength(8);
    for (const [path, keys] of cards) {
      expect(screen.getByTestId(keys.length === 0 ? path : byNode(path, keys[0]))).toBeInTheDocument();
    }
  });

  it("offers the restore where the server names a backup", async () => {
    await keylessFeed("one");
    await settled();
    expect(screen.getByTestId("feed.keyCard.restore")).toBeInTheDocument();
    expect(screen.queryByText(KEY_GONE_TITLE_LAW)).not.toBeInTheDocument();
  });

  it("says nothing of a key gone for good where the backup's read failed", async () => {
    await keylessFeed("failed");
    await settled();
    expect(screen.getByTestId("feed.keyCard.restore")).toBeInTheDocument();
    expect(screen.queryByText(KEY_GONE_TITLE_LAW)).not.toBeInTheDocument();
  });

  it("keeps the no-backup card where no lock was lost here", async () => {
    await keylessFeed("none", false);
    await settled();
    expect(screen.getByTestId("feed.keyCard")).toHaveTextContent("This account has no backup");
    expect(screen.queryByText(KEY_GONE_TITLE_LAW)).not.toBeInTheDocument();
  });

  // Another account of this browser lost its lock, not this one.
  it("belongs to the account whose lock it was", async () => {
    loseTheLock("acct-2");
    await keylessFeed("none", false);
    await settled();
    expect(screen.queryByText(KEY_GONE_TITLE_LAW)).not.toBeInTheDocument();
    forgetTheLostLock("acct-2");
  });
});
