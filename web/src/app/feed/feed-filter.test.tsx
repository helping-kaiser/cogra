// THE FEED FILTER, view-level: the band's trigger and the sheet it opens,
// compiled line for line from the sidecars — FeedSheet.md, FeedNarrowed.md,
// FeedFar.md, FeedNothing.md, FeedKinds.md — plus the Removed
// and Sensitive cuts (CD-4) and the remembered pages' re-derive. Reads only:
// every read is MSW's, and nothing here is a mutation.

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { settleFetches } from "@/test/fetch";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { stanceHandlers } from "@/test/stance";
import { byNode } from "@/test/data-node";
import { hiddenHandlers, hiddenLog } from "@/test/hidden";
import { FEED_FILTER_DEFAULT } from "@/lib/feed/feed-filter";
import { writeReaderDefault } from "@/lib/feed/reader-default";
import { FeedView, SHOW_POSTS_AGAIN } from "./feed-view";
import { forgetFeed } from "./feed-memory";

const replace = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push }),
  useSearchParams: () => new URLSearchParams(),
}));

/** Whose view the feed borrows: none by default here, so the reader's own words stand. */
function borrowedView(handle: string | null) {
  return gqlLink.query("BorrowedView", () =>
    HttpResponse.json({
      data: {
        borrowedView:
          handle === null
            ? null
            : {
                __typename: "User",
                id: `${handle}-id`,
                handle,
                displayName: { __typename: "ModeratedText", value: null },
                avatar: null,
              },
      },
    }),
  );
}

// The reader is signed in and reads their own view (no borrowed vantage), so the
// sheet speaks in their own words; the borrowed-view test overrides it.
const server = startMswServer(...stanceHandlers(), borrowedView(null), meHandler());

function moderated(value: string | null) {
  return { __typename: "ModeratedText", value, status: "NORMAL" };
}

type Node = { id: string; __typename: string } & Record<string, unknown>;

function post(id: string, change: Record<string, unknown> = {}): Node {
  return {
    __typename: "Post",
    id,
    comments: { __typename: "CommentConnection", totalCount: 0 },
    title: moderated(`Title ${id}`),
    description: moderated(null),
    content: moderated(`body of ${id}`),
    attachments: [],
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
    createdAt: "2026-10-27T10:00:00Z",
    updatedAt: "2026-10-27T10:00:00Z",
    landing: { __typename: "Landing", state: "LANDED" },
    moderationStatus: "NORMAL",
    removal: null,
    genesisRecordId: `rec-${id}`,
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: [],
    referenceCount: 0,
    ...change,
  };
}

const REMOVED = { removal: { __typename: "Removal", at: "2026-10-27T11:00:00Z", by: "AUTHOR" } };
const SENSITIVE = { moderationStatus: "SENSITIVE" };

