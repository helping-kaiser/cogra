import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RefsSheet, type TopicClaimNode } from "./refs-sheet";
import type { ReferenceClaimNode } from "@/lib/references/claims";

function topic(
  name: string,
  relevance: number,
  confidence: number,
  pending = false,
): TopicClaimNode {
  return { hashtag: { name: { value: name } }, relevance, confidence, pending };
}

function reference(
  targetId: string,
  relevance: number,
  support: number,
  target: ReferenceClaimNode["target"],
  pending = false,
): ReferenceClaimNode {
  return {
    targetId,
    relevance,
    support,
    withdrawalCost: 1,
    rawRelevance: relevance,
    rawSupport: support,
    pending,
    target,
  };
}

/** The board's own two tag rows (`RefsSheet.jsx:44-45`). */
const TAGS = [topic("photography", 0.4, 0.9), topic("coastroad", 0.1, 1, true)];

/** The three reference kinds the contract's union can type today. */
const REFERENCES = [
  reference("l1-mira", 0.1, 0.1, {
    __typename: "User",
    id: "u1",
    handle: "mira",
    displayName: { value: "Mira Voss" },
  }),
  reference("l1-salt", 0.55, 0.2, {
    __typename: "Post",
    id: "p1",
    title: { value: "Salt maps of the coast road" },
    author: { handle: "sol" },
  }),
  reference(
    "l1-bend",
    0.1,
    0.1,
    {
      __typename: "Comment",
      id: "c1",
      content: { value: "That stretch after the second bend…" },
      author: { handle: "ada" },
      post: { id: "p1" },
    } as ReferenceClaimNode["target"],
    true,
  ),
];

function open(props: Partial<Parameters<typeof RefsSheet>[0]> = {}) {
  return render(
    <RefsSheet
      open
      onClose={vi.fn()}
      topics={TAGS}
      references={REFERENCES}
      count={props.references?.length ?? REFERENCES.length}
      {...props}
    />,
  );
}

