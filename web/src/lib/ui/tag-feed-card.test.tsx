import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTokenStore } from "@/lib/session/token-store";
import { byNode } from "@/test/data-node";
import { startMswServer } from "@/test/msw";
import { expectLineYieldsHandle, LONG_HANDLE } from "@/test/names";
import { renderWithProviders } from "@/test/providers";
import { stanceHandlers } from "@/test/stance";
import { CarriedSnackbar } from "./carried-snackbar";
import { NodeMark } from "./node-mark";
import { TagFeedCard, reachesThrough } from "./tag-feed-card";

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

/** A tagged thing as the mocked server serves it, in the list and as the newest that still stands. */
type Row = {
  readonly node: {
    readonly __typename: "Post";
    readonly id: string;
    readonly title: { readonly value: string | null; readonly status: string };
    readonly content: { readonly value: string | null; readonly status: string };
    readonly attachments: readonly { readonly url: string; readonly status: string; readonly mimeType: string }[];
    readonly author: { readonly id: string; readonly handle: string };
    readonly createdAt: string;
  };
};

/**
 * What the server says of a tag carried by `things`, newest first: its first
 * three rows, how many there are, and the newest that was not removed.
 */
const carriedBy = (things: readonly Row[]) => ({
  taggedContent: things.slice(0, 3),
  taggedContentCount: things.length,
  newestUnremovedContent: things.find(({ node }) => node.content.status !== "REDACTED") ?? null,
});

