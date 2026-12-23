// EXPLORE — the sidecars compiled line by line (Explore.md, ExploreSearch.md,
// ExploreFilter.md, ExploreNone.md, ExploreUnscoped.md, ExplorePerson.md).
// Each test names the line it carries. The search law itself — what matches,
// how the server sections and orders — is the server's to test
// (`crates/api/tests/search.rs`); the screen's duty is to ask with the
// reader's query and filter and to draw the answer as served.

import { forgetStream, heldStream, streamBack } from "@/lib/reel/stream-session";
import { streamRoot } from "@/app/reel/[id]/reel-view";
import { reelPost } from "@/test/reel";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readRecents, recentNodeKey, rememberSearch, RECENTS_KEPT, withRecent } from "@/lib/search/recents";
import { detailRoot } from "@/app/shell";
import { createTokenStore } from "@/lib/session/token-store";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import { CLEAR_SEARCH } from "@/lib/ui2/search-bar";
import { missingFrom } from "@/test/board-walk";
import { byNode } from "@/test/data-node";
import { settleFetches } from "@/test/fetch";
import { wornStepPaths } from "@/test/key-reveal";
import { expectNoLegalDoors, theLegalDoors } from "@/test/legal-doors";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import {
  ExploreView,
  EXPLORE_FIELD_NAME,
  HOW_SEARCHING_WORKS,
  LOADING_LADDER_MS,
  resetExploreMemory,
  SKY_TITLE,
} from "./explore-view";

const routerPush = vi.fn();
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: routerPush, replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const server = startMswServer();

const NOW = Date.parse("2026-10-28T12:00:00Z");
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * 3_600_000).toISOString();

const moderated = (value: string | null, status = "NORMAL") => ({ __typename: "ModeratedText", value, status });

function post(id: string, title: string, { hoursAgo = 72, cover = false, sensitive = false } = {}) {
  return {
    __typename: "Post",
    id,
    title: moderated(title),
    createdAt: at(hoursAgo),
    landing: { __typename: "Landing", state: "LANDED" },
    author: { __typename: "User", id: "u-sol", handle: "sol" },
    attachments: cover
      ? [
          {
            __typename: "MediaAttachment",
            id: `${id}-m`,
            url: `https://media.test/${id}.jpg`,
            status: "NORMAL",
            mimeType: "image/jpeg",
            coverMedia: null,
          },
        ]
      : [],
    attachmentsStatus: sensitive ? "SENSITIVE" : "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
  };
}

function comment(id: string, words: string, rootTitle: string, hoursAgo = 2) {
  return {
    __typename: "Comment",
    id,
    content: moderated(words),
    createdAt: at(hoursAgo),
    landing: { __typename: "Landing", state: "LANDED" },
    post: { __typename: "Post", id: "p-root", title: { __typename: "ModeratedText", value: rootTitle } },
  };
}

function person(id: string, name: string, handle: string) {
  return {
    __typename: "User",
    id,
    handle,
    displayName: { __typename: "ModeratedText", value: name },
    avatar: null,
  };
}

function tag(name: string) {
  return { __typename: "Hashtag", id: `t-${name}`, name: { __typename: "ModeratedText", value: name } };
}

type Hit = { node: Record<string, unknown>; score?: number | null };

function answer(
  hits: readonly Hit[],
  { hasNextPage = false, hasMorePeople = false, hasMoreTags = false } = {},
) {
  return {
    search: {
      __typename: "SearchConnection",
      edges: hits.map((hit, index) => ({
        __typename: "SearchEdge",
        cursor: `c${index}`,
        score: hit.score ?? null,
        node: hit.node,
      })),
      pageInfo: { __typename: "PageInfo", hasNextPage, endCursor: hasNextPage ? "next" : null },
      hasMorePeople,
      hasMoreTags,
    },
  };
}

type Ask = {
  query: string;
  kinds: string[] | null;
  /** Whether the request named a seen variable at all (seam 296: it never does). */
  namesSeen: boolean;
  order: string | null;
  viewer: string | null;
  after: string | null;
};

/** The search server, answering as the test says; returns the log of every ask. */
function serveSearch(respond: (ask: Ask) => ReturnType<typeof answer> | null | Promise<ReturnType<typeof answer> | null>) {
  const asks: Ask[] = [];
  server.use(
    gqlLink.query("Search", async ({ variables }) => {
      const ask: Ask = {
        query: variables.query as string,
        kinds: (variables.kinds as string[] | null | undefined) ?? null,
        namesSeen: "includeSeen" in variables,
        order: (variables.order as string | null | undefined) ?? null,
        viewer: (variables.viewer as string | null | undefined) ?? null,
        after: (variables.after as string | null | undefined) ?? null,
      };
      asks.push(ask);
      const data = await respond(ask);
      return data === null
        ? HttpResponse.json({ data: null, errors: [{ message: "down", extensions: { code: "INTERNAL" } }] })
        : HttpResponse.json({ data });
    }),
  );
  return asks;
}

function signedIn(account = "me") {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: account });
  return store;
}

function renderExplore(options: { guest?: boolean; initialQuery?: string | null; debounceMs?: number } = {}) {
  return renderWithProviders(
    <ExploreView initialQuery={options.initialQuery ?? null} debounceMs={options.debounceMs ?? 0} now={NOW} />,
    options.guest === true ? {} : { store: signedIn() },
  );
}

const field = () => screen.getByRole("searchbox", { name: EXPLORE_FIELD_NAME });
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });

/** The result rows on screen, by their drawn name. */
function rowNames(): string[] {
  return screen.queryAllByTestId(byNode("explore.result.name")).map((element) => element.textContent ?? "");
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/explore");
  resetExploreMemory();
  server.use(
    gqlLink.query("NotificationBell", () =>
      HttpResponse.json({ data: { me: { __typename: "User", id: "me", hasUnreadNotifications: false } } }),
    ),
  );
});

