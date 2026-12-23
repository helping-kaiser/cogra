import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { CitingArtifactView, CitingTarget } from "@/lib/api/references-api";
import { byNode } from "@/test/data-node";
import { CitedBySheet } from "./cited-by-sheet";

function post(id: string, title: string, extra: Partial<Extract<CitingTarget, { __typename: "Post" }>> = {}): CitingTarget {
  return {
    __typename: "Post",
    id,
    title: { value: title, status: "NORMAL" },
    content: { value: null, status: "NORMAL" },
    attachments: [],
    author: { id: "u-sol", handle: "sol" },
    removal: null,
    ...extra,
  } as CitingTarget;
}

function comment(id: string, body: string, root: string | null, extra: object = {}): CitingTarget {
  return {
    __typename: "Comment",
    id,
    content: { value: body, status: "NORMAL" },
    removal: null,
    post: root === null ? null : { __typename: "Post", id: root },
    ...extra,
  } as unknown as CitingTarget;
}

function row(key: string, target: CitingTarget | null, pDirected: number, pInterest: number): CitingArtifactView {
  return { key, target, pair: { pDirected, pInterest } };
}

/** The board's own rows (`screens/CitedBy.jsx`, `_shared.jsx` `CITING_ARTIFACTS`). */
const ARTIFACTS: readonly CitingArtifactView[] = [
  row("a", post("p-salt", "Where the salt goes in winter"), 0.7, 0.5),
  row("b", comment("c-tide", "Answering the tide-market piece", "p-root"), 0.4, 0.65),
  row("c", post("p-wall", "Three mornings on the wall"), 0.15, 0.9),
];

const NODE = { path: "postDetail.citedBySheet" };

