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
      target: { __typename: "Post", id: "p1" },
    },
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
    // A comment has no permalink, so it opens the post carrying it.
    expect(
      screen.getByRole("link", { name: /second bend/ }),
    ).toHaveAttribute("href", "/posts/p1");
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
  // name's place, its mark's tile empty, and opens nothing GIVEN the post or
  // comment it points at was removed, a deleted account's swept one included".
  // A passed proposal's removal reads the platform's line in the same place
  // (copy-voice, *Two removal marks, never interchangeable*; seam 546).
  it.each([
    ["a post its author removed", "Post", "AUTHOR", "Removed by its author"],
    ["a deleted account's swept post", "Post", "ACCOUNT", "Removed by its author"],
    ["a removed comment", "Comment", "AUTHOR", "Removed by its author"],
    ["a swept comment", "Comment", "ACCOUNT", "Removed by its author"],
    ["a post a passed proposal removed", "Post", "MODERATION", "Removed under the platform's rules"],
    ["a comment a passed proposal removed", "Comment", "MODERATION", "Removed under the platform's rules"],
  ])("reads the removal mark for %s, its tile empty, opening nothing", (_, typename, by, line) => {
    open({
      topics: [],
      references: [
        reference("l1-gone", 0.3, 0.2, {
          __typename: typename,
          id: "gone-1",
          title: { value: "The tide tables" },
          content: { value: "What the tide left" },
          author: { handle: "sol" },
          target: { __typename: "Post", id: "p1" },
          removal: { by },
        }),
      ],
    });
    const row = screen.getByTestId("refs-sheet-reference-l1-gone");
    expect(row).toHaveTextContent(line);
    expect(row).not.toHaveTextContent(
      line === "Removed by its author" ? "Removed under the platform's rules" : "Removed by its author",
    );
    expect(row).toHaveTextContent(typename);
    expect(row).not.toHaveTextContent("The tide tables");
    expect(row).not.toHaveTextContent("What the tide left");
    expect(row).not.toHaveTextContent("@sol");
    expect(row.querySelector("a")).toBeNull();
    expect(row.querySelector("button")).toBeNull();
    // The mark in the system's voice, the tile kept and empty.
    expect(screen.getByText(line)).toHaveClass("text-on-surface-variant");
    expect(row.querySelector('[aria-hidden="true"] > *')?.textContent).toBe("");
    // The pair it signs still stands.
    expect(screen.getByTestId("refs-sheet-reference-l1-gone-pair")).toHaveTextContent("+0.30 / +0.20");
  });

  it("keeps a live target's name in the name's voice", () => {
    open({ topics: [] });
    expect(screen.getByText("@sol: Salt maps of the coast road")).toHaveClass("text-on-surface");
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

  it("shows nothing for the first 200ms, then Loading… under the tags", () => {
    vi.useFakeTimers();
    open({ references: null });
    expect(screen.getByText("Tags")).toBeInTheDocument();
    expect(screen.queryByTestId("refs-sheet-loading")).toBeNull();
    act(() => void vi.advanceTimersByTime(199));
    expect(screen.queryByTestId("refs-sheet-loading")).toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.getByTestId("refs-sheet-loading")).toHaveTextContent("Loading…");
    expect(screen.getByTestId("refs-sheet-loading")).toHaveAttribute("role", "status");
    expect(screen.queryByText("References")).toBeNull();
  });

  it("drops the line the moment the rows arrive", () => {
    vi.useFakeTimers();
    const { rerender } = open({ references: null });
    act(() => void vi.advanceTimersByTime(300));
    rerender(<RefsSheet open onClose={vi.fn()} topics={TAGS} references={REFERENCES} />);
    expect(screen.queryByTestId("refs-sheet-loading")).toBeNull();
    expect(screen.getByText("References")).toBeInTheDocument();
  });

  it("says the house line over Retry when the read got no answer", () => {
    const onRetry = vi.fn();
    open({ references: null, failed: true, onRetry });
    expect(screen.getByTestId("refs-sheet-error")).toHaveTextContent(
      "Can't reach the server. Check your connection and try again.",
    );
    expect(screen.queryByTestId("refs-sheet-loading")).toBeNull();
    fireEvent.click(screen.getByTestId("refs-sheet-retry"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
