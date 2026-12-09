"use client";

// A CLOSING'S LINE ONCE ITS DIALOG WAS CLOSED (RejectConfirm.md:33-39,
// RejectAllConfirm.md:41-47; the boards' `answer` = `closedFailed`, drawn by
// `InvitesBody`'s `closedFailed`): under the application's own row (a row's
// closing) or under the group's label where `Close all` stands (a link's), in
// the list's column, inset `--space-4`.
//
// - While it is out: `Closing it…` / `Closing them…` in the pending marker's
//   quiet register, announced politely — from the close itself, and after a
//   Retry once 200ms pass without an answer (:39, :47).
// - Not through: `That didn't go through.` in the failure voice and `Retry`,
//   which asks the same closing again — "drawn as a removal's after Close"
//   (:43), so the row line's own master (`RowLine`). Never the snackbar, never
//   a DidntSign row: a closing signs nothing (:41).
// - Taken: nothing — the row (or the group) leaves.
//
// The lines are drawn copies and carry no name (the boards: "The line is a
// drawn copy and carries no name").

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Closings } from "@/lib/invites/closings";
import { useActiveAccountId } from "@/lib/session/provider";
import { RowLine } from "@/lib/ui/row-line";
import { SLOW_ANSWER_MS, useWaitedPast } from "@/lib/ui2/waiting-commit";

/** The page's closings on their way, re-rendering the page on every change. */
export function useClosings(): Closings {
  const [closings] = useState(() => new Closings());
  useSyncExternalStore(closings.subscribe, closings.snapshot, closings.snapshot);
  // Nothing of the last reader's survives a switch of accounts.
  const account = useActiveAccountId();
  const seen = useRef(account);
  useEffect(() => {
    if (seen.current === account) return;
    seen.current = account;
    closings.reset();
  }, [account, closings]);
  return closings;
}

export function ClosingLine({
  closings,
  closingKey,
  waitLabel,
  testId,
}: {
  closings: Closings;
  closingKey: string;
  /** `Closing it…` for a row, `Closing them…` for a group. */
  waitLabel: string;
  testId: string;
}) {
  const entry = closings.entry(closingKey);
  const waiting = entry !== null && entry.closed && entry.phase === "inFlight";
  const slow = useWaitedPast(waiting, SLOW_ANSWER_MS);
  if (entry === null || !entry.closed) return null;
  if (entry.phase === "failed") {
    return (
      <div className="px-4">
        <RowLine state={{ kind: "didntGoThrough", onRetry: () => closings.retry(closingKey) }} testId={testId} />
      </div>
    );
  }
  if (!entry.pendingAtOnce && !slow) return null;
  return (
    <div className="px-4">
      {/* The pending marker's quiet register, as the row line's own quiet
          form (`RowLine`'s `removing`) draws it. */}
      <p role="status" data-testid={testId} className="m-0 whitespace-nowrap text-label-small text-on-surface-variant">
        {waitLabel}
      </p>
    </div>
  );
}