describe("CitedBySheet", () => {
  it("is titled Cited by, and names every citing artifact in the order handed", () => {
    render(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} node={NODE} />);
    expect(screen.getByRole("dialog", { name: "Cited by" })).toBeInTheDocument();
    const rows = screen.getAllByTestId(byNode("postDetail.citedBySheet.citation"));
    expect(rows.map((r) => r.querySelector('[data-testid$=".name"]')?.textContent)).toEqual([
      "Where the salt goes in winter",
      "Answering the tide-market piece",
      "Three mornings on the wall",
    ]);
    // Keyed by place, newest first (nodes.json `postDetail.citedBySheet.citation`).
    expect(rows.map((r) => r.getAttribute("data-testid-key"))).toEqual(["1", "2", "3"]);
  });

  // Round 25 (W-CITEDBY-SETTLING): Cited by's settling row is gone — no read
  // serves a pending inbound citation, so no row ever says it is settling.
  it("draws no row as settling — every citing row read has landed", () => {
    render(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} node={NODE} />);
    expect(screen.queryAllByTestId(byNode("postDetail.citedBySheet.citation.pending"))).toHaveLength(0);
    expect(screen.getByRole("dialog", { name: "Cited by" })).not.toHaveTextContent(/settling/i);
  });

  it("names no kind in words — the leading mark says it (ReferenceRow)", () => {
    render(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} node={NODE} />);
    const first = screen.getAllByTestId(byNode("postDetail.citedBySheet.citation"))[0]!;
    expect(first).not.toHaveTextContent("Post");
    expect(first.querySelector('[data-testid="postDetail.citedBySheet.citation.mark"]')).toHaveTextContent("T");
  });

  it("carries the pair its author signed, face through the choke point and the digits as the geek reading", () => {
    render(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} node={NODE} />);
    const value = screen.getAllByTestId(byNode("postDetail.citedBySheet.citation.value"))[0]!;
    const exact = value.querySelector('[data-testid="postDetail.citedBySheet.citation.value.exact"]')!;
    expect(exact).toHaveTextContent("+0.70 / +0.50");
    expect(exact.className).toContain("cg-exact");
    expect(value.querySelector('[data-testid="postDetail.citedBySheet.citation.value.face"]')).toHaveTextContent("🤩");
    // The spoken twin is the pair itself: a citation's anchor word is withheld.
    expect(value.querySelector(".sr-only")).toHaveTextContent("+0.70 / +0.50");
  });

  // CitedBy.md:21: "the thread opens on the post the comment answers, landed at
  // the citing comment".
  it("lands a citing comment in its thread, and sends a citing post to itself", () => {
    render(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} node={NODE} />);
    const [salt, tide] = screen.getAllByTestId(byNode("postDetail.citedBySheet.citation"));
    expect(salt).toHaveAttribute("href", "/posts/p-salt");
    expect(tide).toHaveAttribute("href", "/posts/p-root?comment=c-tide");
  });

  it("drops itself as a row is followed, so Back lands on the detail", () => {
    const onClose = vi.fn();
    render(<CitedBySheet open onClose={onClose} artifacts={ARTIFACTS} node={NODE} />);
    fireEvent.click(screen.getAllByTestId(byNode("postDetail.citedBySheet.citation"))[0]!);
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps a row it cannot address, without a destination", () => {
    render(
      <CitedBySheet open onClose={() => {}} artifacts={[row("z", comment("c-deep", "A deeper reply", null), 0.2, 0.2)]} />,
    );
    const only = screen.getByTestId("cited-by-sheet-row-1");
    expect(only).toHaveTextContent("A deeper reply");
    expect(only.tagName).not.toBe("A");
  });

  it("keeps a removed citing post's row, its tile emptied and its name the removal's mark", () => {
    render(
      <CitedBySheet
        open
        onClose={() => {}}
        artifacts={[row("r", post("p-gone", "Gone", { removal: { at: "2026-10-01T00:00:00Z", by: "AUTHOR" } } as never), 0.2, 0.2)]}
        node={NODE}
      />,
    );
    const only = screen.getByTestId(byNode("postDetail.citedBySheet.citation"));
    expect(only).toHaveTextContent("Removed by its author");
    expect(only.querySelector('[data-testid="postDetail.citedBySheet.citation.mark"]')).toBeEmptyDOMElement();
  });

  // CitedBy.md:15, :23, :25: the row stays a door, whoever removed the citing
  // thing: the removed post's page, the thread landed at the removed comment's
  // place. Its mark is in the system's voice (ReferenceRow's removed face).
  it.each(
    ["AUTHOR", "ACCOUNT", "PLATFORM", "MODERATION"].flatMap((by) => [
      [by, post("p-gone", "Gone", { removal: { at: "2026-10-01T00:00:00Z", by } } as never), "/posts/p-gone"] as const,
      [
        by,
        comment("c-gone", "Gone", "p-root", { removal: { at: "2026-10-01T00:00:00Z", by } }),
        "/posts/p-root?comment=c-gone",
      ] as const,
    ]),
  )("keeps the row of a citing thing removed by %s a door", (_, target, href) => {
    const onClose = vi.fn();
    const artifacts = [row("r", target, 0.2, 0.2)];
    const { unmount } = render(<CitedBySheet open onClose={onClose} artifacts={artifacts} node={NODE} />);
    const only = screen.getByTestId(byNode("postDetail.citedBySheet.citation"));
    expect(only).toHaveAttribute("href", href);
    expect(only).toHaveAccessibleName(/^Removed (by its author|under the platform's rules)/);
    expect(only.querySelector('[data-testid="postDetail.citedBySheet.citation.name"]')).toHaveClass("text-on-surface-variant");
    fireEvent.click(only);
    expect(onClose).toHaveBeenCalled();
    unmount();
    render(<CitedBySheet open onClose={onClose} artifacts={artifacts} node={NODE} from="post:p7:saved" />);
    expect(screen.getByTestId(byNode("postDetail.citedBySheet.citation"))).toHaveAttribute(
      "href",
      `${href}${href.includes("?") ? "&" : "?"}from=post%3Ap7%3Asaved`,
    );
  });

  // Seam 546: a citing artifact a passed proposal removed reads the
  // platform's line in the name's place (copy-voice, *Two removal marks*).
  it.each([
    ["AUTHOR", "Removed by its author"],
    ["ACCOUNT", "Removed by its author"],
    ["PLATFORM", "Removed under the platform's rules"],
    ["MODERATION", "Removed under the platform's rules"],
  ])("names a citing post removed by %s by its own line", (by, line) => {
    render(
      <CitedBySheet
        open
        onClose={() => {}}
        artifacts={[row("r", post("p-gone", "Gone", { removal: { at: "2026-10-01T00:00:00Z", by } } as never), 0.2, 0.2)]}
        node={NODE}
      />,
    );
    const only = screen.getByTestId(byNode("postDetail.citedBySheet.citation"));
    expect(only).toHaveTextContent(line);
    expect(only).not.toHaveTextContent("Gone");
  });

  it("says the empty line rather than nothing — the comment's door is the only way here", () => {
    render(<CitedBySheet open onClose={() => {}} artifacts={[]} />);
    expect(screen.getByTestId("cited-by-sheet-empty")).toHaveTextContent(
      /^Nothing cites this yet$/,
    );
  });

  it("says nothing at all while the read is out — never the empty line before the answer", () => {
    render(<CitedBySheet open onClose={() => {}} artifacts={null} />);
    expect(screen.queryByTestId("cited-by-sheet-empty")).toBeNull();
  });

  it("is a sheet of rows: the body carries no gutter of its own, each row its 24px", () => {
    render(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} />);
    expect(screen.getByTestId("cited-by-sheet-body").className).not.toMatch(/\bpx-6\b/);
    expect(screen.getByTestId("cited-by-sheet-row-1").className).toMatch(/\bpx-6\b/);
  });

  // CitedBy draws the post's list at the raised class (88%) — the opinions
  // lists' class (BottomSheet.prompt.md); the comment's, stacked over the
  // thread, at the master's default (CommentCitedByEmpty, 62%).
  it("takes the board's height class: raised on the detail, the default stacked over a thread", () => {
    const { rerender } = render(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} />);
    expect(screen.getByTestId("cited-by-sheet").style.maxHeight).toContain("88dvh");
    rerender(<CitedBySheet open onClose={() => {}} artifacts={[]} stacked />);
    expect(screen.getByTestId("cited-by-sheet").style.maxHeight).toContain("62dvh");
  });

  it("takes the next tonal rung when it opens over another sheet", () => {
    const { rerender } = render(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} testId="flat" />);
    expect(screen.getByTestId("flat").className).toContain("bg-surface-container-high");
    expect(screen.getByTestId("flat").className).not.toContain("bg-surface-container-highest");

    rerender(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} stacked testId="flat" />);
    expect(screen.getByTestId("flat").className).toContain("bg-surface-container-highest");
  });
});

// PostDetail.md:75 (round 87, jakob 2026-12-11, 2026-12-15): raised over a
// comment in the thread, a citing post's door carries the comments origin, so
// its back arrow reads `Back to the comments`; raised over a post, the door
// stays plain.
describe("CitedBySheet over a comment", () => {
  it("carries the comments origin on its rows' doors", () => {
    const from = "comments:p-host:c-1";
    render(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} node={NODE} from={from} />);
    const [first] = screen.getAllByTestId(byNode("postDetail.citedBySheet.citation"));
    expect(first!.closest("a") ?? first).toHaveAttribute("href", `/posts/p-salt?from=${encodeURIComponent(from)}`);
  });

  it("leaves a door plain when raised over a post", () => {
    render(<CitedBySheet open onClose={() => {}} artifacts={ARTIFACTS} node={NODE} />);
    const [first] = screen.getAllByTestId(byNode("postDetail.citedBySheet.citation"));
    expect(first!.closest("a") ?? first).toHaveAttribute("href", "/posts/p-salt");
  });
});
