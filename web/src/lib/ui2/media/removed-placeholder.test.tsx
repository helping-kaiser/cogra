import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RemovedPlaceholder } from "./removed-placeholder";

describe("RemovedPlaceholder", () => {
  // Seam 314 (round 42): the author's mark is its line and its date, no
  // detail sentence, on every surface (SensitiveVeil.jsx `RedactedContent`
  // draws a detail only when its reason has one).
  it("says an author's own removal in the author's terms, its line alone", () => {
    render(<RemovedPlaceholder reason="author" node={{ path: "postDetail.card.removalMark" }} />);
    expect(screen.getByText("Removed by its author")).toBeInTheDocument();
    expect(screen.queryByTestId("postDetail.card.removalMark.detail")).toBeNull();
    expect(screen.queryByText(/The words and pictures are gone/)).toBeNull();
  });

  // Round 20 (seam 245 ask 6): each line sets its whole role.
  it("sets each line in its whole type role, and names its parts", () => {
    render(<RemovedPlaceholder reason="platform" when="2h" node={{ path: "postDetail.card.removalMark", key: "p1" }} />);
    expect(screen.getByTestId("postDetail.card.removalMark.line").className).toContain("text-body-medium");
    expect(screen.getByTestId("postDetail.card.removalMark.detail").className).toContain("text-body-small");
    expect(screen.getByTestId("postDetail.card.removalMark.when")).toHaveTextContent("2h");
    expect(screen.getByTestId("postDetail.card.removalMark.when").className).toContain("text-label-small");
  });

  it("says a platform removal as the public verdict it is", () => {
    render(<RemovedPlaceholder reason="platform" />);
    expect(screen.getByText("Removed under the platform's rules")).toBeInTheDocument();
    expect(screen.getByText("A passed proposal removed it. The decision is public.")).toBeInTheDocument();
  });

  // LadderStates.md:33, :35, :37 (jakob 2026-12-23, record 140):
  // one second line whatever the cause, and never the passed proposal's.
  it("says CoGra's own removal under the platform's rules, by CoGra, dated", () => {
    render(<RemovedPlaceholder reason="cogra" when="2h" node={{ path: "postDetail.card.removalMark" }} />);
    expect(screen.getByTestId("postDetail.card.removalMark").textContent).toBe("Removed under the platform's rulesCoGra removed it.2h");
    expect(screen.getByTestId("postDetail.card.removalMark.detail")).toHaveTextContent(/^CoGra removed it\.$/);
  });

  it("never lets the two wordings read alike", () => {
    const { container: author } = render(<RemovedPlaceholder reason="author" />);
    const authorText = author.textContent;
    const { container: platform } = render(<RemovedPlaceholder reason="platform" />);
    expect(platform.textContent).not.toBe(authorText);
    // The distinction is the requirement, so it is asserted on the words
    // themselves rather than on a class or a colour.
    expect(authorText).toContain("author");
    expect(platform.textContent).toContain("platform's rules");
  });

  it("shows the timestamp when it is given, and nothing when it is not", () => {
    const { rerender } = render(<RemovedPlaceholder reason="author" when="12 March" />);
    expect(screen.getByText("12 March")).toBeInTheDocument();
    rerender(<RemovedPlaceholder reason="author" />);
    expect(screen.queryByText("12 March")).toBeNull();
  });

  it("lets a caller replace the detail line without touching the mark itself", () => {
    render(<RemovedPlaceholder reason="author" note="Withdrawn while the thread was settling." />);
    expect(screen.getByText("Removed by its author")).toBeInTheDocument();
    expect(screen.getByText("Withdrawn while the thread was settling.")).toBeInTheDocument();
  });

  it("keeps the space rather than leaving a gap, and takes no failure colouring", () => {
    render(<RemovedPlaceholder reason="platform" testId="removed" />);
    const mark = screen.getByTestId("removed");
    expect(mark.className).toContain("bg-surface-container-high");
    expect(mark.className).not.toContain("error");
  });
});
