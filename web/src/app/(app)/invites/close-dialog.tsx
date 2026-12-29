"use client";

// THE TWO CLOSING DIALOGS (RejectConfirm.jsx, RejectAllConfirm.jsx; behavior
// RejectConfirm.md, RejectAllConfirm.md), over the Invites page. One drawing
// serves both — a row's close and a group's `Close all` — and they differ only
// in their words, which the caller hands in.
//
// THE QUIET ANSWER COMMITS, THE FILLED ONE KEEPS: `Keep it` / `Keep them` is
// the filled answer in the right-hand slot and `Close it` / `Close them` the
// text button on its left (RejectConfirm.md:9). No error colour and no
// deletion language: closing removes nothing from the record (:11, :21).
//
// THE CLOSING WAITS FOR ITS ANSWER OR THE READER (:15, :31-33; the boards'
// `answer` = `closing`): pressed, the commit refuses a second press and is
// never dimmed, and past 200ms it reads `Closing it…`; from the press itself
// `Keep it` reads `Close` in its place, filled and live. `Close`, the scrim,
// Back and Escape close the dialog and the closing goes on — never locked —
// its wait then on the page (`ClosingLine`). A closing that did not go
// through while the dialog stands keeps it with its pair, the answered line
// in it, and the commit reads `Retry` (:23, :25).
//
// The closing itself belongs to the page's `Closings` store, not to this
// dialog — the removals' closed road (`remove-confirm.tsx`) on Invites.

import { useEffect } from "react";

import { type ActPress, useActSurface } from "@/lib/session/act-surface";
import { buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { DialogSurface } from "@/lib/ui2/dialog-surface";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";
import { DIDNT_SEND, RETRY } from "@/lib/invites/queue";
import type { CloseResult, Closings } from "@/lib/invites/closings";

/** How long a closing may stay unanswered before it says it is still working. */
export const CLOSING_AFTER_MS = 200;

/** `Keep it` / `Keep them` in its place once the closing is out (:31). */
export const CLOSE = "Close";

const DIALOG: DataNode = { path: "invites.dialog" };

export function CloseDialog({
  title,
  body,
  commitLabel,
  busyLabel,
  keepLabel,
  closings,
  closingKey,
  send,
  onTaken,
  onClose,
}: {
  title: string;
  body: readonly string[];
  commitLabel: string;
  busyLabel: string;
  keepLabel: string;
  /** The page's closings on their way. */
  closings: Closings;
  /** What this dialog closes: an application, or a link's waiting ones. */
  closingKey: string;
  /** The closing itself, under the account that pressed it, and what it answered. */
  send: (press: ActPress) => Promise<CloseResult>;
  /** Taken: the page's aftermath — `dialogUp` says whether this dialog still stood. */
  onTaken: (dialogUp: boolean) => Promise<void> | void;
  /** Keep (Close while out), the scrim, Back or Escape: the dialog goes, a closing out goes on. */
  onClose: () => void;
}) {
  const entry = closings.entry(closingKey);
  const busy = entry?.phase === "inFlight";
  const failed = entry?.phase === "failed";
  const slow = useSlowAnswer(busy);
  const pressed = useActSurface(true, { close: onClose });

  // RAISED AGAIN over a closing still out, the dialog is its surface again; a
  // failure left on the page is forgotten for a fresh asking. LEFT any way at
  // all, the closing goes on and the page carries it (:33).
  useEffect(() => {
    closings.reopen(closingKey);
    return () => closings.close(closingKey);
  }, [closings, closingKey]);

  return (
    <DialogSurface
      title={title}
      body={body}
      // THE WAYS OUT STAY LIVE while the closing is out (:33) — never locked.
      onDismiss={onClose}
      node={DIALOG}
      actions={
        <>
          <button
            type="button"
            onClick={() => {
              // REFUSES A SECOND PRESS (:15): the store sends nothing for a
              // closing still out, however fast the presses come.
              if (busy) return;
              const press = pressed();
              if (press !== null) closings.start(closingKey, () => send(press), onTaken);
            }}
            aria-busy={slow || undefined}
            aria-disabled={busy || undefined}
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(DIALOG, "close"))}
          >
            {slow ? busyLabel : failed ? RETRY : commitLabel}
          </button>
          {/* `Close` IN ITS PLACE FROM THE PRESS ITSELF, filled and live,
              never dimmed (:31; the boards' `closing`). */}
          <button
            type="button"
            onClick={onClose}
            className={buttonClassName({ variant: "primary" })}
            {...testAttributes(part(DIALOG, "keep"))}
          >
            {busy ? CLOSE : keepLabel}
          </button>
        </>
      }
    >
      {failed && (
        // The failure voice inside the dialog, never a snackbar (:23).
        <p role="alert" data-testid="invites-dialog-failed" className="m-0 mt-4 text-body-medium text-error">
          {entry?.fault ?? DIDNT_SEND}
        </p>
      )}
    </DialogSurface>
  );
}
