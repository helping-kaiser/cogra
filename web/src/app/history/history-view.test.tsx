// HISTORY, compiled from its six sidecars line by line (History.md,
// HistoryEmpty.md, HistoryFilter.md, HistoryHidden.md, HistoryNone.md,
// HistorySearch.md). Each test names the line(s) it holds; the lines another
// suite holds are named here once so the mapping is whole:
//
// - History.md:5-21, HistoryEmpty.md:9 (what joins History, the first seeing
//   only, never a record): the seen tracker — `seen-tracker.test.tsx`,
//   `seen-record.test.ts` — and the server (`crates/api/tests/view_history.rs`).
// - History.md:33, :79 (the card's score and its trace): the slot's own
//   suite (`score-slot.test.tsx`: the lookup, the dash on a miss, the door
//   whose trace reads `Back to History`) and the trace's (`trace-view.test.tsx`).
// - History.md:37, :47, :87-97 (the row's order, the veil, the stance hold):
//   the card masters' own suites (`post-card.test.tsx`,
//   `stance-control.test.tsx`, `comment-feed-card.test.ts`).
// - History.md:99-103 (one clip, the hard-top re-election): `StageHost`'s.
// - History.md:137-141 (Back to top): `collapsing-top.test.tsx`; here, only
//   that the header, field and trigger ride the collapsing top (:141).
// - History.md:145, HistoryNone.md:23, HistorySearch.md:45 (the lit slot):
//   `shell.test.tsx`.
// - History.md:113-125 (the matcher's law itself): the server's
//   (`crates/api/tests/view_history.rs`); the screen's duty is to ask with the
//   reader's query and draw the answer as served, which is pinned here.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { PULL_THRESHOLD } from "@/lib/ui/pull-to-refresh";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import { byNode } from "@/test/data-node";
import { settleFetches } from "@/test/fetch";
import { hiddenHandlers, hiddenLog, hiddenPage } from "@/test/hidden";
import { citingRecord, citingRecords } from "@/test/inbound";
import { intersect } from "@/test/media-env";
import { expectAfter, expectQuietMoreFault } from "@/test/more-fault";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { keepPick } from "@/lib/stance/kept-picks";
import { stanceHandlers } from "@/test/stance";
import {
  HISTORY_NONE_KINDS,
  HISTORY_NONE_SEARCH,
  SEARCH_YOUR_HISTORY,
  SHOW_EVERYTHING,
  WHAT_YOUR_HISTORY_SHOWS,
  HistoryScreen,
} from "./history-view";

const push = vi.fn();
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const server = startMswServer(...stanceHandlers());

beforeEach(() => push.mockReset());

const moderated = (value: string | null, status = "NORMAL") => ({
  __typename: "ModeratedText",
  value,
  status,
});

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const daysAgo = (days: number) => hoursAgo(days * 24);
/** A first seeing on a calendar day: `days` before today, at `hour` local — so a divider never flips at midnight. */
const seenOn = (days: number, hour: number) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, hour).toISOString();
};

function author(id: string, handle: string, name: string) {
  return {
    __typename: "User",
    id,
    handle,
    displayName: { __typename: "ModeratedText", value: name },
    avatar: null,
  };
}

function postNode(id: string, title: string | null, writtenDaysAgo = 1, by = author("u1", "ada", "Ada"), removed = false) {
  return {
    __typename: "Post",
    id,
    title: removed ? moderated(null, "REDACTED") : moderated(title),
    description: moderated(null),
    content: removed ? moderated(null, "REDACTED") : moderated(`${title ?? "Untitled"} words`),
    attachments: [],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: by,
    createdAt: daysAgo(writtenDaysAgo),
    updatedAt: daysAgo(writtenDaysAgo),
    landing: { __typename: "Landing", state: "LANDED" },
    moderationStatus: "NORMAL",
    // The node's own mark (api-spec.md `Post.removal`) — what the card's
    // RedactedContent reads its wording and its moment off.
    removal: removed ? { __typename: "Removal", at: hoursAgo(0.3), by: "AUTHOR" } : null,
    genesisRecordId: `rec-${id}`,
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: [],
    referenceCount: 0,
    viewerBookmarkedAt: null,
    comments: { __typename: "CommentConnection", totalCount: 0 },
  };
}

function commentNode(id: string, by = author("u2", "tobias", "Tobias")) {
  return {
    __typename: "Comment",
    id,
    content: moderated("The third headland light is real"),
    attachments: [],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: by,
    createdAt: hoursAgo(1),
    updatedAt: hoursAgo(1),
    landing: { __typename: "Landing", state: "LANDED" },
    moderationStatus: "NORMAL",
    removal: null,
    genesisRecordId: `rec-${id}`,
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: [],
    referenceCount: 0,
    viewerBookmarkedAt: null,
    target: {
      __typename: "Post",
      id: "p1",
      title: moderated("The long way home"),
      content: moderated("words"),
      attachments: [],
      author: { __typename: "User", id: "u1", handle: "ada" },
      moderationStatus: "NORMAL",
      removal: null,
    },
    post: { __typename: "Post", id: "p1" },
  };
}

function personNode(id: string, handle: string, name: string) {
  return {
    __typename: "User",
    id,
    handle,
    displayName: moderated(name),
    bio: moderated("Runs the stand by the sea wall."),
    avatar: null,
    viewerBookmarkedAt: null,
  };
}

/** A topic as History reads it, with the server's count and its newest thing that was not removed. */
function tagNode(id: string, name: string, tagged = true) {
  const things = tagged
    ? [
        {
          __typename: "TaggedContent",
          node: {
            __typename: "Post",
            id: "p7",
            title: moderated("Low tide at six tomorrow"),
            content: moderated("words"),
            attachments: [],
            author: { __typename: "User", id: "u2", handle: "tobias" },
            createdAt: hoursAgo(2),
          },
        },
        {
          __typename: "TaggedContent",
          node: {
            __typename: "Comment",
            id: "c7",
            content: moderated("Low tide is kinder to the rubbings"),
            author: { __typename: "User", id: "u1", handle: "ada" },
            createdAt: daysAgo(4),
          },
        },
      ]
    : [];
  return {
    __typename: "Hashtag",
    id,
    name: moderated(name),
    taggedContent: things,
    taggedContentCount: things.length,
    newestUnremovedContent: things[0] ?? null,
  };
}

type Entry = { node: Record<string, unknown>; firstSeenAt: string };

function page(
  entries: readonly Entry[],
  next: { hasNextPage: boolean; endCursor: string | null } = { hasNextPage: false, endCursor: null },
  more: { people?: boolean; tags?: boolean } = {},
) {
  return {
    me: {
      __typename: "User",
      id: "me",
      viewHistory: {
        __typename: "ViewHistoryConnection",
        edges: entries.map((entry, index) => ({
          __typename: "ViewHistoryEdge",
          cursor: `c${index}`,
          firstSeenAt: entry.firstSeenAt,
          node: entry.node,
        })),
        pageInfo: { __typename: "PageInfo", ...next },
        hasMorePeople: more.people ?? false,
        hasMoreTags: more.tags ?? false,
      },
    },
  };
}

const COMMENT: Entry = { node: commentNode("c1"), firstSeenAt: seenOn(0, 11) };
// Written a week ago, first seen today: its own age reads 7d.
const POST: Entry = { node: postNode("p1", "The long way home", 7), firstSeenAt: seenOn(0, 10) };
const PERSON: Entry = { node: personNode("u3", "mira", "Mira Voss"), firstSeenAt: seenOn(1, 12) };
const TAG: Entry = { node: tagNode("t1", "saltmaps"), firstSeenAt: seenOn(1, 9) };
const OLD: Entry = { node: postNode("p2", "Three mornings on the wall", 30), firstSeenAt: seenOn(26, 12) };
const ALL: Entry[] = [COMMENT, POST, PERSON, TAG, OLD];
const ALL_CARDS = [
  "history.commentCard:c1",
  "history.card:p1",
  "history.profileCard:u3",
  "history.tagCard:t1",
  "history.card:p2",
];

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "me" });
  return store;
}

/** One `HistoryPage` read, as the screen sent it. */
type Read = { query: string | null; kinds: string[] | null; after: string | null };

/**
 * History's server, narrowing the way the test says it answers — the law
 * itself is the server's to test; the screen's duty is to ask with the
 * reader's narrowing and draw the answer as served. Returns every read.
 */
function serveHistory(answer: (read: Read) => ReturnType<typeof page> | null) {
  const reads: Read[] = [];
  server.use(
    gqlLink.query("HistoryPage", ({ variables }) => {
      const read = {
        query: (variables.query as string | null | undefined) ?? null,
        kinds: (variables.kinds as string[] | null | undefined) ?? null,
        after: (variables.after as string | null | undefined) ?? null,
      };
      reads.push(read);
      const data = answer(read);
      return data === null
        ? HttpResponse.json({ data: null, errors: [{ message: "down", extensions: { code: "INTERNAL" } }] })
        : HttpResponse.json({ data });
    }),
  );
  return reads;
}

/** The cards on screen, in order, by the kind's name and key. */
function cards() {
  const list = screen.queryByTestId("history-list");
  if (list === null) return [];
  return within(list)
    .queryAllByTestId(/^history\.(card|commentCard|profileCard|tagCard)$/)
    .map((card) => `${card.getAttribute("data-testid")}:${card.getAttribute("data-testid-key")}`);
}

/** What the list stands, dividers and captions included, in order. */
function rows() {
  return within(screen.getByTestId("history-list"))
    .queryAllByTestId(/^history\.(card|commentCard|profileCard|tagCard|day|profilesLabel|tagsLabel|profilesDoor|tagsDoor)$/)
    .map((row) => {
      const id = row.getAttribute("data-testid");
      const key = row.getAttribute("data-testid-key");
      return key === null ? id : `${id}:${key}`;
    });
}

function search(query: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: SEARCH_YOUR_HISTORY }), { target: { value: query } });
}

const trigger = () => screen.getByTestId("history.filterTrigger");
const sheet = () => screen.getByTestId("history.filterSheet") as HTMLDialogElement;
// The chip by its registry name, `<name>Chip` (the tag chip is `tagsChip`; its stored value stays `topics`).
const chip = (name: string) => screen.getByTestId(`history.filterSheet.kinds.${name}Chip`);

function render(options: { debounce?: number } = {}) {
  return renderWithProviders(<HistoryScreen searchDebounceMs={options.debounce ?? 0} />, { store: signedIn() });
}

