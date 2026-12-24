// A PULL THAT DID NOT ARRIVE OVER A PROFILE CARD TAB (round 83, part h, H6),
// compiled from the four sidecars that draw it: ProfilePosts.md:35-37,
// ProfilePostsOwn.md:43-45, ProfileComments.md:39-41, ProfileCommentsOwn.md:43-45.
// The Everything tab's twin is `profile-view.test.tsx`'s.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { forgetAllProfileViews } from "@/lib/profile/profile-memory";
import { createTokenStore } from "@/lib/session/token-store";
import { PULL_THRESHOLD } from "@/lib/ui/pull-to-refresh";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import { byNode } from "@/test/data-node";
import { gqlLink, startMswServer } from "@/test/msw";
import { chroniclePage } from "@/test/chronicle";
import { commentsPage, profileComment } from "@/test/profile-comment";
import { renderWithProviders } from "@/test/providers";
import { reelPost } from "@/test/reel";
import { stanceHandlers } from "@/test/stance";
import { COULDNT_LOAD_MORE } from "@/lib/ui/error-messages";
import { PROFILE_REFRESH_FAULT, ProfileScreen, pullFaultStands, tabFirstPageFault } from "./profile-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
}));

const server = startMswServer(
  ...stanceHandlers(),
  gqlLink.query("ProfileFigures", () => HttpResponse.json({ data: { user: null } })),
  gqlLink.mutation("MarkSeen", () =>
    HttpResponse.json({ data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } } }),
  ),
  gqlLink.query("ProfileChronicle", () => HttpResponse.json(chroniclePage([]))),
);

type Tab = "posts" | "comments";
type Reader = "guest" | "own";
const BOARDS = { posts: ["ProfilePosts", "ProfilePostsOwn"], comments: ["ProfileComments", "ProfileCommentsOwn"] };
const CARD_NODE = { posts: "profile.posts.card", comments: "profile.comments.commentCard" } as const;
const law = (board: string) =>
  readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "behavior", `${board}.md`), "utf8");

const moderated = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
const ADA = { __typename: "User", id: "u-ada", handle: "ada", displayName: moderated("Ada Okonkwo"), avatar: null };
const person = {
  __typename: "User",
  id: "u-ada",
  handle: "ada",
  displayName: moderated("Ada Okonkwo"),
  bio: moderated(null),
  websiteUrl: moderated(null),
  avatar: null,
  viewerBookmarkedAt: null,
};

function page(tab: Tab, id: string, ids: string[]) {
  if (tab === "comments") return commentsPage(id, ids.map((each) => profileComment(each)), null);
  return {
    user: {
      __typename: "User",
      id,
      posts: {
        __typename: "PostConnection",
        edges: ids.map((each) => ({
          __typename: "PostEdge",
          cursor: `cur-${each}`,
          node: reelPost(each, "photo", { author: ADA }),
        })),
        pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
      },
    },
  };
}

/**
 * The world one test reads: a tab that serves `ids` until `listDown` says it
 * fails, and a profile read that fails while `profileDown` says so. Counts the
 * profile's reads.
 */
function world(tab: Tab, reader: Reader, ids: string[]) {
  const state = { listDown: false, profileDown: false, profileReads: 0 };
  const list = (asked: Tab) =>
    gqlLink.query(asked === "posts" ? "ProfilePosts" : "ProfileComments", ({ variables }) => {
      if (asked === tab && state.listDown) return HttpResponse.error();
      return HttpResponse.json({ data: page(asked, variables.id as string, asked === tab ? ids : []) });
    });
  const profileRead = (data: () => unknown) => () => {
    state.profileReads += 1;
    return state.profileDown ? HttpResponse.error() : HttpResponse.json({ data: data() });
  };
  server.use(list("posts"), list("comments"));
  if (reader === "own") {
    server.use(
      gqlLink.query("Me", () =>
        HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u-ada",
              handle: "ada",
              displayName: { __typename: "ModeratedText", value: null },
              accountState: "MEMBER",
              hasReciprocated: true,
              vouchBackDismissed: false,
              invitedBy: null,
            },
          },
        }),
      ),
      gqlLink.query("MyProfile", profileRead(() => ({ me: person }))),
    );
  } else {
    server.use(gqlLink.query("UserProfile", profileRead(() => ({ user: person }))));
  }
  return state;
}

