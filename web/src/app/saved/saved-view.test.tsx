// Saved as a feed (Saved.md, SavedUndo.md, SavedEmpty.md, SavedNone.md; round
// 12): every kept thing as its kind's own live card, newest by save time; the
// unsave as the first row of each card's ⋮, Undo in place, the comfort line on
// the returned card; the one search law over the saved set, run on the server
// (`bookmarks(query:)`); hidden accounts' things staying.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { delay } from "msw/utils/delay";
import { describe, expect, it, vi } from "vitest";

import { SavedProvider } from "@/lib/saved/provider";
import { SavedWrites } from "@/lib/saved/saved-writes";
import { createTokenStore } from "@/lib/session/token-store";
import { PULL_THRESHOLD } from "@/lib/ui/pull-to-refresh";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import { byNode } from "@/test/data-node";
import { settleFetches } from "@/test/fetch";
import { hiddenHandlers, hiddenLog, hiddenPage } from "@/test/hidden";
import { intersect } from "@/test/media-env";
import { expectAfter, expectQuietMoreFault } from "@/test/more-fault";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { keepPick } from "@/lib/stance/kept-picks";
import { bookmarkHandlers, bookmarkLog } from "@/test/saved";
import { stanceHandlers } from "@/test/stance";
import {
  SAVED_NONE,
  SEARCH_WHAT_YOU_SAVED,
  SHOW_EVERYTHING,
  SavedScreen,
} from "./saved-view";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const server = startMswServer(...stanceHandlers());

const moderated = (value: string | null, status = "NORMAL") => ({
  __typename: "ModeratedText",
  value,
  status,
});

const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();

function author(id: string, handle: string, name: string) {
  return {
    __typename: "User",
    id,
    handle,
    displayName: { __typename: "ModeratedText", value: name },
    avatar: null,
  };
}

function topic(name: string) {
  return {
    __typename: "TopicClaim",
    hashtag: { __typename: "Hashtag", id: `t-${name}`, name: moderated(name) },
    relevance: 0.5,
    confidence: 1,
    pending: false,
  };
}

function postNode(id: string, title: string | null, savedAt: string, writtenDaysAgo = 1, tags: string[] = []) {
  return {
    __typename: "Post",
    id,
    title: moderated(title),
    description: moderated(null),
    content: moderated(`${title ?? "Untitled"} words`),
    attachments: [],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: author("u1", "ada", "Ada"),
    createdAt: at(writtenDaysAgo),
    updatedAt: at(writtenDaysAgo),
    landing: { __typename: "Landing", state: "LANDED" },
    moderationStatus: "NORMAL",
    // No removal: the node stands (api-spec.md `Post.removal`).
    removal: null,
    genesisRecordId: "rec-genesis",
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: tags.map(topic),
    referenceCount: 0,
    viewerBookmarkedAt: savedAt,
    comments: { __typename: "CommentConnection", totalCount: 0 },
  };
}

function commentNode(id: string, savedAt: string, tags: string[] = []) {
  return {
    __typename: "Comment",
    id,
    content: moderated("The third headland light is real"),
    attachments: [],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: author("u2", "tobias", "Tobias"),
    createdAt: at(0.05),
    updatedAt: at(0.05),
    landing: { __typename: "Landing", state: "LANDED" },
    moderationStatus: "NORMAL",
    // No removal: the node stands (api-spec.md `Post.removal`).
    removal: null,
    genesisRecordId: "rec-genesis",
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: tags.map(topic),
    referenceCount: 0,
    viewerBookmarkedAt: savedAt,
    target: {
      __typename: "Post",
      id: "p1",
      title: moderated("The long way home"),
      content: moderated("words"),
      attachments: [],
      author: { __typename: "User", id: "u1", handle: "ada" },
      moderationStatus: "NORMAL",
      // No removal: the node stands (api-spec.md `Post.removal`).
      removal: null,
      genesisRecordId: "rec-genesis",
    },
    post: { __typename: "Post", id: "p1", title: moderated("The long way home") },
  };
}

function personNode(id: string, savedAt: string, deleted = false) {
  return {
    __typename: "User",
    id,
    handle: "mira",
    displayName: deleted ? moderated(null, "REDACTED") : moderated("Mira Voss"),
    bio: deleted ? moderated(null, "REDACTED") : moderated("Runs the stand by the sea wall."),
    avatar: null,
    viewerBookmarkedAt: savedAt,
  };
}

type Entry = { node: Record<string, unknown>; bookmarkedAt: string };

function page(
  entries: readonly Entry[],
  next: { hasNextPage: boolean; endCursor: string | null } = { hasNextPage: false, endCursor: null },
  hasMorePeople = false,
) {
  return {
    me: {
      __typename: "User",
      id: "me",
      bookmarks: {
        __typename: "BookmarkConnection",
        edges: entries.map((entry, index) => ({
          __typename: "BookmarkEdge",
          cursor: `c${index}`,
          bookmarkedAt: entry.bookmarkedAt,
          node: entry.node,
        })),
        pageInfo: { __typename: "PageInfo", ...next },
        hasMorePeople,
      },
    },
  };
}

const SAVED = [at(2), at(3), at(5)] as const;

/**
 * Newest by when the reader saved each thing — the post written a week ago
 * leads the comment written an hour ago, because it was kept later.
 */
const THREE: Entry[] = [
  { node: postNode("p1", "The long way home", SAVED[0], 7, ["coastroad"]), bookmarkedAt: SAVED[0] },
  { node: commentNode("c1", SAVED[1], ["glovebox"]), bookmarkedAt: SAVED[1] },
  { node: personNode("u3", SAVED[2]), bookmarkedAt: SAVED[2] },
];

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: "a", refreshToken: "r", accountId: "me" });
  return store;
}

function serve(entries: readonly Entry[]) {
  server.use(gqlLink.query("SavedPage", () => HttpResponse.json({ data: page(entries) })));
}

/** One `SavedPage` read, as the screen sent it. */
type Read = { query: string | null; after: string | null; kinds: string[] | null };

/**
 * Saved's server, narrowing by `query` the way the test says it answers —
 * the law itself is the server's to test (`crates/api/tests/bookmarks.rs`);
 * the screen's duty is to ask with the reader's query and draw the answer as
 * served. Returns the log of every read.
 */
function serveSaved(answer: (read: Read) => ReturnType<typeof page> | null) {
  const reads: Read[] = [];
  server.use(
    gqlLink.query("SavedPage", async ({ variables }) => {
      const read = {
        query: (variables.query as string | null | undefined) ?? null,
        after: (variables.after as string | null | undefined) ?? null,
        kinds: (variables.kinds as string[] | null | undefined) ?? null,
      };
      reads.push(read);
      if (read.query === "slow") await delay(150);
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
  return within(screen.getByTestId("saved-list"))
    .getAllByTestId(/^saved\.(card|commentCard|profileCard)$/)
    .map((card) => `${card.getAttribute("data-testid")}:${card.getAttribute("data-testid-key")}`);
}

const ALL = ["saved.card:p1", "saved.commentCard:c1", "saved.profileCard:u3"];

/**
 * Opens a card's ⋮ and returns its sheet's rows, in order. A post card's
 * sheet and a person card's both wear `saved.menuSheet`: the open one is the
 * card's.
 */
function openMenu(trigger: HTMLElement, sheetTestId: string) {
  fireEvent.click(trigger);
  const sheet = screen.getAllByTestId(sheetTestId).find((dialog) => (dialog as HTMLDialogElement).open);
  return within(sheet!).getAllByRole("button");
}

const postMenu = () => openMenu(screen.getByTestId(byNode("saved.card.menu", "p1")), "saved.menuSheet");
const commentMenu = () => openMenu(screen.getByTestId(byNode("saved.commentCard.menu", "c1")), "saved.menuSheet");
const personMenu = () =>
  openMenu(screen.getByTestId(byNode("saved.profileCard.menu", "u3")), "saved.menuSheet");

function search(query: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: SEARCH_WHAT_YOU_SAVED }), {
    target: { value: query },
  });
}

