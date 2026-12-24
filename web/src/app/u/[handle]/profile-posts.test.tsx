// THE POSTS VIEW, compiled from its sidecar line by line
// (design/designs/canonical/behavior/ProfilePosts.md). Each test names the
// line(s) it holds; the lines another suite holds are named here once so the
// mapping is whole:
//
// - :7-11 (one clip at a time, the hard-top re-election): `StageHost`'s suite
//   (`stage-host` / `stage.test.ts`) — the view wraps its cards in one host,
//   as History and the topic page do.
// - :13 the header block is pinned below with the tab switches; :15, :27 the
//   ⋮ and its menu, :17 the header bar, :29 the figures, :31-35 Message and
//   the guest gate: `profile-view.test.tsx` (they are the profile's, whatever
//   tab stands).
// - :37 the score's lookup law itself: `score-slot.test.tsx`; here, that the
//   view's cards read it.
// - :53-55 the back arrow's noun table: `back-origin.test.ts`; :59 the lit
//   slot: `shell.test.tsx`.

import { InMemoryCache } from "@apollo/client";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PostView } from "@/lib/api/content-api";
import { forgetAllProfileViews } from "@/lib/profile/profile-memory";
import { forgetStream, heldStream, streamBack } from "@/lib/reel/stream-session";
import { forgetStandings, holdRanking } from "@/lib/score/standing";
import { originOf, traceBack } from "@/lib/score/trace-session";
import { createTokenStore } from "@/lib/session/token-store";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import { missingFrom } from "@/test/board-walk";
import { tripByTheAsk } from "@/test/ask-trip";
import { byNode } from "@/test/data-node";
import { historyUnknown } from "@/test/history-beneath";
import { wornStepPaths } from "@/test/key-reveal";
import { expectAfter, expectQuietMoreFault } from "@/test/more-fault";
import { gqlLink, startMswServer } from "@/test/msw";
import { chroniclePage } from "@/test/chronicle";
import { commentsPage, profileComment } from "@/test/profile-comment";
import { renderWithProviders } from "@/test/providers";
import { reelPost } from "@/test/reel";
import { stanceHandlers } from "@/test/stance";
import { ProfileScreen } from "./profile-view";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}));

const server = startMswServer(
  ...stanceHandlers(),
  gqlLink.query("ProfileFigures", () => HttpResponse.json({ data: { user: null } })),
  gqlLink.mutation("MarkSeen", () =>
    HttpResponse.json({ data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } } }),
  ),
);

const moderated = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });

function person(id: string, handle: string) {
  return {
    __typename: "User",
    id,
    handle,
    displayName: moderated("Ada Okonkwo"),
    bio: moderated("A dozen tries at the third headland light."),
    websiteUrl: moderated(null),
    avatar: null,
    viewerBookmarkedAt: null,
  };
}

const ADA = { __typename: "User", id: "u-ada", handle: "ada", displayName: moderated("Ada Okonkwo"), avatar: null };

/** One of Ada's posts: a clip of `ratio`, or a picture for "photo". */
function adas(id: string, ratio: string | null | "photo" = "photo"): PostView {
  return reelPost(id, ratio, { author: ADA });
}

function signedIn(account = "u1") {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: account });
  return store;
}

function meAs(id: string, handle: string) {
  return gqlLink.query("Me", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id,
          handle,
          displayName: { __typename: "ModeratedText", value: null },
          accountState: "MEMBER",
          hasReciprocated: true,
          vouchBackDismissed: false,
          invitedBy: null,
        },
      },
    }),
  );
}

type PostsRead = { id: string; after: string | null };

/** Serves the posts view's pages, keyed by the cursor they continue from. */
function servePosts(pages: Record<string, { posts: PostView[]; next: string | null } | "down">): PostsRead[] {
  const reads: PostsRead[] = [];
  server.use(
    gqlLink.query("ProfilePosts", ({ variables }) => {
      const read = { id: variables.id as string, after: (variables.after as string | null | undefined) ?? null };
      reads.push(read);
      const page = pages[read.after ?? ""];
      if (page === undefined || page === "down") return HttpResponse.error();
      return HttpResponse.json({
        data: {
          user: {
            __typename: "User",
            id: read.id,
            // `User.posts`: each edge's node is the post itself.
            posts: {
              __typename: "PostConnection",
              edges: page.posts.map((post) => ({ __typename: "PostEdge", cursor: `cur-${post.id}`, node: post })),
              pageInfo: { __typename: "PageInfo", hasNextPage: page.next !== null, endCursor: page.next },
            },
          },
        },
      });
    }),
  );
  return reads;
}

/** The chronicle's reads, by the family each asked for. */
function serveChronicle(): (string | null)[] {
  const families: (string | null)[] = [];
  server.use(
    gqlLink.query("ProfileChronicle", ({ variables }) => {
      families.push((variables as { family?: string | null }).family ?? null);
      return HttpResponse.json(
        chroniclePage([
          {
            __typename: "Record",
            id: "act:1",
            family: "PUBLISH",
            act: "GENESIS",
            targetId: "mint:act:1",
            terminalId: null,
            landedAt: new Date(Date.now() - 86_400_000).toISOString(),
            pDirected: 0,
            pInterest: 0,
            severed: null,
            target: {
              __typename: "Post",
              id: "p1",
              title: { __typename: "ModeratedText", value: "The long way home" },
              content: { __typename: "ModeratedText", value: "Body" },
              removal: null,
            },
            terminal: null,
          },
        ]),
      );
    }),
  );
  return families;
}

function serveAda() {
  server.use(gqlLink.query("UserProfile", () => HttpResponse.json({ data: { user: person("u-ada", "ada") } })));
}

function serveOwn() {
  server.use(
    meAs("u-ada", "ada"),
    gqlLink.query("MyProfile", () => HttpResponse.json({ data: { me: person("u-ada", "ada") } })),
  );
}