describe("History — the seen-list as a feed (History.md)", () => {
  // ROUND 27 REGISTERS `stance.pending` on history's cards: a pick kept
  // pending wears its waiting line under the face, by the shared control.
  it("wears history.card and history.commentCard's actionRow.stance.pending under a kept pick", async () => {
    await keepPick("me", { kind: "post", id: "p1" }, { pDirected: 0.4, pInterest: 0.2 });
    await keepPick("me", { kind: "comment", id: "c1" }, { pDirected: 0.3, pInterest: 0.1 });
    serveHistory(() => page(ALL));
    renderWithProviders(<HistoryScreen searchDebounceMs={0} />, { store: signedIn(), writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("history.card.actionRow.stance.pending", "p1"))).toHaveTextContent(
      /^Waiting for your (review|key)$/,
    );
    // In each card's row-line slot under its action row (History.md:151-153),
    // the face level with the other actions: never inside the row.
    for (const [card, key] of [["history.card", "p1"], ["history.commentCard", "c1"]] as const) {
      const marker = screen.getByTestId(byNode(`${card}.actionRow.stance.pending`, key));
      expect(screen.getByTestId(byNode(card, key))).toContainElement(marker);
      expect(screen.getByTestId(byNode(`${card}.actionRow`, key))).not.toContainElement(marker);
    }
    expect(await screen.findByTestId(byNode("history.commentCard.actionRow.stance.pending", "c1"))).toHaveTextContent(
      /^Waiting for your (review|key)$/,
    );
  });

  it("history_is_a_feed_of_every_kind_each_as_its_own_feed_card_newest_seen_first", async () => {
    // History.md:3, :23, :25, :27.
    serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    expect(cards()).toEqual(ALL_CARDS);
    // Each card is the feed's own, live.
    expect(screen.getByTestId(byNode("history.card.title", "p1"))).toHaveTextContent("The long way home");
    expect(screen.getByTestId(byNode("history.card.actionRow.stance", "p1"))).toBeInTheDocument();
    expect(screen.getByTestId("history-comment-c1-head-title")).toHaveTextContent("The long way home");
    expect(screen.getByTestId(byNode("history.profileCard.name", "u3"))).toHaveTextContent("Mira Voss");
    expect(screen.getByTestId(byNode("history.tagCard.name", "t1"))).toHaveTextContent("#saltmaps");
  });

  it("a_quiet_day_divider_stands_above_the_first_thing_seen_each_day_and_belongs_to_the_list", async () => {
    // History.md:29, :31.
    serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    const old = new Date(Date.parse(OLD.firstSeenAt));
    const month = old.toLocaleString("en-GB", { month: "long" });
    const year = old.getFullYear() === new Date().getFullYear() ? "" : `-${old.getFullYear()}`;
    expect(rows()).toEqual([
      "history.day:today",
      "history.commentCard:c1",
      "history.card:p1",
      "history.day:yesterday",
      "history.profileCard:u3",
      "history.tagCard:t1",
      `history.day:${old.getDate()}-${month.toLowerCase()}${year}`,
      "history.card:p2",
    ]);
    const today = screen.getByTestId(byNode("history.day", "today"));
    expect(today).toHaveTextContent("Today");
    expect(today).toHaveAttribute("role", "heading");
    expect(today.className).toContain("text-label-small");
    // Never part of a card.
    expect(today.closest("section")).toBeNull();
  });

  it("a_card_carries_no_age_of_the_seeing_only_its_own", async () => {
    // History.md:35.
    serveHistory(() => page([POST]));
    render();
    await screen.findByTestId("history-list");
    expect(screen.getByTestId(byNode("history.card.timestamp", "p1"))).toHaveTextContent("7d");
  });

  it("a_comment_card_carries_no_view_replies_line", async () => {
    // History.md:39, :41.
    serveHistory(() => page([COMMENT]));
    render();
    await screen.findByTestId("history-list");
    expect(within(screen.getByTestId(byNode("history.commentCard", "c1"))).queryByText(/View .* repl/)).toBeNull();
  });

  it("a_thing_removed_after_it_was_seen_keeps_its_place_wearing_its_mark", async () => {
    // History.md:43: the card's own removal mark, in its place.
    const removed: Entry = { node: postNode("p9", "Gone", 2, undefined, true), firstSeenAt: hoursAgo(0.55) };
    serveHistory(() => page([COMMENT, removed, POST]));
    render();
    await screen.findByTestId("history-list");
    expect(cards()).toEqual(["history.commentCard:c1", "history.card:p9", "history.card:p1"]);
    // The mark is the card's own part, `<card>.removalMark` with its line and its
    // moment (the evident path while Removed is unregistered).
    expect(screen.getByTestId(byNode("history.card.removalMark", "p9"))).toHaveTextContent("Removed by its author");
    expect(screen.getByTestId(byNode("history.card.removalMark.when", "p9"))).toHaveTextContent("18m");
    // HistoryRemovedMenu.md:3, :5 — its ⋮ raises the reader's post menu whole.
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p9")));
    const sheet = screen.getAllByTestId("history.menuSheet").find((d) => (d as HTMLDialogElement).open);
    expect(
      within(sheet!)
        .getAllByRole("button")
        .map((row) => row.textContent),
    ).toEqual([
      "Save",
      "Cite in a new post",
      expect.stringMatching(/^Hide @/),
      "Cited by",
      "Opinions on this",
      "License terms",
      "Report",
    ]);
  });

  it("the_readers_own_removal_from_a_cards_menu_leaves_it_in_place_wearing_its_mark", async () => {
    // History.md:43 with RM-G9's build word: removed from History's own ⋮,
    // the card stands as its mark where it stood. The removal answers here.
    const mine: Entry = { node: postNode("p5", "Mine", 1, author("me", "me", "Me")), firstSeenAt: hoursAgo(0.5) };
    serveHistory(() => page([COMMENT, mine, POST]));
    server.use(
      gqlLink.mutation("RemoveContent", () =>
        HttpResponse.json({
          data: { removeContent: { __typename: "RemoveContentPayload", records: [], userErrors: [] } },
        }),
      ),
      gqlLink.query("PostRemoval", ({ variables }) =>
        HttpResponse.json({
          data: {
            post: { __typename: "Post", id: variables.id, removal: { __typename: "Removal", at: hoursAgo(0), by: "AUTHOR" } },
          },
        }),
      ),
    );
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p5")));
    fireEvent.click(screen.getByTestId("history.menuSheet.remove"));
    fireEvent.click(await screen.findByTestId("history-menu-remove-confirm-remove"));
    expect(await screen.findByTestId(byNode("history.card.removalMark", "p5"))).toHaveTextContent("Removed by its author");
    expect(cards()).toEqual(["history.commentCard:c1", "history.card:p5", "history.card:p1"]);
    // HistoryRemovedMenuOwn.md:5 — your own post's menu less Edit, Mark as
    // sensitive and Remove.
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p5")));
    const sheet = screen.getAllByTestId("history.menuSheet").find((d) => (d as HTMLDialogElement).open);
    expect(
      within(sheet!)
        .getAllByRole("button")
        .map((row) => row.textContent),
    ).toEqual(["Save", "Cite in a new post", "Cited by", "Opinions on this", "License terms"]);
  });

  it("a_hidden_accounts_posts_and_comments_stay_out_and_its_profile_card_stays", async () => {
    // History.md:45: the server keeps them out; a hide the server has not
    // taken yet is honoured by the device's own set at the read.
    serveHistory(() => page([COMMENT, POST, { node: personNode("u1", "ada", "Ada"), firstSeenAt: daysAgo(1) }]));
    server.use(
      gqlLink.query("HiddenActorsPage", () =>
        HttpResponse.json(hiddenPage([{ id: "u1", handle: "ada", displayName: "Ada", hiddenAt: daysAgo(0.1) }])),
      ),
    );
    render();
    await waitFor(() => expect(cards()).toEqual(["history.commentCard:c1", "history.profileCard:u1"]));
  });

  it("history_offers_no_way_to_clear_and_no_way_to_remove_one_thing", async () => {
    // History.md:49.
    serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    expect(screen.queryByRole("button", { name: /clear/i })).toBeNull();
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    const menu = within(screen.getByTestId("history.menuSheet")).getAllByRole("button");
    expect(menu.map((row) => row.textContent)).not.toContainEqual(expect.stringMatching(/history/i));
  });

  it("every_cards_doors_land_as_the_feeds_do_their_back_arrow_reading_back_to_history", async () => {
    // History.md:53, :57, :59, :73, :75.
    serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    // THE POINTER DOOR (History.md:53): the line naming the post opens the post
    // itself, under its registered name.
    expect(screen.getByTestId(byNode("history.commentCard.target", "c1"))).toHaveAttribute("href", "/posts/p1?from=history");
    expect(screen.getByTestId("history-comment-c1-link")).toHaveAttribute(
      "href",
      "/posts/p1?comment=c1&from=history",
    );
    expect(screen.getByTestId(byNode("history.commentCard.actionRow.reply", "c1"))).toHaveAttribute(
      "href",
      "/posts/p1?comment=c1&from=history&reply=1",
    );
    expect(screen.getByTestId("history-post-p1-link")).toHaveAttribute("href", "/posts/p1?from=history");
    expect(screen.getByTestId("history-person-u3-link")).toHaveAttribute("href", "/u/mira?from=history");
    expect(screen.getByTestId("history-tag-t1-link")).toHaveAttribute("href", "/topics/saltmaps?from=history");
  });

  it("an_author_chip_opens_the_profile_its_back_arrow_reading_back_to_history", async () => {
    // ProfileOther.md:73: "ALWAYS the back arrow reads … Back to History from
    // History" — the chip's door carries the origin (shell.test.tsx keeps
    // Profile lit on `from=history`).
    serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    expect(screen.getByTestId(byNode("history.card.authorChip", "p1"))).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/u\/[^?]+\?from=history$/),
    );
    expect(screen.getByTestId(byNode("history.commentCard.authorChip", "c1"))).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/u\/[^?]+\?from=history$/),
    );
  });

  // jakob's hand test 2026-12-10, 1.12.4: the reader's own profile is no layer
  // over History, so their own name and picture on a card lead nowhere — no
  // link, no button, no state layer — and a tap on them opens nothing, not even
  // the card's own door. Other authors stay doors.
  it("the_readers_own_name_and_picture_are_inert_on_its_cards", async () => {
    const mine = author("me", "lanetester", "Lane Tester");
    serveHistory(() =>
      page([
        { node: commentNode("c71", mine), firstSeenAt: seenOn(0, 11) },
        { node: postNode("p71", "The long way home", 7, mine), firstSeenAt: seenOn(0, 10) },
        OLD,
      ]),
    );
    render();
    await screen.findByTestId("history-list");
    for (const chip of [
      screen.getByTestId(byNode("history.card.authorChip", "p71")),
      screen.getByTestId(byNode("history.commentCard.authorChip", "c71")),
    ]) {
      expect(chip.tagName).toBe("SPAN");
      expect(chip).not.toHaveAttribute("href");
      expect(chip).not.toHaveAttribute("role");
      expect(chip).not.toHaveAttribute("tabindex");
      expect(chip.className).not.toContain("cg-state");
      expect(chip.closest("a")).toBeNull();
      expect(within(chip).queryByRole("link")).toBeNull();
      fireEvent.click(within(chip).getByText("Lane Tester"));
    }
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: /^(Lane Tester|@lanetester)/ })).toBeNull();
    expect(screen.getByTestId(byNode("history.card.authorChip", "p2"))).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/u\/[^?]+\?from=history$/),
    );
  });

  it("a_tag_card_reaching_the_reader_through_no_one_stands_no_through_line", async () => {
    // History.md:77.
    serveHistory(() => page([TAG]));
    render();
    await screen.findByTestId("history-list");
    expect(screen.queryByTestId(byNode("history.tagCard.through", "t1"))).toBeNull();
    // The glimpse names the newest tagged thing over its author, and counts the rest.
    expect(screen.getByTestId(byNode("history.tagCard.glimpse.newest", "t1"))).toHaveTextContent(
      "Low tide at six tomorrow",
    );
    expect(screen.getByTestId(byNode("history.tagCard.glimpse.by", "t1"))).toHaveTextContent("@tobias · and 1 more");
    expect(screen.getByTestId(byNode("history.tagCard.timestamp", "t1"))).toHaveTextContent("2h");
  });

  it("tag_a_new_post_with_it_opens_the_composer_with_the_tag_staged", async () => {
    // History.md:81, and the row's order: opinion, the act, share (History.md:37).
    serveHistory(() => page([TAG]));
    render();
    await screen.findByTestId("history-list");
    const row = screen.getByTestId(byNode("history.tagCard.actionRow", "t1"));
    const parts = Array.from(row.querySelectorAll("[data-testid^='history.tagCard.actionRow.']"))
      .map((element) => element.getAttribute("data-testid"))
      .filter((id) => id !== null && /actionRow\.(stance|compose|share)$/.test(id));
    expect(parts[0]).toBe("history.tagCard.actionRow.stance");
    expect(parts[1]).toBe("history.tagCard.actionRow.compose");
    const compose = screen.getByTestId(byNode("history.tagCard.actionRow.compose", "t1"));
    expect(compose).toHaveAccessibleName("Tag a new post with it");
    fireEvent.click(compose);
    expect(push).toHaveBeenCalledWith("/compose?tag=saltmaps");
  });

  it("a_person_cards_mention_opens_the_composer_with_the_person_staged", async () => {
    // ProfileMenu.md:17, on the profile card's own ⋮ (FeedProfileShapes.md).
    serveHistory(() => page([PERSON]));
    render();
    fireEvent.click(await screen.findByTestId(byNode("history.profileCard.menu", "u3")));
    fireEvent.click(screen.getByTestId("history.menuSheet.mention"));
    expect(push).toHaveBeenCalledWith("/compose?reference=u3");
  });

  it("an_empty_tag_keeps_its_card_and_its_glimpse_reads_one_quiet_line", async () => {
    serveHistory(() => page([{ node: tagNode("t2", "mudflats", false), firstSeenAt: hoursAgo(1) }]));
    render();
    await screen.findByTestId("history-list");
    expect(screen.getByTestId(byNode("history.tagCard.nothing", "t2"))).toHaveTextContent(
      "Nothing carries this tag right now.",
    );
    expect(screen.queryByTestId(byNode("history.tagCard.timestamp", "t2"))).toBeNull();
  });

  it("a_tag_card_counts_and_names_past_the_three_things_it_reads", async () => {
    // FeedTagShapes.md:19, :21, which History's card reads as the feed's: the
    // count is the tag's own, and the named thing the newest that still stands,
    // also where the three newest were removed.
    const thing = (id: string, words: string | null, hours: number) => ({
      __typename: "TaggedContent",
      node: {
        __typename: "Post",
        id,
        title: moderated(null),
        content: { __typename: "ModeratedText", value: words, status: words === null ? "REDACTED" : "NORMAL" },
        attachments: [],
        author: { __typename: "User", id: "u2", handle: "tobias" },
        createdAt: hoursAgo(hours),
      },
    });
    const standing = [thing("p11", "Low tide at six", 2), thing("p12", "Second", 3), thing("p13", "Third", 4)];
    const gone = [thing("p21", null, 2), thing("p22", null, 3), thing("p23", null, 4)];
    const seen = (id: string, facts: Record<string, unknown>) => ({
      node: { ...tagNode(id, "mudflats", false), ...facts },
      firstSeenAt: hoursAgo(1),
    });
    serveHistory(() =>
      page([
        seen("t6", { taggedContent: standing, taggedContentCount: 7, newestUnremovedContent: standing[0] }),
        seen("t7", { taggedContent: gone, taggedContentCount: 4, newestUnremovedContent: thing("p24", "Still here", 5) }),
      ]),
    );
    render();
    await screen.findByTestId("history-list");
    expect(screen.getByTestId(byNode("history.tagCard.glimpse.newest", "t6"))).toHaveTextContent(/^Low tide at six$/);
    expect(screen.getByTestId(byNode("history.tagCard.glimpse.by", "t6"))).toHaveTextContent(/^@tobias · and 6 more$/);
    expect(screen.queryByTestId(byNode("history.tagCard.leftOut", "t7"))).toBeNull();
    expect(screen.getByTestId(byNode("history.tagCard.glimpse.newest", "t7"))).toHaveTextContent(/^Still here$/);
    expect(screen.getByTestId(byNode("history.tagCard.glimpse.by", "t7"))).toHaveTextContent(/^@tobias · and 3 more$/);
    expect(screen.getByTestId(byNode("history.tagCard.timestamp", "t7"))).toHaveTextContent(/^5h$/);
  });

  it("a_tag_cards_newest_picture_post_leads_with_its_cover_and_is_named_by_its_kind", async () => {
    // FeedTagShapes.md:23, the cover; copy-voice.md, "An untitled post", the
    // name. One post is read twice, for its mark and for its name, each with a
    // selection of its own, and neither read may take the other's fields away.
    const picture = {
      __typename: "TaggedContent",
      node: {
        __typename: "Post",
        id: "p31",
        title: moderated(null),
        content: moderated(null),
        attachments: [
          { __typename: "MediaAttachment", url: "/media/flats.jpg", status: "NORMAL", mimeType: "image/jpeg", coverMedia: null },
        ],
        author: { __typename: "User", id: "u2", handle: "tobias" },
        createdAt: hoursAgo(2),
      },
    };
    serveHistory(() =>
      page([
        {
          node: {
            ...tagNode("t8", "mudflats", false),
            taggedContent: [picture],
            taggedContentCount: 1,
            newestUnremovedContent: picture,
          },
          firstSeenAt: hoursAgo(1),
        },
      ]),
    );
    render();
    await screen.findByTestId("history-list");
    const glimpse = screen.getByTestId(byNode("history.tagCard.glimpse", "t8"));
    expect(glimpse.querySelector("img")).toHaveAttribute("src", "/media/flats.jpg");
    expect(screen.getByTestId(byNode("history.tagCard.glimpse.newest", "t8"))).toHaveTextContent(/^Pictures by @tobias$/);
    expect(screen.getByTestId(byNode("history.tagCard.glimpse.by", "t8"))).toHaveTextContent(/^@tobias$/);
  });

  it("a_tag_cards_mark_row_leads_with_the_named_thing_past_three_removed_ones", async () => {
    // FeedTagShapes.md:23 with :21: the named thing is outside the three rows the
    // card reads, so its cover comes with the read of the named thing itself.
    const post = (id: string, cover: string | null) => ({
      __typename: "TaggedContent",
      node: {
        __typename: "Post",
        id,
        title: { __typename: "ModeratedText", value: null, status: cover === null ? "REDACTED" : "NORMAL" },
        content: { __typename: "ModeratedText", value: null, status: cover === null ? "REDACTED" : "NORMAL" },
        attachments:
          cover === null
            ? []
            : [{ __typename: "MediaAttachment", url: cover, status: "NORMAL", mimeType: "image/jpeg", coverMedia: null }],
        author: { __typename: "User", id: "u2", handle: "tobias" },
        createdAt: hoursAgo(2),
      },
    });
    serveHistory(() =>
      page([
        {
          node: {
            ...tagNode("t9", "mudflats", false),
            taggedContent: [post("p41", null), post("p42", null), post("p43", null)],
            taggedContentCount: 4,
            newestUnremovedContent: post("p44", "/media/pier.jpg"),
          },
          firstSeenAt: hoursAgo(1),
        },
      ]),
    );
    render();
    await screen.findByTestId("history-list");
    const row = screen.getByTestId(byNode("history.tagCard.glimpse", "t9")).firstElementChild!;
    expect(row.children).toHaveLength(3);
    expect(row.firstElementChild!.querySelector("img")?.getAttribute("src")).toBe("/media/pier.jpg");
  });

  it("history_md_169_a_tag_whose_every_thing_was_removed_reads_left_out_on_historys_own_list", async () => {
    // History.md:169: on History's OWN list, not only its search, the card
    // stands and history.tagCard.leftOut reads the count in the glimpse's
    // place, quiet, naming no removed thing and showing no age.
    const removed = (id: string) => ({
      __typename: "TaggedContent",
      node: {
        __typename: "Post",
        id,
        title: { __typename: "ModeratedText", value: null, status: "REDACTED" },
        content: { __typename: "ModeratedText", value: null, status: "REDACTED" },
        attachments: [],
        author: { __typename: "User", id: "u2", handle: "tobias" },
        createdAt: hoursAgo(2),
      },
    });
    const tag = (id: string, count: number) => ({
      node: {
        ...tagNode(id, "mudflats", false),
        // The list is read to three; the count is the tag's own.
        taggedContent: Array.from({ length: Math.min(count, 3) }, (_, i) => removed(`${id}-p${i}`)),
        taggedContentCount: count,
      },
      firstSeenAt: hoursAgo(1),
    });
    serveHistory(() => page([tag("t3", 2), tag("t4", 1), tag("t5", 5)]));
    render();
    await screen.findByTestId("history-list");
    // The own list: no query stands in the field.
    expect(screen.getByRole("searchbox", { name: SEARCH_YOUR_HISTORY })).toHaveValue("");
    const many = screen.getByTestId(byNode("history.tagCard.leftOut", "t3"));
    expect(many).toHaveTextContent(/^2 removed things aren't shown\.$/);
    expect(many).toHaveClass("text-on-surface-variant");
    expect(screen.getByTestId(byNode("history.tagCard.leftOut", "t4"))).toHaveTextContent(/^1 removed thing isn't shown\.$/);
    // "its number the count": every removed thing, past the three rows read.
    expect(screen.getByTestId(byNode("history.tagCard.leftOut", "t5"))).toHaveTextContent(/^5 removed things aren't shown\.$/);
    for (const key of ["t3", "t4", "t5"]) {
      expect(screen.getByTestId(byNode("history.tagCard.name", key))).toHaveTextContent("#mudflats");
      expect(screen.queryByTestId(byNode("history.tagCard.glimpse.newest", key))).toBeNull();
      expect(screen.queryByTestId(byNode("history.tagCard.timestamp", key))).toBeNull();
    }
  });

  it("the_field_reads_search_your_history_and_the_trigger_everything_at_rest", async () => {
    // History.md:109, :129.
    serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    const field = screen.getByRole("searchbox", { name: SEARCH_YOUR_HISTORY });
    expect(field).toHaveAttribute("placeholder", SEARCH_YOUR_HISTORY);
    expect(screen.getByTestId("history.searchField")).toBeInTheDocument();
    expect(trigger()).toHaveTextContent("Everything");
    expect(trigger()).toHaveAccessibleName("Everything, what your history shows");
  });

  it("tapping_the_trigger_opens_the_historys_filter_sheet_over_history", async () => {
    // History.md:131; HistoryNone.md:17; HistorySearch.md:39.
    serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(trigger());
    expect(sheet().open).toBe(true);
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("history-list")).toBeInTheDocument();
  });

  it("the_order_stands_frozen_while_scrolling_and_the_next_page_continues_it", async () => {
    // History.md:133: the next page continues the open list; nothing moves.
    const later: Entry = { node: postNode("p8", "Later", 40), firstSeenAt: daysAgo(27) };
    const reads = serveHistory(({ after }) =>
      after === null ? page(ALL, { hasNextPage: true, endCursor: "c4" }) : page([later]),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <HistoryScreen searchDebounceMs={0} />
      </ScrollHostProvider>,
      { store: signedIn() },
    );
    await screen.findByTestId("history-list");
    intersect(true);
    await waitFor(() => expect(cards()).toEqual([...ALL_CARDS, "history.card:p8"]));
    expect(reads.at(-1)).toEqual({ query: null, kinds: null, after: "c4" });
    scroller.remove();
  });

  it("pull_down_at_the_top_re_reads_history", async () => {
    // History.md:135; HistoryHidden.md:7's way in.
    let reads = 0;
    server.use(
      gqlLink.query("HistoryPage", () => {
        reads += 1;
        return HttpResponse.json({ data: page(ALL) });
      }),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <HistoryScreen />
      </ScrollHostProvider>,
      { store: signedIn() },
    );
    await screen.findByTestId("history-list");
    expect(reads).toBe(1);
    pull(scroller);
    await waitFor(() => expect(reads).toBe(2));
    scroller.remove();
  });

  it("the_header_the_field_and_the_trigger_ride_the_collapsing_top", async () => {
    // History.md:143.
    serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    const top = screen.getByTestId("collapsing-top");
    expect(top).toContainElement(screen.getByTestId("history.header"));
    expect(top).toContainElement(screen.getByTestId("history.searchField"));
    expect(top).toContainElement(trigger());
  });

  it("the_back_arrow_reads_back_to_your_profile_and_returns_to_it", async () => {
    // History.md:147, :149; HistoryEmpty.md:11, :13; HistoryNone.md:19, :21;
    // HistorySearch.md:41, :43.
    serveHistory(() => page(ALL));
    render();
    const back = await screen.findByTestId("history.header.back");
    expect(back).toHaveAttribute("aria-label", "Back to your profile");
    expect(back).toHaveAttribute("href", "/profile");
    expect(screen.getByTestId("history.header.title")).toHaveTextContent("History");
  });
});

