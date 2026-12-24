"use client";

// A PERSON ON AN OPINIONS LIST (design/components/people/StanceRow.jsx): their
// face, their name, and THE OPINION THE ROW IS ABOUT — the standing's own
// value, read-only. The value is the row's information; a list that showed
// only who would hide the part that says anything.
//
// THE WHOLE ROW OPENS THE PERSON. There is no adjust control here: acting on
// an opinion lives on the profile it is about. V1.0 passes no history door
// (the master's `onOpenHistory`, readme §13 F-1), so every row is the single
// element.
//
// WHICH (0, 0) THE ROW DRAWS IS THE ROW'S DATA (seam 245): a standing walked
// back speaks `Walked back`; one an empty sign left at nothing speaks `Says
// nothing`. The pair alone cannot tell them apart.

import Link from "next/link";

import { EMPTY_PICK_LABEL } from "@/lib/stance/anchors";
import type { StancePair } from "@/lib/stance/model";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { SEVERED_LABEL } from "@/lib/ui/stance-readout";
import { MonogramAvatar } from "./monogram-avatar";
import { StanceValue } from "./stance-value";

export function StanceRow({
  name,
  handle,
  opens = handle,
  src = null,
  redacted = false,
  pair,
  severed = false,
  from,
  onOpen,
  node,
  testId,
}: {
  name: string;
  /** The handle line; null draws none. */
  handle: string | null;
  /**
   * The handle of the profile the row opens — the handle line's by default.
   * A deleted account's row prints no handle and still opens its page
   * (`StanceRow.jsx`: "The row is still a door"), so its placer names the
   * route apart from the line. Null draws a row that opens nothing.
   */
  opens?: string | null;
  src?: string | null;
  /** A deleted account: the reserved disc, and the name in the system's voice. */
  redacted?: boolean;
  pair: StancePair;
  severed?: boolean;
  /** The list the row stands on, which the opened profile's way back names (`back-origin.ts`). */
  from?: string;
  /** Fired as the row is followed — a sheet drops itself on the way out. */
  onOpen?: () => void;
  node?: DataNode;
  testId?: string;
}) {
  const inner = (
    <>
      <MonogramAvatar name={name} src={src} size={40} redacted={redacted} node={part(node, "avatar")} />
      <span className="flex min-w-0 flex-1 flex-col">
        {/* A DELETED ACCOUNT'S NAME speaks in the system's voice,
            `text-secondary` (`StanceRow.jsx`; `ActorChip`'s law), and stands
            alone: printing a handle would invent one the reader could try. */}
        <span
          className={`truncate text-label-large ${redacted ? "text-on-surface-variant" : ""}`}
          {...testAttributes(part(node, "name"))}
        >
          {name}
        </span>
        {/* The handle is label-small whole, its 500 weight included
            (`StanceRow.jsx`, round 28). */}
        {handle !== null && !redacted && (
          <span
            className="truncate text-label-small text-on-surface-variant"
            {...testAttributes(part(node, "handle"))}
          >
            @{handle}
          </span>
        )}
      </span>
      <StanceValue
        pDirected={pair.pDirected}
        pInterest={pair.pInterest}
        noShrink
        zeroLabel={severed ? SEVERED_LABEL : EMPTY_PICK_LABEL}
        node={part(node, "value")}
        testId={testId === undefined ? undefined : `${testId}-value`}
      />
    </>
  );
  const className =
    "cg-state cg-focus box-border flex min-h-14 w-full items-center gap-3 border-0 bg-transparent px-4 py-1.5 text-left font-sans text-on-surface no-underline";
  if (opens === null) {
    return (
      <div className={className} {...testAttributes(node, testId)}>
        {inner}
      </div>
    );
  }
  const path = `/u/${encodeURIComponent(opens)}`;
  return (
    <Link
      href={from === undefined ? path : `${path}?from=${encodeURIComponent(from)}`}
      onClick={onOpen}
      className={className}
      {...testAttributes(node, testId)}
    >
      {inner}
    </Link>
  );
}
