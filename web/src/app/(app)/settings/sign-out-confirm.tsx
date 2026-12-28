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
// THE KEY STANDS ABOVE THE ANSWERS (SignOutConfirm.md:47, :49): the shared key
// step between the body and the answers, so the key is in view before any of
// them is pressed. It never holds the sign-out: the dialog knows nothing of
// whether it was copied. While the kept key's failed read stands the body
// leaves out that this browser holds the only copy of the key (SignOutConfirm.md:69);
// where the gate refuses, a missing backup among its reasons, the claim is true and stays.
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

import { useState } from "react";

import type { BackupManager } from "@/lib/identity/backup";
import type { IdentityStore } from "@/lib/identity/store";
import { buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { NO_ANSWER_LINE, NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { DialogSurface } from "@/lib/ui2/dialog-surface";
import { KeyStep } from "@/lib/ui2/key-step";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";

import type { LockFault } from "./sign-out-locked";

const DIALOG: DataNode = { path: "settings.dialog" };

/** Each fault's line (NetworkError.md:67, :69; SignOutConfirm.md:31; copy-voice *Faults by code*, `RATE_LIMITED`). */
const FAULT_LINE: Record<LockFault, string> = {
  noAnswer: NO_ANSWER_LINE,
  refused: NOT_THROUGH_LINE,
  limited: NOT_A_RETRY_LIMIT_LINE,
};

/** Each fault's key: the board's `answer` chip value (nodes.json SignOutConfirm). */
const FAULT_KEY: Record<LockFault, string> = {
  noAnswer: "failed",
  refused: "refused",
  limited: "limited",
};

const LOCK = "Sign out, keep them locked";
const ERASE = "Erase them and sign out";

/**
 * The pressed answer's word past 200ms (SignOutConfirm.md, jakob 2026-12-04,
 * question 12): the Settings row's word for the same act, in its own place,
 * and never a spinner.
 */
export const SIGNING_OUT = "Signing out…";

const ONLY_COPY = "This browser holds the only copy of your key.";
const WHAT_STAYS =
  "Signing out leaves your key, your draft and any opinions you kept pending here, locked until you sign in again. Erase them instead, and no one — including CoGra — can bring them back.";

/** Which sign-out answer was pressed and is in flight. */
export type SignOutPress = "lock" | "erase";

export function SignOutConfirm({
  onMakeCode,
  onLock,
  onErase,
  onDismiss,
  pressed = null,
  slow = false,
  fault = null,
  store,
  backup,
}: {
  onMakeCode: () => void;
  onLock: () => void;
  onErase: () => void;
  onDismiss: () => void;
  /** The answer in flight: the dialog holds and no answer takes a press. */
  pressed?: SignOutPress | null;
  /** The answer in flight has waited past 200ms. */
  slow?: boolean;
  /** Why the last `Sign out, keep them locked` left the reader here. */
  fault?: LockFault | null;
  /** Test injection, for the key step. */
  store?: IdentityStore;
  backup?: BackupManager;
}) {
  const busy = pressed !== null;
  const press = (answer: () => void) => () => {
    if (!busy) answer();
  };
  const [keyUnread, setKeyUnread] = useState(false);
  const waiting = (answer: SignOutPress) => busy && slow && pressed === answer;
  // THE DIALOG WEARS ITS STATE'S KEY (nodes.json SignOutConfirm, the `answer`
  // chip): `signing` while the pressed answer waits, the fault's otherwise.
  const node: DataNode =
    busy && slow ? { ...DIALOG, key: "signing" } : fault !== null ? { ...DIALOG, key: FAULT_KEY[fault] } : DIALOG;
  return (
    <DialogSurface
      title="Sign out without a backup?"
      body={[keyUnread ? WHAT_STAYS : `${ONLY_COPY} ${WHAT_STAYS}`]}
      step={
        <KeyStep node={part(node, "export")} className="mt-4" onUnread={setKeyUnread} store={store} backup={backup} />
      }
      line={fault === null || (busy && slow) ? undefined : FAULT_LINE[fault]}
      locked={busy}
      onDismiss={onDismiss}
      node={node}
      stacked
      actions={
        <>
          <button
            type="button"
            aria-disabled={busy || undefined}
            onClick={press(onMakeCode)}
            className={buttonClassName({ variant: "primary" })}
            {...testAttributes(part(node, "recovery"))}
          >
            Make a recovery code
          </button>
          <button
            type="button"
            aria-disabled={busy || undefined}
            aria-busy={pressed === "lock" || undefined}
            onClick={press(onLock)}
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(node, "lock"))}
          >
            {waiting("lock") ? SIGNING_OUT : fault === "noAnswer" || fault === "refused" ? "Retry" : LOCK}
          </button>
          <button
            type="button"
            aria-disabled={busy || undefined}
            aria-busy={pressed === "erase" || undefined}
            onClick={press(onErase)}
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(node, "erase"))}
          >
            {waiting("erase") ? SIGNING_OUT : ERASE}
          </button>
        </>
      }
    />
  );
}