describe("SavedScreen — a feed of kept things", () => {
  // ROUND 27 REGISTERS `stance.pending` on saved's cards: a pick kept
  // pending wears its waiting line under the face, by the shared control.
  it("wears saved.card and saved.commentCard's actionRow.stance.pending under a kept pick", async () => {
    await keepPick("me", { kind: "post", id: "p1" }, { pDirected: 0.4, pInterest: 0.2 });
    await keepPick("me", { kind: "comment", id: "c1" }, { pDirected: 0.3, pInterest: 0.1 });
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn(), writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("saved.card.actionRow.stance.pending", "p1"))).toHaveTextContent(
      /^Waiting for your (review|key)$/,
    );
    // In each card's row-line slot under its action row (Saved.md:139-141),
    // the face level with the other actions: never inside the row.
    for (const [card, key] of [["saved.card", "p1"], ["saved.commentCard", "c1"]] as const) {
      const marker = screen.getByTestId(byNode(`${card}.actionRow.stance.pending`, key));
      expect(screen.getByTestId(byNode(card, key))).toContainElement(marker);
      expect(screen.getByTestId(byNode(`${card}.actionRow`, key))).not.toContainElement(marker);
    }
    expect(await screen.findByTestId(byNode("saved.commentCard.actionRow.stance.pending", "c1"))).toHaveTextContent(
      /^Waiting for your (review|key)$/,
    );
  });

  it("saved_stands_each_kind_as_its_own_feed_card_newest_by_save_time", async () => {
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(cards()).toEqual(ALL);
    // Each card is the feed's own, live: the post card's title and stance, the
    // comment's thread shape, the person's name and handle.
    expect(screen.getByTestId(byNode("saved.card.title", "p1"))).toHaveTextContent("The long way home");
    expect(screen.getByTestId(byNode("saved.card.actionRow.stance", "p1"))).toBeInTheDocument();
    expect(screen.getByTestId("saved-comment-c1-head-title")).toHaveTextContent("The long way home");
    expect(screen.getByTestId(byNode("saved.profileCard.name", "u3"))).toHaveTextContent("Mira Voss");
    expect(screen.getByTestId(byNode("saved.profileCard.handle", "u3"))).toHaveTextContent("@mira");
  });

  it("no_card_carries_a_save_age_a_saved_mark_or_an_unsave_control_of_its_own", async () => {
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    // The cards wear their own ages (7d, 1h), never the save's (2d, 3d, 5d).
    expect(screen.getByTestId(byNode("saved.card.timestamp", "p1"))).toHaveTextContent("7d");
    expect(screen.queryByText("2d")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Unsave/ })).not.toBeInTheDocument();
    // No kind label, filter or heading beyond the page's own title.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("a_comment_card_carries_no_view_replies_line", async () => {
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(within(screen.getByTestId(byNode("saved.commentCard", "c1"))).queryByText(/View .* repl/)).toBeNull();
  });

  it("every_cards_doors_land_as_the_feeds_do_their_back_arrow_naming_saved", async () => {
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(screen.getByTestId("saved-post-p1-link")).toHaveAttribute("href", "/posts/p1?from=saved");
    // THE POINTER DOOR (Saved.md:29, :31): the head row, under its registered
    // name, opens the post it answers itself; the rest of the card the post's
    // comment section landed on the comment.
    expect(screen.getByTestId(byNode("saved.commentCard.target", "c1"))).toHaveAttribute("href", "/posts/p1?from=saved");
    expect(screen.getByTestId("saved-comment-c1-link")).toHaveAttribute("href", "/posts/p1?comment=c1&from=saved");
    // Its comment glyph: the same landing with the reply composer aimed at it.
    const reply = screen.getByTestId(byNode("saved.commentCard.actionRow.reply", "c1"));
    expect(reply).toHaveAttribute("href", "/posts/p1?comment=c1&from=saved&reply=1");
    expect(reply).toHaveAccessibleName("Reply to @tobias");
    // Its row spreads across the card, as the post card's does (CommentCard.jsx).
    expect(screen.getByTestId(byNode("saved.commentCard.actionRow", "c1")).className).toContain("justify-between");
    // So does the person card's (FeedKinds: the opinion leads, the score mid-row, share at the end).
    expect(screen.getByTestId(byNode("saved.profileCard.actionRow", "u3")).className).toContain("justify-between");
    expect(screen.getByTestId("saved-person-u3-link")).toHaveAttribute("href", "/u/mira?from=saved");
  });

  it("an_author_chip_opens_the_profile_its_back_arrow_reading_back_to_saved", async () => {
    // ProfileOther.md:73: "ALWAYS the back arrow reads … Back to Saved from
    // Saved" — the chip's door carries the origin, so the profile names it and
    // keeps Profile lit (shell.test.tsx, `from=saved`).
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(screen.getByTestId(byNode("saved.card.authorChip", "p1"))).toHaveAttribute("href", expect.stringMatching(/^\/u\/[^?]+\?from=saved$/));
    expect(screen.getByTestId(byNode("saved.commentCard.authorChip", "c1"))).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/u\/[^?]+\?from=saved$/),
    );
  });

  // jakob's hand test 2026-12-10, 1.12.4: the reader's own profile is no layer
  // over Saved, so their own name and picture on a card lead nowhere — no link,
  // no button, no state layer — and a tap on them opens nothing, not even the
  // card's own door. Other authors stay doors.
  it("the_readers_own_name_and_picture_are_inert_on_its_cards", async () => {
    push.mockClear();
    const mine = author("me", "lanetester", "Lane Tester");
    serve([
      { node: { ...postNode("p71", "The long way home", SAVED[0]), author: mine }, bookmarkedAt: SAVED[0] },
      { node: { ...commentNode("c71", SAVED[1]), author: mine }, bookmarkedAt: SAVED[1] },
      { node: postNode("p2", "Someone else's", SAVED[2]), bookmarkedAt: SAVED[2] },
    ]);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    for (const chip of [
      screen.getByTestId(byNode("saved.card.authorChip", "p71")),
      screen.getByTestId(byNode("saved.commentCard.authorChip", "c71")),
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
    expect(screen.getByTestId(byNode("saved.card.authorChip", "p2"))).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/u\/[^?]+\?from=saved$/),
    );
  });

  it("the_back_arrow_reads_back_to_your_profile", async () => {
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    const back = await screen.findByTestId("saved.header.back");
    expect(back).toHaveAttribute("aria-label", "Back to your profile");
    expect(back).toHaveAttribute("href", "/profile");
  });

  it("a_deleted_accounts_card_stands_redacted_with_no_handle_and_no_bio", async () => {
    serve([{ node: personNode("u3", SAVED[2], true), bookmarkedAt: SAVED[2] }]);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(screen.getByTestId(byNode("saved.profileCard.name", "u3"))).toHaveTextContent("Deleted account");
    expect(screen.queryByTestId(byNode("saved.profileCard.handle", "u3"))).not.toBeInTheDocument();
    expect(screen.queryByTestId(byNode("saved.profileCard.bio", "u3"))).not.toBeInTheDocument();
  });

  it("a_hidden_accounts_things_and_profile_stay_in_saved", async () => {
    serve(THREE);
    server.use(
      gqlLink.query("HiddenActorsPage", () =>
        HttpResponse.json(
          hiddenPage([
            { id: "u1", handle: "ada", displayName: "Ada", hiddenAt: at(1) },
            { id: "u3", handle: "mira", displayName: "Mira Voss", hiddenAt: at(1) },
          ]),
        ),
      ),
    );
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(cards()).toEqual(ALL);
  });
});

