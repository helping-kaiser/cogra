"use client";

// THE DOORS TO THE LEGAL PAGES, SIGNED OUT (`_shared.jsx` `LegalDoors`; jakob
// 2026-12-22): one quiet line of three links, `Imprint`, `Privacy Policy`,
// `Terms`, on every signed-out screen. A signed-in reader's doors are Settings'
// rows, so a screen both can read hands the line to `GuestLegalDoors`.
//
// THE FOOT IS THE CONTENT'S END, never a pinned bar: at the screen's bottom
// where the content is shorter than the screen, after the last line where it is
// longer. So the column it closes has to fill the screen. A page whose list
// never ends has no foot to reach, and takes the line as the last one of its
// collapsing top (jakob 2026-12-23, D).
//
// A DOOR'S ADDRESS NAMES NOTHING about the screen it stands on, whose own may
// hold a mail link's secret: the page asks the browser what is beneath
// (`lib/legal/pages.ts`). The join form and the legal pages say theirs.

import Link from "next/link";

import type { LegalPage } from "@/lib/legal/pages";
import { useAuthPhase } from "@/lib/session/provider";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { scrollHostToTopAnimated, useScrollHost } from "@/lib/ui/scroll-host";

const DOORS: readonly { readonly page: LegalPage; readonly words: string }[] = [
  { page: "imprint", words: "Imprint" },
  { page: "privacy", words: "Privacy Policy" },
  { page: "terms", words: "Terms" },
];

const PLACE = {
  foot: "mt-auto justify-center",
  landing: "-ml-2 justify-start",
  top: "justify-start px-2",
} as const;

const DOOR =
  "cg-state cg-focus box-border inline-flex min-h-12 min-w-12 items-center justify-center rounded-small px-2 text-body-small text-on-surface-variant underline";

type LegalDoorsProps = {
  /** The line's registered node; absent on a board that names none. */
  node?: DataNode;
  place?: keyof typeof PLACE;
  /** The foot's own padding, where the column it closes does not pad it. */
  padding?: string;
  /** The legal page the line stands on: its own door returns the page to its top. */
  here?: LegalPage;
  /** The doors refuse a press, undimmed, with the screen's other ways out. */
  held?: boolean;
  hrefOf?: (page: LegalPage) => string;
  /** A press that leaves the screen, never one that opens a second tab. */
  onLeave?: () => void;
};

export function LegalDoors({
  node,
  place = "foot",
  padding = place === "foot" ? "pt-6" : "",
  here,
  held = false,
  hrefOf = (page) => `/${page}`,
  onLeave,
}: LegalDoorsProps) {
  const host = useScrollHost();
  return (
    <div className={`flex flex-none flex-wrap gap-x-2 ${PLACE[place]} ${padding}`} {...testAttributes(node)}>
      {DOORS.map(({ page, words }) => {
        const worn = { className: DOOR, ...testAttributes(part(node, page)) };
        return page === here ? (
          <a
            key={page}
            href={`/${page}`}
            aria-current="page"
            onClick={(event) => {
              // A click that asks for another tab or window is the browser's.
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              scrollHostToTopAnimated(host);
            }}
            {...worn}
          >
            {words}
          </a>
        ) : (
          <Link
            key={page}
            href={hrefOf(page)}
            aria-disabled={held || undefined}
            onClick={held ? (event) => event.preventDefault() : undefined}
            onNavigate={onLeave}
            {...worn}
          >
            {words}
          </Link>
        );
      })}
    </div>
  );
}

/** The line on a screen a signed-in reader also sees: it stands once nobody is known to be signed in. */
export function GuestLegalDoors(props: LegalDoorsProps) {
  return useAuthPhase() === "signedOut" ? <LegalDoors {...props} /> : null;
}
