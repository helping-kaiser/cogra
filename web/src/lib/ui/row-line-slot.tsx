"use client";

// THE CARD'S ROW-LINE SLOT (jakob 2026-12-04, questions 4 and 19 (a); his
// 2026-12-07 points 2 (a), 5 (a) and 8): one slot, inside the card under the
// action row, for every line the row carries — the stance's own (a kept
// pick's `Waiting for your key` / `Waiting for your review`, a hold's `That
// didn't sign.`, the no-word-back sentence, the write rule's `You can't sign
// right now.`) and the host's (a comfort's `That didn't go through.`, a
// removal's `Removing…` / `That didn't go through.` after its dialog closed).
// The action row then keeps one height in every state and the face stays level
// with the other actions (RowSigning.md:25, RowWriteRule.md:7,
// FeedRemoveConfirm.md:29, RemoveConfirm.md:37, CommentRemoveConfirm.md:37,
// PadPending.md:5, PadPendingReview.md:5).
//
// THE MASTER (`PostCard.jsx`, `CommentCard.jsx`: `StanceControl`'s
// `lineBelow`, `StanceRowLine`, `rowLine`) stands the slot at the stance
// column's own 4px under the row — the card's gap taken back — and stacks its
// lines 4px apart, the marker first and a line of another act under it
// (RowSigning.md:37).
//
// THE STANCE'S LINES ARE ITS OWN STATE, so the control keeps drawing them and
// places them here through a portal (react.dev, `createPortal`: "render some
// children into a different part of the DOM"); their React parent stays the
// control, so a press on them still stops at the control as it always has.
// The slot's first box is that portal's container, the second the host's own
// lines; each takes no room, and spends no gap, while it holds nothing.

import { useState, type ReactNode } from "react";

/**
 * The slot's box: the card's 12px gap (`Card`, `gap-3`) taken back to the
 * master's 4px (`--space-1`), and its lines 4px apart. Empty, it is not drawn
 * at all, so it spends no gap either.
 */
const SLOT_BOX = "-mt-2 flex flex-col gap-1 empty:hidden";

/**
 * The element the stance control portals its lines into, and the callback
 * ref that hands it over once the slot is in the document.
 */
export function useRowLineSlot(): readonly [HTMLDivElement | null, (element: HTMLDivElement | null) => void] {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return [slot, setSlot] as const;
}

/**
 * `useRowLineSlot` for a host that draws its cards from a plain render
 * function (the thread's `renderComment`), where a hook cannot stand: the
 * slot's element and ref, handed to the card's row and slot alike.
 */
export function WithRowLineSlot({
  children,
}: {
  children: (slot: HTMLDivElement | null, slotRef: (element: HTMLDivElement | null) => void) => ReactNode;
}) {
  const [slot, setSlot] = useRowLineSlot();
  return <>{children(slot, setSlot)}</>;
}

/**
 * THE SETTLING SLOT, ABOVE THE ACTION ROW (`PostCard.jsx:552`,
 * `CommentCard.jsx:460`: `PendingMarker` stands over the row, never under it;
 * copy-voice keeps the row-line slot's marker "never `Still settling`"). The
 * stance control portals its `Still settling` here — the kept picks just
 * signed, until their records are ordered (PadPendingReview.md:21) — so the
 * row-line slot under the row holds only the lines of acts. Empty, it is not
 * drawn and spends no gap. Its element comes from `useRowLineSlot` too.
 */
export function SettlingSlot({
  slotRef,
  testId,
}: {
  slotRef: (element: HTMLDivElement | null) => void;
  /** The card's test-id scope. */
  testId: string;
}) {
  return <div ref={slotRef} data-testid={`${testId}-settling-slot`} className="flex flex-col empty:hidden" />;
}

export function RowLineSlot({
  slotRef,
  testId,
  children,
}: {
  /** From `useRowLineSlot`: where the card's stance control places its lines. */
  slotRef: (element: HTMLDivElement | null) => void;
  /** The card's test-id scope. */
  testId: string;
  /** The host's own lines, under the stance's: a comfort's, a removal's. */
  children?: ReactNode;
}) {
  return (
    <>
      <div ref={slotRef} data-testid={`${testId}-row-slot`} className={SLOT_BOX} />
      <div data-testid={`${testId}-row-slot-host`} className={SLOT_BOX}>
        {children}
      </div>
    </>
  );
}