async function openPostsTab() {
  fireEvent.click(await screen.findByTestId(byNode("profile.tabRow.postsTab")));
  return screen.findByTestId("profile-posts");
}

const cardIds = () =>
  screen.getAllByTestId(byNode("profile.posts.card")).map((card) => card.getAttribute("data-testid-key"));

/** Whether a tab of the row stands lit. */
const lit = (tab: "postsTab" | "commentsTab" | "everythingTab") =>
  screen.getByTestId(byNode(`profile.tabRow.${tab}`)).getAttribute("aria-pressed");

/**
 * Open Ada's profile from the feed, switch to Comments, leave by `leave`, then
 * open it from the feed again: the second opening must land on Posts.
 */
async function leaveOnComments(leave: () => void) {
  serveAda();
  serveChronicle();
  servePosts({ "": { posts: [adas("p1")], next: null } });
  server.use(
    gqlLink.query("ProfileComments", () => HttpResponse.json({ data: commentsPage("u-ada", [profileComment("c1")]) })),
  );
  const left = renderWithProviders(<ProfileScreen handle="ada" from="feed" />);
  await screen.findByTestId(byNode("profile.identity.name"));
  fireEvent.click(screen.getByTestId(byNode("profile.tabRow.commentsTab")));
  await screen.findByTestId(byNode("profile.comments.commentCard", "c1"));
  leave();
  left.unmount();
  const again = renderWithProviders(<ProfileScreen handle="ada" from="feed" />);
  await waitFor(() => expect(lit("postsTab")).toBe("true"));
  expect(await screen.findByTestId("profile-posts")).toBeInTheDocument();
  again.unmount();
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
  replace.mockReset();
  forgetAllProfileViews();
  forgetStream();
});

afterEach(() => forgetStandings());