describe("RefsSheet", () => {
  it("is the sheet the board titles, with both groups named", () => {
    open();
    expect(screen.getByTestId("refs-sheet")).toHaveAttribute(
      "aria-label",
      "Tags & references",
    );
    expect(screen.getByText("Tags")).toBeInTheDocument();
    expect(screen.getByText("References")).toBeInTheDocument();
  });

  it("writes a tag's pair unsigned on its second axis", () => {
    open();
    // Confidence is census-bounded to [0, 1], so a `+` on it would advertise
    // a pole that does not exist (`StanceReadout.jsx:329-340`).
    expect(screen.getByTestId("refs-sheet-topic-photography-pair")).toHaveTextContent(
      "🔗+0.40 / 0.90",
    );
  });

  it("writes a citation's pair signed on both axes", () => {
    open();
    // The two shapes differ so a reader can tell the families apart at a glance.
    expect(screen.getByTestId("refs-sheet-reference-l1-salt-pair")).toHaveTextContent(
      "😊+0.55 / +0.20",
    );
    expect(screen.getByTestId("refs-sheet-reference-l1-mira-pair")).toHaveTextContent(
      "🙂+0.10 / +0.10",
    );
  });

  it("speaks every hidden number, since a glyph cannot", () => {
    open();
    expect(
      screen.getByText("definitely linked, relevance +0.40, confidence 0.90"),
    ).toBeInTheDocument();
    expect(screen.getByText("relevance +0.55, support +0.20")).toBeInTheDocument();
  });

  it("marks a settling act in both families, on the pair and not the name", () => {
    open();
    // A settling tag and a settling citation are the same fact about two
    // families (`RefsSheet.jsx:17-23`).
    expect(screen.getByTestId("refs-sheet-topic-coastroad-pair-pending")).toHaveTextContent(
      "Still settling",
    );
    expect(screen.getByTestId("refs-sheet-reference-l1-bend-pair-pending")).toHaveTextContent(
      "Still settling",
    );
    expect(
      screen.queryByTestId("refs-sheet-topic-photography-pair-pending"),
    ).toBeNull();
  });

  it("sends a tag row to the tag's page", () => {
    open();
    expect(screen.getByRole("link", { name: /photography/ })).toHaveAttribute(
      "href",
      "/topics/photography",
    );
  });

  // TagPage.md:35: "… Back to the post from a post's tags-and-references sheet".
  it("hands the tag's page the origin the sheet was given", () => {
    open({ from: "post:p1:saved" });
    expect(screen.getByRole("link", { name: /photography/ })).toHaveAttribute(
      "href",
      "/topics/photography?from=post%3Ap1%3Asaved",
    );
  });

  // THE SHEET IS THE DOOR, NOT THE DESTINATION. Its opener remembers that it
  // was raised, so a row that navigated with the sheet still open left Back
  // restoring the surface AND the sheet over it — a trap with no way out but
  // a second Back.
  it("drops itself as a row is followed, so Back lands on the surface behind", () => {
    const onClose = vi.fn();
    open({ onClose });
    fireEvent.click(screen.getByRole("link", { name: /photography/ }));
    expect(onClose).toHaveBeenCalled();
  });

  it("drops itself as a reference row is followed", () => {
    const onClose = vi.fn();
    open({ onClose });
    fireEvent.click(screen.getByRole("link", { name: /@mira/ }));
    expect(onClose).toHaveBeenCalled();
  });

  // ProfileOther.md:73: "… Back to the post from a post's … references".
  it("hands a person's profile the origin the sheet was given", () => {
    open({ from: "post:p1" });
    expect(screen.getByRole("link", { name: /@mira/ })).toHaveAttribute("href", "/u/mira?from=post%3Ap1");
  });

  it("sends a reference row to the node it points at", () => {
    open();
    // A mention reads as the handle, which is what the chip already calls it.
    expect(screen.getByRole("link", { name: /@mira/ })).toHaveAttribute("href", "/u/mira");
    // A comment opens in its thread, landed on it (RefsSheet.md:29).
    expect(
      screen.getByRole("link", { name: /second bend/ }),
    ).toHaveAttribute("href", "/posts/p1?comment=c1");
  });

  it("counts a citation it cannot type, and leaves it pointing nowhere", () => {
    // THE COUNT IS THE LIST'S LENGTH: a claim whose far end this instance
    // carries no display row for still stands as a substrate fact, so it
    // still gets a row — named by its L1 identifier.
    open({ topics: [], references: [reference("l1-unknown", 0.1, 0.1, null)] });
    expect(screen.getByTestId("refs-sheet-reference-l1-unknown")).toHaveTextContent(
      "l1-unknown",
    );
    expect(screen.queryByRole("link", { name: /l1-unknown/ })).toBeNull();
  });

  // RefsSheet.md:11: "a reference row reads Removed by its author in the
  // name's place, its mark's tile empty, and stays a door GIVEN the post or
  // comment it points at was removed"; :13 gives the platform's line where a
  // passed proposal or CoGra removed it. :31 opens the removed post's page,
  // :33 the thread landed at the removed comment's place.
  it.each([
    ["a post its author removed", "Post", "AUTHOR", "Removed by its author"],
    ["a deleted account's swept post", "Post", "ACCOUNT", "Removed by its author"],
    ["a removed comment", "Comment", "AUTHOR", "Removed by its author"],
    ["a swept comment", "Comment", "ACCOUNT", "Removed by its author"],
    ["a post CoGra removed", "Post", "PLATFORM", "Removed under the platform's rules"],
    ["a comment CoGra removed", "Comment", "PLATFORM", "Removed under the platform's rules"],
    ["a post a passed proposal removed", "Post", "MODERATION", "Removed under the platform's rules"],
    ["a comment a passed proposal removed", "Comment", "MODERATION", "Removed under the platform's rules"],
  ])("reads the removal mark for %s, its tile empty, the row still its door", (_, typename, by, line) => {
    const onClose = vi.fn();
    const removed = {
      __typename: typename,
      id: "gone-1",
      title: { value: "The tide tables" },
      content: { value: "What the tide left" },
      author: { handle: "sol" },
      post: { id: "p1" },
      removal: { by },
    } as ReferenceClaimNode["target"];
    const { unmount } = open({ onClose, topics: [], references: [reference("l1-gone", 0.3, 0.2, removed)] });
    const row = screen.getByTestId("refs-sheet-reference-l1-gone");
    expect(row).toHaveTextContent(line);
    expect(row).not.toHaveTextContent(
      line === "Removed by its author" ? "Removed under the platform's rules" : "Removed by its author",
    );
    expect(row).not.toHaveTextContent("The tide tables");
    expect(row).not.toHaveTextContent("What the tide left");
    expect(row).not.toHaveTextContent("@sol");
    // The mark in the system's voice, the tile kept and empty.
    expect(screen.getByText(line)).toHaveClass("text-on-surface-variant");
    const mark = row.firstElementChild;
    expect(mark).toHaveAttribute("aria-hidden", "true");
    expect(mark?.textContent).toBe("");
    // The pair it signs still stands.
    expect(screen.getByTestId("refs-sheet-reference-l1-gone-pair")).toHaveTextContent("+0.30 / +0.20");
    // The door, heard as the mark and the kind, dropping the sheet it stood on.
    expect(row).toHaveAccessibleName(new RegExp(`^${line} ?${typename}`));
    expect(row).toHaveAttribute("href", typename === "Post" ? "/posts/gone-1" : "/posts/p1?comment=gone-1");
    fireEvent.click(row);
    expect(onClose).toHaveBeenCalled();
    unmount();
    open({ topics: [], references: [reference("l1-gone", 0.3, 0.2, removed)], citedPostFrom: "post:p7:saved" });
    expect(screen.getByTestId("refs-sheet-reference-l1-gone")).toHaveAttribute(
      "href",
      typename === "Post"
        ? "/posts/gone-1?from=post%3Ap7%3Asaved"
        : "/posts/p1?comment=gone-1&from=post%3Ap7%3Asaved",
    );
  });

  it("keeps a live target's name in the name's voice", () => {
    open({ topics: [] });
    // The row's own on-surface voice (`ReferenceRow`), never the quiet one.
    const name = screen.getByText("@sol: Salt maps of the coast road");
    expect(name).not.toHaveClass("text-on-surface-variant");
    expect(screen.getByTestId("refs-sheet-reference-l1-salt")).toHaveClass("text-on-surface");
  });

  // RefsSheet.jsx draws every row as the master's `ReferenceRow`: mark, name
  // and pair on one 48px line, the kind carried in words for the ear only.
  it("draws each row as the master's one-line row, the kind heard and not drawn", () => {
    open({ topics: [] });
    const row = screen.getByTestId("refs-sheet-reference-l1-mira");
    expect(row).toHaveClass("min-h-12", "px-6", "py-1", "gap-3");
    expect(screen.getByText("Mention")).toHaveClass("sr-only");
  });

  it("names its rows by the board's paths where it is registered", () => {
    open({ node: { path: "postDetail.refsSheet" } });
    expect(screen.getByTestId("postDetail.refsSheet")).toBeInTheDocument();
    const tag = screen.getAllByTestId("postDetail.refsSheet.tag");
    expect(tag.map((row) => row.getAttribute("data-testid-key"))).toEqual(["photography", "coastroad"]);
    const references = screen.getAllByTestId("postDetail.refsSheet.reference");
    expect(references.map((row) => row.getAttribute("data-testid-key"))).toEqual(["1", "2", "3"]);
    expect(screen.getAllByTestId("postDetail.refsSheet.reference.value")).toHaveLength(3);
  });

  it("draws no caption over a group with nothing in it", () => {
    open({ references: [] });
    expect(screen.getByText("Tags")).toBeInTheDocument();
    expect(screen.queryByText("References")).toBeNull();
  });
});