describe("SavedScreen — the unsave is the card's own ⋮ first row", () => {
  it("the_first_row_of_every_cards_menu_reads_unsave", async () => {
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(postMenu()[0]).toHaveTextContent("Unsave");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(commentMenu()[0]).toHaveTextContent("Unsave");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(personMenu()[0]).toHaveTextContent("Unsave");
  });

  // ONE REGISTERED NODE NAMES ONE OPEN SHEET: a post's menu, opened and closed,
  // no longer wears `saved.menuSheet` beside the comment's open one.
  it("a_closed_post_menu_does_not_share_saved_menuSheet_with_the_comments_open_one", async () => {
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    postMenu();
    // The reader's own close (what the dialog reports on Escape or the scrim).
    fireEvent(screen.getByTestId("saved.menuSheet"), new Event("close"));
    await waitFor(() => expect((screen.getByTestId("saved-menu-sheet") as HTMLDialogElement).open).toBe(false));
    const rows = commentMenu();
    const sheets = screen.getAllByTestId("saved.menuSheet");
    expect(sheets).toHaveLength(1);
    expect((sheets[0] as HTMLDialogElement).open).toBe(true);
    expect(sheets[0]).not.toBe(screen.getByTestId("saved-menu-sheet"));
    expect(within(sheets[0]!).getAllByRole("button")).toEqual(rows);
  });

  // ProfileMenu.md:17, on the profile card's own ⋮ (FeedProfileShapes.md).
  it("a_person_cards_mention_opens_the_composer_with_the_person_staged", async () => {
    push.mockClear();
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    personMenu();
    fireEvent.click(screen.getByTestId("saved.menuSheet.mention"));
    expect(push).toHaveBeenCalledWith("/compose?reference=u3");
  });

  // ProfileMenu.md:19 on the person card's ⋮: the card's host does not know
  // the reader, the session does (`reader-state.ts`) — an applicant is told
  // AND NEVER the wizard opens.
  it("an_applicants_mention_on_a_person_card_says_post_once_in_and_opens_no_wizard", async () => {
    push.mockClear();
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn(), reader: "APPLICANT" });
    await screen.findByTestId("saved-list");
    personMenu();
    fireEvent.click(screen.getByTestId("saved.menuSheet.mention"));
    expect(await screen.findByTestId("saved.snackbar.message")).toHaveTextContent(
      "You can post once you're in.",
    );
    expect(push).not.toHaveBeenCalledWith(expect.stringMatching(/^\/compose/));
  });

  it("unsave_takes_the_card_and_undo_puts_it_back_where_it_was", async () => {
    const log = bookmarkLog();
    serve(THREE);
    server.use(...bookmarkHandlers(log));
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    fireEvent.click(commentMenu()[0]!);
    // The sheet closes, the card leaves, the cards behind it move up.
    expect(cards()).toEqual(["saved.card:p1", "saved.profileCard:u3"]);
    expect(screen.getByTestId("saved.snackbar.message")).toHaveTextContent("Removed from Saved.");
    expect(screen.getByTestId("saved.snackbar.action")).toHaveTextContent("Undo");
    // Focus moves to the next card.
    await waitFor(() =>
      expect(screen.getByTestId(byNode("saved.profileCard", "u3")).contains(document.activeElement)).toBe(true),
    );
    await waitFor(() => expect(log.removes).toEqual(["c1"]));
    fireEvent.click(screen.getByTestId("saved.snackbar.action"));
    expect(cards()).toEqual(ALL);
    await waitFor(() => expect(log.sets).toEqual([{ node: "c1", at: SAVED[1] }]));
  });

  it("a_second_unsave_while_the_snackbar_stands_takes_that_card_too", async () => {
    serve(THREE);
    server.use(...bookmarkHandlers(bookmarkLog()));
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    fireEvent.click(postMenu()[0]!);
    fireEvent.click(personMenu()[0]!);
    expect(cards()).toEqual(["saved.commentCard:c1"]);
    expect(screen.getByTestId("saved.snackbar.message")).toHaveTextContent("Removed from Saved.");
  });

  it("a_failed_unsave_brings_the_card_back_with_its_line_and_unsave_still_first", async () => {
    const log = bookmarkLog();
    serve(THREE);
    server.use(...bookmarkHandlers(log, { failRemove: true }));
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    fireEvent.click(postMenu()[0]!);
    const line = await screen.findByTestId("saved-post-p1-row-line");
    expect(line).toHaveTextContent("That didn't go through.");
    // The card came back in its place, and the snackbar never carries the failure.
    expect(cards()).toEqual(ALL);
    expect(screen.queryByTestId("saved.snackbar.message")).not.toBeInTheDocument();
    expect(postMenu()[0]).toHaveTextContent("Unsave");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    // Retry asks the unsave again, and the card leaves again at the tap.
    fireEvent.click(within(line).getByRole("button", { name: "Retry" }));
    expect(cards()).toEqual(["saved.commentCard:c1", "saved.profileCard:u3"]);
    await waitFor(() => expect(log.removes).toEqual(["p1", "p1"]));
  });

  it("a_failed_undo_keeps_the_returned_card_carrying_its_line", async () => {
    const log = bookmarkLog();
    serve(THREE);
    server.use(...bookmarkHandlers(log, { failSet: true }));
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    fireEvent.click(personMenu()[0]!);
    await waitFor(() => expect(log.removes).toEqual(["u3"]));
    fireEvent.click(screen.getByTestId("saved.snackbar.action"));
    expect(await screen.findByTestId("saved-person-u3-row-line")).toHaveTextContent("That didn't go through.");
    expect(cards()).toEqual(ALL);
  });

  it("the_last_cards_unsave_stands_the_empty_state_under_the_snackbar", async () => {
    serve([THREE[0]!]);
    server.use(...bookmarkHandlers(bookmarkLog()));
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    fireEvent.click(postMenu()[0]!);
    expect(screen.getByTestId("saved.empty.title")).toHaveTextContent(/^Nothing saved yet\.$/);
    expect(screen.getByTestId("saved.snackbar.message")).toHaveTextContent("Removed from Saved.");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("saved.empty.title")));
    // Undo from the empty Saved puts the card back as it stood.
    fireEvent.click(screen.getByTestId("saved.snackbar.action"));
    expect(cards()).toEqual(["saved.card:p1"]);
  });

  it("the_last_card_a_query_narrowed_to_leaves_saved_narrowed_to_nothing_under_the_snackbar", async () => {
    serveSaved(({ query }) => page(query === "long" ? [THREE[0]!] : THREE));
    server.use(...bookmarkHandlers(bookmarkLog()));
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    search("long");
    await waitFor(() => expect(cards()).toEqual(["saved.card:p1"]));
    fireEvent.click(postMenu()[0]!);
    expect(screen.getByTestId("saved.empty.title")).toHaveTextContent(SAVED_NONE);
    expect(screen.getByTestId("saved.empty.action")).toHaveTextContent(SHOW_EVERYTHING);
    expect(screen.getByTestId("saved.snackbar.message")).toHaveTextContent("Removed from Saved.");
  });

  it("an_unsave_made_elsewhere_is_applied_on_return_with_no_snackbar", async () => {
    serve(THREE);
    // The reader unsaved the post from its own page before coming back.
    const writes = new SavedWrites(() => new Promise(() => {}));
    writes.drop("p1", SAVED[0]);
    renderWithProviders(
      <SavedProvider writes={writes}>
        <SavedScreen />
      </SavedProvider>,
      { store: signedIn() },
    );
    await screen.findByTestId("saved-list");
    expect(cards()).toEqual(["saved.commentCard:c1", "saved.profileCard:u3"]);
    expect(screen.queryByTestId("saved.snackbar.message")).not.toBeInTheDocument();
  });
});

