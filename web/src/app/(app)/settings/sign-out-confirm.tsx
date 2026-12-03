"use client";

// SIGN OUT WITHOUT A BACKUP? (design/designs/canonical/screens/
// SignOutConfirm.jsx; behavior/SignOutConfirm.md). Raised only when the
// don't-remember switch is on and this browser holds the only copy of an
// unbacked key: before anything is cleared, the reader is asked.
//
// `Make a recovery code` is the filled answer and leads; `Sign out, keep them
// locked` and `Erase them and sign out` are the quiet ones (SignOutConfirm.md:11),
// in the board's order.
//
// THE LOCK'S FAULT STANDS IN THE DIALOG (NetworkError.md:67-69, :77 — a
// failure never rides the snackbar): a `Sign out, keep them locked` that
// could not get its lock keeps the dialog up with its pair, the line in the
// surface's own `line` slot between the body and the answers (the master's
// `DialogSurface` `line`, JoinPrompt.jsx), and the answer reading `Retry` —
// except the server's limit, whose answer keeps its word (copy-voice
// `RATE_LIMITED`: "The submit stays"). While the lock runs the dialog holds:
// the scrim, Escape and Back wait, and no answer takes a second press.
//
// The scrim and system Back close it, still signed in, with focus back on
// the Sign out row (the caller's).

import { buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { NO_ANSWER_LINE, NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { DialogSurface } from "@/lib/ui2/dialog-surface";
import { RATE_LIMITED_LINE } from "@/lib/ui2/task-page";

import type { LockFault } from "./sign-out-locked";

const DIALOG: DataNode = { path: "settings.dialog" };

/** Each fault's line (NetworkError.md:67, :69; copy-voice *Faults by code*, `RATE_LIMITED`). */
const FAULT_LINE: Record<LockFault, string> = {
  noAnswer: NO_ANSWER_LINE,
  refused: NOT_THROUGH_LINE,
  limited: RATE_LIMITED_LINE,
};

const LOCK = "Sign out, keep them locked";

export function SignOutConfirm({
  onMakeCode,
  onLock,
  onErase,
  onDismiss,
  busy = false,
  fault = null,
}: {
  onMakeCode: () => void;
  onLock: () => void;
  onErase: () => void;
  onDismiss: () => void;
  /** `Sign out, keep them locked` is in flight: the dialog holds and no answer takes a press. */
  busy?: boolean;
  /** Why the last `Sign out, keep them locked` left the reader here. */
  fault?: LockFault | null;
}) {
  const press = (answer: () => void) => () => {
    if (!busy) answer();
  };
  return (
    <DialogSurface
      title="Sign out without a backup?"
      body={[
        "This browser holds the only copy of your key. Signing out leaves your key, your draft and any opinions you kept pending here, locked until you sign in again. Erase them instead, and no one — including CoGra — can bring them back.",
      ]}
      line={fault === null ? undefined : FAULT_LINE[fault]}
      locked={busy}
      onDismiss={onDismiss}
      node={DIALOG}
      actions={
        <>
          <button
            type="button"
            aria-disabled={busy || undefined}
            onClick={press(onMakeCode)}
            className={buttonClassName({ variant: "primary" })}
            {...testAttributes(part(DIALOG, "recovery"))}
          >
            Make a recovery code
          </button>
          <button
            type="button"
            aria-disabled={busy || undefined}
            onClick={press(onLock)}
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(DIALOG, "lock"))}
          >
            {fault === "noAnswer" || fault === "refused" ? "Retry" : LOCK}
          </button>
          <button
            type="button"
            aria-disabled={busy || undefined}
            onClick={press(onErase)}
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(DIALOG, "erase"))}
          >
            Erase them and sign out
          </button>
        </>
      }
    />
  );
}
