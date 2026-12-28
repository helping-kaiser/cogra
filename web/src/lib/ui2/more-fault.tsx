"use client";

// A PAGE THAT DID NOT ARRIVE WHILE ROWS STAND (Feed.md:25; Notifications.md:63;
// Saved.md:131; ExploreSearch.md:87; `ProfileMoreFailed`'s row): the rows on
// screen stay, and one quiet line with its inline `Retry` ends the list, or
// heads it where the rows are an older answer. Never the error colour, never
// the fault that stands in a whole list's place.
//
// The line keeps 4px at its sides, as a card's own text does in a list; the
// caller's gutter does the rest.

import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { COULDNT_LOAD_MORE } from "@/lib/ui/error-messages";
import { InlineAction } from "@/lib/ui2/inline-action";

export function MoreFault({
  onRetry,
  node,
  testId,
  retryTestId,
}: {
  onRetry: () => void;
  /** The registered line; its Retry is the `retry` part. */
  node?: DataNode;
  /** The two ids where no node is registered. */
  testId?: string;
  retryTestId?: string;
}) {
  return (
    <p
      role="alert"
      className="m-0 px-1 pb-4 pt-2 text-body-medium text-on-surface-variant"
      {...testAttributes(node, testId)}
    >
      {COULDNT_LOAD_MORE} <span aria-hidden="true">—</span>{" "}
      <InlineAction size="sm" node={node && part(node, "retry")} testId={retryTestId} onClick={onRetry}>
        Retry
      </InlineAction>
    </p>
  );
}