function comment(id: string): Node {
  return {
    __typename: "Comment",
    id,
    content: moderated("The third headland light is real"),
    attachments: [],
    attachmentsStatus: "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: { __typename: "User", id: "u2", handle: "tobias", displayName: moderated("Tobias"), avatar: null },
    createdAt: "2026-10-27T10:00:00Z",
    updatedAt: "2026-10-27T10:00:00Z",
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

function person(id: string, handle: string): Node {
  return {
    __typename: "User",
    id,
    handle,
    displayName: moderated("Mira Voss"),
    bio: moderated("Runs the stand by the sea wall."),
    avatar: null,
    viewerBookmarkedAt: null,
  };
}

function tag(id: string, name: string, facts: Record<string, unknown> = {}): Node {
  return {
    __typename: "Hashtag",
    id,
    name: moderated(name),
    taggedContent: [],
    taggedContentCount: 0,
    newestUnremovedContent: null,
    ...facts,
  };
}

const KIND: Record<string, string> = { Post: "POST", Comment: "COMMENT", User: "USER", Hashtag: "HASHTAG" };

/** Each ranking's variables as sent, the viewer aside — a topic shows here only if one was sent. */
type Reads = { ranks: Record<string, unknown>[]; windows: string[][] };

/**
 * The ranked feed's reads over `nodes` (or a function of the kinds asked, for
 * a feed whose answer follows them): the ranking, the post window (`Feed`)
 * and the other kinds' window (`FeedCards`).
 */
function rankedFeed(nodes: readonly Node[] | ((kinds: string[]) => readonly Node[]), reads: Reads) {
  let current: readonly Node[] = [];
  const windowOf = (ids: string[]) => ({
    feed: {
      __typename: "FeedConnection",
      edges: ids
        .map((id) => current.find((node) => node.id === id))
        .filter((node) => node !== undefined)
        .map((node) => ({ __typename: "FeedEdge", node })),
    },
  });
  return [
    gqlLink.query("FeedRanking", ({ variables }) => {
      const kinds = (variables.kinds as string[] | null) ?? ["POST"];
      reads.ranks.push(Object.fromEntries(Object.entries(variables).filter(([name]) => name !== "viewer")));
      current = typeof nodes === "function" ? nodes(kinds) : nodes.filter((node) => kinds.includes(KIND[node.__typename]!));
      return HttpResponse.json({
        data: {
          feedRanking: {
            __typename: "FeedRanking",
            asOfEpoch: 4,
            entries: current.map((node, index) => ({
              __typename: "FeedEntry",
              targetId: node.id,
              kind: KIND[node.__typename],
              score: 1 - index / 100,
              mark: node.mark ?? null,
              newestIndex: current.length - 1 - index,
            })),
            settling: [],
          },
        },
      });
    }),
    gqlLink.query("Feed", ({ variables }) => {
      reads.windows.push(variables.orderedIds as string[]);
      return HttpResponse.json({ data: windowOf(variables.orderedIds as string[]) });
    }),
    gqlLink.query("FeedCards", ({ variables }) => {
      reads.windows.push(variables.orderedIds as string[]);
      return HttpResponse.json({ data: windowOf(variables.orderedIds as string[]) });
    }),
  ];
}

function reads(): Reads {
  return { ranks: [], windows: [] };
}

function meHandler() {
  return gqlLink.query("Me", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "acct-1",
          handle: "ada",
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

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

/** The feed, for the signed-in reader acct-1. */
function renderFeed() {
  return renderWithProviders(<FeedView />, { store: signedInStore() });
}

const trigger = () => screen.getByTestId(byNode("feed.band.filterTrigger"));
const sheet = () => screen.getByTestId(byNode("feed.filterSheet")) as HTMLDialogElement;
const status = () => screen.getByTestId("feed-filter-status");

async function openSheet() {
  fireEvent.click(await screen.findByTestId(byNode("feed.band.filterTrigger")));
  await waitFor(() => expect(sheet().open).toBe(true));
  return sheet();
}

function chip(path: string) {
  return within(sheet()).getByTestId(byNode(`feed.filterSheet.${path}`));
}

function done() {
  fireEvent.click(within(sheet()).getByTestId(byNode("feed.filterSheet.foot.done")));
}

function cardIds(): string[] {
  return screen
    .getAllByTestId((id) => ["feed.card", "feed.commentCard", "feed.profileCard", "feed.tagCard"].includes(id))
    .map((card) => card.getAttribute("data-testid-key") ?? "");
}

describe("the feed filter", () => {
  beforeEach(() => {
    window.localStorage.clear();
    forgetFeed();
    replace.mockClear();
    push.mockClear();
  });

  describe("the trigger (FeedNarrowed.md, FeedSheet.md)", () => {
    it("stands on the band and reads Posts at the default, with no glyph", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      const pill = await screen.findByTestId(byNode("feed.band.filterTrigger"));
      expect(pill).toHaveTextContent(/^Posts$/);
      expect(screen.getByTestId(byNode("feed.band")).contains(pill)).toBe(true);
      expect(pill.querySelector("svg")).toBeNull();
      expect(pill).toHaveAttribute("aria-expanded", "false");
    });

    it("is named by its reading followed by what your feed shows", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      expect(await screen.findByTestId(byNode("feed.band.filterTrigger"))).toHaveAccessibleName(
        "Posts, what your feed shows",
      );
    });
  });

  describe("the sheet (FeedSheet.md)", () => {
    it("opens over the feed, holding the four kinds V1.0 serves, Posts the one on", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      await openSheet();
      // FeedSheet.md:3 (round 88 lane E, jakob 2026-12-16, point 1): as tall as
      // its content, never taller than 88% of the screen — a ceiling, not a height.
      expect(sheet().style.height).toBe("");
      expect(sheet().style.maxHeight.startsWith("min(88dvh,")).toBe(true);
      expect(sheet().style.maxHeight).not.toContain("32px");
      // The foot stands flush under the last section, with no 8 of its own
      // (BottomSheet.jsx: "the slot adds no space of its own"; measured on
      // FeedSheet, round 88 lane E).
      const body = sheet().querySelector(".overflow-y-auto") as HTMLElement;
      expect(body.className.split(/\s+/)).not.toContain("pb-2");
      expect(trigger()).toHaveAttribute("aria-expanded", "true");
      const kinds = ["postsChip", "commentsChip", "profilesChip", "tagsChip"].map((id) => chip(`kinds.${id}`));
      expect(kinds.map((kind) => kind.textContent)).toEqual(["Posts", "Comments", "Profiles", "Tags"]);
      expect(kinds.map((kind) => kind.getAttribute("aria-checked"))).toEqual(["true", "false", "false", "false"]);
    });

    it("carries no visible title and no title node; its aria-label is its name (round 27: feed.filterSheet.title dropped)", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      await openSheet();
      expect(within(sheet()).queryByTestId(byNode("feed.filterSheet.title"))).toBeNull();
      expect(sheet()).toHaveAccessibleName("What your feed shows");
    });

    it("stands at its default: Ranked, Everyone, seen off, Still settling on, Sensitive and Removed off", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      await openSheet();
      expect(within(sheet()).getByRole("button", { name: "Ranked" })).toHaveAttribute("aria-pressed", "true");
      expect(within(sheet()).getByRole("radio", { name: /^Everyone/ })).toBeChecked();
      expect(within(sheet()).getByRole("checkbox", { name: "Show what you've already seen" })).not.toBeChecked();
      expect(chip("also.settlingChip")).toHaveAttribute("aria-checked", "true");
      expect(chip("also.sensitiveChip")).toHaveAttribute("aria-checked", "false");
      expect(chip("also.removedChip")).toHaveAttribute("aria-checked", "false");
      // No sign row under Everyone (FeedSheet.md:21).
      expect(within(sheet()).queryByRole("radiogroup", { name: "Which of your people" })).toBeNull();
    });

    it("stages every tap and never moves the feed behind it before Done", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), post("p2")], r));
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(chip("kinds.commentsChip"));
      fireEvent.click(within(sheet()).getByRole("button", { name: "Newest" }));
      fireEvent.click(within(sheet()).getByRole("checkbox", { name: "Show what you've already seen" }));
      fireEvent.click(chip("also.settlingChip"));
      expect(chip("kinds.commentsChip")).toHaveAttribute("aria-checked", "true");
      expect(r.ranks).toHaveLength(1);
      expect(trigger()).toHaveTextContent(/^Posts$/);
      expect(cardIds()).toEqual(["p1", "p2"]);
    });

    it("lets the last kind chip go — it never refuses (FeedSheet.md:79)", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      await openSheet();
      fireEvent.click(chip("kinds.postsChip"));
      expect(chip("kinds.postsChip")).toHaveAttribute("aria-checked", "false");
      expect(chip("kinds.postsChip")).not.toBeDisabled();
    });

    it("raises the sign row under Your people, keeps its word through Everyone (FeedSheet.md:13-27)", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      await openSheet();
      fireEvent.click(within(sheet()).getByRole("radio", { name: /^Your people/ }));
      const signs = within(sheet()).getByRole("radiogroup", { name: "Which of your people" });
      expect(within(signs).getByRole("radio", { name: "Either" })).toBeChecked();
      expect(within(signs).getAllByRole("radio").map((radio) => radio.closest("label")?.textContent)).toEqual([
        "For",
        "Against",
        "Either",
      ]);
      fireEvent.click(within(signs).getByRole("radio", { name: "For" }));
      fireEvent.click(within(sheet()).getByRole("radio", { name: /^Everyone/ }));
      expect(within(sheet()).queryByRole("radiogroup", { name: "Which of your people" })).toBeNull();
      fireEvent.click(within(sheet()).getByRole("radio", { name: /^Your people/ }));
      expect(
        within(within(sheet()).getByRole("radiogroup", { name: "Which of your people" })).getByRole("radio", {
          name: "For",
        }),
      ).toBeChecked();
    });

    // Round 88 (jakob 2026-12-16): `One tag` is retired. The sheet draws no
    // topic section — no `feed.filterSheet.tags` path, no `All your tags` —
    // its body ends with People, and opening it asks for no held topics.
    it("round_88_the_sheet_draws_no_topic_section_and_reads_no_held_topics", async () => {
      let heldAsks = 0;
      server.use(
        ...rankedFeed([post("p1")], reads()),
        meHandler(),
        gqlLink.query("HeldTopics", () => {
          heldAsks += 1;
          return HttpResponse.json({ data: { me: null } });
        }),
      );
      renderFeed();
      await openSheet();
      await act(() => settleFetches());
      expect(within(sheet()).queryAllByTestId(/^feed\.filterSheet\.tags(\.|$)/)).toEqual([]);
      expect(within(sheet()).queryAllByTestId(/^feed\.filterSheet\.topic(\.|$)/)).toEqual([]);
      expect(sheet()).not.toHaveTextContent(/One tag|All your tags|Tags you hold/);
      const groups = within(sheet()).getAllByRole("group");
      expect(groups.at(-1)).toHaveAccessibleName("People");
      expect(heldAsks).toBe(0);
    });

    it("holds Reset in its foot's corner and Done at its end, with no reading of the staged filter", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      await openSheet();
      const foot = within(sheet()).getByTestId(byNode("feed.filterSheet.foot"));
      expect(within(foot).getAllByRole("button").map((button) => button.textContent)).toEqual(["Reset", "Done"]);
      expect(foot).toHaveTextContent(/^ResetDone$/);
    });

    it("Reset stages the reader's default and never re-queries (FeedSheet.md:53)", async () => {
      const r = reads();
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, order: "newest" });
      server.use(...rankedFeed([post("p1")], r), meHandler());
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(within(sheet()).getByRole("button", { name: "Ranked" }));
      fireEvent.click(chip("kinds.commentsChip"));
      fireEvent.click(within(sheet()).getByTestId(byNode("feed.filterSheet.foot.reset")));
      expect(within(sheet()).getByRole("button", { name: "Newest" })).toHaveAttribute("aria-pressed", "true");
      expect(chip("kinds.commentsChip")).toHaveAttribute("aria-checked", "false");
      expect(r.ranks).toHaveLength(1);
    });

    it("says what Reset does in its \"?\" (FeedSheet.md:73)", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      await openSheet();
      fireEvent.click(within(sheet()).getByRole("button", { name: "How the filter works" }));
      const help = await screen.findByTestId("feed-filter-help-dialog");
      expect(help).toHaveTextContent("Reset brings back your defaults, to change them go to settings.");
      expect(help).toHaveTextContent(
        "what you've already seen waits below the Already seen line unless you ask for it back",
      );
    });

    // Seam 314 / copy-voice *The filter*: the explainer and the veil pointer
    // moved whole from the sections into the "?".
    it("holds the Ranked / Newest explainer and the veil pointer in its \"?\"", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      await openSheet();
      fireEvent.click(within(sheet()).getByRole("button", { name: "How the filter works" }));
      const help = await screen.findByTestId("feed-filter-help-dialog");
      expect(help).toHaveTextContent(
        "Ranked puts what's closest to you first — your view, no one else's. Newest ignores it and lists by time.",
      );
      expect(help).toHaveTextContent("How sensitive content is veiled is set in Settings.");
    });

    it("explains nothing in its sections: one hint, the forms', and only while no posts or comments are in", async () => {
      server.use(...rankedFeed([post("p1")], reads()));
      renderFeed();
      await openSheet();
      for (const section of ["kinds", "order", "also", "people", "people.everyone"]) {
        expect(within(sheet()).queryByTestId(byNode(`feed.filterSheet.${section}.hint`))).toBeNull();
      }
      expect(within(sheet()).queryByTestId(byNode("feed.filterSheet.forms.hint"))).toBeNull();
      expect(sheet()).not.toHaveTextContent("Combine");
      expect(sheet()).not.toHaveTextContent("veiled");
      fireEvent.click(chip("kinds.postsChip"));
      expect(within(sheet()).getByTestId(byNode("feed.filterSheet.forms.hint"))).toHaveTextContent(
        "Applies once posts or comments are in.",
      );
    });
  });

  describe("Done (FeedSheet.md:95-107)", () => {
    it("with Kinds changed: closes, re-queries once, says the new name, returns focus", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), comment("k1")], r));
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(chip("kinds.commentsChip"));
      done();
      await waitFor(() => expect(sheet().open).toBe(false));
      await waitFor(() => expect(r.ranks).toHaveLength(2));
      expect(r.ranks[1]!.kinds).toEqual(["POST", "COMMENT"]);
      expect(status()).toHaveTextContent("2 kinds, what your feed shows");
      expect(trigger()).toHaveTextContent(/^2 kinds$/);
      expect(trigger()).toHaveFocus();
      // THE COMMENT CARD COMES ONCE ITS KIND IS SELECTED (FeedKinds.md).
      expect(await screen.findByTestId(byNode("feed.commentCard", "k1"))).toBeInTheDocument();
    });

    it("with only device changes: re-derives on the device and never re-queries", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), post("p2")], r));
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(within(sheet()).getByRole("button", { name: "Newest" }));
      done();
      await waitFor(() => expect(cardIds()).toEqual(["p2", "p1"]));
      expect(r.ranks).toHaveLength(1);
      expect(status()).toHaveTextContent("Posts · newest, what your feed shows");
      expect(trigger()).toHaveTextContent(/^Posts · newest$/);
    });

    it("with nothing changed: closes, the feed is what it was, nothing is said", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1")], r));
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(chip("kinds.commentsChip"));
      fireEvent.click(chip("kinds.commentsChip"));
      done();
      await waitFor(() => expect(sheet().open).toBe(false));
      expect(r.ranks).toHaveLength(1);
      expect(status()).toHaveTextContent(/^$/);
      expect(trigger()).toHaveFocus();
    });

    it("the scrim drops what is staged and never re-queries", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1")], r));
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      const dialog = await openSheet();
      fireEvent.click(chip("kinds.commentsChip"));
      fireEvent.click(dialog);
      await waitFor(() => expect(dialog.open).toBe(false));
      expect(r.ranks).toHaveLength(1);
      expect(trigger()).toHaveTextContent(/^Posts$/);
      // Opened again, it stages from the feed as it stands.
      await openSheet();
      expect(chip("kinds.commentsChip")).toHaveAttribute("aria-checked", "false");
    });

    it("Escape drops what is staged", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1")], r));
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      const dialog = await openSheet();
      fireEvent.click(within(dialog).getByRole("button", { name: "Newest" }));
      // Escape is the platform's own: a cancel, then the dialog closes itself.
      fireEvent.keyDown(dialog, { key: "Escape" });
      fireEvent(dialog, new Event("cancel"));
      act(() => dialog.close());
      await waitFor(() => expect(dialog.open).toBe(false));
      expect(r.ranks).toHaveLength(1);
      expect(trigger()).toHaveTextContent(/^Posts$/);
    });
  });

  describe("the reader's default (FeedSheet.md:49-67; SettingsReading.md)", () => {
    it("opens every feed with the reader's saved default and speaks only deviations from it", async () => {
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, order: "newest" });
      server.use(...rankedFeed([post("p1"), post("p2")], reads()), meHandler());
      renderFeed();
      await waitFor(() => expect(cardIds()).toEqual(["p2", "p1"]));
      expect(trigger()).toHaveTextContent(/^Posts$/);
    });

    it("speaks a deviation back toward the app's default like any other", async () => {
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, order: "newest" });
      server.use(...rankedFeed([post("p1"), post("p2")], reads()), meHandler());
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(within(sheet()).getByRole("button", { name: "Ranked" }));
      done();
      await waitFor(() => expect(trigger()).toHaveTextContent(/^Posts · ranked$/));
    });
  });

  describe("the device's cuts (CD-4)", () => {
    it("removed_is_off_by_default_and_cuts_on_the_device", async () => {
      server.use(...rankedFeed([post("p1"), post("p2", REMOVED), post("p3")], reads()));
      renderFeed();
      await waitFor(() => expect(cardIds()).toEqual(["p1", "p3"]));
    });

    it("removed_on_admits_the_mark_after_a_local_rederive", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), post("p2", REMOVED)], r));
      renderFeed();
      await waitFor(() => expect(cardIds()).toEqual(["p1"]));
      await openSheet();
      fireEvent.click(chip("also.removedChip"));
      done();
      await waitFor(() => expect(cardIds()).toEqual(["p1", "p2"]));
      expect(screen.getByTestId(byNode("feed.card.removalMark", "p2"))).toHaveTextContent("Removed by its author");
      expect(r.ranks).toHaveLength(1);
      expect(trigger()).toHaveTextContent(/^Posts · \+ removed$/);
      // FeedRemovedMenu.md:3, :5 — the removed card's ⋮ raises the reader's
      // post menu whole.
      fireEvent.click(screen.getByTestId(byNode("feed.card.menu", "p2")));
      const menu = screen.getAllByTestId("feed.menuSheet").find((d) => (d as HTMLDialogElement).open);
      expect(
        within(menu!)
          .getAllByRole("button")
          .map((row) => row.textContent),
      ).toEqual([
        "Save",
        "Cite in a new post",
        expect.stringMatching(/^Hide /),
        "Cited by",
        "Opinions on this",
        "License terms",
        "Report",
      ]);
    });

    it("sensitive_is_off_by_default_and_cuts_on_the_device", async () => {
      server.use(...rankedFeed([post("p1"), post("p2", SENSITIVE)], reads()));
      renderFeed();
      await waitFor(() => expect(cardIds()).toEqual(["p1"]));
    });
  });

  describe("FeedNothing", () => {
    it("every kind off: Nothing, the empty state alone, and Show posts again restores the default", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1")], r));
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(chip("kinds.postsChip"));
      done();
      const empty = await screen.findByTestId(byNode("feed.nothing"));
      expect(within(empty).getByTestId(byNode("feed.nothing.title"))).toHaveTextContent(/^Everything is switched off\.$/);
      // In the list's own column, 8px under the band (FeedNothing.jsx `8px 24px`).
      expect(empty.parentElement?.className).toBe("px-6 pb-2");
      expect(trigger()).toHaveTextContent(/^Nothing$/);
      expect(screen.queryByTestId(byNode("feed.seenSeparator"))).toBeNull();
      expect(screen.queryByTestId(byNode("feed.card"))).toBeNull();
      // Nothing was asked of the ranker for a feed admitting nothing.
      expect(r.ranks).toHaveLength(1);
      fireEvent.click(within(empty).getByRole("button", { name: SHOW_POSTS_AGAIN }));
      expect(await screen.findByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
      expect(trigger()).toHaveTextContent(/^Posts$/);
    });
  });

  // Round 88: the filter has no topic, so the ranker is asked with Kinds alone
  // (FeedSheet.md, "GIVEN the staged filter changes Kinds") and never with
  // `FeedRankFilter.topic`.
  describe("no topic (round 88)", () => {
    it("round_88_a_kinds_done_asks_the_ranker_with_kinds_alone_and_never_a_topic", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1")], r), meHandler());
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(chip("kinds.commentsChip"));
      done();
      await waitFor(() => expect(r.ranks).toHaveLength(2));
      for (const rank of r.ranks) expect(rank).not.toHaveProperty("topic");
      expect(r.ranks[1]!.kinds).toEqual(["POST", "COMMENT"]);
      expect(trigger()).toHaveTextContent(/^2 kinds$/);
    });
  });

  describe("the four kinds (FeedKinds.md)", () => {
    // ProfileMenu.md:17 — a person card's Mention opens the wizard with the
    // person staged, the profile's own door.
    it("a person card's Mention opens the wizard with the person staged", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), person("u3", "mira")], r));
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, kinds: ["posts", "profiles"] });
      renderFeed();
      fireEvent.click(await screen.findByTestId(byNode("feed.profileCard.menu", "u3")));
      fireEvent.click(screen.getByTestId("feed.menuSheet.mention"));
      expect(push).toHaveBeenCalledWith("/compose?reference=u3");
    });

    // FeedProfileMenu.md:3, :5 (round 36): the card's ⋮ rises as feed.menuSheet
    // and reads Save · Mention · Hide @mira · Report; :13 — Report raises the
    // confirm naming the person, and nothing is sent.
    it("a person card's menu reads save, mention, hide and report as feed.menuSheet rows", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), person("u3", "mira")], r));
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, kinds: ["posts", "profiles"] });
      renderFeed();
      fireEvent.click(await screen.findByTestId(byNode("feed.profileCard.menu", "u3")));
      const sheet = screen.getByTestId("feed.menuSheet") as HTMLDialogElement;
      expect(sheet.open).toBe(true);
      expect(
        within(sheet)
          .getAllByRole("button")
          .map((row) => [row.getAttribute("data-testid"), row.textContent]),
      ).toEqual([
        ["feed.menuSheet.save", "Save"],
        ["feed.menuSheet.mention", "Mention in a new post"],
        ["feed.menuSheet.hide", "Hide @mira"],
        ["feed.menuSheet.report", "Report"],
      ]);
      fireEvent.click(screen.getByTestId("feed.menuSheet.report"));
      expect(await screen.findByTestId("feed-person-u3-menu-report-sheet")).toHaveAccessibleName("Report @mira?");
    });

    // FeedCommentMenu.md:5 — someone else's comment card: Save, Cite, Hide with
    // the comment's author's handle, Cited by, Opinions on this, License terms,
    // Report at the tail, as feed.menuSheet rows.
    it("a comment card's menu reads save, cite, hide, cited by, opinions, license and report", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), comment("k1")], r));
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, kinds: ["posts", "comments"] });
      renderFeed();
      fireEvent.click(await screen.findByTestId(byNode("feed.commentCard.menu", "k1")));
      const sheet = screen.getAllByTestId("feed.menuSheet").find((d) => (d as HTMLDialogElement).open)!;
      expect(
        within(sheet)
          .getAllByRole("button")
          .map((row) => [row.getAttribute("data-testid"), row.textContent]),
      ).toEqual([
        ["feed.menuSheet.save", "Save"],
        ["feed.menuSheet.cite", "Cite in a new post"],
        ["feed.menuSheet.hide", "Hide @tobias"],
        ["feed.menuSheet.citedBy", "Cited by"],
        ["feed.menuSheet.opinions", "Opinions on this"],
        ["feed.menuSheet.license", "License terms"],
        ["feed.menuSheet.report", "Report"],
      ]);
    });

    // THE POINTER DOOR (FeedKinds.md:27, :29; jakob 2026-11-23, seam 405): the
    // head row naming the post is its own link to the post itself — no
    // comment section opened — wearing its registered name; the words open
    // the thread at the comment.
    it("a comment card's pointer opens the post it answers, its words the thread at the comment", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), comment("k1")], r));
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, kinds: ["posts", "comments"] });
      renderFeed();
      const pointer = await screen.findByTestId(byNode("feed.commentCard.target", "k1"));
      expect(pointer.tagName).toBe("A");
      expect(pointer).toHaveAttribute("href", "/posts/p1?from=feed");
      expect(pointer).toHaveAccessibleName("On “The long way home” — @ada");
      expect(screen.getByTestId("feed-comment-k1-link")).toHaveAttribute("href", "/posts/p1?comment=k1&from=feed");
    });

    // FeedCommentMenu.md:7 (round 51 act 2, B1) — Hide from a comment card:
    // that person's rows leave, their posts and comment cards alike, the card
    // the hide was made from among them; the snackbar offers Undo, no confirm.
    it("hide from a comment card takes every row of that person out and offers undo", async () => {
      const r = reads();
      const log = hiddenLog();
      const theirs = post("p2", {
        author: { __typename: "User", id: "u2", handle: "tobias", displayName: moderated("Tobias"), avatar: null },
      });
      server.use(...rankedFeed([post("p1"), comment("k1"), theirs], r), ...hiddenHandlers(log));
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, kinds: ["posts", "comments"] });
      renderFeed();
      fireEvent.click(await screen.findByTestId(byNode("feed.commentCard.menu", "k1")));
      fireEvent.click(screen.getByTestId("feed.menuSheet.hide"));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.queryByTestId(byNode("feed.commentCard", "k1"))).toBeNull();
      expect(screen.queryByTestId(byNode("feed.card", "p2"))).toBeNull();
      expect(screen.getByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
      expect(await screen.findByTestId("feed.snackbar")).toHaveTextContent("@tobias is hidden.");
      await waitFor(() => expect(log.hides).toEqual([{ actor: "u2", at: null }]));
      fireEvent.click(screen.getByTestId("feed.snackbar.action"));
      expect(await screen.findByTestId(byNode("feed.commentCard", "k1"))).toBeInTheDocument();
      await waitFor(() => expect(log.unhides).toEqual(["u2"]));
    });

    it("draws profile and tag cards once their kinds are let in", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), person("u3", "mira"), tag("t1", "saltmaps")], r));
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      expect(screen.queryByTestId(byNode("feed.profileCard"))).toBeNull();
      await openSheet();
      fireEvent.click(chip("kinds.profilesChip"));
      fireEvent.click(chip("kinds.tagsChip"));
      done();
      await waitFor(() => expect(cardIds()).toEqual(["p1", "u3", "t1"]));
      expect(screen.getByTestId(byNode("feed.tagCard", "t1"))).toHaveTextContent("#saltmaps");
      // The other kinds hydrate through their own read; the posts through the feed's.
      expect(r.windows).toContainEqual(["u3", "t1"]);
    });
  });

  // FeedTagShapes.md:19, :21, :29: what the feed's own read (`FeedCards`) hands
  // the tag card of a tag more than three things carry.
  describe("a tag more than three things carry (FeedTagShapes.md)", () => {
    const thing = (id: string, words: string | null) => ({
      __typename: "TaggedContent",
      node: {
        __typename: "Post",
        id,
        title: moderated(null),
        content: { __typename: "ModeratedText", value: words, status: words === null ? "REDACTED" : "NORMAL" },
        attachments: [],
        author: { __typename: "User", id: "u2", handle: "tobias" },
        createdAt: "2026-10-27T10:00:00Z",
      },
    });

    it("reads the tag's count and its newest standing thing, never the three rows' own", async () => {
      const standing = [thing("p11", "Low tide at six"), thing("p12", "Second"), thing("p13", "Third")];
      const gone = [thing("p21", null), thing("p22", null), thing("p23", null)];
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, kinds: ["topics"] });
      server.use(
        ...rankedFeed(
          [
            tag("t1", "saltmaps", { taggedContent: standing, taggedContentCount: 7, newestUnremovedContent: standing[0] }),
            tag("t2", "oldpier", { taggedContent: gone, taggedContentCount: 4, newestUnremovedContent: thing("p24", "Still here") }),
            tag("t3", "millpond", { taggedContent: gone, taggedContentCount: 5 }),
          ],
          reads(),
        ),
      );
      renderFeed();
      expect(await screen.findByTestId(byNode("feed.tagCard.glimpse.by", "t1"))).toHaveTextContent(/^@tobias · and 6 more$/);
      expect(screen.queryByTestId(byNode("feed.tagCard.leftOut", "t2"))).toBeNull();
      expect(screen.getByTestId(byNode("feed.tagCard.glimpse.newest", "t2"))).toHaveTextContent(/^Still here$/);
      expect(screen.getByTestId(byNode("feed.tagCard.glimpse.by", "t2"))).toHaveTextContent(/^@tobias · and 3 more$/);
      expect(screen.getByTestId(byNode("feed.tagCard.leftOut", "t3"))).toHaveTextContent(/^5 removed things aren't shown\.$/);
    });
  });

  // FeedTagShapes.md:23 with :21: the named thing is outside the three rows the
  // card reads, so its cover comes with the read of the named thing itself.
  it("a tag card's row leads with the named thing's cover past three removed ones", async () => {
    const thing = (id: string, cover: string | null) => ({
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
        createdAt: "2026-10-27T10:00:00Z",
      },
    });
    writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, kinds: ["topics"] });
    server.use(
      ...rankedFeed(
        [
          tag("t4", "oldpier", {
            taggedContent: [thing("p41", null), thing("p42", null), thing("p43", null)],
            taggedContentCount: 4,
            newestUnremovedContent: thing("p44", "/media/pier.jpg"),
          }),
        ],
        reads(),
      ),
    );
    renderFeed();
    const row = (await screen.findByTestId(byNode("feed.tagCard.glimpse", "t4"))).firstElementChild!;
    expect(row.children).toHaveLength(3);
    expect(row.firstElementChild!.querySelector("img")?.getAttribute("src")).toBe("/media/pier.jpg");
  });

  describe("restored pages", () => {
    it("come back under the filter they were made under, the trigger reading it", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), post("p2")], r));
      const first = renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(within(sheet()).getByRole("button", { name: "Newest" }));
      done();
      await waitFor(() => expect(cardIds()).toEqual(["p2", "p1"]));
      first.unmount();
      renderFeed();
      expect(await screen.findByTestId(byNode("feed.band.filterTrigger"))).toHaveTextContent(/^Posts · newest$/);
      expect(cardIds()).toEqual(["p2", "p1"]);
      expect(r.ranks).toHaveLength(1);
    });
  });

  describe("a borrowed view (FeedSheet.md, GIVEN the feed borrows a view)", () => {
    it("speaks the borrowed account's people and order, the reader's own words elsewhere", async () => {
      server.use(...rankedFeed([post("p1")], reads()), borrowedView("mira"));
      renderFeed();
      await screen.findByTestId(byNode("feed.borrowedViewBand"));
      await openSheet();
      expect(within(sheet()).getByRole("radio", { name: /^@mira's people/ })).toBeInTheDocument();
      expect(sheet()).toHaveTextContent("Only the people @mira holds an opinion of.");
      // The sheet explains nothing in its sections (seam 314): no Everyone
      // line, no order hint — the "?" carries Ranked / Newest, in the
      // reader's own first person.
      expect(sheet()).not.toHaveTextContent("as far as");
      expect(sheet()).not.toHaveTextContent("Ranked puts");
      expect(within(sheet()).getByRole("checkbox", { name: "Show what you've already seen" })).toBeInTheDocument();
      fireEvent.click(within(sheet()).getByRole("radio", { name: /^@mira's people/ }));
      expect(within(sheet()).getByRole("radiogroup", { name: "Which of @mira's people" })).toBeInTheDocument();
      done();
      await waitFor(() => expect(trigger()).toHaveTextContent(/^Posts · @mira's people$/));
    });
  });

  // Round 25's ruling: the committed filter lasts on the device.
  describe("a committed filter lasts on this device (FeedSheet.md:55-57, SettingsReading.md:33)", () => {
    /** The page load ends: the feed's memory goes, the device's storage stays. */
    function reload(unmount: () => void) {
      unmount();
      forgetFeed();
    }

    // FeedSheet.md:55 ALWAYS a filter committed with Done lasts on this device
    // until the reader changes it, through a reload, a restart and a cold
    // launch alike, and the feed opens with it.
    it(":65 a Done's filter stands through a reload, and the feed opens ranked under it", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), comment("c1")], r));
      const first = renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(chip("kinds.commentsChip"));
      done();
      await waitFor(() => expect(trigger()).toHaveTextContent(/^2 kinds$/));
      reload(first.unmount);
      const before = r.ranks.length;
      renderFeed();
      await waitFor(() => expect(r.ranks.length).toBe(before + 1));
      expect(r.ranks[before]!.kinds).toEqual(["POST", "COMMENT"]);
      expect(trigger()).toHaveTextContent(/^2 kinds$/);
    });

    // FeedSheet.md:57 ALWAYS a filter committed with Done never travels to
    // another device and never changes the reader's saved default in Settings.
    it(":67 the commit never changes the saved default", async () => {
      server.use(...rankedFeed([post("p1"), comment("c1")], reads()));
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(chip("kinds.commentsChip"));
      done();
      await waitFor(() => expect(trigger()).toHaveTextContent(/^2 kinds$/));
      expect(window.localStorage.getItem("cogra.feed.default.acct-1")).toBeNull();
      expect(window.localStorage.getItem("cogra.feed.committed.acct-1")).not.toBeNull();
    });

    // SettingsReading.md:33 ALWAYS a feed opens with the reader's saved default
    // GIVEN no filter committed inside that feed stands on this device — and,
    // one standing, a default saved later does not displace it.
    it("SettingsReading.md:33 the saved default opens a feed with none committed, never over one", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1"), comment("c1"), person("u3", "mira")], r));
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, kinds: ["posts", "profiles"] });
      const first = renderFeed();
      await waitFor(() => expect(r.ranks).toHaveLength(1));
      expect([...(r.ranks[0]!.kinds as string[])].sort()).toEqual(["POST", "USER"]);
      await openSheet();
      fireEvent.click(chip("kinds.commentsChip"));
      done();
      await waitFor(() => expect(r.ranks).toHaveLength(2));
      writeReaderDefault("acct-1", { ...FEED_FILTER_DEFAULT, kinds: ["posts"] });
      reload(first.unmount);
      renderFeed();
      await waitFor(() => expect(r.ranks).toHaveLength(3));
      expect([...(r.ranks[2]!.kinds as string[])].sort()).toEqual(["COMMENT", "POST", "USER"]);
    });

    // FeedNothing.md:7 — Show posts again returns the filter to its default:
    // the committed filter is let go, so a reload follows the default again.
    it("Show posts again lets the committed filter go", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1")], r));
      const first = renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      await openSheet();
      fireEvent.click(chip("kinds.postsChip"));
      done();
      const empty = await screen.findByTestId(byNode("feed.nothing"));
      fireEvent.click(within(empty).getByRole("button", { name: SHOW_POSTS_AGAIN }));
      expect(await screen.findByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
      expect(window.localStorage.getItem("cogra.feed.committed.acct-1")).toBeNull();
      reload(first.unmount);
      renderFeed();
      expect(await screen.findByTestId(byNode("feed.card", "p1"))).toBeInTheDocument();
      expect(trigger()).toHaveTextContent(/^Posts$/);
    });
  });

  describe("the pull", () => {
    it("never refreshes the feed from inside the sheet (FeedSheet.md:81)", async () => {
      const r = reads();
      server.use(...rankedFeed([post("p1")], r));
      renderFeed();
      await screen.findByTestId(byNode("feed.card", "p1"));
      const dialog = await openSheet();
      act(() => {
        fireEvent.pointerDown(dialog, { clientY: 10, pointerType: "touch" });
        fireEvent.pointerMove(dialog, { clientY: 400, pointerType: "touch" });
        fireEvent.pointerUp(dialog, { clientY: 400, pointerType: "touch" });
      });
      expect(r.ranks).toHaveLength(1);
    });
  });
});