function pull(scroller: HTMLElement) {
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
}

describe("History — search your history (History.md:109-127; HistorySearch.md)", () => {
  it("typing_narrows_on_the_server_trimmed_once_typing_settles", async () => {
    // History.md:111, :117: a query reaches everything seen — the server's
    // matcher — never only the loaded cards, and no page is walked for it.
    const reads = serveHistory(({ query }) =>
      query === "long way" ? page([POST]) : page(ALL, { hasNextPage: true, endCursor: "c4" }),
    );
    renderWithProviders(<HistoryScreen searchDebounceMs={20} />, { store: signedIn() });
    await screen.findByTestId("history-list");
    search("l");
    search("lo");
    search("  long way ");
    expect(cards()).toEqual(ALL_CARDS);
    await waitFor(() => expect(cards()).toEqual(["history.card:p1"]));
    expect(reads.map((read) => read.query)).toEqual([null, "long way"]);
    expect(reads.filter((read) => read.after !== null)).toEqual([]);
  });

  it("the_matches_stand_in_sections_people_then_tags_then_content_with_captions", async () => {
    // History.md:111; HistorySearch.md:3, :11, :23, :25.
    const MATEO: Entry = { node: personNode("u4", "mateo", "Mateo Ruiz"), firstSeenAt: hoursAgo(3) };
    serveHistory(({ query }) => (query === "m" ? page([MATEO, PERSON, TAG, POST]) : page(ALL)));
    render();
    await screen.findByTestId("history-list");
    search("m");
    await waitFor(() =>
      expect(rows()).toEqual([
        "history.profilesLabel",
        "history.profileCard:u4",
        "history.profileCard:u3",
        "history.tagsLabel",
        "history.tagCard:t1",
        "history.card:p1",
      ]),
    );
    expect(screen.getByTestId("history.profilesLabel")).toHaveTextContent("Profiles");
    expect(screen.getByTestId("history.tagsLabel")).toHaveTextContent("Tags");
    // No door closes a section three or fewer fill (HistorySearch.md:9, :17),
    // and no day divider breaks the sections.
    expect(screen.queryByTestId("history.profilesDoor")).toBeNull();
    expect(screen.queryByTestId("history.tagsDoor")).toBeNull();
    expect(screen.queryByTestId("history.day")).toBeNull();
  });

  it("see_all_profiles_closes_the_people_section_and_narrows_to_profiles_alone", async () => {
    // HistorySearch.md:5, :7, :27, :29.
    const reads = serveHistory(({ query, kinds }) => {
      if (query !== "m") return page(ALL);
      return kinds?.join() === "USER" ? page([PERSON]) : page([PERSON, POST], undefined, { people: true });
    });
    render();
    await screen.findByTestId("history-list");
    search("m");
    const door = await screen.findByTestId("history.profilesDoor");
    expect(door).toHaveTextContent("See all profiles");
    fireEvent.click(door);
    await waitFor(() => expect(rows()).toEqual(["history.profileCard:u3"]));
    expect(trigger()).toHaveTextContent("Profiles");
    expect(screen.getByRole("searchbox", { name: SEARCH_YOUR_HISTORY })).toHaveValue("m");
    expect(reads.at(-1)).toEqual({ query: "m", kinds: ["USER"], after: null });
    expect(reads.filter((read) => read.kinds?.join() === "USER")).toHaveLength(1);
  });

  it("see_all_tags_closes_the_tags_section_and_narrows_to_tags_alone", async () => {
    // HistorySearch.md:13, :15, :19, :21.
    const reads = serveHistory(({ query, kinds }) => {
      if (query !== "#m") return page(ALL);
      return kinds?.join() === "HASHTAG" ? page([TAG]) : page([TAG, POST], undefined, { tags: true });
    });
    render();
    await screen.findByTestId("history-list");
    search("#m");
    const door = await screen.findByTestId("history.tagsDoor");
    expect(door).toHaveTextContent("See all tags");
    fireEvent.click(door);
    await waitFor(() => expect(rows()).toEqual(["history.tagCard:t1"]));
    expect(trigger()).toHaveTextContent("Tags");
    expect(screen.getByRole("searchbox", { name: SEARCH_YOUR_HISTORY })).toHaveValue("#m");
    expect(reads.filter((read) => read.kinds?.join() === "HASHTAG")).toHaveLength(1);
  });

  it("kinds_that_leave_profiles_out_stand_no_people_section", async () => {
    // HistorySearch.md:31, :33: the kinds subtract on the server; the screen
    // draws what is served, with no caption for a section it was not served.
    const reads = serveHistory(({ query }) => (query === "@ad" ? page([POST]) : page(ALL)));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(trigger());
    fireEvent.click(chip("posts"));
    fireEvent.click(screen.getByTestId("history.filterSheet.foot.done"));
    search("@ad");
    await waitFor(() => expect(rows()).toEqual(["history.card:p1"]));
    expect(reads.at(-1)).toEqual({ query: "@ad", kinds: ["POST"], after: null });
  });

  it("emptying_the_field_stands_history_whole_as_the_filter_has_it_with_no_caption", async () => {
    // HistorySearch.md:35.
    serveHistory(({ query }) => (query === "m" ? page([PERSON, POST]) : page(ALL)));
    render();
    await screen.findByTestId("history-list");
    search("m");
    await screen.findByTestId("history.profilesLabel");
    search("");
    await waitFor(() => expect(cards()).toEqual(ALL_CARDS));
    expect(screen.queryByTestId("history.profilesLabel")).toBeNull();
  });

  it("a_query_nothing_seen_carries_stands_history_narrowed_to_nothing_with_show_everything", async () => {
    // History.md:127; HistoryNone.md:3, :7, :9, :11, :13.
    const reads = serveHistory(({ query, kinds }) => (query === null && kinds === null ? page(ALL) : page([])));
    render();
    await screen.findByTestId("history-list");
    search("brackish cartography");
    expect(await screen.findByTestId("history.empty.title")).toHaveTextContent(HISTORY_NONE_SEARCH);
    expect(screen.getByTestId("history.empty.title").className).not.toContain("text-error");
    // The field keeps the query, the trigger its reading.
    expect(screen.getByRole("searchbox", { name: SEARCH_YOUR_HISTORY })).toHaveValue("brackish cartography");
    expect(trigger()).toHaveTextContent("Everything");
    // Show everything is the one action.
    const actions = within(screen.getByTestId("history.empty")).getAllByRole("button");
    expect(actions.map((action) => action.textContent)).toEqual([SHOW_EVERYTHING]);
    fireEvent.click(screen.getByTestId("history.empty.action"));
    expect(screen.getByRole("searchbox", { name: SEARCH_YOUR_HISTORY })).toHaveValue("");
    await waitFor(() => expect(cards()).toEqual(ALL_CARDS));
    expect(trigger()).toHaveTextContent("Everything");
    expect(reads.at(-1)).toEqual({ query: null, kinds: null, after: null });
  });

  it("typing_a_query_something_carries_replaces_the_empty_state_with_the_matches", async () => {
    // HistoryNone.md:15.
    serveHistory(({ query }) => (query === "nothing" ? page([]) : query === "mira" ? page([PERSON]) : page(ALL)));
    render();
    await screen.findByTestId("history-list");
    search("nothing");
    await screen.findByTestId("history.empty");
    search("mira");
    // What stands decides (HistorySearch.md:31, round 88 lane G): one person
    // standing alone carries no Profiles caption.
    await waitFor(() => expect(rows()).toEqual(["history.profileCard:u3"]));
    expect(screen.queryByTestId("history.empty")).toBeNull();
  });

  // HistorySearch.md:3-21, :31 (round 88 lane G, jakob 2026-12-16, point f):
  // WHAT STANDS DECIDES. A section standing alone in the matches carries no
  // caption and no door, even where the answer says more match (the server's
  // own correction is pending); beside another kind both stand.
  it("history_search_md_21_31_a_section_standing_alone_carries_no_caption_and_no_door", async () => {
    serveHistory(({ query }) =>
      query === "salt"
        ? page([TAG], undefined, { tags: true })
        : query === "mira"
          ? page([PERSON], undefined, { people: true })
          : query === "both"
            ? page([PERSON, TAG], undefined, { people: true, tags: true })
            : page(ALL),
    );
    render();
    await screen.findByTestId("history-list");
    search("salt");
    await waitFor(() => expect(rows()).toEqual(["history.tagCard:t1"]));
    expect(screen.queryByTestId("history.tagsDoor")).toBeNull();
    search("mira");
    await waitFor(() => expect(rows()).toEqual(["history.profileCard:u3"]));
    expect(screen.queryByTestId("history.profilesDoor")).toBeNull();
    search("both");
    await waitFor(() =>
      expect(rows()).toEqual([
        "history.profilesLabel",
        "history.profileCard:u3",
        "history.profilesDoor",
        "history.tagsLabel",
        "history.tagCard:t1",
        "history.tagsDoor",
      ]),
    );
  });

  it("an_older_querys_answer_never_overwrites_the_newer_one", async () => {
    serveHistory(({ query }) => (query === "slow" ? page([PERSON]) : query === "slower" ? page([COMMENT]) : page(ALL)));
    render();
    await screen.findByTestId("history-list");
    search("slow");
    search("slower");
    await waitFor(() => expect(cards()).toEqual(["history.commentCard:c1"]));
    // Every answer still out, the older query's among them, delivered and acted on.
    await act(() => settleFetches());
    expect(cards()).toEqual(["history.commentCard:c1"]);
  });
});

