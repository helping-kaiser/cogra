"use client";

// The overflow menu on a piece of content
// (design/components/content/OverflowMenu.jsx).
//
// EVERY post and every comment carries one. Genesis content always declares a
// license (post.md §1), so there is always at least the license entry — and a
// trigger that comes and goes between cards is worse than one that is always in
// the same place. It exists because the affordance row has a budget and the
// things competing for it do not all deserve the same weight: a stance is the
// gesture the product lives on, while checking a license is something a reader
// does once in a hundred readings.
//
// THE SHEET IS THE PRESENTATION, not an anchored popover. Both clients render
// at phone width and follow one design, so a menu pinned to a 24px glyph — a
// desktop idiom thumbs miss — is not what this draws.
//
// NOTHING IN HERE TAKES `error` COLOURING. A destructive item is drawn like the
// rest; the confirmation it opens is where the weight belongs.

import { useActSurface } from "@/lib/session/act-surface";
import { testAttributes, type DataNode } from "@/lib/ui/data-node";
import { Icon } from "@/lib/ui/icons";
import { BottomSheet, SheetItem } from "./bottom-sheet";

export type MenuItem = {
  label: string;
  onSelect: () => void;
  /** Distinguishes the row in tests; the label is still what a reader reads. */
  testId: string;
  /** The registered row of a registered sheet (`feed.menuSheet.save`); it then names the row instead of `testId`. */
  node?: DataNode;
};

/**
 * THE NODES A HOST'S CARD MENU WEARS (nodes.json: `history.menuSheet`,
 * `saved.menuSheet.save`, `tagPage.menuSheet.hide`, …). Every card ⋮ rises as
 * its host's one sheet, named for the host the card stands on rather than for
 * the card's kind, and its rows are named by the row — so a post's, a
 * profile card's and a comment's menu on History share `history.menuSheet` and
 * differ only in which rows stand (round 36). `host` is the screen's prefix:
 * `feed`, `history`, `saved`, `tagPage`, `profile`, `postDetail`.
 */
export function menuSheetNodes(host: string): { sheet: DataNode; row: (row: string) => DataNode } {
  return {
    sheet: { path: `${host}.menuSheet` },
    row: (row) => ({ path: `${host}.menuSheet.${row}` }),
  };
}

/**
 * The host a registered card stands on, read off its own path — the screen's
 * prefix (`history.profileCard` → `history`, `profile.comments.commentCard` →
 * `profile`) — so a card that hosts its own menu wears its host's sheet nodes
 * without the host naming them twice. Undefined for an unregistered card.
 */
export function menuHostOf(card: DataNode | undefined): string | undefined {
  return card?.path.split(".")[0];
}

/**
 * The ⋮ alone — for a surface that hosts the one sheet its cards' menus share
 * (the feed's `feed.menuSheet`), where each card carries a trigger and the
 * surface carries the sheet.
 *
 * The trigger is `more_vert` in the card's header beside the timestamp — never
 * in the affordance row, which is for the things a reader actually reaches for.
 * It draws a 24px glyph inside the full 48px target, pulled back by -12px so it
 * keeps the 24px line it rides on, which is what a card header and a page
 * header's action are.
 *
 * `placement="row"` (OverflowMenu.jsx) is the dot standing in a ROW OF
 * CONTROLS — the profile's actions row — where there is no line to keep: a
 * 40px circle in the row's own flow, answering to 48 through `cg-hit`.
 */
export function OverflowTrigger({
  ariaLabel,
  testId,
  node,
  expanded,
  onOpen,
  placement = "header",
}: {
  placement?: "header" | "row";
  ariaLabel: string;
  testId: string;
  /** The registered node the trigger is; it then names the trigger instead of `testId`. */
  node?: DataNode;
  expanded: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-expanded={expanded}
      aria-haspopup="menu"
      {...testAttributes(node, testId)}
      onClick={onOpen}
      className={`cg-state cg-focus flex flex-none items-center justify-center rounded-full text-on-surface-variant ${
        placement === "row" ? "cg-hit size-10" : "-m-3 size-12"
      }`}
    >
      <Icon name="more_vert" size={24} />
    </button>
  );
}

/**
 * The sheet a ⋮ opens: the rows and nothing else. Every row drops the sheet as
 * it acts — the sheet is the door, not the destination, so a dialog or sheet
 * the row opens is not opening behind a menu the reader has finished with.
 *
 * THE SHEET IS ITS OPENER'S (SignOutConfirm.md:39-43): it closes when another
 * account signs in, and a row pressed before this tab hears of that does nothing.
 */
export function MenuSheet({
  open,
  onClose,
  items,
  ariaLabel,
  testId,
  node,
  stacked = false,
}: {
  open: boolean;
  onClose: () => void;
  items: readonly MenuItem[];
  ariaLabel: string;
  testId: string;
  /** The registered sheet (`feed.menuSheet`, `postDetail.menuSheet`); it then names the sheet instead of `testId`. */
  node?: DataNode;
  stacked?: boolean;
}) {
  const pressed = useActSurface(open, { close: onClose });
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={ariaLabel}
      titleHidden
      testId={testId}
      node={node}
      stacked={stacked}
      rows
    >
      <div className="flex flex-col">
        {items.map((item) => (
          <SheetItem
            key={item.label}
            testId={item.testId}
            node={item.node}
            edge
            onSelect={() => {
              if (pressed() === null) return;
              onClose();
              item.onSelect();
            }}
          >
            {item.label}
          </SheetItem>
        ))}
      </div>
    </BottomSheet>
  );
}