describe("Explore at rest", () => {
  it("explore_md_3_at_rest_reads_field_sky_topics_then_recent", async () => {
    rememberSearch("me", "coast road");
    renderExplore();
    const order = [
      byNode("explore.searchField"),
      byNode("explore.skyCard"),
      byNode("explore.yourTagsDoor"),
      byNode("explore.recentLabel"),
    ].map((matcher) => screen.getByTestId(matcher));
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getByTestId(byNode("explore.recentLabel"))).toHaveTextContent("Recent");
  });

  it("explore_md_5_the_sky_card_reads_coming_soon_and_opens_nothing", () => {
    renderExplore();
    const card = screen.getByTestId(byNode("explore.skyCard"));
    expect(within(card).getByTestId(byNode("explore.skyCard.title"))).toHaveTextContent(SKY_TITLE);
    expect(within(card).queryByRole("link")).toBeNull();
    expect(within(card).queryByRole("button")).toBeNull();
  });

  it("explore_md_7_9_typing_takes_the_screen_as_a_state_of_the_root", async () => {
    serveSearch(() => answer([{ node: post("p1", "Salt maps") }]));
    renderExplore();
    type("salt");
    expect(screen.queryByTestId(byNode("explore.skyCard"))).toBeNull();
    expect(screen.getByTestId(byNode("explore.filterTrigger"))).toBeInTheDocument();
    // Still the one route: the query rides the URL as a parameter of Explore.
    expect(window.location.pathname).toBe("/explore");
    expect(new URLSearchParams(window.location.search).get("q")).toBe("salt");
  });

  it("explore_md_9_the_first_keystroke_keeps_the_field_it_was_typed_into", () => {
    serveSearch(() => answer([]));
    renderExplore();
    const input = field();
    input.focus();
    type("s");
    expect(field()).toBe(input);
    expect(input).toHaveFocus();
  });

  it("explore_md_11_13_the_trailing_x_stands_only_with_text_and_brings_rest", async () => {
    serveSearch(() => answer([]));
    renderExplore();
    expect(screen.queryByRole("button", { name: CLEAR_SEARCH })).toBeNull();
    type("salt");
    fireEvent.click(screen.getByRole("button", { name: CLEAR_SEARCH }));
    expect(field()).toHaveValue("");
    expect(screen.getByTestId(byNode("explore.skyCard"))).toBeInTheDocument();
  });

  // ExploreSearch.md:13 ALWAYS explore.searchField.clear stands at the field's
  // end, spoken Clear search, GIVEN a query stands; :15 WHEN tap it -> the
  // query empties AND explore.searchField keeps the focus AND Explore at rest
  // stands again with its recent searches.
  it("explore_search_md_13_15_the_clear_x_is_the_fields_end_and_keeps_its_focus", async () => {
    rememberSearch("me", "tide pools");
    serveSearch(() => answer([]));
    renderExplore();
    type("salt");
    const clear = screen.getByTestId("explore.searchField.clear");
    expect(clear).toHaveAccessibleName(CLEAR_SEARCH);
    expect(clear).toHaveClass("size-8");
    expect(screen.getByTestId("explore.searchField").lastElementChild).toBe(clear);
    clear.focus();
    fireEvent.click(clear);
    expect(field()).toHaveValue("");
    expect(field()).toHaveFocus();
    expect(screen.getByTestId(byNode("explore.skyCard"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("explore.recent", "tide-pools"))).toBeInTheDocument();
  });

  it("explore_md_15_back_mid_query_clears_to_rest_and_never_leaves_explore", async () => {
    serveSearch(() => answer([]));
    renderExplore();
    type("salt");
    // The browser's Back pops the one entry the search added.
    window.history.replaceState(null, "", "/explore");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(field()).toHaveValue("");
    expect(screen.getByTestId(byNode("explore.skyCard"))).toBeInTheDocument();
  });

  it("explore_md_17_an_emptied_field_returns_to_rest", async () => {
    serveSearch(() => answer([]));
    renderExplore();
    type("salt");
    type("");
    expect(screen.getByTestId(byNode("explore.skyCard"))).toBeInTheDocument();
  });

  it("explore_md_19_query_and_rows_stand_as_left_on_return", async () => {
    const asks = serveSearch(() => answer([{ node: post("p1", "Salt maps") }]));
    const first = renderExplore();
    type("salt");
    await waitFor(() => expect(rowNames()).toEqual(["Salt maps"]));
    first.unmount();
    renderExplore();
    expect(field()).toHaveValue("salt");
    expect(rowNames()).toEqual(["Salt maps"]);
    // A restore is not a refine: nothing new is asked.
    expect(asks).toHaveLength(1);
  });

  it("explore_md_21_23_opening_a_result_writes_the_query_on_the_device_only", async () => {
    serveSearch(() => answer([{ node: post("p1", "Salt maps") }]));
    renderExplore();
    type("Salt");
    await waitFor(() => expect(rowNames()).toEqual(["Salt maps"]));
    fireEvent.click(screen.getByTestId(byNode("explore.result", "1")));
    expect(readRecents("me")).toEqual(["Salt"]);
  });

  it("explore_md_25_the_action_key_dismisses_the_keyboard_and_keeps_the_query", async () => {
    const asks = serveSearch(() => answer([]));
    renderExplore();
    type("coast road");
    await waitFor(() => expect(asks).toHaveLength(1));
    field().focus();
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(field()).not.toHaveFocus();
    expect(readRecents("me")).toEqual(["coast road"]);
    // NEVER anything else happens: no further read.
    expect(asks).toHaveLength(1);
  });

  it("explore_md_27_ten_newest_first_and_a_query_met_again_moves_up_never_twice", () => {
    let list: readonly string[] = [];
    for (let i = 0; i < 12; i += 1) list = withRecent(list, `q${i}`);
    expect(list).toHaveLength(RECENTS_KEPT);
    expect(list[0]).toBe("q11");
    list = withRecent(list, "Q5");
    expect(list[0]).toBe("Q5");
    expect(list.filter((entry) => entry.toLowerCase() === "q5")).toHaveLength(1);
  });

  it("explore_md_29_33_a_recent_carries_no_x_and_a_tap_runs_it_again", async () => {
    const asks = serveSearch(() => answer([]));
    rememberSearch("me", "#saltmaps");
    renderExplore();
    const recent = screen.getByTestId(byNode("explore.recent", "saltmaps"));
    expect(within(recent).queryByRole("button")).toBeNull();
    fireEvent.click(recent);
    expect(field()).toHaveValue("#saltmaps");
    await waitFor(() => expect(asks.map((ask) => ask.query)).toEqual(["#saltmaps"]));
  });

  // `RecentRow` (_shared.jsx:1007-1041, round 62; jakob 2026-11-23, no
  // wrapping for tags in lists): one line, a 128-character tag ends in "…".
  it("a_recent_stands_on_one_line_and_a_long_tag_is_cut_whole_in_its_words", () => {
    const LONG = `#${"sweepfixture".repeat(10)}abcdefgh`;
    serveSearch(() => answer([]));
    rememberSearch("me", LONG);
    renderExplore();
    const query = screen.getByTestId(byNode("explore.recent.query", recentNodeKey(LONG)));
    expect(query.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["min-w-0", "overflow-hidden", "text-ellipsis", "whitespace-nowrap"]),
    );
    expect(query).toHaveTextContent(LONG);
  });

  it("explore_md_31_recents_are_kept_per_account_and_a_guests_on_the_device_alone", () => {
    rememberSearch("me", "mine");
    rememberSearch("other", "theirs");
    rememberSearch(null, "a guest's");
    renderExplore();
    expect(screen.getByTestId(byNode("explore.recent", "mine"))).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("explore.recent", "theirs"))).toBeNull();
    expect(screen.queryByTestId(byNode("explore.recent", "a-guest-s"))).toBeNull();
  });

  it("explore_md_35_37_a_guest_has_the_bare_band_and_no_your_topics", () => {
    renderExplore({ guest: true });
    expect(screen.queryByTestId(byNode("explore.band.bell"))).toBeNull();
    expect(screen.queryByTestId(byNode("explore.yourTagsDoor"))).toBeNull();
  });

  it("explore_md_57_61_the_legal_doors_end_a_guests_page_and_no_members", () => {
    rememberSearch(null, "coast road");
    const guest = renderExplore({ guest: true });
    const line = theLegalDoors("explore.legal")[0]!.parentElement!;
    const recent = screen.getByTestId(byNode("explore.recent", "coast-road"));
    expect(recent.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    guest.unmount();
    renderExplore();
    expectNoLegalDoors();
  });

  // ExploreNone.md:9 ends the page with them; ExploreSearch.md:107 puts them in
  // the collapsing top once rows stand.
  it("explore_none_md_9_the_doors_end_a_guests_empty_answer_and_ride_the_top_over_rows", async () => {
    let hits: Hit[] = [];
    serveSearch(() => answer(hits));
    renderExplore({ guest: true });
    type("slipwaylight");
    const empty = await screen.findByTestId(byNode("explore.empty"));
    const line = theLegalDoors("explore.legal")[0]!.parentElement!;
    expect(empty.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByTestId("collapsing-top")).not.toContainElement(line);
    hits = [{ node: tag("saltmaps") }];
    type("salt");
    await waitFor(() => expect(rowNames()).toHaveLength(1));
    expect(screen.getByTestId("collapsing-top").lastElementChild).toBe(theLegalDoors("explore.legal")[0]!.parentElement);
  });

  it("explore_md_41_your_topics_second_line_counts_the_topics_held_and_the_door_opens_the_list", async () => {
    const asked: unknown[] = [];
    server.use(
      gqlLink.query("HeldTopicsCount", ({ variables }) => {
        asked.push(variables);
        return HttpResponse.json({
          data: { me: { __typename: "User", id: "me", heldTopics: { __typename: "HeldTopicConnection", totalCount: 5 } } },
        });
      }),
    );
    renderExplore();
    const door = screen.getByTestId(byNode("explore.yourTagsDoor"));
    expect(within(door).getByTestId(byNode("explore.yourTagsDoor.title"))).toHaveTextContent("Your tags");
    expect(within(door).getByTestId(byNode("explore.yourTagsDoor.chevron"))).toBeInTheDocument();
    expect(await within(door).findByTestId(byNode("explore.yourTagsDoor.second"))).toHaveTextContent("5 held");
    // Round 84 renamed the door: the old path stands nowhere.
    expect(screen.queryByTestId(byNode("explore.topics"))).toBeNull();
    // The count is the length of the list the door opens: pending acts in.
    expect(asked).toEqual([{ includePending: true }]);
    expect(within(door).getByRole("link")).toHaveAttribute("href", "/explore/topics");
  });

  // Explore.md:39 Your topics alone, with no second line, GIVEN the held count
  // has not arrived; :41 … and 0 held GIVEN the reader holds no topic.
  it("explore_md_39_41_no_second_line_before_the_count_and_0_held_for_none", async () => {
    server.use(
      gqlLink.query("HeldTopicsCount", () =>
        HttpResponse.json({
          data: { me: { __typename: "User", id: "me", heldTopics: { __typename: "HeldTopicConnection", totalCount: 0 } } },
        }),
      ),
    );
    renderExplore();
    const door = screen.getByTestId(byNode("explore.yourTagsDoor"));
    expect(within(door).queryByTestId(byNode("explore.yourTagsDoor.second"))).toBeNull();
    expect(await within(door).findByTestId(byNode("explore.yourTagsDoor.second"))).toHaveTextContent("0 held");
  });

  it("explore_md_41_the_door_prints_no_count_it_could_not_read", async () => {
    // The count's absence is read once its failed read has answered and been
    // delivered, never after a guessed sleep.
    let counted = 0;
    server.use(
      gqlLink.query("HeldTopicsCount", () => {
        counted += 1;
        return HttpResponse.error();
      }),
    );
    renderExplore();
    const door = screen.getByTestId(byNode("explore.yourTagsDoor"));
    await waitFor(() => expect(counted).toBe(1));
    await act(() => settleFetches());
    expect(within(door).queryByTestId(byNode("explore.yourTagsDoor.second"))).toBeNull();
    expect(within(door).getByRole("link")).toHaveAttribute("href", "/explore/topics");
  });
});