describe("History — what your history shows (HistoryFilter.md)", () => {
  it("the_sheet_is_titled_and_holds_the_feed_filters_four_kinds_and_nothing_else", async () => {
    // HistoryFilter.md:3, :5, :9, :11, :13, :25, :27.
    serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(trigger());
    expect(screen.getByTestId("history.filterSheet.title")).toHaveTextContent(WHAT_YOUR_HISTORY_SHOWS);
    expect(sheet()).toHaveAttribute("aria-label", WHAT_YOUR_HISTORY_SHOWS);
    const kinds = ["posts", "comments", "profiles", "tags"].map((name) => chip(name));
    expect(kinds.map((element) => element.textContent)).toEqual(["Posts", "Comments", "Profiles", "Tags"]);
    // No chip is on at the default.
    expect(kinds.every((element) => element.getAttribute("aria-checked") === "false")).toBe(true);
    // Kinds and only kinds: one section, no order, no seen toggle, no "?".
    expect(within(sheet()).getAllByRole("group").map((group) => group.getAttribute("aria-label"))).toEqual([
      "Kinds",
    ]);
    expect(within(sheet()).queryByRole("checkbox")).toBeNull();
    expect(within(sheet()).queryByRole("button", { name: /how|\?/i })).toBeNull();
    // Chips that combine explain themselves: the section carries no hint (seam 314).
    expect(screen.queryByTestId("history.filterSheet.kinds.hint")).toBeNull();
    // The foot: Reset in its corner, Done at its end, and no reading.
    expect(screen.getByTestId("history.filterSheet.foot").textContent).toBe("ResetDone");
  });

  it("a_chip_stages_and_chips_combine_and_history_never_moves_behind_the_sheet", async () => {
    // HistoryFilter.md:7, :15.
    const reads = serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(trigger());
    fireEvent.click(chip("posts"));
    fireEvent.click(chip("comments"));
    expect(chip("posts")).toHaveAttribute("aria-checked", "true");
    expect(chip("comments")).toHaveAttribute("aria-checked", "true");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(reads).toHaveLength(1);
    expect(cards()).toEqual(ALL_CARDS);
    expect(trigger()).toHaveTextContent("Everything");
  });

  it("done_closes_the_sheet_and_re_reads_once_with_the_staged_kinds", async () => {
    // HistoryFilter.md:17, :31.
    const reads = serveHistory(({ kinds }) => (kinds?.join() === "COMMENT,HASHTAG" ? page([COMMENT, TAG]) : page(ALL)));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(trigger());
    fireEvent.click(chip("tags"));
    fireEvent.click(chip("comments"));
    fireEvent.click(screen.getByTestId("history.filterSheet.foot.done"));
    await waitFor(() => expect(cards()).toEqual(["history.commentCard:c1", "history.tagCard:t1"]));
    expect(trigger()).toHaveTextContent("2 kinds");
    expect(reads.slice(1)).toEqual([{ query: null, kinds: ["COMMENT", "HASHTAG"], after: null }]);
    // The apply is said once, in the trigger's own name.
    expect(screen.getByText("2 kinds, what your history shows")).toBeInTheDocument();
  });

  it("done_with_nothing_seen_of_the_staged_kinds_stands_history_narrowed_to_nothing", async () => {
    // HistoryFilter.md:19; HistoryNone.md:5, :7, :9.
    serveHistory(({ kinds }) => (kinds === null ? page(ALL) : page([])));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(trigger());
    fireEvent.click(chip("tags"));
    fireEvent.click(screen.getByTestId("history.filterSheet.foot.done"));
    expect(await screen.findByTestId("history.empty.title")).toHaveTextContent(HISTORY_NONE_KINDS);
    expect(trigger()).toHaveTextContent("Tags");
    expect(screen.getByRole("searchbox", { name: SEARCH_YOUR_HISTORY })).toHaveValue("");
    expect(screen.getByTestId("history.empty.action")).toHaveTextContent(SHOW_EVERYTHING);
    fireEvent.click(screen.getByTestId("history.empty.action"));
    await waitFor(() => expect(cards()).toEqual(ALL_CARDS));
    expect(trigger()).toHaveTextContent("Everything");
  });

  it("the_scrim_drops_the_staged_kinds_and_history_stands_as_it_was", async () => {
    // HistoryFilter.md:21.
    const reads = serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(trigger());
    fireEvent.click(chip("posts"));
    fireEvent.click(sheet());
    await waitFor(() => expect(trigger()).toHaveAttribute("aria-expanded", "false"));
    expect(reads).toHaveLength(1);
    expect(trigger()).toHaveTextContent("Everything");
    // Opened again, nothing staged survives.
    fireEvent.click(trigger());
    expect(chip("posts")).toHaveAttribute("aria-checked", "false");
  });

  it("escape_or_back_drops_the_staged_kinds_and_history_stands_as_it_was", async () => {
    // HistoryFilter.md:23: Escape and system Back close the dialog natively.
    const reads = serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(trigger());
    fireEvent.click(chip("profiles"));
    sheet().close();
    await waitFor(() => expect(trigger()).toHaveAttribute("aria-expanded", "false"));
    expect(reads).toHaveLength(1);
    expect(trigger()).toHaveTextContent("Everything");
  });

  it("reset_stages_the_default_and_history_never_re_reads", async () => {
    // HistoryFilter.md:29.
    const reads = serveHistory(({ kinds }) => (kinds === null ? page(ALL) : page([POST])));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(trigger());
    fireEvent.click(chip("posts"));
    fireEvent.click(screen.getByTestId("history.filterSheet.foot.done"));
    await waitFor(() => expect(cards()).toEqual(["history.card:p1"]));
    fireEvent.click(trigger());
    expect(chip("posts")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByTestId("history.filterSheet.foot.reset"));
    expect(chip("posts")).toHaveAttribute("aria-checked", "false");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(reads).toHaveLength(2);
    expect(cards()).toEqual(["history.card:p1"]);
  });
});