/** Draws the profile in a scroll host and stands on `tab` with its cards. */
async function standOn(tab: Tab, reader: Reader) {
  const scroller = document.createElement("div");
  document.body.append(scroller);
  const store = createTokenStore();
  if (reader === "own") store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "u-ada" });
  renderWithProviders(
    <ScrollHostProvider value={{ current: scroller }}>
      <ProfileScreen handle={reader === "own" ? null : "ada"} />
    </ScrollHostProvider>,
    { store },
  );
  if (tab === "comments") {
    await screen.findByTestId(byNode("profile.posts.empty"));
    fireEvent.click(screen.getByTestId(byNode("profile.tabRow.commentsTab")));
  }
  return scroller;
}

async function pull(scroller: HTMLElement) {
  const { pullsAtTop } = await import("@/test/media-env");
  pullsAtTop(scroller, PULL_THRESHOLD);
}

const cardsOf = (tab: Tab) => screen.queryAllByTestId(byNode(CARD_NODE[tab]));

beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
  forgetAllProfileViews();
});

describe("a pull over a card tab's cards that did not arrive", () => {
  it("the_sidecars_rule_the_line_and_the_registry_names_its_paths_on_all_four_boards", () => {
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    for (const tab of ["posts", "comments"] as const) {
      for (const board of BOARDS[tab]) {
        expect(law(board)).toContain(
          `profile.${tab}.refreshFault stands above the first of them, reading ${PROFILE_REFRESH_FAULT} with profile.${tab}.refreshFault.retry AND the ${tab} on screen stay readable and live under it`,
        );
        expect(law(board)).toContain(
          `WHEN tap profile.${tab}.refreshFault.retry -> the profile refreshes again AND profile.${tab}.refreshFault goes once the refresh arrives`,
        );
        const nodes = registry.screens[board]!.nodes;
        expect(nodes[`profile.${tab}.refreshFault`]).toEqual(["refresh-failed"]);
        expect(nodes[`profile.${tab}.refreshFault.retry`]).toEqual(["refresh-failed"]);
      }
    }
  });

  for (const tab of ["posts", "comments"] as const) {
    for (const reader of ["guest", "own"] as const) {
      it(`${tab}_${reader}_says_the_profile_line_with_retry_above_the_first_card_the_cards_staying`, async () => {
        const state = world(tab, reader, ["k1", "k2"]);
        const scroller = await standOn(tab, reader);
        await waitFor(() => expect(cardsOf(tab)).toHaveLength(2));
        state.listDown = true;
        await pull(scroller);
        const fault = await screen.findByTestId(byNode(`profile.${tab}.refreshFault`));
        expect(fault).toHaveTextContent(PROFILE_REFRESH_FAULT);
        expect(within(fault).getByRole("alert").className).toContain("text-error");
        const retry = within(fault).getByTestId(byNode(`profile.${tab}.refreshFault.retry`));
        expect(retry).toHaveTextContent("Retry");
        expect(retry.className).toContain("border-outline");
        // Inside the tab's view, above its first card, at the cards' gutter.
        expect(screen.getByTestId(byNode(`profile.${tab}`))).toContainElement(fault);
        expect(fault.className).toContain("px-4");
        const first = cardsOf(tab)[0]!;
        expect(fault.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        // The cards stay; never the next page's line, never the first page's fault.
        expect(cardsOf(tab)).toHaveLength(2);
        expect(screen.queryByTestId("profile-rows-failed")).toBeNull();
        expect(screen.queryByText(COULDNT_LOAD_MORE)).toBeNull();
        expect(screen.queryByTestId(byNode(`profile.${tab}.moreFault`))).toBeNull();
        scroller.remove();
      });

      it(`${tab}_${reader}_says_the_same_line_when_the_pulls_profile_read_reached_no_server`, async () => {
        const state = world(tab, reader, ["k1"]);
        const scroller = await standOn(tab, reader);
        await waitFor(() => expect(cardsOf(tab)).toHaveLength(1));
        const before = state.profileReads;
        state.profileDown = true;
        await pull(scroller);
        await waitFor(() => expect(state.profileReads).toBe(before + 1));
        expect(await screen.findByTestId(byNode(`profile.${tab}.refreshFault`))).toHaveTextContent(PROFILE_REFRESH_FAULT);
        expect(cardsOf(tab)).toHaveLength(1);
        expect(screen.getByTestId(byNode("profile.identity.name"))).toBeInTheDocument();
        scroller.remove();
      });
    }

    it(`${tab}_retry_refreshes_again_the_line_stands_through_a_second_failure_and_goes_once_the_refresh_arrives`, async () => {
      const state = world(tab, "guest", ["k1"]);
      const scroller = await standOn(tab, "guest");
      await waitFor(() => expect(cardsOf(tab)).toHaveLength(1));
      state.listDown = true;
      await pull(scroller);
      const fault = await screen.findByTestId(byNode(`profile.${tab}.refreshFault`));
      const before = state.profileReads;
      fireEvent.click(within(fault).getByTestId(byNode(`profile.${tab}.refreshFault.retry`)));
      await waitFor(() => expect(state.profileReads).toBe(before + 1));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      expect(screen.getByTestId(byNode(`profile.${tab}.refreshFault`))).toBeInTheDocument();
      expect(cardsOf(tab)).toHaveLength(1);
      state.listDown = false;
      fireEvent.click(screen.getByTestId(byNode(`profile.${tab}.refreshFault.retry`)));
      await waitFor(() => expect(state.profileReads).toBe(before + 2));
      await waitFor(() => expect(screen.queryByTestId(byNode(`profile.${tab}.refreshFault`))).toBeNull());
      expect(cardsOf(tab)).toHaveLength(1);
      scroller.remove();
    });

    it(`${tab}_an_empty_tabs_failed_pull_draws_no_line_and_keeps_the_first_page_fault`, async () => {
      // Unruled (part h, H6): the boards draw no line over an empty tab.
      const state = world(tab, "guest", []);
      const scroller = await standOn(tab, "guest");
      await screen.findByTestId(byNode(`profile.${tab}.empty`));
      state.listDown = true;
      await pull(scroller);
      expect(await screen.findByTestId(byNode(`profile.${tab}.moreFault`))).toHaveTextContent(tabFirstPageFault(tab));
      expect(screen.queryByTestId(byNode(`profile.${tab}.refreshFault`))).toBeNull();
      scroller.remove();
    });
  }

  it("leaving_the_tab_takes_the_line_with_it", async () => {
    const state = world("posts", "guest", ["k1"]);
    const scroller = await standOn("posts", "guest");
    await waitFor(() => expect(cardsOf("posts")).toHaveLength(1));
    state.listDown = true;
    await pull(scroller);
    await screen.findByTestId(byNode("profile.posts.refreshFault"));
    fireEvent.click(screen.getByTestId(byNode("profile.tabRow.commentsTab")));
    expect(screen.queryByTestId(byNode("profile.posts.refreshFault"))).toBeNull();
    expect(screen.queryByTestId(byNode("profile.comments.refreshFault"))).toBeNull();
    scroller.remove();
  });

  it("the_line_stands_over_items_only", () => {
    expect(pullFaultStands(0)).toBe(false);
    expect(pullFaultStands(1)).toBe(true);
  });
});
