// WHOSE HOLD THE STREAM'S ERROR SNACKBAR SAYS (Reel.md, jakob 2026-12-09).
//
// Every clip's opinion control hands its row line to the stream (`StanceControl`
// `onLine`), and the stream shows one snackbar at a time. So a hold's failure is
// OWNED by its clip: only that clip's own report takes it away — its `null` when
// Retry is pressed, another act is made on its face, or its control goes. A
// report from any other clip leaves it standing, save a new failure there, which
// replaces it as every newer snackbar does.

import type { RowLineState } from "@/lib/ui/row-line";

/** The clip whose hold failure the snackbar stands for, and that failure. */
export type HoldOwner = { readonly clip: string; readonly line: RowLineState } | null;

/** What a clip's report does to the stream's snackbar. */
export type HoldReport =
  | { readonly effect: "raise"; readonly owner: NonNullable<HoldOwner> }
  | { readonly effect: "clear"; readonly owner: null }
  | { readonly effect: "none"; readonly owner: HoldOwner };

/** A line the snackbar says: a hold that did not sign, or the write rule's refusal. */
function isFailure(line: RowLineState | null): line is RowLineState {
  return line !== null && (line.kind === "didntSign" || line.kind === "writeRule");
}

export function reportHoldLine(owner: HoldOwner, clip: string, line: RowLineState | null): HoldReport {
  if (isFailure(line)) {
    if (owner !== null && owner.clip === clip && owner.line === line) return { effect: "none", owner };
    return { effect: "raise", owner: { clip, line } };
  }
  if (owner !== null && owner.clip === clip) return { effect: "clear", owner: null };
  return { effect: "none", owner };
}