describe("History — hiding from a card in it (HistoryHidden.md)", () => {
  it("hide_closes_the_sheet_keeps_every_card_in_its_place_and_snackbars_with_undo", async () => {
    // HistoryHidden.md:3, :5.
    const log = hiddenLog();
    serveHistory(() => page([COMMENT, POST]));
    server.use(...hiddenHandlers(log));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    // No confirm step: the snackbar is the whole ceremony.
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByTestId("history.snackbar.message")).toHaveTextContent(
      "@ada is hidden.",
    );
    expect(screen.getByTestId("history.snackbar.action")).toHaveTextContent("Undo");
    expect(cards()).toEqual(["history.commentCard:c1", "history.card:p1"]);
    await waitFor(() => expect(log.hides).toEqual([{ actor: "u1", at: null }]));
  });

  it("at_the_next_pull_the_hidden_persons_posts_and_comments_are_out_and_their_profile_stays", async () => {
    // HistoryHidden.md:7.
    // The server keeps serving Ada's post, so what takes it out at the pull is
    // the device's own set, read again beside the page — and that read now
    // holds the hide the tap sent.
    serveHistory(() => page([COMMENT, POST, { node: personNode("u1", "ada", "Ada"), firstSeenAt: daysAgo(1) }]));
    const log = hiddenLog();
    server.use(...hiddenHandlers(log));
    server.use(
      gqlLink.query("HiddenActorsPage", () =>
        HttpResponse.json(
          hiddenPage(
            log.hides.length === 0 ? [] : [{ id: "u1", handle: "ada", displayName: "Ada", hiddenAt: daysAgo(0) }],
          ),
        ),
      ),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <HistoryScreen searchDebounceMs={0} />
      </ScrollHostProvider>,
      { store: signedIn() },
    );
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    expect(cards()).toEqual(["history.commentCard:c1", "history.card:p1", "history.profileCard:u1"]);
    await waitFor(() => expect(log.hides).toHaveLength(1));
    pull(scroller);
    await waitFor(() => expect(cards()).toEqual(["history.commentCard:c1", "history.profileCard:u1"]));
    scroller.remove();
  });

  it("undo_unhides_and_history_stands_as_it_stood", async () => {
    // HistoryHidden.md:9.
    const log = hiddenLog();
    serveHistory(() => page([COMMENT, POST]));
    server.use(...hiddenHandlers(log));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    await waitFor(() => expect(log.hides).toHaveLength(1));
    fireEvent.click(screen.getByTestId("history.snackbar.action"));
    await waitFor(() => expect(log.unhides).toEqual(["u1"]));
    expect(cards()).toEqual(["history.commentCard:c1", "history.card:p1"]);
  });

  it("an_undo_that_does_not_go_through_leaves_the_card_saying_so_with_retry", async () => {
    // HistoryHidden.md:11.
    const log = hiddenLog();
    serveHistory(() => page([COMMENT, POST]));
    server.use(...hiddenHandlers(log, { failUnhide: true }));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    await waitFor(() => expect(log.hides).toHaveLength(1));
    fireEvent.click(screen.getByTestId("history.snackbar.action"));
    const line = await screen.findByTestId("history-post-p1-row-line");
    expect(line).toHaveTextContent("That didn't go through.");
    expect(within(line).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(cards()).toEqual(["history.commentCard:c1", "history.card:p1"]);
  });
});

