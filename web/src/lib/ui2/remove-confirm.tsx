"use client";

// REMOVE — THE THINK-TWICE DIALOG (design/designs/canonical/screens/
// RemoveConfirm.jsx, CommentRemoveConfirm.jsx; `_shared.jsx` `RemoveDialog`).
// ONE ANATOMY PER KIND: the nouns swap per kind and nothing else moves (jakob
// 2026-09-23, copy-voice) — the post's confirm and the comment's are this one
// component.
//
// THE SAFE ACTION IS THE FILLED ONE. `Keep it` carries the fill and sits last,
// where the thumb lands; `Remove` is a text button IN NO COLOUR (jakob
// 2026-09-15: "a removal is not an error no?"). What makes the dialog careful
// is the emphasis and the two sentences above the pair, not a red word.
//
// THE DIALOG IS THE REMOVAL'S OWN SURFACE (RemoveConfirm.md:7-13). Pressed,
// `Remove` refuses a second press and never dims; past 200ms unanswered it
// reads `Removing…`, never a spinner (K4.2, `useSlowAnswer`). A removal that
// does not go through keeps the dialog up with its pair, the fault line above
// it — `That didn't send. Try again.`, SeveranceConfirm's placement — and
// `Remove` reading `Retry`. An answered fault (FORBIDDEN, INTERNAL, a fieldless
// BAD_INPUT) says `That didn't go through. Try again.` in the same slot
// (NetworkError.md:13-17: an answer is never read as no answer). Any other
// non-success is the no-answer state: the client
// never sends a refusable removal of its own content, so a refusal and a lost
// answer are told apart by nothing a reader could act on (the packet's
// residual flag). The line is `DialogSurface`'s own `line` slot, and every
// host draws it — the detail (RemoveConfirm.md:13), the thread
// (CommentRemoveConfirm.md:13) and the feed (FeedRemoveConfirm.md:13).
//
// TAKEN, THE NODE NEVER STANDS UNMARKED (RemoveConfirm.md:11). The dialog holds
// `Removing…` through the node's own re-read, hands the host the mark, and
// only then closes — so the surface beneath goes from the thing to its mark
// with no moment of either missing.
//
// THE DIALOG CAN BE LEFT WHILE THE REMOVAL IS OUT (RemoveConfirm.md:21-29,
// round 37). From the press itself `Keep it` reads `Close`, filled and live;
// it, the scrim, Back and Escape close the dialog and the removal goes on,
// NEVER cancelled. That is why the removal is not this component's: it runs
// in the app's one `Removals` store, and the removed thing's own row carries
// its wait and its answer once the dialog is gone (`useRemovalLine`).

import { useEffect, useRef } from "react";