const TOPIC = {
  id: "t1",
  name: { value: "saltmaps", status: "NORMAL" },
  ...carriedBy([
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
  ]),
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
        attachments: [] as const,
        author: { id: `u-${id}`, handle },
        createdAt: new Date().toISOString(),
      },
    });
    const topic = {
      ...TOPIC,
      ...carriedBy([post("p1", LONG_HANDLE), post("p2", "ada"), post("p3", "ada")]),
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
      attachments: [] as const,
      author: { id: `u-${id}`, handle },
      createdAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
    },
  });
  const draw = (things: readonly Row[]) =>
    renderWithProviders(
      <TagFeedCard
        topic={{ ...TOPIC, ...carriedBy(things) }}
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

// A tag more than three things carry: the card reads the server's count and
// the newest thing that still stands, never the three rows its marks are drawn
// from. The feed's lines are FeedTagShapes.md's; History's card reads as the
// feed's (History.md:169, HistorySearch.md:49, :51).
describe.each(["feed", "history"] as const)("TagFeedCard's count past its three marks, on %s", (host) => {
  const at = (path: string) => `${host}.tagCard.${path}`;
  const thing = (index: number, removed: boolean): Row => ({
    node: {
      __typename: "Post",
      id: `p${index}`,
      title: { value: null, status: removed ? "REDACTED" : "NORMAL" },
      content: { value: removed ? null : `Low tide, note ${index}`, status: removed ? "REDACTED" : "NORMAL" },
      attachments: [],
      author: { id: `u${index}`, handle: `walker-${index}` },
      createdAt: new Date(Date.now() - index * 3_600_000).toISOString(),
    },
  });
  /** Things newest first, the first `removed` of them removed. */
  const things = (count: number, removed = 0) =>
    Array.from({ length: count }, (_, i) => thing(i + 1, i < removed));
  const draw = (facts: ReturnType<typeof carriedBy>) =>
    renderWithProviders(
      <TagFeedCard
        topic={{ ...TOPIC, ...facts }}
        from={host}
        testId="tag"
        node={{ path: `${host}.tagCard`, key: "t1" }}
        onLinkCopied={() => {}}
      />,
    );

  // FeedTagShapes.md:19: "ALWAYS the glimpse's how-many-more counts the things
  // carrying the tag beside the newest one, removed things included, their
  // content redacted but the things still there".
  it("counts all seven things beside the newest, and still draws three marks", () => {
    draw(carriedBy(things(7)));
    expect(screen.getByTestId(at("glimpse.newest"))).toHaveTextContent(/^Low tide, note 1$/);
    expect(screen.getByTestId(at("glimpse.by"))).toHaveTextContent(/^@walker-1 · and 6 more$/);
    expect(screen.getByTestId(at("glimpse")).firstElementChild!.children).toHaveLength(3);
  });

  // FeedTagShapes.md:15: "ALWAYS feed.tagCard's glimpse line reads the newest
  // thing's author alone GIVEN one thing carries the tag".
  it("reads the author alone when one thing carries the tag", () => {
    draw(carriedBy(things(1)));
    expect(screen.getByTestId(at("glimpse.by"))).toHaveTextContent(/^@walker-1$/);
  });

  // FeedTagShapes.md:21: "ALWAYS feed.tagCard's glimpse names the newest thing
  // carrying the tag that still stands, stepping past a removed one, and never
  // names a removed thing GIVEN the newest thing carrying it was removed and a
  // thing carrying it still stands".
  it("names an older thing that still stands past three removed ones", () => {
    draw(carriedBy(things(5, 3)));
    expect(screen.queryByTestId(at("leftOut"))).toBeNull();
    expect(screen.getByTestId(at("glimpse.newest"))).toHaveTextContent(/^Low tide, note 4$/);
    expect(screen.getByTestId(at("glimpse.by"))).toHaveTextContent(/^@walker-4 · and 4 more$/);
    expect(screen.getByTestId(at("timestamp"))).toHaveTextContent(/^4h$/);
  });

  // FeedTagShapes.md:29: "reading {n} removed things aren't shown., in the
  // singular 1 removed thing isn't shown., in the glimpse's place in the quiet
  // register, its number the count, names no removed thing, and shows no age".
  it.each([
    [5, "5 removed things aren't shown."],
    [1, "1 removed thing isn't shown."],
  ])("reads the count when all %i things were removed", (count, line) => {
    draw(carriedBy(things(count, count)));
    expect(screen.getByTestId(at("leftOut")).textContent).toBe(line);
    expect(screen.queryByTestId(at("glimpse"))).toBeNull();
    expect(screen.queryByTestId(at("timestamp"))).toBeNull();
  });

  // FeedTagShapes.md:27, HistorySearch.md:49: a tag nothing carries.
  it("reads the quiet line and no age when nothing carries the tag", () => {
    draw(carriedBy([]));
    expect(screen.getByTestId(at("nothing"))).toHaveTextContent(/^Nothing carries this tag right now\.$/);
    expect(screen.queryByTestId(at("timestamp"))).toBeNull();
  });

  // A profile carries a tag only by a record made outside CoGra, and no rule
  // line says how the card names one. It stands, and names nobody.
  it("stands without naming a profile that carries the tag", () => {
    const profile = { node: { __typename: "User" as const } };
    renderWithProviders(
      <TagFeedCard
        topic={{ ...TOPIC, taggedContent: [profile], taggedContentCount: 1, newestUnremovedContent: profile }}
        from={host}
        testId="tag"
        node={{ path: `${host}.tagCard`, key: "t1" }}
        onLinkCopied={() => {}}
      />,
    );
    expect(screen.getByTestId(at("name"))).toHaveTextContent("#saltmaps");
    expect(screen.getByTestId(at("nothing"))).toBeInTheDocument();
    expect(screen.queryByTestId(at("leftOut"))).toBeNull();
    expect(screen.queryByTestId(at("glimpse"))).toBeNull();
  });
});

// FeedTagShapes.md:23, "ALWAYS feed.tagCard's glimpse leads with the newest
// thing's cover GIVEN the newest is a picture post", read with :21, whose newest
// is the newest thing that still stands: the named thing's mark is the first.
describe.each(["feed", "history"] as const)("TagFeedCard's leading mark, on %s", (host) => {
  /** A picture post, its cover named after it; a removed one keeps none. */
  const picture = (id: string, removed = false): Row => ({
    node: {
      __typename: "Post",
      id,
      title: { value: removed ? null : `Title ${id}`, status: removed ? "REDACTED" : "NORMAL" },
      content: { value: null, status: removed ? "REDACTED" : "NORMAL" },
      attachments: removed ? [] : [{ url: `/media/${id}.jpg`, status: "NORMAL", mimeType: "image/jpeg" }],
      author: { id: `u-${id}`, handle: "ada" },
      createdAt: new Date().toISOString(),
    },
  });
  const draw = (things: readonly Row[]) =>
    renderWithProviders(
      <TagFeedCard
        topic={{ ...TOPIC, ...carriedBy(things) }}
        from={host}
        testId="tag"
        node={{ path: `${host}.tagCard`, key: "t1" }}
        onLinkCopied={() => {}}
      />,
    );
  const row = () => screen.getByTestId(`${host}.tagCard.glimpse`).firstElementChild!;
  /** The row's marks in order: a cover by its address, a removed thing's empty tile as "removed". */
  const marks = () =>
    [...row().children].map((tile) =>
      tile.childNodes.length === 0 ? "removed" : tile.querySelector("img")?.getAttribute("src"),
    );
  const named = () => screen.getByTestId(`${host}.tagCard.glimpse.newest`).textContent;

  it("is the named thing's where the newest was removed", () => {
    draw([picture("a", true), picture("b"), picture("c")]);
    expect(named()).toBe("Title b");
    expect(marks()).toEqual(["/media/b.jpg", "removed", "/media/c.jpg"]);
  });

  it("is the named thing's where only the third still stands", () => {
    draw([picture("a", true), picture("b", true), picture("c")]);
    expect(named()).toBe("Title c");
    expect(marks()).toEqual(["/media/c.jpg", "removed", "removed"]);
  });

  it("is the named thing's where the three newest were removed, and three marks stand", () => {
    draw([picture("a", true), picture("b", true), picture("c", true), picture("d"), picture("e")]);
    expect(named()).toBe("Title d");
    expect(marks()).toEqual(["/media/d.jpg", "removed", "removed"]);
  });

  it("leaves the row to the character where the newest still stands", () => {
    draw([picture("a"), picture("b", true), picture("c")]);
    const drawn = row().outerHTML;
    const { container } = render(
      <span className="flex flex-none gap-1">
        <NodeMark kind="post" src="/media/a.jpg" />
        <NodeMark kind="post" src={null} redacted />
        <NodeMark kind="post" src="/media/c.jpg" />
      </span>,
    );
    expect(drawn).toBe(container.innerHTML);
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
      fireEvent.pointerDown(face, { pointerId: 1, clientX: 0, clientY: 0 });
      fireEvent.pointerUp(face, { pointerId: 1 });
      fireEvent.click(face);
    });
    expect(await screen.findByTestId("join-prompt")).toHaveTextContent("Join the conversation");
    expect(push).not.toHaveBeenCalled();
  });
});

