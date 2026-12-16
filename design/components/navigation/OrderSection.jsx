import React from "react";
import { SegmentedFilter } from "./SegmentedFilter.jsx";
import { Checkbox } from "../forms/Checkbox.jsx";

/* The ordering section of a filter sheet — ruled identical on the feed and on
   search (backlog item 19, the search rulings): the one order that does not
   combine, and the seen toggle riding under it in the same section, because
   both answer "how is this list arranged".

   SEEN, PRECISELY. Seen means the content was fully in the viewport, or a
   post's own page opened, the first time only, never the page that opens
   after the reader creates or edits the post, never the card of the reader's own post just signed with its seal closed at the feed's head, and never a comment read in a
   post's thread (jakob 2026-12-09, 2026-12-16) — a re-seeing is never
   counted. The seen-list is the
   reader's `History` (feed-ranking.md §9.4): the reader's own record,
   application state and never a graph record. The feed's cut happens on the
   reader's device; the list leaves the device only if the reader picks an
   outside ranker, which the device then hands it to (seam 312). Default
   OFF (ruled 2026-08-28, flipping the search session's first
   call): what you've seen stays out until you ask for it back, so the box
   arrives unticked and "showing seen" is the deviation the trigger speaks.

   SEARCH CARRIES NO SEEN TOGGLE (jakob 2026-11-11, seam 296: "search should
   not care about seen or unseen at all"). The seen list is the feed's and
   History's; search reaches every node, so its sheet takes this section with
   `seenToggle={false}` — the order alone.

   ONE SECTION CHROME. `FilterSection` is the sheet-section shape every filter
   sheet uses — label, an optional hint in the secondary colour, then the
   controls. The feed's sheet and the search sheet had each drawn their own;
   this is the one they now share. */

export const FILTER_ORDER = [
  { value: "ranked", label: "Ranked" },
  { value: "newest", label: "Newest" },
];

export function FilterSection({ label, hint, children, node }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)", padding: "0 var(--space-6) var(--space-4)" }} data-node={node}>
      <span style={{ fontSize: "var(--text-label-large)", lineHeight: "var(--text-label-large--line-height)", letterSpacing: "var(--text-label-large--letter-spacing)", fontWeight: 500 }} data-node={node && "label"}>
        {label}
      </span>
      {hint && (
        <span style={{ fontSize: "var(--text-body-small)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", lineHeight: "var(--text-body-small--line-height)", color: "var(--text-secondary)" }} data-node={node && "hint"}>
          {hint}
        </span>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}>{children}</div>
    </div>
  );
}

export function OrderSection({ order = "ranked", onOrder, seen = false, onSeen, seenToggle = true, node }) {
  return (
    <FilterSection label="Order" node={node}>
      <SegmentedFilter ariaLabel="Order" options={FILTER_ORDER} value={order} onChange={onOrder} node={node && "picker"} />
      {seenToggle && (
        <div style={{ flexBasis: "100%" }}>
          <Checkbox label="Show what you've already seen" checked={seen} onChange={onSeen} node={node && "seen"} />
        </div>
      )}
    </FilterSection>
  );
}
