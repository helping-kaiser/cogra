import { fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/test/providers";

import { MenuSheet, OverflowTrigger, type MenuItem } from "./overflow-menu";

/** A card's ⋮ and its host's sheet, wired as the hosts wire them. */
function Menu({
  items,
  ariaLabel,
  testId,
  stacked,
}: {
  items: readonly MenuItem[];
  ariaLabel: string;
  testId: string;
  stacked?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <OverflowTrigger ariaLabel={ariaLabel} testId={testId} expanded={open} onOpen={() => setOpen(true)} />
      <MenuSheet
        open={open}
        onClose={() => setOpen(false)}
        items={items}
        ariaLabel={ariaLabel}
        testId={`${testId}-sheet`}
        stacked={stacked}
      />
    </>
  );
}

const rows = (onSelect = vi.fn()) => [
  { label: "Save", onSelect, testId: "row-save" },
  { label: "License terms", onSelect, testId: "row-license" },
];

describe("the overflow menu", () => {
  it("names the trigger for what it opens", () => {
    renderWithProviders(<Menu items={rows()} ariaLabel="More on this post" testId="post-menu" />);
    const trigger = screen.getByTestId("post-menu");
    expect(trigger).toHaveAttribute("aria-label", "More on this post");
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
  });

  it("opens the sheet on the trigger, in the order the rows were given", () => {
    renderWithProviders(<Menu items={rows()} ariaLabel="More on this post" testId="post-menu" />);
    const sheet = screen.getByTestId("post-menu-sheet") as HTMLDialogElement;
    expect(sheet.open).toBe(false);

    fireEvent.click(screen.getByTestId("post-menu"));
    expect(sheet.open).toBe(true);
    expect(screen.getByTestId("row-save")).toHaveTextContent("Save");
    expect(screen.getByTestId("row-license")).toHaveTextContent("License terms");
    // The license closes the menu; the acts it was opened for lead.
    expect(
      screen.getByTestId("row-save").compareDocumentPosition(screen.getByTestId("row-license")),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("carries no title row — the rows are the sheet", () => {
    renderWithProviders(<Menu items={rows()} ariaLabel="More on this post" testId="post-menu" />);
    fireEvent.click(screen.getByTestId("post-menu"));
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it("drops the sheet as a row acts, so what the row opens is not behind it", () => {
    const onSelect = vi.fn();
    renderWithProviders(
      <Menu
        items={[{ label: "License terms", onSelect, testId: "row-license" }]}
        ariaLabel="More on this post"
        testId="post-menu"
      />,
    );
    fireEvent.click(screen.getByTestId("post-menu"));
    fireEvent.click(screen.getByTestId("row-license"));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.getByTestId("post-menu-sheet").className).toContain("cg-sheet-out");
  });

  // A menu over another sheet takes the next tonal rung (`CommentMenu.jsx`,
  // design/readme.md:2364); a menu over the plain page does not.
  it("stacks over the sheet it opens from", () => {
    renderWithProviders(
      <Menu items={rows()} ariaLabel="More on this comment" testId="comment-menu" stacked />,
    );
    fireEvent.click(screen.getByTestId("comment-menu"));
    expect(screen.getByTestId("comment-menu-sheet").className).toContain(
      "bg-surface-container-highest",
    );
  });

  it("does not stack when it opens over the page", () => {
    renderWithProviders(<Menu items={rows()} ariaLabel="More on this post" testId="post-menu" />);
    fireEvent.click(screen.getByTestId("post-menu"));
    expect(screen.getByTestId("post-menu-sheet").className).not.toContain(
      "bg-surface-container-highest",
    );
  });
});
