// The house page header (Android's TopAppBar): a back arrow, the page title,
// and an optional trailing action — one pattern for every inner surface. The
// arrow is a LINK with a target of its own, so a deep-linked visitor with no history
// still lands somewhere sensible; a screen a link opened may take the press
// (`returnBeneath`, `link-return.ts`). Tab roots carry no back arrow.
//
// THE HEADER OWNS ITS BAND (design/components/navigation/PageHeader.jsx): 48px
// tall, 12px of its own side padding, and a 48px SQUARE back target with no
// negative margins. It used to grow a glyph to a ~42px target with `-m-2.5`,
// which was under the 48px minimum and a bet on the caller supplying 24px of
// gutter — inside a surface with none, the target bled off the edge and was
// clipped. 12px of padding plus a centred glyph in a 48px target puts the arrow
// exactly on the 24px screen gutter without depending on anyone.
//
// The title is `title-large`: every board's band title, and M3's top-app-bar
// spec (design/readme.md §13, the audit answers). `headline-small`'s home is a
// dialog heading.

//
// THE DELETION BAND RIDES DIRECTLY UNDER IT (FeedDeleting.md:5,
// DeletionBand.prompt.md): while the account's confirmed deletion runs its
// grace, every inner surface carries the band in the header's own block, so
// no surface can be without it. The one page that is the deletion's own
// (DeleteAccountPending.md:9) passes `deletionBand={false}`. The header and
// the band are one block, so a host's flex gap never opens between them, and
// a host that pads by the screen gutter says so (`inGutter`): the band bleeds
// through it, full-width under the header rather than inset like a card.

import Link from "next/link";
import type { ReactNode, Ref } from "react";

import { DeletionBandSlot } from "@/lib/deletion/deletion-status";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { Icon } from "@/lib/ui/icons";
import { nameInLine } from "@/lib/ui/names";

export function PageHeader({
  title,
  backHref,
  backLabel,
  backTestId,
  backScroll,
  backHeld = false,
  returnBeneath,
  action,
  node,
  deletionBand,
  inGutter = false,
  titleRef,
  titleSelectable = false,
  titleFocusable = false,
}: {
  /** The host pads this header by the 24px screen gutter (`px-6`); the band bleeds through it. */
  inGutter?: boolean;
  /**
   * The deletion band under the header: its registered node on a registered
   * screen (`settings.deletionBand`), `false` on the page that steps it aside.
   */
  deletionBand?: DataNode | false;
  /**
   * The registered header node on a registered screen (`postDetail.header`):
   * the band is the node, its arrow the `back` part and its title the `title`
   * part. The action is the caller's, and names itself.
   */
  node?: DataNode;
  /** Omit when the surface renders its own heading below the header. */
  title?: string;
  /** Omit on a shell tab root — tabs carry no back arrow. */
  backHref?: string;
  /** Accessible name for the arrow-only link, e.g. "Back to feed". */
  backLabel?: string;
  backTestId?: string;
  /**
   * Whether the arrow scrolls the destination to its top.
   *
   * `<Link>`'s own prop, passed through (Next `link.md`, "scroll"): a
   * destination that remembers where its reader was restores that place
   * itself, and Next scrolling to the first Page element would land on top of
   * it. Left at Next's default — a fresh surface starts at its top.
   */
  backScroll?: boolean;
  /**
   * The arrow refuses a press, never dimmed, while the page's commit waits on
   * its answer — an entry form's exits hold while it submits (Join.md; the
   * named exception of backlog 191).
   */
  backHeld?: boolean;
  /**
   * Takes the arrow's press when it answers true: a screen a link opened
   * returns to the place beneath it (`useReturnBeneath`). Asked through Next's
   * `onNavigate`, so a modified click still opens `backHref` in a new tab.
   */
  returnBeneath?: () => boolean;
  action?: ReactNode;
  /**
   * The title's element, for a host that asks whether its one line cuts the
   * title (`useLineCut`) — the tag page's full-name heading (TagPage.md).
   */
  titleRef?: Ref<HTMLHeadingElement>;
  /**
   * The title is content, selectable (seam 631): a tag's name on its own page,
   * a handle standing alone in a profile's bar. A page's name is chrome.
   */
  titleSelectable?: boolean;
  /** The host hands the title the focus (through `titleRef`) when what the page shows is replaced. */
  titleFocusable?: boolean;
}) {
  return (
    <div>
      <header className="flex min-h-12 items-center justify-between gap-3 px-3" {...testAttributes(node)}>
        <div className="flex min-w-0 items-center gap-2">
          {backHref !== undefined && (
            <Link
              href={backHref}
              scroll={backScroll}
              aria-label={backLabel}
              aria-disabled={backHeld || undefined}
              onClick={backHeld ? (event) => event.preventDefault() : undefined}
              onNavigate={
                returnBeneath &&
                ((event) => {
                  if (returnBeneath()) event.preventDefault();
                })
              }
              {...testAttributes(part(node, "back"), backTestId)}
              className="cg-state cg-focus grid size-12 flex-none place-items-center rounded-full text-on-surface-variant"
            >
              <Icon name="arrow_back" />
            </Link>
          )}
          {title !== undefined && (
            // A page title is a name and never wraps — a two-line header steals
            // the content's first row. A ONE-LINE PLACE (PageHeader.jsx, round
            // 40): a title too long for the band is cut with "…", and a handle
            // standing in its words is the part cut, the words kept
            // (`nameInLine`).
            <h1
              ref={titleRef}
              tabIndex={titleFocusable ? -1 : undefined}
              className={`min-w-0 truncate whitespace-nowrap text-title-large${titleSelectable ? " cg-selectable" : ""}${titleFocusable ? " outline-none" : ""}`}
              {...testAttributes(part(node, "title"))}
            >
              {nameInLine(title)}
            </h1>
          )}
        </div>
        {action}
      </header>
      {deletionBand !== false && <DeletionBandSlot node={deletionBand} bleed={inGutter} />}
    </div>
  );
}