// `feed.tagCard.leftOut` is registered on FeedTagShapes and, since round 88
// lane E, `history.tagCard.leftOut` on HistorySearch.
describe("TagFeedCard's leftOut by host", () => {
  const removedPost = {
    node: {
      __typename: "Post" as const,
      id: "p9",
      title: { value: null, status: "REDACTED" },
      content: { value: null, status: "REDACTED" },
      attachments: [] as const,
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
      <TagFeedCard topic={{ ...TOPIC, ...carriedBy([removedPost]) }} from="feed" testId="tag" node={{ path: "feed.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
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
      <TagFeedCard topic={{ ...TOPIC, ...carriedBy([removedPost, removedPost]) }} from="history" testId="tag" node={{ path: "history.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
    );
    const line = screen.getByTestId(byNode("history.tagCard.leftOut", "t1"));
    expect(line).toHaveTextContent(/^2 removed things aren't shown\.$/);
    expect(line).toHaveClass("text-on-surface-variant");
    expect(screen.queryByTestId(byNode("history.tagCard.glimpse.newest", "t1"))).toBeNull();
  });

  // History.md:169: the card keeps its why-line beside the leftOut line.
  it("keeps the why-line beside history.tagCard.leftOut", () => {
    renderWithProviders(
      <TagFeedCard topic={{ ...TOPIC, ...carriedBy([removedPost]) }} from="history" through={["ada"]} testId="tag" node={{ path: "history.tagCard", key: "t1" }} onLinkCopied={() => {}} />,
    );
    expect(screen.getByTestId(byNode("history.tagCard.through", "t1"))).toHaveTextContent("Reaches you through @ada");
    expect(screen.getByTestId(byNode("history.tagCard.leftOut", "t1"))).toHaveTextContent(/^1 removed thing isn't shown\.$/);
  });
});