describe("Explore searching", () => {
  // ExploreSearch.md:5 — explore.searchField and the trigger row under it
  // collapse together on the way down and return together on the way up, as
  // History's search top does: one CollapsingTop holds both.
  it("explore_search_md_5_the_field_and_the_trigger_row_collapse_and_return_together", async () => {
    serveSearch(() => answer([{ node: post("p1", "Salt maps") }]));
    renderExplore();
    const region = screen.getByTestId("collapsing-top");
    // At rest the field stands in the flow: nothing pins it, nothing hides it.
    expect(region).toContainElement(field());
    expect(region.className).not.toContain("sticky");

    type("salt");
    const trigger = screen.getByTestId(byNode("explore.filterTrigger"));
    expect(region).toContainElement(field());
    expect(region).toContainElement(trigger);
    expect(region.className).toContain("sticky");

    // jsdom has no layout: the region is 100px tall over a 900px window.
    Object.defineProperty(window, "innerHeight", { value: 900, configurable: true });
    Object.defineProperty(region, "offsetHeight", { value: 100, configurable: true });
    (region.previousElementSibling as HTMLElement).getBoundingClientRect = () =>
      ({ top: -window.scrollY }) as DOMRect;
    const scrollTo = async (y: number) => {
      Object.defineProperty(window, "scrollY", { value: y, configurable: true });
      await act(async () => {
        window.dispatchEvent(new Event("scroll"));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
      });
    };
    await scrollTo(600);
    expect(region.className).toContain("-translate-y-");
    await scrollTo(0);
    expect(region.className).toContain("translate-y-0");
    expect(region).toContainElement(screen.getByTestId(byNode("explore.filterTrigger")));
    Object.defineProperty(window, "innerHeight", { value: 768, configurable: true });
  });

  it("explore_search_md_3_results_refine_as_the_reader_types_once_typing_settles", async () => {
    const asks = serveSearch((ask) => answer([{ node: post("p1", `${ask.query} maps`) }]));
    renderExplore({ debounceMs: 30 });
    type("s");
    type("sa");
    type("salt");
    await waitFor(() => expect(rowNames()).toEqual(["salt maps"]));
    expect(asks.map((ask) => ask.query)).toEqual(["salt"]);
  });

  it("explore_filter_md_7_15_explore_search_md_21_the_default_asks_every_kind_ranked_and_names_no_seen", async () => {
    const asks = serveSearch(() => answer([]));
    renderExplore();
    type("salt");
    await waitFor(() => expect(asks).toHaveLength(1));
    expect(asks[0]).toMatchObject({ kinds: null, order: "RANKED", namesSeen: false, viewer: "me" });
  });

  // Seam 296: a filter kept while search still had a seen switch reads past
  // it — no seen variable is sent and the trigger names no seen deviation.
  it("seam_296_a_filter_kept_with_a_seen_toggle_asks_no_seen_rule", async () => {
    window.localStorage.setItem(
      "cogra.explore.filter.me",
      JSON.stringify({ kinds: [], order: "ranked", seen: true }),
    );
    const asks = serveSearch(() => answer([]));
    renderExplore();
    type("salt");
    await waitFor(() => expect(asks).toHaveLength(1));
    expect(asks[0]).toMatchObject({ order: "RANKED", namesSeen: false });
    expect(screen.getByTestId(byNode("explore.filterTrigger"))).toHaveTextContent("Everything");
  });

  it("explore_search_md_5_7_13_ranked_rows_carry_their_rank_and_the_seam_stands_before_the_unscored", async () => {
    serveSearch(() =>
      answer([
        { node: post("p1", "Salt maps of the coast road", { cover: true }), score: 9.1 },
        { node: comment("c1", "The wax-stick ones", "Salt flats at first light"), score: 2.1 },
        { node: post("p4", "Salt rubbing", { hoursAgo: 24 * 400 }), score: null },
      ]),
    );
    renderExplore();
    type("@sol salt");
    await waitFor(() => expect(rowNames()).toHaveLength(3));
    expect(screen.getByTestId(byNode("explore.result.rank", "1"))).toHaveTextContent("9.10");
    expect(screen.getByTestId(byNode("explore.result.rank", "2"))).toHaveTextContent("2.10");
    // Past the seam the age replaces the rank, in the one ladder (:9).
    expect(screen.queryByTestId(byNode("explore.result.rank", "3"))).toBeNull();
    expect(screen.getByTestId(byNode("explore.result.value", "3"))).toHaveTextContent(/^\d\d\.\d\d\.\d{4}$/);
    const seam = screen.getByTestId(byNode("explore.seam", "content"));
    expect(seam).toHaveTextContent("Beyond your reach — newest first");
    const third = screen.getByTestId(byNode("explore.result", "3"));
    expect(seam.compareDocumentPosition(third) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // ExploreSearch.md:9 the results stand people, then topics, then content;
  // :11 each section stands its own ranked head then its own rest, and
  // explore.seam closes the head of each section that has a rest, one per
  // section, keyed people, topics or content. ExplorePerson.md:15 the people's
  // seam before explore.profilesDoor; :17 a person past it carries nothing on
  // its right edge.
  it("explore_search_md_9_11_each_section_closes_its_head_with_its_own_seam", async () => {
    serveSearch(() =>
      answer(
        [
          { node: person("u1", "Sal Torres", "saltorres"), score: 4.2 },
          { node: person("u2", "Ines Salas", "inesalas"), score: null },
          { node: tag("saltmaps"), score: 3.3 },
          { node: tag("saltcrust"), score: null },
          { node: post("p1", "Salt maps", { cover: false }), score: 9.1 },
          { node: post("p2", "Salt rubbing"), score: null },
        ],
        { hasMorePeople: true },
      ),
    );
    renderExplore();
    type("sal");
    await waitFor(() => expect(rowNames()).toHaveLength(6));
    const seams = screen.getAllByTestId(byNode("explore.seam"));
    expect(seams.map((seam) => seam.getAttribute("data-testid-key"))).toEqual(["people", "tags", "content"]);
    const resultAt = (key: string) => screen.getByTestId(byNode("explore.result", key));
    const before = (a: Element, b: Element) =>
      expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Each seam sits between its section's head and its rest.
    before(resultAt("1"), seams[0]!);
    before(seams[0]!, resultAt("2"));
    before(resultAt("3"), seams[1]!);
    before(seams[1]!, resultAt("4"));
    before(resultAt("5"), seams[2]!);
    before(seams[2]!, resultAt("6"));
    // The people's seam stands before the door.
    before(seams[0]!, screen.getByTestId(byNode("explore.profilesDoor")));
    // A person past the seam carries nothing on its right edge.
    expect(screen.queryByTestId(byNode("explore.result.rank", "2"))).toBeNull();
    expect(screen.queryByTestId(byNode("explore.result.value", "2"))).toBeNull();
  });

  it("explore_search_md_11_a_tag_or_person_past_the_seam_carries_nothing_on_its_edge", async () => {
    serveSearch(() => answer([{ node: person("u1", "Sal Torres", "saltorres") }, { node: tag("saltmaps") }]));
    renderExplore();
    type("sal");
    await waitFor(() => expect(rowNames()).toHaveLength(2));
    for (const key of ["1", "2"]) {
      expect(screen.queryByTestId(byNode("explore.result.rank", key))).toBeNull();
      expect(screen.queryByTestId(byNode("explore.result.value", key))).toBeNull();
    }
  });

  it("explore_search_md_17_19_the_trigger_reads_everything_and_says_what_the_search_shows", async () => {
    serveSearch(() => answer([]));
    renderExplore();
    type("salt");
    const trigger = screen.getByTestId(byNode("explore.filterTrigger"));
    expect(trigger).toHaveTextContent("Everything");
    expect(trigger).toHaveAttribute("aria-label", "Everything, what the search shows");
  });

  it("explore_search_md_31_43_45_an_indirect_rows_second_line_names_what_it_was_found_through", async () => {
    serveSearch(() =>
      answer([{ node: tag("saltmaps"), score: 3.4 }, { node: comment("c1", "The wax-stick ones", "Salt flats"), score: 2.1 }]),
    );
    renderExplore();
    type("@sol salt");
    await waitFor(() => expect(rowNames()).toHaveLength(2));
    expect(screen.getByTestId(byNode("explore.result.sub", "1"))).toHaveTextContent("tagged by @sol");
    expect(screen.getByTestId(byNode("explore.result.sub", "2"))).toHaveTextContent("on Salt flats");
    // Search-into-a-thread: the comment opens its thread landed on it.
    expect(screen.getByTestId(byNode("explore.result", "2"))).toHaveAttribute(
      "href",
      "/posts/p-root?comment=c1&from=search",
    );
  });

  it("explore_search_md_49_a_sensitive_result_wears_the_text_tile_never_its_cover", async () => {
    serveSearch(() => answer([{ node: post("p1", "Salt", { cover: true, sensitive: true }), score: 1 }]));
    renderExplore();
    type("salt");
    await waitFor(() => expect(rowNames()).toEqual(["Salt"]));
    const mark = screen.getByTestId(byNode("explore.result.mark", "1"));
    expect(mark.querySelector("img")).toBeNull();
    expect(mark).toHaveTextContent("T");
  });

  it("explore_search_md_55_57_stale_rows_stay_readable_then_loading_shows_past_200ms", async () => {
    serveSearch(async (ask) => {
      if (ask.query === "salt flats") await delay(LOADING_LADDER_MS * 3);
      return answer([{ node: post("p1", `${ask.query} maps`) }]);
    });
    renderExplore();
    type("salt");
    await waitFor(() => expect(rowNames()).toEqual(["salt maps"]));
    type("salt flats");
    // Within the window the rows on screen stay and nothing says Loading.
    await new Promise((resolve) => setTimeout(resolve, LOADING_LADDER_MS / 2));
    expect(rowNames()).toEqual(["salt maps"]);
    expect(screen.queryByTestId("explore-loading")).toBeNull();
    expect(await screen.findByTestId("explore-loading")).toHaveTextContent("Loading…");
    await waitFor(() => expect(rowNames()).toEqual(["salt flats maps"]));
  });

  it("explore_search_md_59_63_a_failed_refine_keeps_the_rows_under_couldnt_load_more_and_retry_asks_again", async () => {
    let down = false;
    const asks = serveSearch((ask) => (down ? null : answer([{ node: post("p1", `${ask.query} maps`) }])));
    renderExplore();
    type("salt");
    await waitFor(() => expect(rowNames()).toEqual(["salt maps"]));
    down = true;
    type("salt flats");
    expect(await screen.findByTestId("explore-refine-failed")).toHaveTextContent("Couldn't load more");
    expect(rowNames()).toEqual(["salt maps"]);
    down = false;
    fireEvent.click(screen.getByTestId("explore-retry"));
    await waitFor(() => expect(rowNames()).toEqual(["salt flats maps"]));
    expect(asks.map((ask) => ask.query)).toEqual(["salt", "salt flats", "salt flats"]);
  });

  // ExploreSearch.md:69 WHEN a read fails GIVEN nothing is loaded -> Can't
  // reach the server — results can't load right now. over an outlined Retry
  // stands in the results' place AND NEVER the line says try again.
  it("explore_search_md_69_a_failed_read_with_nothing_loaded_says_the_noun_line_over_retry", async () => {
    serveSearch(() => null);
    renderExplore();
    type("salt");
    const line = await screen.findByTestId("explore-transport-error");
    expect(line).toHaveTextContent("Can't reach the server — results can't load right now.");
    expect(line.textContent).not.toMatch(/try again/i);
    const retry = screen.getByTestId("explore-retry");
    expect(retry).toHaveTextContent("Retry");
    expect(retry.className).toContain("border-outline");
    // Over: the line, then the Retry under it, in one column.
    expect(line.parentElement).toHaveClass("flex-col");
    expect(line.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("explore_search_md_65_a_guests_results_stand_newest_with_ages_no_rank_no_seam", async () => {
    const asks = serveSearch(() =>
      answer([{ node: post("p1", "Salt", { hoursAgo: 2 }) }, { node: tag("saltmaps") }]),
    );
    renderExplore({ guest: true });
    type("salt");
    await waitFor(() => expect(rowNames()).toHaveLength(2));
    expect(asks[0]).toMatchObject({ order: "NEWEST", viewer: null });
    expect(screen.getByTestId(byNode("explore.result.value", "1"))).toHaveTextContent("2h");
    expect(screen.queryByTestId(byNode("explore.result.value", "2"))).toBeNull();
    expect(screen.queryAllByTestId(byNode("explore.seam"))).toHaveLength(0);
    expect(screen.queryAllByTestId(byNode("explore.result.rank"))).toHaveLength(0);
  });

  it("explore_search_md_71_77_under_newest_no_seam_no_rank_and_ages_but_tags_and_people", async () => {
    window.localStorage.setItem(
      "cogra.explore.filter.me",
      JSON.stringify({ kinds: [], order: "newest", seen: false }),
    );
    const asks = serveSearch(() =>
      answer([
        { node: person("u1", "Sal Torres", "saltorres") },
        { node: tag("saltmaps") },
        { node: comment("c1", "The wax-stick ones", "Salt flats", 2) },
      ]),
    );
    renderExplore();
    type("sal");
    await waitFor(() => expect(rowNames()).toHaveLength(3));
    expect(asks[0]).toMatchObject({ order: "NEWEST" });
    expect(screen.queryAllByTestId(byNode("explore.seam"))).toHaveLength(0);
    expect(screen.queryByTestId(byNode("explore.result.value", "1"))).toBeNull();
    expect(screen.queryByTestId(byNode("explore.result.value", "2"))).toBeNull();
    expect(screen.getByTestId(byNode("explore.result.value", "3"))).toHaveTextContent("2h");
    // The trigger speaks the deviation from the reader's default (ExploreFilter.md:17).
    expect(screen.getByTestId(byNode("explore.filterTrigger"))).toHaveTextContent("Everything · newest");
  });

  it("explore_filter_md_39_no_result_is_marked_seen_by_standing_in_view", async () => {
    let marked = 0;
    server.use(
      gqlLink.mutation("MarkSeen", () => {
        marked += 1;
        return HttpResponse.json({ data: null });
      }),
    );
    serveSearch(() => answer([{ node: post("p1", "Salt"), score: 1 }]));
    renderExplore();
    type("salt");
    await waitFor(() => expect(rowNames()).toEqual(["Salt"]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(marked).toBe(0);
  });

  it("opens_the_searching_help_by_its_own_name", async () => {
    serveSearch(() => answer([]));
    renderExplore();
    type("salt");
    fireEvent.click(screen.getByRole("button", { name: HOW_SEARCHING_WORKS }));
    const dialog = await screen.findByTestId("explore-help-dialog");
    // copy-voice, *Searching* (the Explore tab's results): titled Searching,
    // its first paragraph carrying the handle-or-tag sentence (jakob
    // 2026-12-16, wording 1), its second unchanged.
    expect(within(dialog).getByRole("heading")).toHaveTextContent(/^Searching$/);
    expect(dialog).toHaveTextContent(
      "Start with # to find tags and what carries them. You can put a word after a handle or a tag. The search then stays with what that person made, or with what carries that tag, and looks for the word in the titles.",
    );
    expect(dialog).toHaveTextContent("Your searches stay on this device.");
  });
});

describe("the search filter sheet", () => {
  async function openSheet() {
    type("salt");
    fireEvent.click(screen.getByTestId(byNode("explore.filterTrigger")));
    return screen.getByTestId(byNode("explore.filterSheet"));
  }

  it("explore_filter_md_3_9_21_23_kinds_order_and_the_foot", async () => {
    serveSearch(() => answer([]));
    renderExplore();
    const sheet = await openSheet();
    const chips = within(sheet)
      .getAllByTestId(/^explore\.filterSheet\.kinds\.\w+Chip$/)
      .map((chip) => chip.textContent);
    expect(chips).toEqual(["Posts", "Comments", "Profiles", "Tags"]);
    expect(within(sheet).getByTestId(byNode("explore.filterSheet.order.picker.rankedOption"))).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // Seam 296 (jakob, 2026-11-11): search never looks at the seen-list, so
    // the search filter draws no seen switch for a reader either.
    expect(within(sheet).queryByRole("checkbox", { name: "Show what you've already seen" })).toBeNull();
    expect(within(sheet).queryByTestId("explore.filterSheet.order.seen")).toBeNull();
    const foot = within(sheet).getByTestId(byNode("explore.filterSheet.foot"));
    expect(within(foot).getAllByRole("button").map((button) => button.textContent)).toEqual(["Reset", "Done"]);
  });

  // Seam 314 / copy-voice *The filter*: the sections carry no hint; the
  // Ranked / Newest explainer moved whole into the sheet's "?".
  it("explains nothing in its sections; the ? holds the Ranked / Newest explainer", async () => {
    serveSearch(() => answer([]));
    renderExplore();
    const sheet = await openSheet();
    expect(within(sheet).queryByTestId("explore.filterSheet.kinds.hint")).toBeNull();
    expect(within(sheet).queryByTestId("explore.filterSheet.order.hint")).toBeNull();
    expect(sheet).not.toHaveTextContent("Combine");
    expect(sheet).not.toHaveTextContent("Ranked puts");
    fireEvent.click(within(sheet).getByTestId(byNode("explore.filterSheet.help")));
    expect(await screen.findByTestId("explore-filter-help-dialog")).toHaveTextContent(
      "Ranked puts what's closest to you first — your view, no one else's. Newest ignores it and lists by time.",
    );
  });

  // Seam 324 on 323-1: the one filter text, its seen clause absent on search
  // (the clause is the feed's, "— on the feed —"; search never looks at the
  // seen list, seam 296).
  it("says the filter text without the seen clause in search's ?", async () => {
    serveSearch(() => answer([]));
    renderExplore();
    const sheet = await openSheet();
    fireEvent.click(within(sheet).getByTestId(byNode("explore.filterSheet.help")));
    const help = await screen.findByTestId("explore-filter-help-dialog");
    expect(help).toHaveTextContent(
      "What you let in, and in what order — the kinds combine freely, ranked or newest is one choice. Nothing changes until you press Done, and nothing here is signed or shared.",
    );
    expect(help).not.toHaveTextContent("already seen");
  });

  it("explore_filter_md_5_25_33_chips_combine_stage_and_done_requeries_once", async () => {
    const asks = serveSearch(() => answer([]));
    renderExplore();
    const sheet = await openSheet();
    await waitFor(() => expect(asks).toHaveLength(1));
    fireEvent.click(within(sheet).getByTestId("explore.filterSheet.kinds.postsChip"));
    fireEvent.click(within(sheet).getByTestId("explore.filterSheet.kinds.tagsChip"));
    fireEvent.click(within(sheet).getByTestId(byNode("explore.filterSheet.order.picker.newestOption")));
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Nothing behind the sheet moves before Done.
    expect(asks).toHaveLength(1);
    fireEvent.click(within(sheet).getByTestId(byNode("explore.filterSheet.foot.done")));
    await waitFor(() => expect(asks).toHaveLength(2));
    expect(asks[1]).toMatchObject({ kinds: ["POST", "HASHTAG"], order: "NEWEST", namesSeen: false });
    expect(screen.getByTestId(byNode("explore.filterTrigger"))).toHaveTextContent("2 kinds · newest");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asks).toHaveLength(2);
  });

  it("explore_filter_md_31_reset_stages_the_default_and_asks_nothing", async () => {
    const asks = serveSearch(() => answer([]));
    renderExplore();
    const sheet = await openSheet();
    await waitFor(() => expect(asks).toHaveLength(1));
    const posts = within(sheet).getByTestId("explore.filterSheet.kinds.postsChip");
    fireEvent.click(posts);
    expect(posts).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(sheet).getByTestId(byNode("explore.filterSheet.foot.reset")));
    expect(posts).toHaveAttribute("aria-checked", "false");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asks).toHaveLength(1);
  });

  it("explore_filter_md_35_37_every_other_exit_drops_what_was_staged", async () => {
    const asks = serveSearch(() => answer([]));
    renderExplore();
    const sheet = await openSheet();
    await waitFor(() => expect(asks).toHaveLength(1));
    fireEvent.click(within(sheet).getByTestId("explore.filterSheet.kinds.postsChip"));
    fireEvent.keyDown(sheet, { key: "Escape" });
    fireEvent(sheet, new Event("cancel"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asks).toHaveLength(1);
    expect(screen.getByTestId(byNode("explore.filterTrigger"))).toHaveTextContent("Everything");
  });

  // ExploreFilter.md:41 ALWAYS the search filter carries no
  // explore.filterSheet.order, so no Ranked, no Newest and no Show what you've
  // already seen, and holds explore.filterSheet.kinds and
  // explore.filterSheet.foot alone GIVEN the reader is a guest.
  it("explore_filter_md_41_a_guests_filter_holds_the_kinds_and_the_foot_alone", async () => {
    serveSearch(() => answer([]));
    renderExplore({ guest: true });
    const sheet = await openSheet();
    expect(within(sheet).queryByRole("checkbox", { name: "Show what you've already seen" })).toBeNull();
    expect(within(sheet).queryByTestId("explore.filterSheet.order")).toBeNull();
    expect(within(sheet).queryByText("Ranked")).toBeNull();
    expect(within(sheet).queryByText("Newest")).toBeNull();
    expect(within(sheet).getByTestId("explore.filterSheet.kinds")).toBeInTheDocument();
    expect(within(sheet).getByTestId("explore.filterSheet.foot")).toBeInTheDocument();
  });
});

describe("nothing found, and comments without a scope", () => {
  it("explore_none_md_3_5_7_nothing_carries_that_name_until_a_name_does", async () => {
    serveSearch((ask) => (ask.query === "salt" ? answer([{ node: post("p1", "Salt maps") }]) : answer([])));
    renderExplore();
    type("@nobody brackish");
    expect(await screen.findByTestId(byNode("explore.empty.title"))).toHaveTextContent(
      /^Nothing carries that name\.$/,
    );
    type("salt");
    await waitFor(() => expect(rowNames()).toEqual(["Salt maps"]));
    expect(screen.queryByTestId(byNode("explore.empty"))).toBeNull();
  });

  function commentsOnly(kinds: string[]) {
    window.localStorage.setItem("cogra.explore.filter.me", JSON.stringify({ kinds, order: "ranked", seen: false }));
  }

  it("explore_unscoped_md_3_5_9_comments_alone_and_no_scope_say_the_way_and_stand_no_row", async () => {
    const asks = serveSearch(() => answer([{ node: post("p1", "never drawn") }]));
    commentsOnly(["comments"]);
    renderExplore();
    type("salt flats");
    expect(await screen.findByTestId(byNode("explore.empty.title"))).toHaveTextContent(
      "Found through people and tags — start with @handle or #tag.",
    );
    expect(rowNames()).toEqual([]);
    expect(screen.getByTestId(byNode("explore.filterTrigger"))).toHaveTextContent("Comments");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asks).toHaveLength(0);
  });

  it("explore_unscoped_md_7_beside_another_kind_the_line_stands_after_the_last_row", async () => {
    serveSearch(() => answer([{ node: post("p1", "Salt flats") }]));
    commentsOnly(["posts", "comments"]);
    renderExplore();
    type("salt flats");
    await waitFor(() => expect(rowNames()).toEqual(["Salt flats"]));
    const line = screen.getByTestId(byNode("explore.empty"));
    const row = screen.getByTestId(byNode("explore.result", "1"));
    expect(row.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // ExploreUnscoped.md:11 ALWAYS explore.empty alone reads Found through people
  // and tags — start with @handle or #tag. where results would stand, and no
  // other line stands beside it GIVEN Comments is on beside another kind, the
  // query names no @handle or #tag, and the other kinds found nothing.
  it("explore_unscoped_md_11_beside_another_kind_with_nothing_found_the_scope_line_stands_alone", async () => {
    const asks = serveSearch(() => answer([]));
    commentsOnly(["posts", "comments"]);
    renderExplore();
    type("salt flats");
    await waitFor(() => expect(asks).toHaveLength(1));
    const empties = await screen.findAllByTestId(byNode("explore.empty"));
    expect(empties).toHaveLength(1);
    expect(within(empties[0]!).getByTestId(byNode("explore.empty.title"))).toHaveTextContent(
      "Found through people and tags — start with @handle or #tag.",
    );
    expect(screen.queryByText(/Nothing carries that name/)).toBeNull();
    expect(rowNames()).toEqual([]);
  });

  it("explore_unscoped_md_13_a_scoped_query_replaces_the_line_with_the_comments", async () => {
    serveSearch(() => answer([{ node: comment("c1", "Wax sticks", "Salt flats"), score: 1 }]));
    commentsOnly(["comments"]);
    renderExplore();
    type("@sol salt");
    await waitFor(() => expect(rowNames()).toEqual(["Wax sticks"]));
    expect(screen.queryByTestId(byNode("explore.empty"))).toBeNull();
  });
});

// THE DOORS OVER RESULTS (jakob 2026-12-23, D): ExploreSearch.md:107-109,
// ExploreFilter.md:43-45, ExploreUnscoped.md:15-17.
describe("a guest's legal doors while searching", () => {
  const theLine = () => theLegalDoors("explore.legal")[0]!.parentElement!;
  const expectInTheTop = () => expect(screen.getByTestId("collapsing-top").lastElementChild).toBe(theLine());
  const expectAtTheEnd = () => {
    const line = theLine();
    expect(screen.getByTestId("collapsing-top")).not.toContainElement(line);
    expect(screen.getByRole("region", { name: "Results" }).compareDocumentPosition(line)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  };
  const openSheet = () => {
    fireEvent.click(screen.getByTestId("explore.filterTrigger"));
    return screen.getByTestId("explore.filterSheet").closest("dialog")!;
  };
  const show = (...chips: string[]) => {
    openSheet();
    for (const chip of chips) fireEvent.click(screen.getByTestId(`explore.filterSheet.kinds.${chip}`));
    fireEvent.click(screen.getByTestId("explore.filterSheet.foot.done"));
  };

  it("explore_search_md_107_they_are_the_last_line_of_the_collapsing_top_from_the_first_keystroke", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    serveSearch(async () => {
      await held;
      return answer([{ node: post("p1", "Salt maps") }]);
    });
    renderExplore({ guest: true });
    type("salt");
    expectInTheTop();
    release();
    await waitFor(() => expect(rowNames()).toEqual(["Salt maps"]));
    expectInTheTop();
  });

  it("explore_search_md_107_they_stay_in_the_top_where_the_results_did_not_arrive", async () => {
    serveSearch(() => null);
    renderExplore({ guest: true });
    type("salt");
    await screen.findByTestId("explore-transport-error");
    expectInTheTop();
  });

  it("no doors stand over a signed-in reader's results", async () => {
    serveSearch(() => answer([{ node: post("p1", "Salt maps") }]));
    renderExplore();
    type("salt");
    await waitFor(() => expect(rowNames()).toHaveLength(1));
    expectNoLegalDoors();
  });

  it("explore_search_md_109_the_way_back_finds_the_rows_and_the_place", async () => {
    const asks = serveSearch(() => answer([{ node: post("p1", "Salt maps") }]));
    const scroller = document.createElement("div");
    document.body.append(scroller);
    const page = (
      <ScrollHostProvider value={{ current: scroller }}>
        <ExploreView initialQuery={null} debounceMs={0} now={NOW} />
      </ScrollHostProvider>
    );
    const left = renderWithProviders(page);
    type("salt");
    await waitFor(() => expect(rowNames()).toHaveLength(1));
    scroller.scrollTop = 420;
    left.unmount();
    scroller.scrollTop = 0;
    renderWithProviders(page);
    expect(rowNames()).toEqual(["Salt maps"]);
    expect(field()).toHaveValue("salt");
    expect(scroller.scrollTop).toBe(420);
    await waitFor(expectInTheTop);
    expect(asks).toHaveLength(1);
    scroller.remove();
  });

  // The sheet is a modal dialog, so the browser makes the page beneath inert.
  it("explore_filter_md_43_45_they_stay_on_the_page_under_the_open_sheet", async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    serveSearch(() => answer([{ node: post("p1", "Salt maps") }]));
    renderExplore({ guest: true });
    type("salt");
    await waitFor(() => expect(rowNames()).toHaveLength(1));
    showModal.mockClear();
    const sheet = openSheet();
    expect(showModal.mock.contexts).toContain(sheet);
    expect(sheet.open).toBe(true);
    const line = screen.getByTestId("explore.legal");
    expect(screen.getByTestId("collapsing-top").lastElementChild).toBe(line);
    expect(sheet).not.toContainElement(line);
    showModal.mockRestore();
  });

  it("explore_unscoped_md_15_they_end_the_page_where_no_row_stands", async () => {
    serveSearch(() => answer([{ node: post("p1", "never drawn") }]));
    renderExplore({ guest: true });
    type("salt flats");
    await waitFor(() => expect(rowNames()).toHaveLength(1));
    show("commentsChip");
    await screen.findByTestId("explore.empty");
    expect(rowNames()).toEqual([]);
    expectAtTheEnd();
  });

  it("explore_unscoped_md_15_they_ride_the_top_where_other_kinds_rows_stand_and_end_the_page_where_none_does", async () => {
    let hits: Hit[] = [{ node: post("p1", "Salt flats") }];
    serveSearch(() => answer(hits));
    renderExplore({ guest: true });
    type("salt flats");
    await waitFor(() => expect(rowNames()).toHaveLength(1));
    show("postsChip", "commentsChip");
    await screen.findByTestId("explore.empty");
    expect(rowNames()).toEqual(["Salt flats"]);
    expectInTheTop();
    hits = [];
    type("salt flat");
    await waitFor(() => expect(rowNames()).toEqual([]));
    expect(screen.getByTestId("explore.empty")).toBeInTheDocument();
    expectAtTheEnd();
  });
});

// nodes.json: each path the three boards register stands on the page in one of
// its states, the reader's and the guest's together.
describe("every path the registry gives", () => {
  const HITS: Hit[] = [
    { node: tag("saltmaps"), score: 3.3 },
    { node: post("p1", "Salt maps of the coast road"), score: 9.1 },
    { node: comment("c1", "The wax-stick ones", "Salt flats at first light"), score: 2.1 },
    { node: post("p2", "Salt rubbing"), score: null },
  ];

  async function searching(guest: boolean) {
    serveSearch(() => answer(HITS));
    const view = renderExplore({ guest });
    type("salt");
    await waitFor(() => expect(rowNames()).toHaveLength(4));
    return view;
  }

  it("ExploreSearch", async () => {
    // The guest first: a session, once saved, is the browser's.
    const guest = await searching(true);
    const worn = wornStepPaths("explore");
    guest.unmount();
    resetExploreMemory();
    await searching(false);
    worn.push(...wornStepPaths("explore"));
    expect(missingFrom("ExploreSearch", "explore", worn)).toEqual([]);
  });

  it("ExploreFilter", async () => {
    const guest = await searching(true);
    fireEvent.click(screen.getByTestId("explore.filterTrigger"));
    const worn = wornStepPaths("explore");
    // ExploreFilter.md:41: a guest's sheet carries no order.
    expect(worn.filter((path) => path.startsWith("explore.filterSheet.order"))).toEqual([]);
    guest.unmount();
    resetExploreMemory();
    await searching(false);
    fireEvent.click(screen.getByTestId("explore.filterTrigger"));
    worn.push(...wornStepPaths("explore"));
    expect(missingFrom("ExploreFilter", "explore", worn)).toEqual([]);
  });

  it("ExploreUnscoped", async () => {
    await searching(true);
    fireEvent.click(screen.getByTestId("explore.filterTrigger"));
    fireEvent.click(screen.getByTestId("explore.filterSheet.kinds.commentsChip"));
    fireEvent.click(screen.getByTestId("explore.filterSheet.foot.done"));
    await screen.findByTestId("explore.empty");
    expect(missingFrom("ExploreUnscoped", "explore", wornStepPaths("explore"))).toEqual([]);
  });
});

describe("people in the results", () => {
  const PEOPLE = [
    { node: person("u1", "Sal Torres", "saltorres"), score: 4.2 },
    { node: person("u2", "Ines Salas", "inesalas"), score: 3.1 },
    { node: person("me", "Me Myself", "me"), score: 2.6 },
    { node: post("p1", "Salt maps of the coast road"), score: 9.1 },
  ];

  it("explore_person_md_3_7_19_people_first_under_profiles_then_the_door_then_content", async () => {
    serveSearch(() => answer(PEOPLE, { hasMorePeople: true }));
    renderExplore();
    type("sal");
    await waitFor(() => expect(rowNames()).toHaveLength(4));
    const label = screen.getByTestId(byNode("explore.profilesLabel"));
    expect(label).toHaveTextContent("Profiles");
    const door = screen.getByTestId(byNode("explore.profilesDoor"));
    expect(door).toHaveTextContent("See all profiles");
    const third = screen.getByTestId(byNode("explore.result", "3"));
    const fourth = screen.getByTestId(byNode("explore.result", "4"));
    expect(third.compareDocumentPosition(door) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(door.compareDocumentPosition(fourth) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The person row: display name over @handle, rank on the edge.
    expect(screen.getByTestId(byNode("explore.result.name", "1"))).toHaveTextContent("Sal Torres");
    expect(screen.getByTestId(byNode("explore.result.sub", "1"))).toHaveTextContent("@saltorres");
    expect(screen.getByTestId(byNode("explore.result.rank", "1"))).toHaveTextContent("4.20");
  });

  // ExploreSearch.md:11, :13; ExplorePerson.md:3, :11, :13 — the results stand
  // in three captioned sections, Profiles, then Tags, then Posts and comments,
  // under either order; each caption stands over its own section's rows.
  it.each(["ranked", "newest"] as const)(
    "explore_search_md_11_13_three_captioned_sections_in_order_under_%s",
    async (order) => {
      window.localStorage.setItem("cogra.explore.filter.me", JSON.stringify({ kinds: [], order }));
      serveSearch(() =>
        answer(
          [
            { node: person("u1", "Sal Torres", "saltorres"), score: order === "ranked" ? 4.2 : null },
            { node: tag("saltmaps"), score: order === "ranked" ? 3.4 : null },
            { node: post("p1", "Salt maps of the coast road"), score: order === "ranked" ? 9.1 : null },
            { node: comment("c1", "The wax-stick ones", "Salt flats at first light"), score: null },
          ],
          { hasMorePeople: true },
        ),
      );
      renderExplore();
      type("@sal");
      await waitFor(() => expect(rowNames()).toHaveLength(4));
      const profiles = screen.getByTestId(byNode("explore.profilesLabel"));
      const tags = screen.getByTestId(byNode("explore.tagsLabel"));
      const content = screen.getByTestId(byNode("explore.contentLabel"));
      expect(profiles).toHaveTextContent("Profiles");
      expect(tags).toHaveTextContent(/^Tags$/);
      expect(content).toHaveTextContent(/^Posts and comments$/);
      const resultAt = (key: string) => screen.getByTestId(byNode("explore.result", key));
      const sequence = [
        profiles,
        resultAt("1"),
        screen.getByTestId(byNode("explore.profilesDoor")),
        tags,
        resultAt("2"),
        content,
        resultAt("3"),
        resultAt("4"),
      ];
      for (let index = 1; index < sequence.length; index += 1) {
        expect(sequence[index - 1]!.compareDocumentPosition(sequence[index]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
      expect(screen.getAllByTestId(byNode("explore.tagsLabel"))).toHaveLength(1);
      expect(screen.getAllByTestId(byNode("explore.contentLabel"))).toHaveLength(1);
    },
  );

  // ExploreSearch.md:13, :27, :29 (round 88, jakob 2026-12-16, points 3 and
  // 27): a caption stands where more than one KIND stands in the results,
  // posts and comments counting as two; WHAT STANDS decides, never the filter
  // (the combinations table, `r88/E/for-jakob.md`).
  it.each([
    // Plain text, Tags + Comments chosen: comments come only under a cue, so the
    // tags stand alone: no caption, no door, even if the answer says more.
    {
      kinds: ["topics", "comments"],
      query: "sal",
      hits: [{ node: tag("saltmaps") }, { node: tag("saltcrust") }],
      captions: [] as string[],
    },
    // `@sol`-style cue, Posts + Comments: both kinds stand and keep the caption.
    {
      kinds: ["posts", "comments"],
      query: "#sal",
      hits: [{ node: post("p1", "Salt maps") }, { node: comment("c1", "The wax-stick ones", "Salt flats") }],
      captions: ["explore.contentLabel"],
    },
    // Plain text, Posts + Comments: the posts alone stand, uncaptioned.
    {
      kinds: ["posts", "comments"],
      query: "sal",
      hits: [{ node: post("p1", "Salt maps") }, { node: post("p2", "Salt flats") }],
      captions: [] as string[],
    },
  ])("explore_search_md_13_27_29_what_stands_decides_the_captions ($kinds, $query)", async ({ kinds, query, hits, captions }) => {
    window.localStorage.setItem("cogra.explore.filter.me", JSON.stringify({ kinds, order: "newest" }));
    serveSearch(() => answer(hits, { hasMoreTags: true }));
    renderExplore();
    type(query);
    await waitFor(() => expect(rowNames()).toHaveLength(2));
    for (const label of ["explore.profilesLabel", "explore.tagsLabel", "explore.contentLabel"]) {
      if (captions.includes(label)) expect(screen.getByTestId(byNode(label)), label).toBeInTheDocument();
      else expect(screen.queryByTestId(byNode(label)), label).toBeNull();
    }
    expect(screen.queryByTestId(byNode("explore.tagsDoor"))).toBeNull();
  });

  it("explore_person_md_9_no_door_when_three_or_fewer_match", async () => {
    serveSearch(() => answer(PEOPLE, { hasMorePeople: false }));
    renderExplore();
    type("sal");
    await waitFor(() => expect(rowNames()).toHaveLength(4));
    expect(screen.queryByTestId(byNode("explore.profilesDoor"))).toBeNull();
  });

  // ExploreSearch.md:17-27 (round 88, jakob 2026-12-16): the tags section's
  // door, the profiles door's twin. The server caps the tags at three beside
  // another section and says more match (`hasMoreTags`); the door closes the
  // section, and its tap narrows to Tags alone with one re-query, the trigger
  // reading Tags and every tag standing with no caption and no door.
  it("explore_search_md_19_25_27_see_all_tags_narrows_to_tags_alone_once", async () => {
    const THREE_TAGS = [{ node: tag("saltmaps") }, { node: tag("saltcrust") }, { node: tag("saltflats") }];
    const ALL_TAGS = [...THREE_TAGS, { node: tag("saltmarsh") }, { node: tag("saltpans") }];
    const asks = serveSearch((ask) =>
      ask.kinds?.join() === "HASHTAG"
        ? answer(ALL_TAGS)
        : answer([...THREE_TAGS, { node: post("p1", "Salt maps") }], { hasMoreTags: true }),
    );
    renderExplore();
    type("sal");
    await waitFor(() => expect(rowNames()).toHaveLength(4));
    const door = screen.getByTestId(byNode("explore.tagsDoor"));
    expect(door).toHaveTextContent(/^See all tags$/);
    // After the last tag, before the content's caption.
    const third = screen.getByTestId(byNode("explore.result", "3"));
    expect(third.compareDocumentPosition(door) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(door.compareDocumentPosition(screen.getByTestId(byNode("explore.contentLabel"))) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(door);
    await waitFor(() => expect(asks).toHaveLength(2));
    expect(asks[1]).toMatchObject({ kinds: ["HASHTAG"], query: "sal" });
    await waitFor(() => expect(rowNames()).toHaveLength(5));
    expect(screen.getByTestId(byNode("explore.filterTrigger"))).toHaveTextContent("Tags");
    expect(screen.queryByTestId(byNode("explore.tagsLabel"))).toBeNull();
    expect(screen.queryByTestId(byNode("explore.tagsDoor"))).toBeNull();
    // One re-query, never a second.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asks).toHaveLength(2);
  });

  it("explore_search_md_21_no_see_all_tags_when_three_or_fewer_match", async () => {
    serveSearch(() => answer([{ node: tag("saltmaps") }, { node: post("p1", "Salt maps") }]));
    renderExplore();
    type("sal");
    await waitFor(() => expect(rowNames()).toHaveLength(2));
    expect(screen.queryByTestId(byNode("explore.tagsDoor"))).toBeNull();
  });

  it("explore_person_md_13_15_the_door_narrows_to_profiles_alone_once", async () => {
    const asks = serveSearch((ask) =>
      ask.kinds?.join() === "USER" ? answer(PEOPLE.slice(0, 3)) : answer(PEOPLE, { hasMorePeople: true }),
    );
    renderExplore();
    type("sal");
    await waitFor(() => expect(rowNames()).toHaveLength(4));
    fireEvent.click(screen.getByTestId(byNode("explore.profilesDoor")));
    await waitFor(() => expect(asks).toHaveLength(2));
    expect(asks[1]).toMatchObject({ kinds: ["USER"], query: "sal" });
    await waitFor(() => expect(rowNames()).toHaveLength(3));
    expect(screen.getByTestId(byNode("explore.filterTrigger"))).toHaveTextContent("Profiles");
    expect(screen.queryByTestId(byNode("explore.profilesLabel"))).toBeNull();
    expect(screen.queryByTestId(byNode("explore.profilesDoor"))).toBeNull();
  });

  it("explore_person_md_23_25_a_person_opens_their_profile_with_the_way_back_and_the_reader_their_own", async () => {
    serveSearch(() => answer(PEOPLE));
    renderExplore();
    type("sal");
    await waitFor(() => expect(rowNames()).toHaveLength(4));
    expect(screen.getByTestId(byNode("explore.result", "1"))).toHaveAttribute("href", "/u/saltorres?from=search");
    expect(screen.getByTestId(byNode("explore.result", "4"))).toHaveAttribute("href", "/posts/p1?from=search");
  });

  // YOUR OWN PROFILE FROM A SEARCH RESULT STAYS IN EXPLORE'S STACK (readme §13:
  // "A stack is where a screen was opened FROM … your own profile reached from
  // a chip in the feed is still Feed's"; ExplorePerson.md:31): it opens as the
  // feed's own chip opens it, by handle, carrying the search as its origin — so
  // Explore stays lit and the Profile tab is never switched to.
  it("explore_person_md_31_your_own_row_opens_your_profile_inside_explores_stack", async () => {
    serveSearch(() => answer(PEOPLE));
    renderExplore();
    type("sal");
    await waitFor(() => expect(rowNames()).toHaveLength(4));
    const own = screen.getByTestId(byNode("explore.result", "3"));
    expect(own).toHaveAttribute("href", "/u/me?from=search");
    expect(detailRoot(new URL(own.getAttribute("href")!, "http://localhost").searchParams.get("from"))).toBe(
      "search",
    );
  });
});


// Reel.md:3, :5 and the list-doors line; ExploreSearch.md, ExplorePerson.md
// (jakob 2026-12-16, point 9): the search's post results are a list the
// stream walks, a comment result never a member, its way back the search.
describe("a post result opens the list's stream", () => {
  beforeEach(() => {
    routerPush.mockClear();
    forgetStream();
  });
  afterEach(() => forgetStream());

  /** The cards the stream reads for the post results (`feed(orderedIds)`). */
  function serveCards(shapes: Record<string, string>) {
    server.use(
      gqlLink.query("Feed", ({ variables }) =>
        HttpResponse.json({
          data: {
            feed: {
              __typename: "FeedConnection",
              edges: (variables.orderedIds as string[])
                .filter((id) => id in shapes)
                .map((id) => ({ __typename: "FeedEdge", node: reelPost(id, shapes[id]) })),
            },
          },
        }),
      ),
    );
  }

  it("explore_search_md_a_vertical_post_result_opens_the_results_stream_back_to_the_search", async () => {
    serveCards({ p1: "9:16", p2: "16:9", p3: "1:1", p4: "9:16" });
    serveSearch((ask) =>
      ask.after === null
        ? answer(
            [
              { node: post("p1", "First") },
              { node: comment("c1", "a comment", "Root") },
              { node: post("p2", "Wide") },
              { node: post("p3", "Square") },
            ],
            { hasNextPage: true },
          )
        : answer([{ node: post("p4", "Later") }]),
    );
    renderExplore({ initialQuery: "#coast" });
    await screen.findByText("First");
    // The cards are read as the results arrive.
    await waitFor(() => {
      fireEvent.click(screen.getByText("First"));
      expect(routerPush).toHaveBeenCalledWith("/reel/p1");
    });
    const held = heldStream()!;
    expect(held.snapshot.origin).toEqual({ kind: "search" });
    // The post results' square and vertical clips, in the results' order: no comment, no wide clip.
    expect(held.snapshot.clips.map((clip) => clip.id)).toEqual(["p1", "p3"]);
    expect(streamBack(held.snapshot.origin)).toEqual({ href: "/explore", label: "Back to the search" });
    // The bar lights Explore, the root the list stands in.
    expect(streamRoot(held.snapshot.origin)).toBe("search");
    // Its next clips are the search's next page.
    held.next();
    held.next();
    await waitFor(() => expect(held.snapshot.clips.map((clip) => clip.id)).toEqual(["p1", "p3", "p4"]));
  });

  it("a_wide_post_result_keeps_its_own_link_to_the_post", async () => {
    serveCards({ p2: "16:9" });
    serveSearch(() => answer([{ node: post("p2", "Wide") }]));
    renderExplore({ initialQuery: "#coast" });
    await screen.findByText("Wide");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    fireEvent.click(screen.getByText("Wide"));
    expect(routerPush).not.toHaveBeenCalledWith(expect.stringMatching(/^\/reel\//));
    expect(heldStream()).toBeNull();
  });
});
