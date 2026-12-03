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
// The scrim and system Back close it, still signed in, with focus back on
// the Sign out row (the caller's).

import { buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { DialogSurface } from "@/lib/ui2/dialog-surface";

const DIALOG: DataNode = { path: "settings.dialog" };

export function SignOutConfirm({
  onMakeCode,
  onLock,
  onErase,
  onDismiss,
}: {
  onMakeCode: () => void;
  onLock: () => void;
  onErase: () => void;
  onDismiss: () => void;
}) {
  return (
    <DialogSurface
      title="Sign out without a backup?"
      body={[
        "This browser holds the only copy of your key. Signing out leaves your key, your draft and any opinions you kept pending here, locked until you sign in again. Erase them instead, and no one — including CoGra — can bring them back.",
      ]}
      onDismiss={onDismiss}
      node={DIALOG}
      actions={
        <>
          <button
            type="button"
            onClick={onMakeCode}
            className={buttonClassName({ variant: "primary" })}
            {...testAttributes(part(DIALOG, "recovery"))}
          >
            Make a recovery code
          </button>
          <button
            type="button"
            onClick={onLock}
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(DIALOG, "lock"))}
          >
            Sign out, keep them locked
          </button>
          <button
            type="button"
            onClick={onErase}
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