describe("ProfilePosts — the posts view (ProfilePosts.md)", () => {
  it("the_posts_view_lists_the_persons_posts_as_post_cards_never_as_chronicle_entries", async () => {
    // ProfilePosts.md:3, in the order the read serves — newest first.
    serveAda();
    serveChronicle();
    const reads = servePosts({ "": { posts: [adas("p2"), adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />);
    const list = await openPostsTab();
    expect(reads).toEqual([{ id: "u-ada", after: null }]);
    expect(cardIds()).toEqual(["p2", "p1"]);
    // The feed's own card, live: its title, its opinion, its score, its comments.
    expect(screen.getByTestId(byNode("profile.posts.card.title", "p2"))).toHaveTextContent("Clip p2");
    expect(screen.getByTestId(byNode("profile.posts.card.actionRow.score", "p2"))).toBeInTheDocument();
    // Never a chronicle entry.
    expect(within(list).queryByTestId(byNode("profile.chronicle.act", "1"))).toBeNull();
    expect(screen.queryByTestId("profile-chronicle")).toBeNull();
    expect(screen.queryByTestId(byNode("profile.chronicle"))).toBeNull();
  });

  it("reads_nothing_here_yet_the_line_alone_given_no_post", async () => {
    // ProfilePosts.md:9.
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />);
    fireEvent.click(await screen.findByTestId(byNode("profile.tabRow.postsTab")));
    const empty = await screen.findByTestId(byNode("profile.posts.empty.title"));
    expect(empty).toHaveTextContent(/^Nothing here yet\.$/);
    expect(screen.queryByTestId("profile-posts")).toBeNull();
  });

  it("the_header_stays_as_it_was_and_the_chronicle_tabs_read_the_chronicle", async () => {
    // ProfilePosts.md:15, :21, :23, :25.
    serveAda();
    const families = serveChronicle();
    const reads = servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />);
    const name = await screen.findByTestId(byNode("profile.identity.name"));
    await openPostsTab();
    // The header block is the same element it was — it never re-rendered away.
    expect(screen.getByTestId(byNode("profile.identity.name"))).toBe(name);
    // :23 — tapping the Posts tab on the posts view changes nothing.
    fireEvent.click(screen.getByTestId(byNode("profile.tabRow.postsTab")));
    expect(reads).toHaveLength(1);
    // :19 — Comments: the person's comments, below the same header.
    server.use(
      gqlLink.query("ProfileComments", () =>
        HttpResponse.json({ data: commentsPage("u-ada", [profileComment("c1")]) }),
      ),
    );
    fireEvent.click(screen.getByTestId(byNode("profile.tabRow.commentsTab")));
    expect(await screen.findByTestId(byNode("profile.comments.commentCard", "c1"))).toBeInTheDocument();
    expect(screen.queryByTestId("profile-posts")).toBeNull();
    expect(screen.getByTestId(byNode("profile.identity.name"))).toBe(name);
    // :21 — Everything: the chronicle.
    fireEvent.click(screen.getByTestId(byNode("profile.tabRow.everythingTab")));
    await waitFor(() => expect(families).toEqual([null]));
    expect(await screen.findByTestId(byNode("profile.chronicle.act", "1"))).toBeInTheDocument();
  });

  it("the_author_chip_on_the_persons_own_card_changes_nothing", async () => {
    // ProfilePosts.md:27.
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />);
    await openPostsTab();
    const chip = screen.getByTestId(byNode("profile.posts.card.authorChip", "p1"));
    expect(chip.tagName).not.toBe("A");
    expect(chip.closest("a")).toBeNull();
    expect(chip).toHaveTextContent("@ada");
    fireEvent.click(chip);
    expect(push).not.toHaveBeenCalled();
  });

  it("a_cards_feed_score_is_the_figure_the_latest_fetch_found_a_dash_where_none", async () => {
    // ProfilePosts.md:39.
    holdRanking(
      "u1",
      {
        asOfEpoch: 3,
        entries: [{ targetId: "p2", kind: "POST", score: 15.2, mark: null, newestIndex: 0 }],
        settling: [],
      },
      "u1",
    );
    server.use(meAs("u1", "pixel"));
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p2"), adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />, { store: signedIn() });
    await openPostsTab();
    await waitFor(() =>
      expect(screen.getByTestId(byNode("profile.posts.card.actionRow.score.value", "p2"))).toHaveTextContent("15.20"),
    );
    expect(screen.getByTestId(byNode("profile.posts.card.actionRow.score.value", "p1"))).toHaveTextContent("—");
  });

  it("a_cards_feed_score_opens_its_trace_back_to_the_profile_or_back_to_your_profile", async () => {
    // ProfilePosts.md:41 (another's), :41 (the reader's own).
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    const other = renderWithProviders(<ProfileScreen handle="ada" />);
    await openPostsTab();
    const from = (slot: HTMLElement) => new URL(slot.getAttribute("href") ?? "", "http://x").searchParams.get("from");
    const theirs = screen.getByTestId(byNode("profile.posts.card.actionRow.score", "p1"));
    expect(theirs.getAttribute("href")).toMatch(/^\/trace\/p1\?/);
    expect(traceBack(originOf(from(theirs))).label).toBe("Back to the profile");
    other.unmount();

    serveOwn();
    renderWithProviders(<ProfileScreen handle={null} />, { store: signedIn("u-ada") });
    await openPostsTab();
    const mine = screen.getByTestId(byNode("profile.posts.card.actionRow.score", "p1"));
    expect(traceBack(originOf(from(mine)))).toEqual({ href: "/profile", label: "Back to your profile" });
  });

  it("a_portrait_clip_on_anothers_profile_opens_the_stream_back_to_the_profile", async () => {
    // ProfilePosts.md:45; Reel.md:3 — the profile's posts, narrowed to their
    // portrait clips in the view's order, continuing through its own pages.
    serveAda();
    serveChronicle();
    const reads = servePosts({
      "": { posts: [adas("v1", "9:16"), adas("w1", "16:9"), adas("p1"), adas("v2", "3:4")], next: "c1" },
      c1: { posts: [adas("v3", "9:16")], next: null },
    });
    renderWithProviders(<ProfileScreen handle="ada" />);
    await openPostsTab();
    // The wide clip and the picture open the post; the portrait clips the stream.
    expect(screen.queryByTestId("profile-post-w1-stream-link")).toBeNull();
    expect(screen.queryByTestId("profile-post-p1-stream-link")).toBeNull();
    const door = screen.getByTestId("profile-post-v2-stream-link");
    expect(door).toHaveAttribute("href", "/reel/v2");
    fireEvent.click(door);
    const stream = heldStream();
    expect(stream?.snapshot.clips.map((clip) => clip.id)).toEqual(["v1", "v2"]);
    expect(stream?.snapshot.index).toBe(1);
    expect(streamBack(stream!.snapshot.origin)).toEqual({ href: "/u/ada", label: "Back to the profile" });
    // Past the page on screen, the stream reads the view's next page.
    act(() => {
      stream!.next();
    });
    await waitFor(() => expect(stream!.snapshot.clips.map((clip) => clip.id)).toEqual(["v1", "v2", "v3"]));
    expect(reads.at(-1)).toEqual({ id: "u-ada", after: "c1" });
  });

  it("a_portrait_clip_on_your_own_profile_opens_the_stream_back_to_your_profile", async () => {
    // ProfilePosts.md:47.
    serveOwn();
    serveChronicle();
    servePosts({ "": { posts: [adas("v1", "9:16")], next: null } });
    renderWithProviders(<ProfileScreen handle={null} />, { store: signedIn("u-ada") });
    await openPostsTab();
    fireEvent.click(screen.getByTestId("profile-post-v1-stream-link"));
    expect(streamBack(heldStream()!.snapshot.origin)).toEqual({ href: "/profile", label: "Back to your profile" });
  });

  it("a_cards_other_media_opens_the_post_back_to_the_profile_or_back_to_your_profile", async () => {
    // ProfilePosts.md:49 (another's), :49 (the reader's own): the post's own
    // route, carrying the origin its back arrow names (`back-origin.ts`).
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("w1", "16:9"), adas("p1")], next: null } });
    const other = renderWithProviders(<ProfileScreen handle="ada" />);
    await openPostsTab();
    expect(screen.getByTestId("profile-post-w1-link")).toHaveAttribute("href", "/posts/w1?from=u%3Aada");
    expect(screen.getByTestId("profile-post-p1-link")).toHaveAttribute("href", "/posts/p1?from=u%3Aada");
    other.unmount();

    serveOwn();
    renderWithProviders(<ProfileScreen handle={null} />, { store: signedIn("u-ada") });
    await openPostsTab();
    expect(screen.getByTestId("profile-post-p1-link")).toHaveAttribute("href", "/posts/p1?from=profile");
  });

  it("the_way_back_returns_to_the_posts_view_in_the_state_it_was_left", async () => {
    // ProfilePosts.md:53; Reel.md:247 — the stream's back disc closes onto the
    // posts view exactly: its tab, its cards and its paging, never read again,
    // and the profile's own back arrow still names where it was opened from.
    serveAda();
    serveChronicle();
    const reads = servePosts({
      "": { posts: [adas("v1", "9:16"), adas("p1")], next: "c1" },
      c1: { posts: [adas("p0")], next: null },
    });
    const left = renderWithProviders(<ProfileScreen handle="ada" from="saved" />);
    await openPostsTab();
    fireEvent.click(screen.getByTestId("profile-post-v1-stream-link"));
    left.unmount();
    expect(reads).toHaveLength(1);

    // The stream's back disc hands the profile the origin it was opened with,
    // so its own arrow and the lit root hold (:59).
    expect(streamBack(heldStream()!.snapshot.origin).href).toBe("/u/ada?from=saved");
    const back = renderWithProviders(<ProfileScreen handle="ada" from="saved" />);
    expect(screen.getByTestId("profile-posts")).toBeInTheDocument();
    expect(cardIds()).toEqual(["v1", "p1"]);
    expect(screen.getByTestId(byNode("profile.header.back"))).toHaveAttribute("aria-label", "Back to Saved");
    await screen.findByTestId(byNode("profile.identity.name"));
    expect(reads).toHaveLength(1);
    back.unmount();

    // The post's and the trace's back arrows name the profile by its route
    // alone (`backFor("u:ada")`); that return lands on the same view.
    renderWithProviders(<ProfileScreen handle="ada" />);
    expect(cardIds()).toEqual(["v1", "p1"]);
    expect(screen.getByTestId(byNode("profile.header.back"))).toHaveAttribute("aria-label", "Back to Saved");
  });

  it("a_profile_opened_afresh_lands_on_posts_never_on_the_view_held", async () => {
    // ProfileOther.md:21 — another's profile lands on Posts from any door: the
    // held view is a return's, never a new opening's.
    serveAda();
    const families = serveChronicle();
    server.use(
      gqlLink.query("ProfileComments", () =>
        HttpResponse.json({ data: commentsPage("u-ada", [profileComment("c1")]) }),
      ),
    );
    servePosts({ "": { posts: [adas("p1")], next: null } });
    const first = renderWithProviders(<ProfileScreen handle="ada" from="saved" />);
    await screen.findByTestId("profile-posts");
    fireEvent.click(screen.getByTestId(byNode("profile.tabRow.commentsTab")));
    await screen.findByTestId(byNode("profile.comments.commentCard", "c1"));
    first.unmount();
    // Opened from another list, it is a new opening.
    const fresh = renderWithProviders(<ProfileScreen handle="ada" from="history" />);
    expect(await screen.findByTestId("profile-posts")).toBeInTheDocument();
    expect(screen.getByTestId(byNode("profile.tabRow.postsTab"))).toHaveAttribute("aria-pressed", "true");
    fresh.unmount();
    // And the fresh opening let the held view go.
    renderWithProviders(<ProfileScreen handle="ada" from="saved" />);
    expect(await screen.findByTestId("profile-posts")).toBeInTheDocument();
    expect(families).toEqual([]);
  });

  // THE LANDING (ProfilePosts.md:7, ProfileOther.md:21; the own profile's
  // Profile.md:25, ProfilePostsOwn.md:3): every profile lands with the Posts
  // tab lit and the posts view below it, from any door, for a guest and for a
  // signed-in reader alike — and reads that view alone, never the chronicle.
  it("anothers_profile_lands_on_posts_for_a_guest_reading_the_posts_view_alone", async () => {
    serveAda();
    const families = serveChronicle();
    const reads = servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />);
    expect(await screen.findByTestId("profile-posts")).toBeInTheDocument();
    expect(lit("postsTab")).toBe("true");
    expect(lit("everythingTab")).toBe("false");
    expect(reads).toEqual([{ id: "u-ada", after: null }]);
    expect(families).toEqual([]);
  });

  it("anothers_profile_lands_on_posts_for_a_signed_in_reader", async () => {
    server.use(meAs("u1", "pixel"));
    serveAda();
    const families = serveChronicle();
    const reads = servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />, { store: signedIn() });
    expect(await screen.findByTestId("profile-posts")).toBeInTheDocument();
    expect(lit("postsTab")).toBe("true");
    expect(reads).toHaveLength(1);
    expect(families).toEqual([]);
  });

  it("the_readers_own_profile_lands_on_posts_from_its_root", async () => {
    // Profile.md:25 — "NEVER it lands on Everything or Comments".
    serveOwn();
    const families = serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle={null} />, { store: signedIn("u-ada") });
    expect(await screen.findByTestId("profile-posts")).toBeInTheDocument();
    expect(lit("postsTab")).toBe("true");
    expect(families).toEqual([]);
    expect(replace).not.toHaveBeenCalled();
  });

  // Profile.md, "WHEN the reader's own profile is tapped from anywhere" (jakob
  // 2026-12-04, question 6): the Profile tab opens at its root, never a
  // drill-in in another tab's stack, never a back arrow over it.
  it("the_readers_own_profile_reached_by_its_handle_hands_over_to_the_profile_tab_root", async () => {
    serveOwn();
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" from="feed" />, { store: signedIn("u-ada") });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/profile"));
    expect(screen.queryByTestId(byNode("profile.header.back"))).toBeNull();
    expect(screen.queryByTestId(byNode("profile.identity.name"))).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("the_readers_own_profile_by_its_handle_draws_no_drill_in_frame_once_the_viewer_was_read", async () => {
    // The page load read the viewer already (the root's own read): the route
    // hands over before its first frame, the back arrow never drawn.
    serveOwn();
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    const cache = new InMemoryCache();
    const root = renderWithProviders(<ProfileScreen handle={null} />, { store: signedIn("u-ada"), cache });
    await screen.findByTestId("profile-posts");
    root.unmount();
    renderWithProviders(<ProfileScreen handle="ada" from="reel" />, { store: signedIn("u-ada"), cache });
    expect(screen.queryByTestId(byNode("profile.header.back"))).toBeNull();
    expect(screen.queryByTestId("profile-loading")).toBeNull();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/profile"));
  });

  it("someone_elses_profile_by_its_handle_stays_a_drill_in", async () => {
    server.use(meAs("u1", "pixel"));
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" from="feed" />, { store: signedIn() });
    expect(await screen.findByTestId("profile-posts")).toBeInTheDocument();
    expect(screen.getByTestId(byNode("profile.header.back"))).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("the_way_back_from_an_everything_act_returns_to_everything_as_it_was_left", async () => {
    // ProfileOther.md:105 — "the reader returns to where they came from, in the
    // state they left it": a post opened from the chronicle comes back on it.
    serveAda();
    const families = serveChronicle();
    const reads = servePosts({ "": { posts: [adas("p1")], next: null } });
    const left = renderWithProviders(<ProfileScreen handle="ada" from="feed" />);
    await screen.findByTestId("profile-posts");
    fireEvent.click(screen.getByTestId(byNode("profile.tabRow.everythingTab")));
    const act = await screen.findByTestId(byNode("profile.chronicle.act", "1"));
    fireEvent.click(act.querySelector("a")!);
    left.unmount();
    renderWithProviders(<ProfileScreen handle="ada" from="feed" />);
    expect(screen.getByTestId(byNode("profile.chronicle.act", "1"))).toBeInTheDocument();
    expect(lit("everythingTab")).toBe("true");
    await screen.findByTestId(byNode("profile.identity.name"));
    // Neither view is read again.
    expect(families).toHaveLength(1);
    expect(reads).toHaveLength(1);
  });

  // GuestGate.md:35, :11: the bottom bar's ask stands outside the page's own tree.
  it("a_profile_left_by_a_door_of_the_ask_comes_back_on_the_tab_it_stood_on", async () => {
    serveAda();
    const families = serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    const left = renderWithProviders(<ProfileScreen handle="ada" from="feed" />);
    await screen.findByTestId("profile-posts");
    fireEvent.click(screen.getByTestId(byNode("profile.tabRow.everythingTab")));
    await screen.findByTestId(byNode("profile.chronicle.act", "1"));
    const door = document.createElement("a");
    document.body.appendChild(door);
    fireEvent.click(door);
    door.remove();
    tripByTheAsk("/u/ada?from=feed", left.unmount);
    renderWithProviders(<ProfileScreen handle="ada" from="feed" />);
    expect(lit("everythingTab")).toBe("true");
    await screen.findByTestId(byNode("profile.identity.name"));
    expect(families).toHaveLength(1);
    historyUnknown();
  });

  it("the_way_back_of_the_ask_over_a_cards_thread_brings_the_thread", async () => {
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    server.use(gqlLink.query("PostComments", () => HttpResponse.json({ data: { post: null } })));
    const left = renderWithProviders(<ProfileScreen handle="ada" from="feed" />);
    await screen.findByTestId("profile-posts");
    fireEvent.click(screen.getByTestId(byNode("profile.posts.card.actionRow.comments", "p1")));
    expect(await screen.findByTestId("comments-sheet")).toHaveAttribute("open");
    tripByTheAsk("/u/ada?from=feed", left.unmount);
    renderWithProviders(<ProfileScreen handle="ada" from="feed" />);
    expect(screen.getByTestId("comments-sheet")).toHaveAttribute("open");
    await screen.findByTestId(byNode("profile.identity.name"));
    historyUnknown();
  });

  it("a_profile_left_by_its_own_back_arrow_lands_on_posts_when_opened_again", async () => {
    // ProfileOther.md:21 — the feed's chip opens the profile with the same
    // origin its way back carries; leaving by the bar's arrow is no card's door.
    await leaveOnComments(() => fireEvent.click(screen.getByTestId(byNode("profile.header.back"))));
  });

  it("a_profile_left_by_a_door_outside_the_page_or_the_browsers_back_lands_on_posts", async () => {
    // The bottom bar's slots and the browser's own back stand outside the page:
    // the next opening is a new one (ProfileOther.md:21).
    const outside = document.createElement("a");
    outside.href = "/feed";
    document.body.appendChild(outside);
    await leaveOnComments(() => fireEvent.click(outside));
    await leaveOnComments(() => window.dispatchEvent(new PopStateEvent("popstate")));
    outside.remove();
  });

  it("the_next_page_arrives_in_place_and_a_failed_one_says_so_with_retry", async () => {
    // Profile.md:29, :35 — the posts view pages the profile's way.
    serveAda();
    serveChronicle();
    const reads = servePosts({ "": { posts: [adas("p2")], next: "c1" }, c1: "down" });
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <ProfileScreen handle="ada" />
      </ScrollHostProvider>,
    );
    await openPostsTab();
    const { intersect } = await import("@/test/media-env");
    act(() => intersect(true));
    await waitFor(() => expect(reads.at(-1)).toEqual({ id: "u-ada", after: "c1" }));
    const line = await screen.findByTestId("profile-rows-failed");
    expect(line).toHaveTextContent("Couldn't load more");
    // ProfileMoreFailed.md:3, :5, :7 — under the rows on screen, `Couldn't load
    // more, then Retry as an inline action`, quiet, never the error colour.
    expectQuietMoreFault(line, "profile-rows-retry");
    expectAfter(screen.getByTestId(byNode("profile.posts.card", "p2")), line);
    servePosts({ c1: { posts: [adas("p1")], next: null } });
    fireEvent.click(screen.getByTestId("profile-rows-retry"));
    await waitFor(() => expect(cardIds()).toEqual(["p2", "p1"]));
    scroller.remove();
  });

  it("a_pull_at_the_top_refreshes_the_profile_and_keeps_the_posts_view", async () => {
    // ProfilePosts.md:85.
    serveAda();
    const families = serveChronicle();
    const reads = servePosts({ "": { posts: [adas("p1")], next: null } });
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <ProfileScreen handle="ada" />
      </ScrollHostProvider>,
    );
    await openPostsTab();
    const { pullsAtTop } = await import("@/test/media-env");
    const { PULL_THRESHOLD } = await import("@/lib/ui/pull-to-refresh");
    pullsAtTop(scroller, PULL_THRESHOLD);
    await waitFor(() => expect(reads).toHaveLength(2));
    expect(screen.getByTestId("profile-posts")).toBeInTheDocument();
    expect(families).toEqual([]);
    scroller.remove();
  });
});