describe("SavedScreen — the card menus' rows (SavedPostMenu.md, FeedProfileMenu.md; round 36 + 41)", () => {
  const words = (rows: HTMLElement[]) => rows.map((row) => [row.getAttribute("data-testid"), row.textContent]);
  const adaAndMiraHidden = () =>
    server.use(
      gqlLink.query("HiddenActorsPage", () =>
        HttpResponse.json(
          hiddenPage([
            { id: "u1", handle: "ada", displayName: "Ada", hiddenAt: at(1) },
            { id: "u3", handle: "mira", displayName: "Mira Voss", hiddenAt: at(1) },
          ]),
        ),
      ),
    );

  it("a_post_cards_menu_reads_unsave_cite_hide_cited_by_opinions_license_report_as_saved_menuSheet_rows", async () => {
    // SavedPostMenu.md:3, :5.
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(words(postMenu())).toEqual([
      ["saved.menuSheet.save", "Unsave"],
      ["saved.menuSheet.cite", "Cite in a new post"],
      ["saved.menuSheet.hide", "Hide @ada"],
      ["saved.menuSheet.citedBy", "Cited by"],
      ["saved.menuSheet.opinions", "Opinions on this"],
      ["saved.menuSheet.license", "License terms"],
      ["saved.menuSheet.report", "Report"],
    ]);
  });

  it("your_own_post_cards_menu_reads_unsave_cite_edit_sensitive_remove_cited_by_opinions_license", async () => {
    // SavedPostMenuOwn.md:5.
    const mine = { ...postNode("p1", "Mine", SAVED[0]), author: author("me", "me", "Me") };
    serve([{ node: mine, bookmarkedAt: SAVED[0] }]);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(words(postMenu()).map(([node]) => node)).toEqual([
      "saved.menuSheet.save",
      "saved.menuSheet.cite",
      "saved.menuSheet.edit",
      "saved.menuSheet.markSensitive",
      "saved.menuSheet.remove",
      "saved.menuSheet.citedBy",
      "saved.menuSheet.opinions",
      "saved.menuSheet.license",
    ]);
  });

  it("a_removed_post_cards_menu_reads_unsave_cite_hide_cited_by_opinions_license_report", async () => {
    // SavedRemovedMenu.md:3, :5 — the reader's post menu whole with the post
    // kept; removed comments' menus: `profile-comments.test.tsx`.
    const removed = {
      ...postNode("p1", null, SAVED[0]),
      title: { __typename: "ModeratedText", value: null, status: "REDACTED" },
      content: { __typename: "ModeratedText", value: null, status: "REDACTED" },
      removal: { __typename: "Removal", at: at(1), by: "AUTHOR" },
    };
    serve([{ node: removed, bookmarkedAt: SAVED[0] }]);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(screen.getByTestId(byNode("saved.card.removalMark", "p1"))).toHaveTextContent("Removed by its author");
    expect(words(postMenu())).toEqual([
      ["saved.menuSheet.save", "Unsave"],
      ["saved.menuSheet.cite", "Cite in a new post"],
      ["saved.menuSheet.hide", "Hide @ada"],
      ["saved.menuSheet.citedBy", "Cited by"],
      ["saved.menuSheet.opinions", "Opinions on this"],
      ["saved.menuSheet.license", "License terms"],
      ["saved.menuSheet.report", "Report"],
    ]);
  });

  it("a_comment_cards_menu_reads_unsave_cite_hide_cited_by_opinions_license_report", async () => {
    // SavedCommentMenu.md:5.
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(words(commentMenu())).toEqual([
      ["saved.menuSheet.save", "Unsave"],
      ["saved.menuSheet.cite", "Cite in a new post"],
      ["saved.menuSheet.hide", "Hide @tobias"],
      ["saved.menuSheet.citedBy", "Cited by"],
      ["saved.menuSheet.opinions", "Opinions on this"],
      ["saved.menuSheet.license", "License terms"],
      ["saved.menuSheet.report", "Report"],
    ]);
  });

  // Reel.md:23, :263; EditCompose.md:133 (seam 694 point 4): an edit begun
  // here carries Saved as where it began, so its landing names it.
  it("reel_md_263_edit_from_your_own_posts_menu_carries_saved_as_where_it_began", async () => {
    const mine = { ...postNode("p1", "Mine", SAVED[0]), author: author("me", "me", "Me") };
    serve([{ node: mine, bookmarkedAt: SAVED[0] }]);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    const edit = postMenu().find((row) => row.getAttribute("data-testid") === "saved.menuSheet.edit")!;
    fireEvent.click(edit);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/compose?post=p1&from=saved"));
  });

  it("your_own_comment_cards_menu_carries_no_hide_and_no_report", async () => {
    // SavedCommentMenuOwn.md:5.
    const mine = { ...commentNode("c1", SAVED[1]), author: author("me", "me", "Me") };
    serve([{ node: mine, bookmarkedAt: SAVED[1] }]);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(words(commentMenu()).map(([node]) => node)).toEqual([
      "saved.menuSheet.save",
      "saved.menuSheet.cite",
      "saved.menuSheet.edit",
      "saved.menuSheet.remove",
      "saved.menuSheet.citedBy",
      "saved.menuSheet.opinions",
      "saved.menuSheet.license",
    ]);
  });

  it("hide_on_a_comment_keeps_every_card_in_saved_and_snackbars_with_undo_and_no_confirm", async () => {
    // SavedCommentMenu.md:7, then :9 — the row reads Unhide while the author is hidden.
    const log = hiddenLog();
    serve(THREE);
    server.use(...hiddenHandlers(log));
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    fireEvent.click(commentMenu()[2]!);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await screen.findByTestId("saved.snackbar.message")).toHaveTextContent("@tobias is hidden.");
    await waitFor(() => expect(log.hides).toEqual([{ actor: "u2", at: null }]));
    expect(cards()).toEqual(ALL);
    await waitFor(() => expect(commentMenu()[2]).toHaveTextContent(/^Unhide @tobias$/));
  });

  it("a_person_cards_menu_reads_unsave_mention_hide_report_the_same_rows_as_on_every_host", async () => {
    // FeedProfileMenu.md:5, :7 — Saved's first row reading Unsave.
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(words(personMenu())).toEqual([
      ["saved.menuSheet.save", "Unsave"],
      ["saved.menuSheet.mention", "Mention in a new post"],
      ["saved.menuSheet.hide", "Hide @mira"],
      ["saved.menuSheet.report", "Report"],
    ]);
  });

  it("a_hidden_persons_rows_read_unhide_with_the_handle_on_the_post_and_the_person_card", async () => {
    // SavedPostMenu.md:19; ProfileMenu.md:31 (the profile card in Saved).
    serve(THREE);
    adaAndMiraHidden();
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    await waitFor(() => expect(cards()).toEqual(ALL));
    await waitFor(() => expect(postMenu()[2]).toHaveTextContent(/^Unhide @ada$/));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(personMenu()[2]).toHaveTextContent(/^Unhide @mira$/);
  });
});

