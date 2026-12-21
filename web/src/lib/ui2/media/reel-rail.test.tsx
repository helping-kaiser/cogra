import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ReelRail } from "./reel-rail";

// "No target on the stream falls below 48dp" (design/readme.md, the reel
// round; "Touch targets never below 48px", §2): the TARGET grows, never the
// ink. Share and ⋮ draw 56 × 40 and the author's disc 44 × 44, so each wears
// `.cg-hit`, the unseen 48px overlay (tokens-2.css), on an element that is
// positioned for it; the drawn geometry (the 56 column, the 6px padding, the
// rail's 16 gap) stays exactly as the master draws it.
describe("ReelRail targets", () => {
  const renderRail = () =>
    render(
      <ReelRail
        author={{ handle: "ada", displayName: "Ada", href: "/u/ada" }}
        stance={<span />}
        comments={3}
        onOpenComments={vi.fn()}
        share={{ onShare: vi.fn() }}
        score={{ value: "0.42", settling: false, href: "/trace/p1" }}
        onOpenMenu={vi.fn()}
        bottom="0px"
        node={{ path: "reel.rail" }}
      />,
    );

  it("reaches 48 on share, ⋮ and comments through the hit overlay, ink unchanged", () => {
    renderRail();
    for (const id of ["reel.rail.share", "reel.rail.menu", "reel.rail.comments"]) {
      const item = screen.getByTestId(id);
      expect(item).toHaveClass("cg-hit", "cg-state");
      expect(item.style.width).toBe("56px");
      expect(item.style.padding).toBe("6px 0px");
    }
  });

  it("reaches 48 on the author's 44px disc, positioned for the overlay", () => {
    renderRail();
    const author = screen.getByTestId("reel.rail.author");
    expect(author).toHaveClass("cg-hit", "relative");
  });

  it("keeps the rail's 16 gap, so no two 48 targets meet", () => {
    renderRail();
    expect(screen.getByTestId("reel.rail").style.gap).toBe("16px");
  });
});