// W-ORIGIN-CHAIN-U: someone's profile hands what it opens the origin it was
// itself opened with (`u:ada/saved`; `back-origin.ts`, the chain), so the
// post and the trace keep lit the root its stack began in, and their way back
// returns to the profile as it was opened (BottomNav.prompt.md; readme §13).
describe("the profile's doors carry the origin it was opened with", () => {
  const from = (slot: HTMLElement) => new URL(slot.getAttribute("href") ?? "", "http://x").searchParams.get("from");

  it("someones_profile_opened_from_saved_hands_its_posts_and_their_scores_that_origin", async () => {
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" from="saved" />);
    await openPostsTab();
    expect(screen.getByTestId("profile-post-p1-link")).toHaveAttribute("href", "/posts/p1?from=u%3Aada%2Fsaved");
    const score = screen.getByTestId(byNode("profile.posts.card.actionRow.score", "p1"));
    expect(from(score)).toBe("u:ada/saved");
    expect(traceBack(originOf(from(score)))).toEqual({ href: "/u/ada?from=saved", label: "Back to the profile" });
  });

  it("someones_profile_opened_with_no_origin_hands_none", async () => {
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />);
    await openPostsTab();
    expect(screen.getByTestId("profile-post-p1-link")).toHaveAttribute("href", "/posts/p1?from=u%3Aada");
  });
});

