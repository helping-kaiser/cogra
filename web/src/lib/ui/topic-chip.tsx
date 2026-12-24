"use client";

// The topic chip (design.md §6: "Topic chip — a tappable tag"). Ships
// deliberately plain — jakob is re-thinking the rest of slice 2's
// visual design, so this hits it once at the redesign rather than
// twice.
//
// It navigates to the topic's route, or stands inert where it has none.

import Link from "next/link";

import { testAttributes, type DataNode } from "./data-node";

export function TopicChip({
  name,
  href,
  capped = false,
  here = false,
  testId,
  node,
}: {
  /** The canonical name (hashtag.md §1) — displayed as `#name`. */
  name: string;
  /** Omit where the chip opens nothing (a detail's one-control line). */
  href?: string;
  /**
   * The one-line form `TopicsLine` uses: the label on one line, the chip
   * sized to it. It carries NO width ceiling — a chip that cannot fit its
   * line is dropped from it rather than cut (jakob's ruling, 2026-09-09), so
   * the only thing this shape adds is the promise never to wrap or shrink.
   */
  capped?: boolean;
  /**
   * The chip stands on its own tag's page, where its door would open the page
   * it is on (jakob, hand test 2026-11-23: "if i am on the tags page of "wood"
   * clicking "wood" chips does nothing"). It is then the same pill, inert, as
   * `ActorChip`'s `here` is on the person's own profile: no link, no state
   * layer, nothing to focus, and a card's door passes it by. `capped` only.
   */
  here?: boolean;
  /** Names the chip, and is what its link's own id derives from. */
  testId?: string;
  /** The registered node the chip is; it then names the chip instead of `testId`. */
  node?: DataNode;
}) {
  const label = `#${name}`;
  if (capped) {
    // THE CARD LINE'S PILL (`Chip.jsx` `TopicChip`, the `md` rung): 32px of
    // content in a hairline border — 34 drawn, as the boards and
    // PostDetail.md measure it — on the card's own surface, `label-large` in
    // the body ink, one line. It answers at 48px through `cg-hit`. A detail's
    // line is ONE control, so there the pill is inert (`href` absent): a link
    // nested in a button is two controls fighting over one press.
    //
    // The registered node (`….tagsLine.tag`) IS the pill, so the link fills
    // it: the state layer covers the whole pill, the focus ring rides its edge.
    return (
      <span
        {...testAttributes(node, testId)}
        data-own-press={here ? "" : undefined}
        className="relative inline-flex h-8 box-content flex-none items-center whitespace-nowrap rounded-full border border-outline-variant bg-surface-container-highest px-3 text-label-large text-on-surface"
      >
        {href !== undefined && !here ? (
          <Link
            href={href}
            data-testid={testId !== undefined ? `${testId}-link` : undefined}
            className="cg-state cg-focus cg-hit -mx-3 flex h-full items-center rounded-full px-3"
          >
            {label}
          </Link>
        ) : (
          <span>{label}</span>
        )}
      </span>
    );
  }
  return (
    <span
      {...testAttributes(node, testId)}
      className="inline-flex items-center gap-1 rounded-full bg-secondary-container px-3 py-1 text-label-medium text-on-secondary-container"
    >
      {href !== undefined ? (
        <Link href={href} data-testid={testId !== undefined ? `${testId}-link` : undefined}>
          {label}
        </Link>
      ) : (
        <span>{label}</span>
      )}
    </span>
  );
}
