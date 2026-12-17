import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { byNode } from "@/test/data-node";
import { startMswServer } from "@/test/msw";
import { expectLineYieldsHandle, LONG_HANDLE } from "@/test/names";
import { renderWithProviders } from "@/test/providers";
import { stanceHandlers } from "@/test/stance";
import { CarriedSnackbar } from "./carried-snackbar";
import { TagFeedCard, reachesThrough, type TagCardTopic } from "./tag-feed-card";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

beforeEach(() => {
  push.mockClear();
  // The token store persists in localStorage: an earlier test's session must
  // not sign in the next one, or a "guest" is a member in disguise.
  window.localStorage.clear();
});

startMswServer(...stanceHandlers());

const TOPIC: TagCardTopic = {
  id: "t1",
  name: { value: "saltmaps", status: "NORMAL" },
  taggedContent: [
    {
      node: {
        __typename: "Post",
        id: "p1",
        title: { value: null, status: "NORMAL" },
        content: { value: "Low tide at six\nand more", status: "NORMAL" },
        attachments: [],
        author: { id: "u1", handle: "ada" },
        createdAt: new Date().toISOString(),
      },
    },
  ],
};

// `_shared.jsx` `TagFeedCard`, `reachesThrough`; History.md:59.
describe("TagFeedCard", () => {
  it("names one or two people, past two the first and a count, and compresses a long line", () => {
    expect(reachesThrough(["ada"])).toBe("Reaches you through @ada");
    expect(reachesThrough(["ada", "tobias"])).toBe("Reaches you through @ada and @tobias");
    expect(reachesThrough(["ada", "tobias", "mira", "sol"])).toBe("Reaches you through @ada and 3 others");
    expect(reachesThrough(["a-very-long-handle-indeed", "another-long-one"])).toBe(
      "Through @a-very-long-handle-indeed",
    );
  });

  it("stands the why-line only when the tag reaches the reader through someone", () => {
    const { unmount } = renderWithProviders(
      <TagFeedCard topic={TOPIC} from="history" testId="tag" node={{ path: "history.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
    );
    expect(screen.queryByTestId("history.tagCard.through")).toBeNull();
    unmount();
    renderWithProviders(
      <TagFeedCard topic={TOPIC} from="history" through={["ada"]} testId="tag" node={{ path: "history.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
    );
    expect(screen.getByTestId("history.tagCard.through")).toHaveTextContent("Reaches you through @ada");
  });

  it("names an untitled post in the glimpse by its first line, and carries no ⋮", () => {
    renderWithProviders(
      <TagFeedCard topic={TOPIC} from="history" testId="tag" node={{ path: "history.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
    );
    expect(screen.getByTestId("history.tagCard.glimpse.newest")).toHaveTextContent("Low tide at six");
    expect(screen.getByTestId("history.tagCard.glimpse.by")).toHaveTextContent("@ada");
    expect(screen.getByTestId("history.tagCard.mark")).toHaveTextContent("#");
    expect(screen.queryByRole("button", { name: /^More/ })).toBeNull();
  });

  // NamesLong.md:5-7 — the glimpse's by-line is one line; a long handle is
  // the part cut, ` · and N more` keeps its room.
  it("cuts a long handle in the glimpse's by-line and keeps its count", () => {
    const post = (id: string, handle: string) => ({
      node: {
        __typename: "Post" as const,
        id,
        title: { value: null, status: "NORMAL" },
        content: { value: "Low tide at six", status: "NORMAL" },
        attachments: [],
        author: { id: `u-${id}`, handle },
        createdAt: new Date().toISOString(),
      },
    });
    const topic: TagCardTopic = {
      ...TOPIC,
      taggedContent: [post("p1", LONG_HANDLE), post("p2", "ada"), post("p3", "ada")],
    };
    renderWithProviders(
      <TagFeedCard topic={topic} from="history" testId="tag" node={{ path: "history.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
    );
    const by = screen.getByTestId("history.tagCard.glimpse.by");
    expect(by).toHaveTextContent(`@${LONG_HANDLE} · and 2 more`);
    expect(by.className.split(" ")).toEqual(expect.arrayContaining(["min-w-0", "truncate"]));
    expectLineYieldsHandle(by, `@${LONG_HANDLE}`, " · and 2 more");
  });
});

// FeedTagShapes.md:19, :21, :29 (round 87, jakob 2026-12-11): a removed thing
// is never named; the glimpse steps past it, and a tag whose every thing was
// removed reads the count in the glimpse's place, with no age.
describe("TagFeedCard's removed things", () => {
  const thing = (id: string, handle: string, words: string, removed: boolean, hoursAgo: number) => ({
    node: {
      __typename: "Post" as const,
      id,
      title: { value: null, status: removed ? "REDACTED" : "NORMAL" },
      content: { value: removed ? null : words, status: removed ? "REDACTED" : "NORMAL" },
      attachments: [],
      author: { id: `u-${id}`, handle },
      createdAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
    },
  });
  const draw = (taggedContent: TagCardTopic["taggedContent"]) =>
    renderWithProviders(
      <TagFeedCard
        topic={{ ...TOPIC, taggedContent }}
        from="feed"
        testId="tag"
        node={{ path: "feed.tagCard", key: "t1" }}
        onLinkCopied={() => {}}
      />,
    );

  it("steps past a removed newest thing to the newest that stands, still counting the removed", () => {
    draw([thing("p1", "mira", "", true, 1), thing("p2", "ada", "Low tide at six", false, 3)]);
    expect(screen.getByTestId("feed.tagCard.glimpse.newest")).toHaveTextContent(/^Low tide at six$/);
    expect(screen.getByTestId("feed.tagCard.glimpse.by")).toHaveTextContent("@ada · and 1 more");
    expect(screen.queryByText(/Removed by/)).toBeNull();
    expect(screen.getByTestId("feed.tagCard.timestamp")).toHaveTextContent("3h");
  });

  it("reads the count in the glimpse's place, and no age, when every thing was removed", () => {
    draw([thing("p1", "mira", "", true, 1), thing("p2", "ada", "", true, 3)]);
    expect(screen.getByTestId("feed.tagCard.leftOut")).toHaveTextContent(/^2 removed things aren't shown\.$/);
    expect(screen.getByTestId("feed.tagCard.leftOut")).toHaveClass("text-on-surface-variant");
    expect(screen.queryByTestId("feed.tagCard.glimpse")).toBeNull();
    expect(screen.queryByTestId("feed.tagCard.nothing")).toBeNull();
    expect(screen.queryByTestId("feed.tagCard.timestamp")).toBeNull();
  });

  it("reads one removed thing in the singular", () => {
    draw([thing("p1", "mira", "", true, 1)]);
    expect(screen.getByTestId("feed.tagCard.leftOut")).toHaveTextContent(/^1 removed thing isn't shown\.$/);
  });
});

// THE KIND'S OWN ACT IS A DOOR INTO THE COMPOSER (FeedKinds.md:27), and an
// applicant's every such door answers as the bar's New post does
// (ApplicantFeed.md:49: the snackbar reads You can post once you're in. AND
// NEVER the wizard opens).
describe("TagFeedCard's Tag a new post with it", () => {
  function mount(reader: "APPLICANT" | "MEMBER" | null) {
    const store = createTokenStore();
    if (reader !== null) store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
    renderWithProviders(
      <>
        <TagFeedCard topic={TOPIC} from="feed" testId="tag" node={{ path: "feed.tagCard", key: "t1" }} onLinkCopied={() => {}} />
        <CarriedSnackbar />
      </>,
      { store, reader },
    );
    fireEvent.click(screen.getByTestId("feed.tagCard.actionRow.compose"));
  }

  it("an_applicants_tag_act_says_post_once_in_and_opens_no_wizard", () => {
    mount("APPLICANT");
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("You can post once you're in.");
    expect(push).not.toHaveBeenCalled();
  });

  // FeedKinds.md:27 — a member's opens the composer with the tag staged.
  it("a_members_tag_act_opens_the_composer_with_the_tag_staged", () => {
    mount("MEMBER");
    expect(push).toHaveBeenCalledWith("/compose?tag=saltmaps");
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
  });

  // The lock is the applicant's, never the guest's.
  it("a_guests_tag_act_is_never_told_post_once_in", () => {
    mount(null);
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
  });

  // FeedTagShapes.md:31, GuestGate.md:3 — a guest's tap on the compose glyph
  // opens the ask over the feed AND NEVER the reader is bounced to another
  // screen (no /compose, so no /login after it).
  it("a_guests_compose_glyph_opens_the_guest_gate_over_the_feed", () => {
    mount(null);
    const ask = screen.getByTestId("join-prompt");
    expect(ask).toHaveTextContent("Join the conversation");
    expect(ask).toHaveTextContent("Posting and profiles need an account.");
    expect(push).not.toHaveBeenCalled();
  });

  // Keep browsing closes the ask and the read stands where it was (GuestGate.md).
  it("keep_browsing_closes_the_guest_gate_and_stays", () => {
    mount(null);
    fireEvent.click(screen.getByTestId("join-prompt-dismiss"));
    expect(screen.queryByTestId("join-prompt")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  // FeedTagShapes.md:31's other half — the card's face, the shared control.
  it("a_guests_tap_on_the_tag_cards_face_opens_the_guest_gate", async () => {
    renderWithProviders(
      <TagFeedCard topic={TOPIC} from="feed" testId="tag" node={{ path: "feed.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
      { reader: null },
    );
    // The face's own gesture, as `stance-control.test.tsx` drives it.
    const face = await screen.findByTestId("feed.tagCard.actionRow.stance.anchor");
    await act(async () => {
      fireEvent.pointerDown(face, { pointerId: 9, clientX: 0, clientY: 0 });
      fireEvent.pointerUp(face, { pointerId: 9 });
      fireEvent.click(face);
    });
    expect(await screen.findByTestId("join-prompt")).toHaveTextContent("Join the conversation");
    expect(push).not.toHaveBeenCalled();
  });
});

// `feed.tagCard.leftOut` is registered on FeedTagShapes and, since round 88
// lane E, `history.tagCard.leftOut` on HistorySearch; another host keeps the glimpse.
describe("TagFeedCard's leftOut by host", () => {
  const removedPost = {
    node: {
      __typename: "Post" as const,
      id: "p9",
      title: { value: null, status: "REDACTED" },
      content: { value: null, status: "REDACTED" },
      attachments: [],
      author: { id: "u-9", handle: "mira" },
      createdAt: new Date(Date.now() - 3_600_000).toISOString(),
    },
  };

  it("wears the registered feed.tagCard.leftOut on the feed", () => {
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    expect(Object.keys(registry.screens.FeedTagShapes!.nodes)).toContain("feed.tagCard.leftOut");
    renderWithProviders(
      <TagFeedCard topic={{ ...TOPIC, taggedContent: [removedPost] }} from="feed" testId="tag" node={{ path: "feed.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
    );
    expect(screen.getByTestId("feed.tagCard.leftOut")).toHaveTextContent(/^1 removed thing isn't shown\.$/);
  });

  // HistorySearch.md:51 (round 88 lane E, jakob 2026-12-16, point 6): the seen
  // tag whose every tagged thing was removed keeps its card, and
  // history.tagCard.leftOut reads the count in the glimpse's place, in the
  // quiet register, keyed by the tag's id as the registry keys it.
  it("wears the registered history.tagCard.leftOut on History, as the feed's reads", () => {
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    expect(Object.keys(registry.screens.HistorySearch!.nodes)).toContain("history.tagCard.leftOut");
    renderWithProviders(
      <TagFeedCard topic={{ ...TOPIC, taggedContent: [removedPost, removedPost] }} from="history" testId="tag" node={{ path: "history.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
    );
    const line = screen.getByTestId(byNode("history.tagCard.leftOut", "t1"));
    expect(line).toHaveTextContent(/^2 removed things aren't shown\.$/);
    expect(line).toHaveClass("text-on-surface-variant");
    expect(screen.queryByTestId(byNode("history.tagCard.glimpse.newest", "t1"))).toBeNull();
  });

  // History.md:169: the card keeps its why-line beside the leftOut line.
  it("keeps the why-line beside history.tagCard.leftOut", () => {
    renderWithProviders(
      <TagFeedCard topic={{ ...TOPIC, taggedContent: [removedPost] }} from="history" through={["ada"]} testId="tag" node={{ path: "history.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
    );
    expect(screen.getByTestId(byNode("history.tagCard.through", "t1"))).toHaveTextContent("Reaches you through @ada");
    expect(screen.getByTestId(byNode("history.tagCard.leftOut", "t1"))).toHaveTextContent(/^1 removed thing isn't shown\.$/);
  });

  it("keeps the glimpse on a host the law draws no leftOut for", () => {
    renderWithProviders(
      <TagFeedCard topic={{ ...TOPIC, taggedContent: [removedPost] }} from="saved" testId="tag" node={{ path: "saved.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
    );
    expect(screen.queryByTestId(byNode("saved.tagCard.leftOut", "t1"))).toBeNull();
  });
});