describe("SavedScreen — search what you saved", () => {
  it("the_field_reads_search_what_you_saved_at_rest", async () => {
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    const field = screen.getByRole("searchbox", { name: SEARCH_WHAT_YOU_SAVED });
    expect(field).toHaveAttribute("placeholder", SEARCH_WHAT_YOU_SAVED);
    expect(screen.getByTestId("saved.searchField")).toBeInTheDocument();
  });

  it("the_header_and_the_field_stand_as_one_gapless_block_in_the_collapsing_top", async () => {
    // Saved.jsx stacks PageHeader and SearchBar with no gap of their own: the
    // field's pill at 48 + 4 = 52, never pushed down by the region's column gap.
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    const top = screen.getByTestId("collapsing-top");
    expect(top.children).toHaveLength(1);
    const block = top.children[0]!;
    expect(block).toContainElement(screen.getByTestId("saved.header"));
    expect(block).toContainElement(screen.getByTestId("saved.searchField"));
    expect(block.className).not.toMatch(/\bgap-/);
  });

  it("the_list_stands_8px_under_the_field_by_its_own_top_and_the_region_adds_none", async () => {
    // FeedList's `padding: 8px 0 0` (_shared.jsx) is the list's own; a region
    // `pb-2` on top of it doubled the step to 16.
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    const list = await screen.findByTestId("saved-list");
    expect(list).toHaveClass("pt-2");
    expect(screen.getByTestId("collapsing-top")).not.toHaveClass("pb-2");
  });

  it("the_whole_list_is_read_with_no_query", async () => {
    const reads = serveSaved(() => page(THREE));
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(cards()).toEqual(ALL);
    expect(reads).toEqual([{ query: null, after: null, kinds: null }]);
  });

  it("the_query_goes_to_the_server_trimmed_once_typing_settles", async () => {
    const reads = serveSaved(({ query }) => page(query === "long way" ? [THREE[0]!] : THREE));
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    // A burst of keystrokes is one read, of what the field holds when it settles.
    search("l");
    search("lo");
    search("  long way ");
    // The list on screen stands until the narrowed one arrives.
    expect(cards()).toEqual(ALL);
    await waitFor(() => expect(cards()).toEqual(["saved.card:p1"]));
    expect(reads.map((read) => read.query)).toEqual([null, "long way"]);
  });

  it("the_narrowed_list_stands_in_the_order_served_people_then_content", async () => {
    // Narrowed, Saved is sectioned: the person leads though the post was kept later.
    serveSaved(({ query }) => page(query === "m" ? [THREE[2]!, THREE[0]!] : THREE));
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    search("m");
    await waitFor(() => expect(cards()).toEqual(["saved.profileCard:u3", "saved.card:p1"]));
  });

  it("what_the_server_matched_stands_never_re_filtered_on_the_client", async () => {
    // A bare person cue brings what the matched people wrote (`@ad` → Ada's
    // post); a bare topic cue brings what carries the topic; a display name
    // matches by word. The screen draws each answer as the server gave it.
    const answers: Record<string, Entry[]> = {
      "@ad": [THREE[0]!],
      "#coast": [THREE[0]!],
      "#glovebox": [THREE[1]!],
      voss: [THREE[2]!],
    };
    serveSaved(({ query }) => page(query === null ? THREE : (answers[query] ?? [])));
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    search("@ad");
    await waitFor(() => expect(cards()).toEqual(["saved.card:p1"]));
    search("#glovebox");
    await waitFor(() => expect(cards()).toEqual(["saved.commentCard:c1"]));
    search("#coast");
    await waitFor(() => expect(cards()).toEqual(["saved.card:p1"]));
    search("voss");
    await waitFor(() => expect(cards()).toEqual(["saved.profileCard:u3"]));
  });

  it("a_match_beyond_the_loaded_pages_is_found_without_walking_the_list", async () => {
    const later = { node: postNode("p9", "Brackish cartography", at(9)), bookmarkedAt: at(9) };
    const reads = serveSaved(({ query }) =>
      query === "brackish" ? page([later]) : page(THREE, { hasNextPage: true, endCursor: "c2" }),
    );
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    search("brackish");
    await waitFor(() => expect(cards()).toEqual(["saved.card:p9"]));
    // The server searched the whole saved set: no page of the list was walked in.
    expect(reads.filter((read) => read.after !== null)).toEqual([]);
  });

  it("a_narrowed_list_pages_on_cursors_of_its_own_carrying_its_query", async () => {
    const later = { node: postNode("p9", "Long shadows", at(9)), bookmarkedAt: at(9) };
    const reads = serveSaved(({ query, after }) => {
      if (query !== "long") return page(THREE);
      return after === null ? page([THREE[0]!], { hasNextPage: true, endCursor: "n1" }) : page([later]);
    });
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <SavedScreen searchDebounceMs={0} />
      </ScrollHostProvider>,
      { store: signedIn() },
    );
    await screen.findByTestId("saved-list");
    search("long");
    await waitFor(() => expect(cards()).toEqual(["saved.card:p1"]));
    intersect(true);
    await waitFor(() => expect(cards()).toEqual(["saved.card:p1", "saved.card:p9"]));
    expect(reads.at(-1)).toEqual({ query: "long", after: "n1", kinds: null });
    scroller.remove();
  });

  it("an_older_querys_answer_never_overwrites_the_newer_one", async () => {
    // "slow" answers 150 ms late; the reader has typed on by then.
    const reads = serveSaved(({ query }) =>
      page(query === "slow" ? [THREE[2]!] : query === "slower" ? [THREE[1]!] : THREE),
    );
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    search("slow");
    await waitFor(() => expect(reads.map((read) => read.query)).toContain("slow"));
    search("slower");
    await waitFor(() => expect(cards()).toEqual(["saved.commentCard:c1"]));
    // Every answer still out, the older query's among them, delivered and acted on.
    await act(() => settleFetches());
    expect(cards()).toEqual(["saved.commentCard:c1"]);
  });

  it("saved_none_keeps_the_query_wears_no_error_colour_and_show_everything_reads_the_whole_list", async () => {
    const reads = serveSaved(({ query }) => page(query === null ? THREE : []));
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    search("brackish cartography");
    expect(await screen.findByTestId("saved.empty.title")).toHaveTextContent(SAVED_NONE);
    expect(screen.getByTestId("saved.empty.title").className).not.toContain("text-error");
    expect(screen.getByRole("searchbox", { name: SEARCH_WHAT_YOU_SAVED })).toHaveValue("brackish cartography");
    fireEvent.click(screen.getByTestId("saved.empty.action"));
    expect(screen.getByRole("searchbox", { name: SEARCH_WHAT_YOU_SAVED })).toHaveValue("");
    await waitFor(() => expect(cards()).toEqual(ALL));
    expect(reads.map((read) => read.query)).toEqual([null, "brackish cartography", null]);
  });

  // SavedSearch.md:3-11, :17, :19, :21 (round 88 lane G, jakob 2026-12-16,
  // point f): WHAT STANDS DECIDES. People beside another kind stand under
  // Profiles, closed by See all profiles where more match; the door narrows to
  // the people alone, every match, the query kept; the people standing alone
  // carry no caption and no door; the content never takes a caption.
  it("saved_search_md_3_17_19_profiles_and_its_door_stand_only_beside_another_kind", async () => {
    const PERSON = THREE[2]!;
    const reads = serveSaved(({ query, kinds }) => {
      if (query === null) return page(THREE);
      if (kinds?.join() === "USER") return page([PERSON]);
      return page([PERSON, THREE[0]!], undefined, true);
    });
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    expect(screen.queryByTestId("saved.profilesLabel")).toBeNull();
    search("mira");
    const label = await screen.findByTestId("saved.profilesLabel");
    expect(label).toHaveTextContent(/^Profiles$/);
    const door = screen.getByTestId("saved.profilesDoor");
    expect(door).toHaveTextContent(/^See all profiles$/);
    expect(cards()).toEqual(["saved.profileCard:u3", "saved.card:p1"]);
    const person = screen.getByTestId(byNode("saved.profileCard", "u3"));
    const post = screen.getByTestId(byNode("saved.card", "p1"));
    expect(label.compareDocumentPosition(person) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(person.compareDocumentPosition(door) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(door.compareDocumentPosition(post) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(door);
    await waitFor(() => expect(reads.at(-1)).toEqual({ query: "mira", after: null, kinds: ["USER"] }));
    await waitFor(() => expect(cards()).toEqual(["saved.profileCard:u3"]));
    expect(screen.getByRole("searchbox", { name: SEARCH_WHAT_YOU_SAVED })).toHaveValue("mira");
    expect(screen.queryByTestId("saved.profilesLabel")).toBeNull();
    expect(screen.queryByTestId("saved.profilesDoor")).toBeNull();
    // Emptied, Saved stands whole again, the narrowing gone (:21).
    search("");
    await waitFor(() => expect(reads.at(-1)).toEqual({ query: null, after: null, kinds: null }));
  });

  it("saved_search_md_19_people_standing_alone_carry_no_caption_and_no_door", async () => {
    serveSaved(({ query }) => (query === null ? page(THREE) : page([THREE[2]!], undefined, true)));
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    search("mira");
    await waitFor(() => expect(cards()).toEqual(["saved.profileCard:u3"]));
    expect(screen.queryByTestId("saved.profilesLabel")).toBeNull();
    expect(screen.queryByTestId("saved.profilesDoor")).toBeNull();
  });

  it("a_query_whose_read_fails_stands_the_fault_and_retry_asks_it_again", async () => {
    let failing = true;
    const reads = serveSaved(({ query }) => {
      if (query === null) return page(THREE);
      return failing ? null : page([THREE[0]!]);
    });
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    search("long");
    // Another query's cards never stand as this one's answer.
    expect(await screen.findByTestId("saved-transport-error")).toBeInTheDocument();
    expect(screen.queryByTestId("saved-list")).not.toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: SEARCH_WHAT_YOU_SAVED })).toHaveValue("long");
    failing = false;
    fireEvent.click(screen.getByTestId("saved-retry"));
    await waitFor(() => expect(cards()).toEqual(["saved.card:p1"]));
    expect(reads.map((read) => read.query)).toEqual([null, "long", "long"]);
  });
});