describe("History — the comment menu (HistoryCommentMenu.md, round 41)", () => {
  /** The open sheet's rows, as `[node, words]`. */
  function rows() {
    return within(screen.getByTestId("history.menuSheet"))
      .getAllByRole("button")
      .map((row) => [row.getAttribute("data-testid"), row.textContent]);
  }

  it("someone_elses_comment_reads_its_rows_as_history_menuSheet_rows_report_at_the_tail", async () => {
    // HistoryCommentMenu.md:3 (the sheet over History), :5 (rows and order).
    serveHistory(() => page([COMMENT, POST]));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.commentCard.menu", "c1")));
    expect(rows()).toEqual([
      ["history.menuSheet.save", "Save"],
      ["history.menuSheet.cite", "Cite in a new post"],
      ["history.menuSheet.hide", "Hide @tobias"],
      ["history.menuSheet.citedBy", "Cited by"],
      ["history.menuSheet.opinions", "Opinions on this"],
      ["history.menuSheet.license", "License terms"],
      ["history.menuSheet.report", "Report"],
    ]);
  });

  it("your_own_comment_reads_edit_then_remove_after_cite_and_no_report", async () => {
    // HistoryCommentMenuOwn.md:5; :7 — Edit opens the comment's edit over History.
    const own: Entry = { node: commentNode("c5", author("me", "me", "Me")), firstSeenAt: hoursAgo(0.5) };
    serveHistory(() => page([own, POST]));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.commentCard.menu", "c5")));
    expect(rows().map(([node]) => node)).toEqual([
      "history.menuSheet.save",
      "history.menuSheet.cite",
      "history.menuSheet.edit",
      "history.menuSheet.remove",
      "history.menuSheet.citedBy",
      "history.menuSheet.opinions",
      "history.menuSheet.license",
    ]);
    fireEvent.click(screen.getByTestId("history.menuSheet.edit"));
    expect(await screen.findByTestId("comment-edit")).toBeInTheDocument();
    expect(screen.getByTestId("history-list")).toBeInTheDocument();
    // HistoryCommentMenuOwn.md:5 — no Hide on the reader's own comment.
    expect(screen.queryByTestId("history.menuSheet.hide")).not.toBeInTheDocument();
  });

  it("hide_on_a_comment_keeps_every_card_in_its_place_and_snackbars_with_undo_and_no_confirm", async () => {
    // HistoryCommentMenu.md:7.
    const log = hiddenLog();
    serveHistory(() => page([COMMENT, POST]));
    server.use(...hiddenHandlers(log));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.commentCard.menu", "c1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByTestId("history.snackbar.message")).toHaveTextContent("@tobias is hidden.");
    expect(screen.getByTestId("history.snackbar.action")).toHaveTextContent("Undo");
    expect(cards()).toEqual(["history.commentCard:c1", "history.card:p1"]);
    await waitFor(() => expect(log.hides).toEqual([{ actor: "u2", at: null }]));
  });

  it("a_hidden_authors_comment_reads_unhide_and_the_tap_unhides_with_history_standing", async () => {
    // HistoryCommentMenu.md:9, :11.
    // Hidden from this very History, so the comment still stands in it.
    const log = hiddenLog();
    serveHistory(() => page([COMMENT, POST]));
    server.use(...hiddenHandlers(log));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.commentCard.menu", "c1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    await waitFor(() => expect(log.hides).toHaveLength(1));
    fireEvent.click(screen.getByTestId(byNode("history.commentCard.menu", "c1")));
    await waitFor(() => expect(screen.getByTestId("history.menuSheet.hide")).toHaveTextContent("Unhide @tobias"));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    expect(await screen.findByTestId("history.snackbar.message")).toHaveTextContent("@tobias is unhidden.");
    await waitFor(() => expect(log.unhides).toEqual(["u2"]));
    expect(cards()).toEqual(["history.commentCard:c1", "history.card:p1"]);
  });

  it("a_failed_hide_on_a_comment_reverts_and_its_card_says_so_with_retry", async () => {
    // CommentMenu.md:15 on History's comment card.
    const log = hiddenLog();
    serveHistory(() => page([COMMENT, POST]));
    server.use(...hiddenHandlers(log, { failHide: true }));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.commentCard.menu", "c1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    const line = await screen.findByTestId("history-comment-c1-row-line");
    expect(line).toHaveTextContent("That didn't go through.");
    expect(screen.getByTestId("history-comment-c1-row-line-retry")).toHaveTextContent("Retry");
  });
});