import type { Removal } from "@/lib/api/removal-api";
import { useRemovals } from "@/lib/removal/provider";
import type { RemoveKind } from "@/lib/removal/removals";
import { useActSurface } from "@/lib/session/act-surface";
import { buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { NO_ANSWER_LINE } from "@/lib/ui/error-messages";

import { DialogSurface } from "./dialog-surface";
import { useSlowAnswer } from "./waiting-commit";

export type { RemoveKind };

/** The board's `REMOVE_CONFIRM_COPY`, verbatim (copy-voice, the confirm's words). */
export const REMOVE_CONFIRM_COPY: Record<RemoveKind, { title: string; body: string }> = {
  post: {
    title: "Remove this post?",
    body: `The words and pictures leave every reader's view, along with every earlier version's. A visible mark stays in their place.`,
  },
  comment: {
    title: "Remove this comment?",
    body: `The words and pictures leave every reader's view, along with every earlier version's. A visible mark stays in their place.`,
  },
};

export const REMOVE_PERMANENT = "This is immediate and permanent.";
/** The shared no-answer line (copy-voice *Faults by code*; SeveranceConfirm). */
export const REMOVE_NOT_SENT = NO_ANSWER_LINE;

/**
 * THE DIALOG ITSELF, its states handed in — the board's `RemoveDialog`. Pure,
 * so every state the sidecars draw can be stood up on its own; the removal
 * that drives it is `RemoveConfirm`'s.
 */
export function RemoveDialog({
  kind,
  busy = false,
  failed = false,
  failedLine = REMOVE_NOT_SENT,
  onRemove,
  onClose,
  node,
  testId,
}: {
  kind: RemoveKind;
  /** The removal is in flight: Remove refuses a second press, `Keep it` reads `Close`. */
  busy?: boolean;
  /** The last removal did not go through: the line stands, Remove reads Retry. */
  failed?: boolean;
  /** What that line says: the no-answer line, or FORBIDDEN's not-through line. */
  failedLine?: string;
  onRemove: () => void;
  /** Keep it (Close while `busy`), the scrim, Back, Escape — live in every state. */
  onClose: () => void;
  /** The dialog's node, where its board is registered; parts `title`, `body`, `remove`, `keep`, `line`. */
  node?: DataNode;
  testId: string;
}) {
  const slow = useSlowAnswer(busy);
  const copy = REMOVE_CONFIRM_COPY[kind];
  return (
    <DialogSurface
      title={copy.title}
      // THE WAYS OUT STAY LIVE while the removal is out (RemoveConfirm.md:23):
      // they close the dialog and the removal goes on — never locked.
      onDismiss={onClose}
      node={node}
      testId={testId}
      body={[copy.body, REMOVE_PERMANENT]}
      // ABOVE THE PAIR, in the surface's own `line` slot (the master's
      // `RemoveDialog`: `line={failed ? … : undefined}`).
      line={failed ? failedLine : undefined}
      lineTestId={`${testId}-failed`}
      actions={
        <>
          <button
            type="button"
            aria-disabled={busy || undefined}
            aria-busy={slow || undefined}
            onClick={() => {
              if (!busy) onRemove();
            }}
            // A text button in the label's own ink — no error role here.
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(node, "remove"), `${testId}-remove`)}
          >
            {slow ? "Removing…" : failed ? "Retry" : "Remove"}
          </button>
          {/* `Close` IN ITS PLACE FROM THE PRESS ITSELF, filled and live, never
              dimmed (RemoveConfirm.md:21; the board's `removing ? "Close" :
              "Keep it"`). */}
          <button
            type="button"
            onClick={onClose}
            className={buttonClassName({ variant: "primary" })}
            {...testAttributes(part(node, "keep"), `${testId}-keep`)}
          >
            {busy ? "Close" : "Keep it"}
          </button>
        </>
      }
    />
  );
}

/** The dialog, driving the removal: `removeContent`, then the node's own re-read. */
export function RemoveConfirm({
  kind,
  nodeId,
  record,
  onClose,
  onRemoved,
  node,
  testId,
}: {
  kind: RemoveKind;
  /** The post or comment being removed — what the re-read asks after. */
  nodeId: string;
  /** Its `genesisRecordId`: what `removeContent` names, the chain with it. */
  record: string;
  /** Keep it / Close, the scrim, Back, Escape — and the close after a taken removal. */
  onClose: () => void;
  /**
   * The removal was taken: the host swaps its node for one wearing `removal`,
   * so the card stands as its mark in place. Called before the dialog closes —
   * and called still when the dialog was closed while the removal was out
   * (RemoveConfirm.md:25), so the host must stay able to take it.
   */
  onRemoved: (removal: Removal) => void;
  node?: DataNode;
  testId: string;
}) {
  const removals = useRemovals();
  const entry = removals.entry(nodeId);
  // While this dialog stands it is the removal's surface: a removal it holds
  // is never `closed` (`reopen` below takes back one left earlier).
  const busy = entry?.phase === "inFlight";
  const failed = entry?.phase === "failed";
  const pressed = useActSurface(true, { close: onClose });

  // RAISED AGAIN over a node whose removal is out, the dialog is its surface
  // again; a failure left on the row is forgotten for a fresh asking. LEFT
  // any way at all — Close, the scrim, Back, Escape, or the host taking it
  // down — the removal goes on and the row carries it (RemoveConfirm.md:23).
  useEffect(() => {
    removals.reopen(nodeId);
    return () => removals.close(nodeId);
  }, [removals, nodeId]);

  // TAKEN: the store hands the host the mark first, then lets go of the
  // entry — and the dialog closes on that (RemoveConfirm.md:11).
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && entry === null) onClose();
    wasBusy.current = busy;
  });

  return (
    <RemoveDialog
      kind={kind}
      busy={busy}
      failed={failed}
      failedLine={entry?.fault ?? REMOVE_NOT_SENT}
      // REFUSES A SECOND PRESS (RemoveConfirm.md:7): the store sends nothing
      // for a node whose removal is still out, however fast the presses come.
      onRemove={() => {
        const press = pressed();
        if (press !== null) removals.start({ kind, node: nodeId, record, press }, onRemoved);
      }}
      onClose={() => {
        removals.close(nodeId);
        onClose();
      }}
      node={node}
      testId={testId}
    />
  );
}