// THE POST CARD'S MENU ON THE PROFILE (ProfilePostsMenu.md, ProfilePostsMenuOwn.md;
// round 36): the profile tabs' cards register their sheets as `profile.menuSheet`.
describe("ProfilePosts — a post card's menu (ProfilePostsMenu.md)", () => {
  /** The open `profile.menuSheet` — the page's own menu keeps a closed one beside it. */
  function openRows() {
    const sheet = screen
      .getAllByTestId("profile.menuSheet")
      .find((dialog) => (dialog as HTMLDialogElement).open);
    return within(sheet!)
      .getAllByRole("button")
      .map((row) => [row.getAttribute("data-testid"), row.textContent]);
  }

  it("the_reader_menu_reads_save_cite_hide_cited_by_opinions_license_report_as_profile_menuSheet_rows", async () => {
    // ProfilePostsMenu.md:3, :5, :7 (the hide row stands on the author's own profile).
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />, { store: signedIn() });
    await openPostsTab();
    fireEvent.click(screen.getByTestId(byNode("profile.posts.card.menu", "p1")));
    expect(openRows()).toEqual([
      ["profile.menuSheet.save", "Save"],
      ["profile.menuSheet.cite", "Cite in a new post"],
      ["profile.menuSheet.hide", "Hide @ada"],
      ["profile.menuSheet.citedBy", "Cited by"],
      ["profile.menuSheet.opinions", "Opinions on this"],
      ["profile.menuSheet.license", "License terms"],
      ["profile.menuSheet.report", "Report"],
    ]);
  });

  it("opinions_on_this_raises_the_posts_opinions_sheet_over_the_profile", async () => {
    // ProfilePostsMenu.md:5 with PostOpinions.md:5 — over the host.
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />, { store: signedIn() });
    await openPostsTab();
    fireEvent.click(screen.getByTestId(byNode("profile.posts.card.menu", "p1")));
    fireEvent.click(screen.getByTestId("profile.menuSheet.opinions"));
    const sheet = (await screen.findByTestId("postDetail.opinionsSheet")) as HTMLDialogElement;
    expect(sheet.open).toBe(true);
    expect(sheet).toHaveTextContent("Opinions on this post");
  });

  it("the_own_menu_reads_save_cite_edit_sensitive_remove_cited_by_opinions_license_and_no_hide_or_report", async () => {
    // ProfilePostsMenuOwn.md:3.
    serveOwn();
    serveChronicle();
    servePosts({ "": { posts: [adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle={null} />, { store: signedIn("u-ada") });
    await openPostsTab();
    fireEvent.click(screen.getByTestId(byNode("profile.posts.card.menu", "p1")));
    expect(openRows()).toEqual([
      ["profile.menuSheet.save", "Save"],
      ["profile.menuSheet.cite", "Cite in a new post"],
      ["profile.menuSheet.edit", "Edit"],
      ["profile.menuSheet.markSensitive", "Mark as sensitive"],
      ["profile.menuSheet.remove", "Remove"],
      ["profile.menuSheet.citedBy", "Cited by"],
      ["profile.menuSheet.opinions", "Opinions on this"],
      ["profile.menuSheet.license", "License terms"],
    ]);
  });
});

// A DELETED ACCOUNT'S PAGE (nodes.json `ProfileDeleted`): each path the
// registry gives stands on the page in one of its states.
describe("ProfileDeleted, the registry", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "share", { value: vi.fn(), configurable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, "share");
  });

  it("wears every path, the mark's line and moment as the read serves them", async () => {
    const gone = { __typename: "ModeratedText", value: null, status: "REDACTED" };
    const entry = (id: string, family: string, over: Record<string, unknown>) => ({
      __typename: "Record",
      id,
      family,
      act: "GENESIS",
      targetId: `t:${id}`,
      terminalId: null,
      topic: null,
      landedAt: new Date(Date.now() - 86_400_000).toISOString(),
      pDirected: 0,
      pInterest: 0,
      severed: null,
      target: null,
      terminal: null,
      ...over,
    });
    holdRanking(
      "u1",
      {
        asOfEpoch: 3,
        entries: [{ targetId: "p2", kind: "POST", score: 3.2, mark: null, newestIndex: 0 }],
        settling: [],
      },
      "u1",
    );
    server.use(
      meAs("u1", "pixel"),
      gqlLink.query("UserProfile", () =>
        HttpResponse.json({
          data: {
            user: {
              ...person("u-ada", "marlow"),
              displayName: gone,
              bio: moderated(null),
              removal: {
                __typename: "AccountRemoval",
                at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
                by: "HOLDER",
              },
            },
          },
        }),
      ),
      gqlLink.query("ProfileFigures", () =>
        HttpResponse.json({
          data: {
            user: {
              __typename: "User",
              id: "u-ada",
              posts: { __typename: "PostConnection", totalCount: 7 },
              opinionsOn: { __typename: "RecordConnection", bundleCount: 6 },
              opinionsBy: { __typename: "RecordConnection", bundleCount: 6 },
            },
          },
        }),
      ),
      gqlLink.query("ProfileChronicle", () =>
        HttpResponse.json(
          chroniclePage([
            entry("a1", "PUBLISH", {
              target: { __typename: "Post", id: "p2", title: moderated("Low sun"), content: moderated("Body"), removal: null },
            }),
            entry("a2", "OPINION", {
              act: "ORDINARY",
              targetId: "prof:sol",
              pDirected: 0.5,
              pInterest: 0.3,
              severed: false,
              target: { __typename: "User", id: "u-sol", handle: "sol" },
            }),
          ]),
        ),
      ),
    );
    const live = reelPost("p2", "photo", { author: ADA, attachments: [], content: moderated("Low sun on the salt crust.") });
    const removed = reelPost("p1", "photo", {
      author: ADA,
      title: gone,
      description: gone,
      attachments: [],
      removal: { __typename: "Removal", at: new Date(Date.now() - 3 * 3_600_000).toISOString(), by: "AUTHOR" },
    });
    servePosts({ "": { posts: [live, removed], next: null } });
    const worn: string[] = [];
    // The guest first: a session, once saved, is the browser's.
    for (const reader of [false, true]) {
      const view = renderWithProviders(<ProfileScreen handle="marlow" />, reader ? { store: signedIn() } : {});
      await openPostsTab();
      await screen.findByTestId(byNode("profile.posts.card", "p1"));
      await screen.findByTestId("profile.identity.figures.posts");
      if (reader) {
        await waitFor(() =>
          expect(screen.getByTestId(byNode("profile.posts.card.actionRow.score.value", "p2"))).toHaveTextContent("3.20"),
        );
      }
      worn.push(...wornStepPaths("profile"));
      fireEvent.click(screen.getByTestId("profile.tabRow.everythingTab"));
      await screen.findByTestId(byNode("profile.chronicle.act", "2"));
      worn.push(...wornStepPaths("profile"));
      view.unmount();
      forgetAllProfileViews();
    }
    expect(missingFrom("ProfileDeleted", "profile", worn)).toEqual([]);
  });
});