describe("History — the post menu (HistoryPostMenu.md, round 36 + 41)", () => {
  /** The open sheet's rows, as `[node, words]`. */
  function rows() {
    return within(screen.getByTestId("history.menuSheet"))
      .getAllByRole("button")
      .map((row) => [row.getAttribute("data-testid"), row.textContent]);
  }

  it("the_reader_menu_reads_save_cite_hide_cited_by_opinions_license_report_as_history_menuSheet_rows", async () => {
    // HistoryPostMenu.md:3 (the sheet over History), :5 (the rows and their order).
    serveHistory(() => page([COMMENT, POST]));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    expect(rows()).toEqual([
      ["history.menuSheet.save", "Save"],
      ["history.menuSheet.cite", "Cite in a new post"],
      ["history.menuSheet.hide", "Hide @ada"],
      ["history.menuSheet.citedBy", "Cited by"],
      ["history.menuSheet.opinions", "Opinions on this"],
      ["history.menuSheet.license", "License terms"],
      ["history.menuSheet.report", "Report"],
    ]);
  });

  it("your_own_post_menu_reads_save_cite_edit_sensitive_remove_cited_by_opinions_license", async () => {
    // HistoryPostMenuOwn.md:5.
    const mine: Entry = { node: postNode("p5", "Mine", 1, author("me", "me", "Me")), firstSeenAt: hoursAgo(0.5) };
    serveHistory(() => page([mine, POST]));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p5")));
    expect(rows().map(([node]) => node)).toEqual([
      "history.menuSheet.save",
      "history.menuSheet.cite",
      "history.menuSheet.edit",
      "history.menuSheet.markSensitive",
      "history.menuSheet.remove",
      "history.menuSheet.citedBy",
      "history.menuSheet.opinions",
      "history.menuSheet.license",
    ]);
  });

  // PostDetail.md:75: a post opened through a card's Cited by names History.
  it("postdetail_md_75_a_post_opened_through_cited_by_names_history", async () => {
    server.use(citingRecords([citingRecord("bob", { kind: "post", id: "p9", title: "A reply post" }, 0.5, 0.5)]));
    serveHistory(() => page([POST]));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.citedBy"));
    const row = await screen.findByTestId(byNode("postDetail.citedBySheet.citation", "1"));
    expect(row.closest("a") ?? row).toHaveAttribute("href", "/posts/p9?from=history");
  });

  // Reel.md:23, :263; EditCompose.md:133 (seam 694 point 4): an edit begun
  // here carries History as where it began, so its landing names it.
  it("reel_md_263_edit_from_your_own_posts_menu_carries_history_as_where_it_began", async () => {
    const mine: Entry = { node: postNode("p5", "Mine", 1, author("me", "me", "Me")), firstSeenAt: hoursAgo(0.5) };
    serveHistory(() => page([mine, POST]));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p5")));
    fireEvent.click(screen.getByTestId("history.menuSheet.edit"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/compose?post=p5&from=history"));
  });

  it("opinions_on_this_raises_the_posts_opinions_sheet_over_history", async () => {
    // HistoryPostMenu.md:5 with PostOpinions.md:5 — over the host, the list beneath.
    serveHistory(() => page([COMMENT, POST]));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.opinions"));
    const sheet = (await screen.findByTestId("postDetail.opinionsSheet")) as HTMLDialogElement;
    expect(sheet.open).toBe(true);
    expect(screen.getByTestId("history-list")).toBeInTheDocument();
  });

  it("the_hide_row_reads_unhide_with_the_handle_once_the_author_is_hidden_keeping_its_node", async () => {
    // HistoryPostMenu.md:17 — the post standing in the History open when the
    // hide was made; the row keeps its one name whatever it reads.
    const log = hiddenLog();
    serveHistory(() => page([COMMENT, POST]));
    server.use(...hiddenHandlers(log));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    await waitFor(() => expect(log.hides).toHaveLength(1));
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    expect(screen.getByTestId("history.menuSheet.hide")).toHaveTextContent(/^Unhide @ada$/);
  });

  it("unhide_closes_the_sheet_unhides_keeps_history_and_snackbars_with_undo_and_no_confirm", async () => {
    // HistoryPostMenu.md:19.
    const log = hiddenLog();
    serveHistory(() => page([COMMENT, POST]));
    server.use(...hiddenHandlers(log));
    render();
    await screen.findByTestId("history-list");
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    await waitFor(() => expect(log.hides).toHaveLength(1));
    fireEvent.click(screen.getByTestId(byNode("history.card.menu", "p1")));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() =>
      expect((screen.getByTestId("history-menu-sheet") as HTMLDialogElement).open).toBe(false),
    );
    expect(screen.getByTestId("history.snackbar.message")).toHaveTextContent(
      "@ada is unhidden.",
    );
    expect(screen.getByTestId("history.snackbar.action")).toHaveTextContent("Undo");
    expect(cards()).toEqual(["history.commentCard:c1", "history.card:p1"]);
    await waitFor(() => expect(log.unhides).toEqual(["u1"]));
  });
});

describe("History — a hidden person's card menu (HistoryProfileMenu.md, round 41)", () => {
  const MIRA: Entry = { node: personNode("u7", "mira", "Mira"), firstSeenAt: daysAgo(1) };
  const hiddenMira = () =>
    hiddenHandlers(hiddenLogged, {
      entries: [{ id: "u7", handle: "mira", displayName: "Mira", hiddenAt: "2026-10-01T00:00:00Z" }],
    });
  let hiddenLogged = hiddenLog();
  beforeEach(() => {
    hiddenLogged = hiddenLog();
  });

  async function openMiraMenu() {
    render();
    await waitFor(() => expect(hiddenLogged.reads).toBeGreaterThan(0));
    fireEvent.click(await screen.findByTestId(byNode("history.profileCard.menu", "u7")));
    return screen.getByTestId("history.menuSheet") as HTMLDialogElement;
  }

  it("reads_save_mention_unhide_report_as_history_menuSheet_rows_and_nothing_on_the_card_marks_the_hide", async () => {
    // HistoryProfileMenu.md:3, :5, :7, :9.
    serveHistory(() => page([MIRA]));
    server.use(...hiddenMira());
    const sheet = await openMiraMenu();
    expect(sheet.open).toBe(true);
    await waitFor(() =>
      expect(
        within(sheet)
          .getAllByRole("button")
          .map((row) => [row.getAttribute("data-testid"), row.textContent]),
      ).toEqual([
        ["history.menuSheet.save", "Save"],
        ["history.menuSheet.mention", "Mention in a new post"],
        ["history.menuSheet.hide", "Unhide @mira"],
        ["history.menuSheet.report", "Report"],
      ]),
    );
    expect(screen.getByTestId(byNode("history.profileCard", "u7"))).not.toHaveTextContent(/hidden/i);
  });

  it("unhide_closes_the_sheet_unhides_keeps_history_and_undo_hides_again", async () => {
    // HistoryProfileMenu.md:11, :13.
    serveHistory(() => page([MIRA]));
    server.use(...hiddenMira());
    const sheet = await openMiraMenu();
    await waitFor(() => expect(screen.getByTestId("history.menuSheet.hide")).toHaveTextContent("Unhide @mira"));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => expect(sheet.open).toBe(false));
    expect(screen.getByTestId("history.snackbar.message")).toHaveTextContent(
      "@mira is unhidden.",
    );
    expect(cards()).toEqual(["history.profileCard:u7"]);
    await waitFor(() => expect(hiddenLogged.unhides).toEqual(["u7"]));
    fireEvent.click(screen.getByTestId("history.snackbar.action"));
    await waitFor(() => expect(hiddenLogged.hides).toEqual([{ actor: "u7", at: "2026-10-01T00:00:00Z" }]));
    expect(cards()).toEqual(["history.profileCard:u7"]);
  });

  it("a_failed_unhide_reverts_and_the_card_says_so_with_retry", async () => {
    // HistoryProfileMenu.md:15.
    serveHistory(() => page([MIRA]));
    server.use(
      ...hiddenHandlers(hiddenLogged, {
        entries: [{ id: "u7", handle: "mira", displayName: "Mira", hiddenAt: "2026-10-01T00:00:00Z" }],
        failUnhide: true,
      }),
    );
    await openMiraMenu();
    await waitFor(() => expect(screen.getByTestId("history.menuSheet.hide")).toHaveTextContent("Unhide @mira"));
    fireEvent.click(screen.getByTestId("history.menuSheet.hide"));
    const line = await screen.findByTestId("history-person-u7-row-line");
    expect(line).toHaveTextContent("That didn't go through.");
    expect(within(line).getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("report_closes_the_menu_and_the_confirm_names_the_person_sending_nothing", async () => {
    // HistoryProfileMenu.md:17; FeedProfileMenu.md:13 for the title.
    const reports: unknown[] = [];
    serveHistory(() => page([MIRA]));
    server.use(
      ...hiddenMira(),
      gqlLink.mutation("SendReport", ({ variables }) => {
        reports.push(variables);
        return HttpResponse.json({ data: null });
      }),
    );
    await openMiraMenu();
    fireEvent.click(screen.getByTestId("history.menuSheet.report"));
    expect(await screen.findByTestId("history-person-u7-menu-report-sheet")).toHaveAccessibleName("Report @mira?");
    expect(reports).toEqual([]);
  });
});

describe("History — nothing seen yet (HistoryEmpty.md)", () => {
  it("history_empty_says_the_list_fills_itself_and_draws_no_field_no_trigger_no_action", async () => {
    // HistoryEmpty.md:3, :5, :7.
    serveHistory(() => page([]));
    render();
    expect(await screen.findByTestId("history.empty.title")).toHaveTextContent(/^Nothing here yet\.$/);
    expect(within(screen.getByTestId("history.empty")).queryByRole("button")).toBeNull();
    expect(screen.getByTestId("history.empty.title").className).not.toContain("text-error");
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByTestId("history.searchField")).toBeNull();
    expect(screen.queryByTestId("history.filterTrigger")).toBeNull();
    expect(screen.getByTestId("history.header.back")).toHaveAttribute("aria-label", "Back to your profile");
  });

  // HistoryEmpty.md:15, :17 (round 88 lane E, jakob 2026-12-16, point 4): the
  // empty History carries the header's one "?", named History, and its tap
  // opens the dialog History with its two paragraphs and Close.
  it("history_empty_md_15_17_the_empty_history_carries_the_header_help_and_its_dialog", async () => {
    serveHistory(() => page([]));
    render();
    await screen.findByTestId("history.empty.title");
    const help = screen.getByTestId("history.header.help");
    expect(help).toHaveAccessibleName("History");
    expect(within(screen.getByTestId("history.header")).getByTestId("history.header.help")).toBe(help);
    expect(screen.getAllByRole("button", { name: /^History$/ })).toHaveLength(1);
    fireEvent.click(help);
    const dialog = await screen.findByTestId("history-help-dialog");
    expect(within(dialog).getByRole("heading")).toHaveTextContent(/^History$/);
    expect(dialog.querySelectorAll("p")).toHaveLength(2);
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeInTheDocument();
  });
});

// History.md:119, :121 (round 88, jakob 2026-12-16): the header's one "?",
// named History, opens the dialog History with its two paragraphs and Close.
describe("History — the header's \"?\" (History.md:119, :121)", () => {
  it("history_md_119_121_the_header_help_opens_history_with_its_two_paragraphs_and_close", async () => {
    serveHistory(() => page(ALL));
    render();
    await screen.findByTestId("history-list");
    const help = screen.getByTestId("history.header.help");
    expect(help).toHaveAccessibleName("History");
    expect(within(screen.getByTestId("history.header")).getByTestId("history.header.help")).toBe(help);
    fireEvent.click(help);
    const dialog = await screen.findByTestId("history-help-dialog");
    expect(within(dialog).getByRole("heading")).toHaveTextContent(/^History$/);
    const paragraphs = [...dialog.querySelectorAll("p")].map((p) => p.textContent);
    expect(paragraphs).toEqual([
      "Search reads names, handles and titles, never bodies. Start with @ to find people by their handle. Start with # to find tags and what carries them. You can put a word after a handle or a tag. The search then stays with what that person made, or with what carries that tag, and looks for the word in the titles.",
      "A post or comment joins your history once you have seen it whole on a list, a post also when you open its page. Comments read inside a post's thread do not.",
    ]);
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  // HistoryNone.md:3 (round 88): the line alone.
  it("history_none_md_3_reads_its_line_alone", () => {
    expect(HISTORY_NONE_SEARCH).toBe("Nothing you've seen carries that name.");
  });
});

describe("History — the reads' faults", () => {
  it("a_failed_next_page_uses_the_load_more_fault_and_retry_asks_again", async () => {
    let reads = 0;
    server.use(
      gqlLink.query("HistoryPage", ({ variables }) => {
        reads += 1;
        if (variables.after === null) {
          return HttpResponse.json({ data: page(ALL, { hasNextPage: true, endCursor: "c4" }) });
        }
        return HttpResponse.json({ data: null, errors: [{ message: "down", extensions: { code: "INTERNAL" } }] });
      }),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <HistoryScreen />
      </ScrollHostProvider>,
      { store: signedIn() },
    );
    await screen.findByTestId("history-list");
    intersect(true);
    // History.md:171, in the quiet register.
    const line = await screen.findByRole("alert");
    expect(line).toHaveAttribute("data-testid", "history.moreFault");
    expect(line).toHaveAttribute("data-testid-key", "more");
    const retry = expectQuietMoreFault(line, "history.moreFault.retry");
    expect(retry).toHaveAttribute("data-testid-key", "more");
    const { screens } = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    expect(screens.History!.nodes["history.moreFault"]).toContain("more");
    expect(screens.History!.nodes["history.moreFault.retry"]).toContain("more");
    expectAfter(screen.getByTestId("history-list"), line);
    expect(cards()).toEqual(ALL_CARDS);
    fireEvent.click(retry);
    await waitFor(() => expect(reads).toBe(3));
    scroller.remove();
  });

  it("a_query_whose_read_fails_stands_the_fault_never_another_querys_cards", async () => {
    let failing = true;
    const reads = serveHistory(({ query }) => (query === null ? page(ALL) : failing ? null : page([POST])));
    render();
    await screen.findByTestId("history-list");
    search("long");
    expect(await screen.findByTestId("history-transport-error")).toBeInTheDocument();
    expect(screen.queryByTestId("history-list")).toBeNull();
    failing = false;
    fireEvent.click(screen.getByTestId("history-retry"));
    await waitFor(() => expect(cards()).toEqual(["history.card:p1"]));
    expect(reads.map((read) => read.query)).toEqual([null, "long", "long"]);
  });
});

// THE STREAM FROM HISTORY (Reel.md:3, RL-G1: "the list it was opened from
// narrowed to them in that list's order — … History's rows"; graph.json
// History via 15, «a portrait clip — the stream opens»).
describe("the stream opened from History (RL-3)", () => {
  const clip = (id: string, ratio: string) => ({
    ...postNode(id, `Clip ${id}`),
    attachments: [
      {
        __typename: "MediaAttachment",
        id: `${id}-m`,
        url: `https://media.test/${id}.mp4`,
        altText: null,
        status: "NORMAL",
        mimeType: "video/mp4",
        options: { __typename: "MediaOptions", aspectRatio: ratio, durationMs: 9_000 },
        coverMedia: null,
        coverTaken: false,
      },
    ],
  });

  it("the_stream_from_history_narrows_historys_rows_in_their_order, its way back reading Back to History", async () => {
    const { forgetStream, heldStream, streamBack } = await import("@/lib/reel/stream-session");
    forgetStream();
    // History holds one page past these rows, and it ends there: a server
    // never answers the page after `c3` with `c3` again.
    const reads = serveHistory(({ after }) =>
      after === null
        ? page(
            [
              { node: clip("v1", "9:16"), firstSeenAt: seenOn(0, 12) },
              { node: clip("w1", "16:9"), firstSeenAt: seenOn(0, 11) },
              POST,
              { node: clip("v2", "3:4"), firstSeenAt: seenOn(0, 9) },
            ],
            { hasNextPage: true, endCursor: "c3" },
          )
        : page([]),
    );
    render();
    await screen.findByTestId("history-list");
    // The wide clip's tap opens the post; the portrait ones open the stream.
    expect(screen.queryByTestId("history-post-w1-stream-link")).toBeNull();
    const door = screen.getByTestId("history-post-v2-stream-link");
    expect(door).toHaveAttribute("href", "/reel/v2");
    fireEvent.click(door);
    const stream = heldStream();
    expect(stream?.snapshot.clips.map((row) => row.id)).toEqual(["v1", "v2"]);
    expect(stream?.snapshot.index).toBe(1);
    expect(stream?.snapshot.hasMore).toBe(true);
    expect(streamBack(stream!.snapshot.origin)).toEqual({ href: "/history", label: "Back to History" });
    // Standing on the last clip, the stream asks History's next page once,
    // under the cursor the list reached, and stands at the list's end.
    await waitFor(() => expect(stream!.snapshot.loading).toBe(false));
    expect(reads.map((read) => read.after)).toEqual([null, "c3"]);
    expect(stream!.snapshot.hasMore).toBe(false);
    forgetStream();
  });

  // Reel.md:247: "WHEN press reel.backDisc GIVEN the stream was opened from
  // anywhere else -> the stream closes onto where it was opened, the state the
  // reader left exactly" — the narrowing, the pages loaded and the place.
  it("back_from_the_stream_lands_on_history_as_the_reader_left_it_its_search_its_pages_and_its_place", async () => {
    const { forgetStream } = await import("@/lib/reel/stream-session");
    const { forgetAllOrigins, recallOrigin } = await import("@/lib/reel/origin-memory");
    forgetStream();
    forgetAllOrigins();
    const reads = serveHistory(({ query, after }) => {
      if (query !== "clip") return page([POST, { node: clip("v0", "9:16"), firstSeenAt: seenOn(0, 13) }]);
      return after === null
        ? page([{ node: clip("v1", "9:16"), firstSeenAt: seenOn(0, 12) }], { hasNextPage: true, endCursor: "c1" })
        : page([{ node: clip("v2", "9:16"), firstSeenAt: seenOn(0, 9) }]);
    });
    const scroller = document.createElement("div");
    document.body.append(scroller);
    const mount = () =>
      renderWithProviders(
        <ScrollHostProvider value={{ current: scroller }}>
          <HistoryScreen searchDebounceMs={0} />
        </ScrollHostProvider>,
        { store: signedIn() },
      );
    const first = mount();
    await screen.findByTestId("history-list");
    search("clip");
    await waitFor(() => expect(cards()).toEqual(["history.card:v1"]));
    intersect(true);
    await waitFor(() => expect(cards()).toEqual(["history.card:v1", "history.card:v2"]));
    scroller.scrollTop = 700;
    fireEvent.scroll(scroller);
    await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
    fireEvent.click(screen.getByTestId("history-post-v2-stream-link"));
    expect(recallOrigin("history", "me")?.place.offset).toBe(700);
    first.unmount();
    const sent = reads.length;

    // The stream's back disc: the search, both pages and the place, read from nothing.
    scroller.scrollTop = 0;
    const back = mount();
    expect(cards()).toEqual(["history.card:v1", "history.card:v2"]);
    expect(screen.getByRole("searchbox", { name: SEARCH_YOUR_HISTORY })).toHaveValue("clip");
    expect(scroller.scrollTop).toBe(700);
    await act(async () => {});
    expect(reads).toHaveLength(sent);
    back.unmount();

    // Held one return long: the next arrival reads History afresh, whole, at its top.
    mount();
    await waitFor(() => expect(cards()).toEqual(["history.card:p1", "history.card:v0"]));
    expect(reads[sent]).toMatchObject({ query: null, after: null });
    expect(scroller.scrollTop).toBe(0);
    scroller.remove();
    forgetStream();
  });
});

// A COMMENT'S MEDIA ON HISTORY (round 65, seam 424/444; History.jsx:74-77,
// :114; `_shared.jsx` `CommentMediaCopies`, :503-529): the `comment` chip's
// `pictures` and `clip` stand a media comment as the feed's own comment card,
// registering `history.commentCard.media`, `.media.dots`, `.media.frame` keyed
// `<comment id>/<position>` and `.media.frame.soundDisc` — the tag page's
// names (`topic-view.test.tsx`), drawn by the one card.
describe("History — a comment's media, as the feed's comment card draws it (History.md:57, :105, :107)", () => {
  const REGISTRY = JSON.parse(
    readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
  ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
  const mediaPaths = Object.keys(REGISTRY.screens.History!.nodes).filter((path) =>
    path.startsWith("history.commentCard.media"),
  );

  const picture = (n: number) => ({
    __typename: "MediaAttachment",
    id: `m${n}`,
    url: `https://media.test/${n}.jpg`,
    altText: null,
    status: "NORMAL",
    mimeType: "image/jpeg",
    options: { __typename: "MediaOptions", aspectRatio: "1:1", durationMs: null },
    coverMedia: null,
    coverTaken: false,
  });
  const clip = () => ({
    ...picture(9),
    url: "https://media.test/9.mp4",
    mimeType: "video/mp4",
    options: { __typename: "MediaOptions", aspectRatio: "9:16", durationMs: 12_000 },
  });
  const withMedia = (id: string, attachments: unknown[], extra: Record<string, unknown> = {}): Entry => ({
    node: { ...commentNode(id, author("u1", "ada", "Ada")), attachments, ...extra },
    firstSeenAt: seenOn(0, 11),
  });
  const keys = (path: string) => screen.queryAllByTestId(path).map((element) => element.getAttribute("data-testid-key"));

  it("registers_the_four_media_paths_the_round_65_board_names", () => {
    expect(mediaPaths.sort()).toEqual([
      "history.commentCard.media",
      "history.commentCard.media.dots",
      "history.commentCard.media.frame",
      "history.commentCard.media.frame.soundDisc",
    ]);
  });

  it("a_comment_with_pictures_and_one_with_a_clip_wear_every_media_path_with_its_key", async () => {
    serveHistory(() =>
      page([withMedia("c-pictures", [picture(1), picture(2)]), withMedia("c-clip", [clip()]), POST]),
    );
    render();
    const pictures = await screen.findByTestId(byNode("history.commentCard", "c-pictures"));
    expect(keys("history.commentCard.media")).toEqual(["c-pictures", "c-clip"]);
    expect(keys("history.commentCard.media.frame")).toEqual(["c-pictures/1", "c-pictures/2", "c-clip/1"]);
    expect(keys("history.commentCard.media.dots")).toEqual(["c-pictures"]);
    expect(keys("history.commentCard.media.frame.soundDisc")).toEqual(["c-clip/1"]);
    expect(within(pictures).getByTestId(byNode("history.commentCard.media.dots", "c-pictures"))).toBeInTheDocument();
    // Every path the registry gives the board's media stands.
    const worn = new Set([...document.querySelectorAll("[data-testid^='history.commentCard.media']")].map((e) => e.getAttribute("data-testid")));
    expect(mediaPaths.filter((path) => !worn.has(path))).toEqual([]);
  });

  it("a_comment_with_four_pictures_frames_each_by_its_position", async () => {
    serveHistory(() => page([withMedia("c-four", [picture(1), picture(2), picture(3), picture(4)])]));
    render();
    await screen.findByTestId(byNode("history.commentCard", "c-four"));
    expect(keys("history.commentCard.media.frame")).toEqual(["c-four/1", "c-four/2", "c-four/3", "c-four/4"]);
    expect(keys("history.commentCard.media.dots")).toEqual(["c-four"]);
  });

  it("a_veiled_clip_has_no_sound_disc_until_the_reader_shows_it", async () => {
    // History.md:47, :105, :107: the card keeps its veil, and the veiled clip
    // wears no `soundDisc`; the reveal is an eligibility change.
    serveHistory(() =>
      page([withMedia("c-veiled", [clip()], { attachmentsStatus: "SENSITIVE", sensitiveSelfMark: true })]),
    );
    render();
    await screen.findByTestId(byNode("history.commentCard", "c-veiled"));
    expect(screen.getByTestId("history-comment-c-veiled-veil")).toBeInTheDocument();
    expect(keys("history.commentCard.media.frame.soundDisc")).toEqual([]);
    fireEvent.click(screen.getByTestId("history-comment-c-veiled-veil-reveal"));
    await waitFor(() => expect(keys("history.commentCard.media.frame.soundDisc")).toEqual(["c-veiled/1"]));
  });

  it("a_comment_without_media_wears_no_media_path", async () => {
    serveHistory(() => page([COMMENT]));
    render();
    await screen.findByTestId(byNode("history.commentCard", "c1"));
    expect(document.querySelectorAll("[data-testid^='history.commentCard.media']")).toHaveLength(0);
  });

  it("a_removed_media_comment_wears_its_mark_and_none_of_its_media", async () => {
    // History.md:43: the removal mark in its place; the redacted payload draws nothing.
    serveHistory(() =>
      page([
        withMedia("c-gone", [{ ...picture(1), status: "REDACTED" }], {
          content: moderated(null, "REDACTED"),
          removal: { __typename: "Removal", at: hoursAgo(0.3), by: "AUTHOR" },
        }),
      ]),
    );
    render();
    await screen.findByTestId(byNode("history.commentCard", "c-gone"));
    expect(screen.getByTestId("history-comment-c-gone-removed")).toHaveTextContent("Removed by its author");
    expect(document.querySelectorAll("[data-testid^='history.commentCard.media']")).toHaveLength(0);
  });

  it("tapping_a_comments_pictures_opens_its_thread_landed_on_it_with_back_to_history", async () => {
    // History.md:57: a tap outside the target and the card's controls.
    serveHistory(() => page([withMedia("c-pictures", [picture(1), picture(2)])]));
    render();
    const frame = await screen.findByTestId(byNode("history.commentCard.media.frame", "c-pictures/1"));
    fireEvent.click(frame);
    expect(push).toHaveBeenCalledWith("/posts/p1?comment=c-pictures&from=history");
  });
});
