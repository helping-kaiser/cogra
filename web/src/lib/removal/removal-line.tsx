"use client";

// THE AUTHOR'S REMOVAL ON THE REMOVED THING'S OWN ROW, its dialog closed
// (FeedRemoveConfirm.md:23-29, RemoveConfirm.md:23-29,
// CommentRemoveConfirm.md:23-29): the row line's master (`RowLine`,
// TransportError.jsx `SigningPending row`) — `Removing…` in the pending
// marker's quiet register while it is out, `That didn't go through.` in the
// failure voice with `Retry` if it did not go through. Nothing while the
// dialog stands, and nothing once it is taken: the node then stands as its
// mark. The line is a drawn copy and carries no name. A card stands it in its
// row-line slot under the action row (`RowLineSlot`; FeedRemoveConfirm.md:29,
// RemoveConfirm.md:37, CommentRemoveConfirm.md:37).

import { RowLine } from "@/lib/ui/row-line";

import { useRemovalLine } from "./provider";

export function RemovalLine({
  node,
  testId,
}: {
  /** The post's or comment's id. */
  node: string;
  testId: string;
}) {
  const state = useRemovalLine(node);
  if (state === null) return null;
  return <RowLine state={state} testId={testId} />;
}
