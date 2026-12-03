"use client";

// THE AUTHOR'S REMOVAL ON THE REMOVED THING'S OWN ROW, its dialog closed
// (FeedRemoveConfirm.md:23-29, RemoveConfirm.md:23-29,
// CommentRemoveConfirm.md:23-29): the row line's master (`RowLine`,
// TransportError.jsx `SigningPending row`) — `Removing…` in the pending
// marker's quiet register while it is out, `That didn't go through.` in the
// failure voice with `Retry` if it did not go through. Nothing while the
// dialog stands, and nothing once it is taken: the node then stands as its
// mark. The line is a drawn copy and carries no name.

import { RowLine } from "@/lib/ui/row-line";

import { useRemovalLine } from "./provider";

export function RemovalLine({
  node,
  testId,
  underCard = false,
}: {
  /** The post's or comment's id. */
  node: string;
  testId: string;
  /**
   * UNDER A CARD IN A LIST (FeedRemoveConfirm.jsx `closedFailed`): its own
   * row beneath the card — the list's 8px gap, then `--space-2` above,
   * `--space-4` in from each side, `--space-3` below. Without it the line
   * stands bare, in the row line's own slot under the face.
   */
  underCard?: boolean;
}) {
  const state = useRemovalLine(node);
  if (state === null) return null;
  const line = <RowLine state={state} testId={testId} />;
  return underCard ? <div className="mt-2 px-4 pt-2 pb-3">{line}</div> : line;
}