describe("SavedScreen — states", () => {
  it("saved_empty_names_the_save_in_words_and_draws_no_field_and_no_action", async () => {
    serve([]);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    expect(await screen.findByTestId("saved.empty.title")).toHaveTextContent(/^Nothing saved yet\.$/);
    expect(within(screen.getByTestId("saved.empty")).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByTestId("saved.empty.title").className).not.toContain("text-error");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByTestId("saved.searchField")).not.toBeInTheDocument();
    // No "?" on SavedEmpty: it draws no search field (seam-names B3; backlog 404).
    expect(screen.queryByTestId("saved.header.help")).not.toBeInTheDocument();
  });

  // Saved.md:107, :109 (round 88, jakob 2026-12-16): the header's one "?",
  // named How searching works, opens the dialog Searching with Saved's one
  // paragraph and Close.
  it("saved_md_107_109_the_header_help_opens_searching_with_its_paragraph_and_close", async () => {
    serve(THREE);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    const help = screen.getByTestId("saved.header.help");
    expect(help).toHaveAccessibleName("How searching works");
    expect(within(screen.getByTestId("saved.header")).getByTestId("saved.header.help")).toBe(help);
    expect(screen.getAllByRole("button", { name: /^How searching works$/ })).toHaveLength(1);
    fireEvent.click(help);
    const dialog = await screen.findByTestId("saved-help-dialog");
    expect(within(dialog).getByRole("heading")).toHaveTextContent(/^Searching$/);
    const paragraphs = [...dialog.querySelectorAll("p")].map((p) => p.textContent);
    expect(paragraphs).toEqual([
      "Search reads names, handles and titles, never bodies. Start with @ to find people by their handle. Start with # to find tags and what carries them. You can put a word after a handle or a tag. The search then stays with what that person made, or with what carries that tag, and looks for the word in the titles.",
    ]);
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  // SavedNone.md:3 (round 88): the line alone.
  it("saved_none_md_3_reads_its_line_alone", () => {
    expect(SAVED_NONE).toBe("Nothing you've saved carries that name.");
  });

  // THE NODE IS EmptyState's OWN BOX (EmptyState.jsx: `data-node` on the div
  // padded `--space-2 0`), inside the board's unregistered `8px 24px` wrapper
  // (SavedEmpty.jsx, SavedNone.jsx). jsdom has no layout; the harness measures.
  it.each([
    ["the empty state", [] as const, null],
    ["the none state", THREE, "brackish cartography"],
  ])("saved_empty_is_the_empty_states_own_box_in_%s", async (_, items, query) => {
    serveSaved(({ query: asked }) => page(asked === null ? items : []));
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    if (query !== null) {
      await screen.findByTestId("saved-list");
      search(query);
    }
    const title = await screen.findByTestId("saved.empty.title");
    const node = screen.getByTestId("saved.empty");
    expect(title.parentElement).toBe(node);
    expect(node.className.split(" ")).toEqual(expect.arrayContaining(["flex", "flex-col", "items-start", "gap-3", "py-2"]));
    expect(node.className).not.toMatch(/\bp[xtl]-/);
    expect(node.parentElement!.className.split(" ")).toEqual(expect.arrayContaining(["px-6", "py-2"]));
    expect(node.parentElement!.hasAttribute("data-testid")).toBe(false);
    expect(title.className).not.toMatch(/\bp[ytb]?-/);
  });

  it("a_failed_next_page_uses_the_load_more_fault", async () => {
    let reads = 0;
    server.use(
      gqlLink.query("SavedPage", ({ variables }) => {
        reads += 1;
        if (variables.after === null) {
          return HttpResponse.json({ data: page(THREE, { hasNextPage: true, endCursor: "c2" }) });
        }
        return HttpResponse.json({ data: null, errors: [{ message: "down", extensions: { code: "INTERNAL" } }] });
      }),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <SavedScreen />
      </ScrollHostProvider>,
      { store: signedIn() },
    );
    await screen.findByTestId("saved-list");
    intersect(true);
    // Saved.md:131, in Feed.md:25's quiet register.
    const line = await screen.findByRole("alert");
    expect(line).toHaveAttribute("data-testid", "saved.moreFault");
    expect(line).toHaveAttribute("data-testid-key", "more");
    const retry = expectQuietMoreFault(line, "saved.moreFault.retry");
    expect(retry).toHaveAttribute("data-testid-key", "more");
    const { screens } = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    expect(screens.Saved!.nodes["saved.moreFault"]).toContain("more");
    expect(screens.Saved!.nodes["saved.moreFault.retry"]).toContain("more");
    expectAfter(screen.getByTestId("saved-list"), line);
    expect(reads).toBe(2);
    // The cards on screen stay, and Retry asks the page again.
    expect(cards()).toHaveLength(3);
    fireEvent.click(retry);
    await waitFor(() => expect(reads).toBe(3));
    scroller.remove();
  });

  it("the_tail_watch_survives_a_render_that_landed_no_page", async () => {
    // The watch is rebuilt only when a page lands (`infinite-list.ts`): a
    // render that changed nothing — here, keystrokes still settling — keeps
    // the observer that watches the approaching tail.
    server.use(
      gqlLink.query("SavedPage", () =>
        HttpResponse.json({ data: page(THREE, { hasNextPage: true, endCursor: "c2" }) }),
      ),
    );
    const Base = globalThis.IntersectionObserver;
    const made: IntersectionObserver[] = [];
    globalThis.IntersectionObserver = class extends Base {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        super(callback, options);
        made.push(this);
      }
    };
    const scroller = document.createElement("div");
    document.body.append(scroller);
    try {
      renderWithProviders(
        <ScrollHostProvider value={{ current: scroller }}>
          <SavedScreen searchDebounceMs={60_000} />
        </ScrollHostProvider>,
        { store: signedIn() },
      );
      const list = await screen.findByTestId("saved-list");
      const tail = list.querySelector("li")!;
      const watching = () =>
        made.filter((observer) => (observer as unknown as { targets: Set<Element> }).targets.has(tail));
      expect(watching()).toHaveLength(1);
      const observer = watching()[0];
      search("l");
      search("lo");
      expect(watching()).toEqual([observer]);
    } finally {
      globalThis.IntersectionObserver = Base;
      scroller.remove();
    }
  });

  it("pull_down_refreshes_saved", async () => {
    let reads = 0;
    server.use(
      gqlLink.query("SavedPage", () => {
        reads += 1;
        return HttpResponse.json({ data: page(THREE) });
      }),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <SavedScreen />
      </ScrollHostProvider>,
      { store: signedIn() },
    );
    await screen.findByTestId("saved-list");
    expect(reads).toBe(1);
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
    await waitFor(() => expect(reads).toBe(2));
    scroller.remove();
  });
});