// A STILL-SETTLING POST ON A PROFILE (design rounds 61/62; ProfilePosts.md:9,
// :11, :15; ProfilePostsOwn.md:9, :11, :19; seam 395 items 1-2): it heads the
// newest-first list on every profile, own and anyone's, wearing Still settling
// with its score slot bare, and the Posts figure counts it — the figure and
// the list read one connection, so paged to its end the list reaches the
// figure.
describe("ProfilePosts — a still-settling post heads the list (rounds 61/62)", () => {
  const settling = (id: string, over: Record<string, unknown> = {}) =>
    reelPost(id, "photo", { author: ADA, landing: { __typename: "Landing", state: "PENDING" }, ...over });

  const removedAt = () => new Date(Date.now() - 3 * 3_600_000).toISOString();
  const removedOver = () => ({
    title: { __typename: "ModeratedText", value: null, status: "REDACTED" },
    description: { __typename: "ModeratedText", value: null, status: "REDACTED" },
    attachments: [],
    removal: { __typename: "Removal", at: removedAt(), by: "AUTHOR" },
  });

  function serveFigures(posts: number) {
    server.use(
      gqlLink.query("ProfileFigures", ({ variables }) =>
        HttpResponse.json({
          data: {
            user: {
              __typename: "User",
              id: variables.id,
              posts: { __typename: "PostConnection", totalCount: posts },
              opinionsOn: { __typename: "RecordConnection", bundleCount: 0 },
              opinionsBy: { __typename: "RecordConnection", bundleCount: 0 },
            },
          },
        }),
      ),
    );
  }

  function expectSettling(id: string) {
    expect(screen.getByTestId(`profile-post-${id}-pending`)).toHaveTextContent(/^Still settling$/);
    // Its score slot bare — a door with no figure in it (ProfilePosts.md:9).
    expect(screen.getByTestId(byNode("profile.posts.card.actionRow.score", id))).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("profile.posts.card.actionRow.score.value", id))).toBeNull();
  }

  it("a_settling_post_heads_anothers_profile_wearing_still_settling_its_score_slot_bare", async () => {
    // ProfilePosts.md:9.
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [settling("p3"), adas("p2"), adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />, { store: signedIn() });
    await openPostsTab();
    expect(cardIds()).toEqual(["p3", "p2", "p1"]);
    expectSettling("p3");
    expect(screen.queryByTestId("profile-post-p2-pending")).toBeNull();
    expect(screen.queryByTestId("profile-post-p1-pending")).toBeNull();
  });

  it("a_settling_post_heads_your_own_profile_wearing_still_settling_its_score_slot_bare", async () => {
    // ProfilePostsOwn.md:9.
    serveOwn();
    serveChronicle();
    servePosts({ "": { posts: [settling("p3"), settling("p2"), adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle={null} />, { store: signedIn("u-ada") });
    await openPostsTab();
    expect(cardIds()).toEqual(["p3", "p2", "p1"]);
    expectSettling("p3");
    expectSettling("p2");
    expect(screen.queryByTestId("profile-post-p1-pending")).toBeNull();
  });

  it("a_post_removed_before_it_lands_wears_both_marks_at_the_head", async () => {
    // ProfilePosts.md:13; ProfilePostsOwn.md:19.
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [settling("p2", removedOver()), adas("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />, { store: signedIn() });
    await openPostsTab();
    expect(cardIds()).toEqual(["p2", "p1"]);
    expect(screen.getByTestId(byNode("profile.posts.card.removalMark.line", "p2"))).toHaveTextContent(
      /^Removed by its author$/,
    );
    expectSettling("p2");
  });

  it("the_posts_figure_counts_settling_and_removed_posts_and_the_list_paged_to_its_end_reaches_it", async () => {
    // ProfilePosts.md:17; ProfilePostsOwn.md:11; the figure and the list agree.
    serveAda();
    serveChronicle();
    serveFigures(4);
    const reads = servePosts({
      "": { posts: [settling("p4"), adas("p3")], next: "c1" },
      // A page that repeats a post already drawn (one that landed between the
      // two reads) adds no second card — no duplicate, no gap.
      c1: { posts: [adas("p3"), reelPost("p2", "photo", { author: ADA, ...removedOver() }), adas("p1")], next: null },
    });
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <ProfileScreen handle="ada" />
      </ScrollHostProvider>,
      { store: signedIn() },
    );
    const figure = await screen.findByTestId(byNode("profile.identity.figures.posts"));
    expect(figure).toHaveTextContent("4Posts");
    await openPostsTab();
    const { intersect } = await import("@/test/media-env");
    act(() => intersect(true));
    await waitFor(() => expect(reads.at(-1)).toEqual({ id: "u-ada", after: "c1" }));
    await waitFor(() => expect(cardIds()).toEqual(["p4", "p3", "p2", "p1"]));
    expect(cardIds()).toHaveLength(4);
    expectSettling("p4");
    scroller.remove();
  });
});

// A REMOVED POST ON A PROFILE (design round 57; ProfilePosts.md:11-15,
// ProfilePostsOwn.md:13, FeedRemoved.md:19): it keeps its place as the feed's
// removed card on every profile, from the tab's first read, whatever the
// feed's filter holds — and the reader's own does not leave at a refresh.
describe("ProfilePosts — a removed post keeps its place (round 57)", () => {
  // Share stands only where the browser has a share door (`useShareCapable`).
  beforeEach(() => {
    Object.defineProperty(navigator, "share", { value: vi.fn(), configurable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, "share");
  });

  const removed = (id: string) =>
    ({
      ...adas(id),
      title: { __typename: "ModeratedText", value: null, status: "REDACTED" },
      description: { __typename: "ModeratedText", value: null, status: "REDACTED" },
      attachments: [],
      removal: { __typename: "Removal", at: new Date(Date.now() - 3 * 3_600_000).toISOString(), by: "AUTHOR" },
    }) as PostView;

  function openRows() {
    const sheet = screen
      .getAllByTestId("profile.menuSheet")
      .find((dialog) => (dialog as HTMLDialogElement).open);
    return within(sheet!)
      .getAllByRole("button")
      .map((row) => [row.getAttribute("data-testid"), row.textContent]);
  }

  function expectRemovedCard(id: string) {
    expect(screen.getByTestId(byNode("profile.posts.card.removalMark.line", id))).toHaveTextContent(
      /^Removed by its author$/,
    );
    // The removal's own moment, never the post's age (ProfilePosts.md:15).
    expect(screen.getByTestId(byNode("profile.posts.card.removalMark.when", id))).toHaveTextContent(/^3h$/);
    expect(screen.queryByTestId(byNode("profile.posts.card.title", id))).toBeNull();
    expect(screen.queryByTestId(byNode("profile.posts.card.media", id))).toBeNull();
    // ProfilePosts.md:13 — the chip, stance, score, comments count, share and ⋮ stay.
    for (const kept of [
      "authorChip",
      "actionRow.stance",
      "actionRow.score",
      "actionRow.comments",
      "actionRow.share",
      "menu",
    ]) {
      expect(screen.getByTestId(byNode(`profile.posts.card.${kept}`, id))).toBeInTheDocument();
    }
  }

  it("a_removed_post_stands_on_anothers_profile_on_first_load_with_the_readers_menu_whole", async () => {
    // ProfilePosts.md:11, :13, :15; ProfilePostsRemovedMenu.md:5.
    serveAda();
    serveChronicle();
    servePosts({ "": { posts: [adas("p2"), removed("p1")], next: null } });
    renderWithProviders(<ProfileScreen handle="ada" />, { store: signedIn() });
    await openPostsTab();
    expect(cardIds()).toEqual(["p2", "p1"]);
    expectRemovedCard("p1");
    fireEvent.click(screen.getByTestId(byNode("profile.posts.card.menu", "p1")));
    expect(openRows()).toEqual([
      ["profile.menuSheet.save", "Save"],
      ["profile.menuSheet.cite", "Cite in a new post"],
      ["profile.menuSheet.hide", "Hide @ada"],
      ["profile.menuSheet.citedBy", "Cited by"],
      ["profile.menuSheet.opinions", "Opinions on this"],
      ["profile.menuSheet.license", "License terms"],
      ["profile.menuSheet.report", "Report"],
    ]);
  });

  it("your_own_removed_post_stands_on_first_load_and_through_a_refresh_its_menu_less_edit_sensitive_remove", async () => {
    // ProfilePostsOwn.md:13; ProfilePostsRemovedMenuOwn.md:5; FeedRemoved.md:13
    // is the feed's own rule and never reaches the profile (:19).
    serveOwn();
    serveChronicle();
    const reads = servePosts({ "": { posts: [removed("p1")], next: null } });
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <ProfileScreen handle={null} />
      </ScrollHostProvider>,
      { store: signedIn("u-ada") },
    );
    await openPostsTab();
    expectRemovedCard("p1");
    const { pullsAtTop } = await import("@/test/media-env");
    const { PULL_THRESHOLD } = await import("@/lib/ui/pull-to-refresh");
    pullsAtTop(scroller, PULL_THRESHOLD);
    await waitFor(() => expect(reads.length).toBeGreaterThanOrEqual(2));
    expectRemovedCard("p1");
    fireEvent.click(screen.getByTestId(byNode("profile.posts.card.menu", "p1")));
    expect(openRows()).toEqual([
      ["profile.menuSheet.save", "Save"],
      ["profile.menuSheet.cite", "Cite in a new post"],
      ["profile.menuSheet.citedBy", "Cited by"],
      ["profile.menuSheet.opinions", "Opinions on this"],
      ["profile.menuSheet.license", "License terms"],
    ]);
    scroller.remove();
  });
});
