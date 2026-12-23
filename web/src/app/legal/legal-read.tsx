// WHAT STANDS WHERE A LEGAL PAGE'S TEXT WILL (`_shared.jsx` `LegalPageBody`):
// the waiting line and the fault, one drawing for the three pages; and the move
// to a section of a text that stands.

import type { RefObject } from "react";

import { Button } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { scrollHostBy, type useScrollHost } from "@/lib/ui/scroll-host";
import { TransportError } from "@/lib/ui/transport-error";

/** The text's own room above its first line (`pt-2`), kept above a section jumped to. */
const TEXT_TOP = 8;

export function LegalLoading({ node }: { node: DataNode }) {
  return (
    <p
      role="status"
      className="m-0 px-6 pt-2 text-body-medium text-on-surface-variant"
      {...testAttributes(part(node, "loading"))}
    >
      Loading…
    </p>
  );
}

/** A read that brought no text. A press of Retry leaves it until the new read is late (Terms.md:85, Privacy.md:87, Imprint.md:55). */
export function LegalFault({ line, onRetry, node }: { line: string; onRetry: () => void; node: DataNode }) {
  return (
    <div className="flex flex-col items-start gap-3 px-6 py-4" {...testAttributes(part(node, "fault"))}>
      <TransportError testId="legal-error" message={line} />
      <Button testId="legal-retry" node={part(node, "fault.retry")} variant="outline" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

/** Moves the page so the heading with this id stands under the pinned `band`. */
export function jumpToSection(id: string, scroller: ReturnType<typeof useScrollHost>, band: RefObject<HTMLElement | null>): void {
  const heading = document.getElementById(id);
  if (heading === null) return;
  const under = band.current?.getBoundingClientRect().bottom ?? 0;
  scrollHostBy(scroller, heading.getBoundingClientRect().top - under - TEXT_TOP);
  // What a browser's own jump does for a keyboard: the next Tab goes on from there.
  heading.focus({ preventScroll: true });
}