// THE ROWS ARE READ AS THE SHEET RISES (a card carries the count only), and the
// wait is the house ladder (readme §4, *Loading*; seam 431): nothing under 200ms,
// then Loading… where the rows go; a read with no answer says the house line
// over Retry. The tags are the card's already and never wait.
describe("RefsSheet while its rows are read", () => {
  afterEach(() => vi.useRealTimers());

  it("shows nothing for the first 200ms, then Loading… in the rows' place", () => {
    vi.useFakeTimers();
    open({ references: null, count: 3 });
    expect(screen.getByText("Tags")).toBeInTheDocument();
    expect(screen.queryByTestId("refs-sheet-loading")).toBeNull();
    act(() => void vi.advanceTimersByTime(199));
    expect(screen.queryByTestId("refs-sheet-loading")).toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    const loading = screen.getByTestId("refs-sheet-loading");
    expect(loading).toHaveTextContent("Loading…");
    expect(loading).toHaveAttribute("role", "status");
    expect(screen.getByTestId("refs-sheet-rows-place")).toContainElement(loading);
  });

  // jakob 2026-11-30 (seam 513 item 6): the sheet opens at its FINAL height
  // from the card's count and never grows. The group's caption and its rows'
  // place stand from the first frame, the place as tall as the count's rows —
  // each row `min-h-12`, 3rem, the master's touch-target height.
  it("opens at its final height: the caption and the count's rows' place stand from the first frame", () => {
    vi.useFakeTimers();
    open({ references: null, count: 3 });
    expect(screen.getByText("References")).toBeInTheDocument();
    expect(screen.getByTestId("refs-sheet-rows-place").style.minHeight).toBe("9rem");
    act(() => void vi.advanceTimersByTime(300));
    expect(screen.getByTestId("refs-sheet-rows-place").style.minHeight).toBe("9rem");
  });

  it("gives the place to exactly the count's rows, each a row's height, when they arrive", () => {
    vi.useFakeTimers();
    const { rerender } = open({ references: null, count: 3 });
    act(() => void vi.advanceTimersByTime(300));
    rerender(<RefsSheet open onClose={vi.fn()} topics={TAGS} count={3} references={REFERENCES} />);
    expect(screen.queryByTestId("refs-sheet-loading")).toBeNull();
    expect(screen.queryByTestId("refs-sheet-rows-place")).toBeNull();
    expect(screen.getByText("References")).toBeInTheDocument();
    for (const id of ["l1-mira", "l1-salt", "l1-bend"]) {
      expect(screen.getByTestId(`refs-sheet-reference-${id}`)).toHaveClass("min-h-12");
    }
  });

  it("holds no place and no caption when the card counts no references", () => {
    open({ references: null, count: 0 });
    expect(screen.queryByTestId("refs-sheet-rows-place")).not.toBeInTheDocument();
    expect(screen.queryByText("References")).toBeNull();
  });

  // RefsSheet.md:37, CommentRefsSheet.md:19 WHEN the rows do not arrive ->
  // postDetail.refsSheet.fault ... reading Can't reach the server — references
  // can't load right now. over postDetail.refsSheet.fault.retry, outlined.
  it("says the references' line over an outlined Retry in the rows' place when the read got no answer", () => {
    const law = "Can't reach the server — references can't load right now.";
    for (const board of ["RefsSheet", "CommentRefsSheet"]) {
      expect(
        readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "behavior", `${board}.md`), "utf8"),
      ).toContain(`reading ${law} over postDetail.refsSheet.fault.retry, outlined`);
    }
    const onRetry = vi.fn();
    open({ references: null, count: 2, failed: true, onRetry, node: { path: "postDetail.refsSheet" } });
    const fault = screen.getByTestId("postDetail.refsSheet.fault");
    expect(fault).toHaveTextContent(law);
    expect(fault.className).toContain("flex-col");
    const retry = screen.getByTestId("postDetail.refsSheet.fault.retry");
    expect(fault).toContainElement(retry);
    expect(retry.className).toContain("border-outline");
    expect(screen.getByTestId("refs-sheet-rows-place")).toContainElement(fault);
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("keeps its legacy ids on the fault when the sheet wears no node", () => {
    const onRetry = vi.fn();
    open({ references: null, count: 2, failed: true, onRetry });
    expect(screen.getByTestId("refs-sheet-error")).toHaveTextContent(
      "Can't reach the server — references can't load right now.",
    );
    expect(screen.getByTestId("refs-sheet-rows-place")).toContainElement(screen.getByTestId("refs-sheet-error"));
    expect(screen.getByTestId("refs-sheet-rows-place").style.minHeight).toBe("6rem");
    expect(screen.queryByTestId("refs-sheet-loading")).toBeNull();
    fireEvent.click(screen.getByTestId("refs-sheet-retry"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

// PostDetail.md:75 (round 87, jakob 2026-12-11, 2026-12-15): raised over a
// comment in the thread, a cited post's door carries the comments origin, so
// its back arrow reads `Back to the comments`; otherwise the door stays plain.
describe("RefsSheet over a comment", () => {
  it("carries the comments origin on a cited post's door, and a person's keeps its own", () => {
    const from = "comments:p-host:c-1";
    open({ topics: [], from, citedPostFrom: from });
    const post = screen.getByTestId("refs-sheet-reference-l1-salt");
    expect(post.closest("a") ?? post).toHaveAttribute("href", `/posts/p1?from=${encodeURIComponent(from)}`);
    const person = screen.getByTestId("refs-sheet-reference-l1-mira");
    expect(person.closest("a") ?? person).toHaveAttribute("href", `/u/mira?from=${encodeURIComponent(from)}`);
  });

  it("leaves a cited post's door plain when no comment raised it", () => {
    open({ topics: [] });
    const post = screen.getByTestId("refs-sheet-reference-l1-salt");
    expect(post.closest("a") ?? post).toHaveAttribute("href", "/posts/p1");
  });
});