// SAVED IS A STREAM ORIGIN (round 26; Saved.md: "WHEN tap a portrait clip on
// saved.card -> the stream opens on that clip, Saved's cards narrowed to their
// portrait clips in Saved's order, AND its back arrow reads Back to Saved").
describe("the stream from Saved", () => {
  const clip = (id: string, ratio: string, savedAt: string) => ({
    ...postNode(id, `Clip ${id}`, savedAt),
    content: moderated(null),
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

  it("the_stream_from_saved_narrows_saveds_cards_in_their_order, its way back reading Back to Saved", async () => {
    const { forgetStream, heldStream, streamBack } = await import("@/lib/reel/stream-session");
    forgetStream();
    const entries: Entry[] = [
      { node: clip("v1", "9:16", SAVED[0]), bookmarkedAt: SAVED[0] },
      { node: clip("w1", "16:9", SAVED[1]), bookmarkedAt: SAVED[1] },
      THREE[1]!,
      { node: clip("v2", "3:4", SAVED[2]), bookmarkedAt: SAVED[2] },
    ];
    // Saved holds one page past these cards, and it ends there: a server
    // never answers the page after `c3` with `c3` again.
    const reads = serveSaved(({ after }) =>
      after === null ? page(entries, { hasNextPage: true, endCursor: "c3" }) : page([]),
    );
    renderWithProviders(<SavedScreen />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    // The wide clip's tap opens the post; the portrait ones open the stream.
    expect(screen.queryByTestId("saved-post-w1-stream-link")).toBeNull();
    expect(screen.getByTestId("saved-post-w1-link")).toHaveAttribute("href", "/posts/w1?from=saved");
    const door = screen.getByTestId("saved-post-v2-stream-link");
    expect(door).toHaveAttribute("href", "/reel/v2");
    fireEvent.click(door);
    const stream = heldStream();
    expect(stream?.snapshot.clips.map((row) => row.id)).toEqual(["v1", "v2"]);
    expect(stream?.snapshot.index).toBe(1);
    expect(stream?.snapshot.hasMore).toBe(true);
    expect(streamBack(stream!.snapshot.origin)).toEqual({ href: "/saved", label: "Back to Saved" });
    // Standing on the last clip, the stream asks Saved's next page once, under
    // the cursor the list reached, and stands at the list's end.
    await waitFor(() => expect(stream!.snapshot.loading).toBe(false));
    expect(reads.map((read) => read.after)).toEqual([null, "c3"]);
    expect(stream!.snapshot.hasMore).toBe(false);
    forgetStream();
  });

  // Reel.md:247: "WHEN press reel.backDisc GIVEN the stream was opened from
  // anywhere else -> the stream closes onto where it was opened, the state the
  // reader left exactly" — the pages loaded and the place, as the feed's memory.
  it("back_from_the_stream_lands_on_saved_as_the_reader_left_it_its_pages_and_its_place", async () => {
    const { forgetStream } = await import("@/lib/reel/stream-session");
    const { forgetAllOrigins, recallOrigin } = await import("@/lib/reel/origin-memory");
    forgetStream();
    forgetAllOrigins();
    const later = { node: clip("v9", "9:16", at(9)), bookmarkedAt: at(9) };
    const reads = serveSaved(({ after }) =>
      after === null
        ? page([{ node: clip("v1", "9:16", SAVED[0]), bookmarkedAt: SAVED[0] }, THREE[1]!], {
            hasNextPage: true,
            endCursor: "c1",
          })
        : page([later]),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    const mount = () =>
      renderWithProviders(
        <ScrollHostProvider value={{ current: scroller }}>
          <SavedScreen />
        </ScrollHostProvider>,
        { store: signedIn() },
      );
    const first = mount();
    await screen.findByTestId("saved-list");
    // The reader reads on: the second page lands, and they stand down the list.
    intersect(true);
    await waitFor(() => expect(screen.getByTestId(byNode("saved.card", "v9"))).toBeInTheDocument());
    scroller.scrollTop = 900;
    fireEvent.scroll(scroller);
    await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
    fireEvent.click(screen.getByTestId("saved-post-v9-stream-link"));
    expect(recallOrigin<{ entries: unknown[] }>("saved", "me")?.place.offset).toBe(900);
    first.unmount();
    expect(reads).toHaveLength(2);

    // The stream's back disc: Saved comes back with both pages and its place,
    // and reads nothing.
    scroller.scrollTop = 0;
    const back = mount();
    expect(screen.getByTestId(byNode("saved.card", "v1"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("saved.card", "v9"))).toBeInTheDocument();
    expect(scroller.scrollTop).toBe(900);
    await act(async () => {});
    expect(reads).toHaveLength(2);
    back.unmount();

    // Held one return long: the next arrival reads Saved afresh, at its top.
    mount();
    await waitFor(() => expect(reads.length).toBeGreaterThanOrEqual(3));
    expect(reads[2]).toEqual({ query: null, after: null, kinds: null });
    expect(scroller.scrollTop).toBe(0);
    scroller.remove();
    forgetStream();
  });

  // SavedSearch.md:7: the door closes the people section while more match, on
  // the way back too.
  it("keeps See all profiles on a narrowed list's way back", async () => {
    const { forgetAllOrigins } = await import("@/lib/reel/origin-memory");
    forgetAllOrigins();
    serveSaved(({ query }) =>
      query === null
        ? page(THREE)
        : page([THREE[2]!, { node: clip("v1", "9:16", SAVED[0]), bookmarkedAt: SAVED[0] }], undefined, true),
    );
    const left = renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    await screen.findByTestId("saved-list");
    search("mira");
    await screen.findByTestId("saved.profilesDoor");
    fireEvent.click(screen.getByTestId("saved-post-v1-stream-link"));
    left.unmount();
    renderWithProviders(<SavedScreen searchDebounceMs={0} />, { store: signedIn() });
    expect(screen.getByTestId("saved.profilesDoor")).toBeInTheDocument();
    await act(async () => {});
  });
});

// A COMMENT'S MEDIA ON SAVED (round 65, seam 424/444; Saved.jsx:66-70, :101;
// `_shared.jsx` `CommentMediaCopies`, :503-529): History's twin — a kept media
// comment stands as the feed's own comment card, registering
// `saved.commentCard.media`, `.media.dots`, `.media.frame` keyed
// `<comment id>/<position>` and `.media.frame.soundDisc`.
describe("SavedScreen — a comment's media, as the feed's comment card draws it (Saved.md:35, :97, :99)", () => {
  const REGISTRY = JSON.parse(
    readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
  ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
  const mediaPaths = Object.keys(REGISTRY.screens.Saved!.nodes).filter((path) =>
    path.startsWith("saved.commentCard.media"),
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
    node: { ...commentNode(id, SAVED[1]), attachments, ...extra },
    bookmarkedAt: SAVED[1],
  });
  const keys = (path: string) => screen.queryAllByTestId(path).map((element) => element.getAttribute("data-testid-key"));
  const show = (entries: Entry[]) => {
    serve(entries);
    renderWithProviders(<SavedScreen />, { store: signedIn() });
  };

  it("registers_the_four_media_paths_the_round_65_board_names", () => {
    expect(mediaPaths.sort()).toEqual([
      "saved.commentCard.media",
      "saved.commentCard.media.dots",
      "saved.commentCard.media.frame",
      "saved.commentCard.media.frame.soundDisc",
    ]);
  });

  it("a_comment_with_pictures_and_one_with_a_clip_wear_every_media_path_with_its_key", async () => {
    show([withMedia("c-pictures", [picture(1), picture(2)]), withMedia("c-clip", [clip()]), THREE[0]!]);
    const pictures = await screen.findByTestId(byNode("saved.commentCard", "c-pictures"));
    expect(keys("saved.commentCard.media")).toEqual(["c-pictures", "c-clip"]);
    expect(keys("saved.commentCard.media.frame")).toEqual(["c-pictures/1", "c-pictures/2", "c-clip/1"]);
    expect(keys("saved.commentCard.media.dots")).toEqual(["c-pictures"]);
    expect(keys("saved.commentCard.media.frame.soundDisc")).toEqual(["c-clip/1"]);
    expect(within(pictures).getByTestId(byNode("saved.commentCard.media.dots", "c-pictures"))).toBeInTheDocument();
    const worn = new Set([...document.querySelectorAll("[data-testid^='saved.commentCard.media']")].map((e) => e.getAttribute("data-testid")));
    expect(mediaPaths.filter((path) => !worn.has(path))).toEqual([]);
  });

  it("a_comment_with_four_pictures_frames_each_by_its_position", async () => {
    show([withMedia("c-four", [picture(1), picture(2), picture(3), picture(4)])]);
    await screen.findByTestId(byNode("saved.commentCard", "c-four"));
    expect(keys("saved.commentCard.media.frame")).toEqual(["c-four/1", "c-four/2", "c-four/3", "c-four/4"]);
    expect(keys("saved.commentCard.media.dots")).toEqual(["c-four"]);
  });

  it("a_veiled_clip_has_no_sound_disc_until_the_reader_shows_it", async () => {
    // Saved.md:75, :97, :99.
    show([withMedia("c-veiled", [clip()], { attachmentsStatus: "SENSITIVE", sensitiveSelfMark: true })]);
    await screen.findByTestId(byNode("saved.commentCard", "c-veiled"));
    expect(screen.getByTestId("saved-comment-c-veiled-veil")).toBeInTheDocument();
    expect(keys("saved.commentCard.media.frame.soundDisc")).toEqual([]);
    fireEvent.click(screen.getByTestId("saved-comment-c-veiled-veil-reveal"));
    await waitFor(() => expect(keys("saved.commentCard.media.frame.soundDisc")).toEqual(["c-veiled/1"]));
  });

  it("a_comment_without_media_wears_no_media_path", async () => {
    show(THREE);
    await screen.findByTestId(byNode("saved.commentCard", "c1"));
    expect(document.querySelectorAll("[data-testid^='saved.commentCard.media']")).toHaveLength(0);
  });

  it("a_removed_media_comment_wears_its_mark_and_none_of_its_media", async () => {
    // Saved.md:69.
    show([
      withMedia("c-gone", [{ ...picture(1), status: "REDACTED" }], {
        content: moderated(null, "REDACTED"),
        removal: { __typename: "Removal", at: at(0.01), by: "AUTHOR" },
      }),
    ]);
    await screen.findByTestId(byNode("saved.commentCard", "c-gone"));
    expect(screen.getByTestId("saved-comment-c-gone-removed")).toHaveTextContent("Removed by its author");
    expect(document.querySelectorAll("[data-testid^='saved.commentCard.media']")).toHaveLength(0);
  });

  it("tapping_a_comments_pictures_opens_its_thread_landed_on_it_with_back_to_saved", async () => {
    // Saved.md:35.
    show([withMedia("c-pictures", [picture(1), picture(2)])]);
    const frame = await screen.findByTestId(byNode("saved.commentCard.media.frame", "c-pictures/1"));
    fireEvent.click(frame);
    expect(push).toHaveBeenCalledWith("/posts/p1?comment=c-pictures&from=saved");
  });
});
