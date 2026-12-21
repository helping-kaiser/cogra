"use client";

// SIGN OUT AND CLEAR THIS BROWSER? (design/designs/canonical/screens/
// SignOutClear.jsx; behavior/SignOutClear.md). Raised at every sign-out with
// the don't-remember switch on while this browser holds a backed key: the
// key goes with the session, and only the recovery code brings it back here,
// so the reader is asked first (jakob 2026-12-09). Nothing is cleared before
// an answer.
//
// Two answers: `Cancel` quiet on the left, `Sign out` filled on the right
// (:11). `Sign out` ends the session and clears this browser whatever the
// server answers (:15): no failure line, no Retry, no snackbar. Past 200ms
// the pressed answer reads `Signing out…` in its own place (:17), and the
// dialog wears its `signing` key (nodes.json SignOutClear, the `answer`
// chip). The scrim, Escape and system Back take Cancel's way (:19-:23); the
// caller returns focus to the Sign out row.

import { buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { DialogSurface } from "@/lib/ui2/dialog-surface";

import { SIGNING_OUT } from "./sign-out-confirm";

const DIALOG: DataNode = { path: "settings.dialog" };

/** SignOutClear.md:3, the web's words. */
export const SIGN_OUT_CLEAR_TITLE = "Sign out and clear this browser?";

/** SignOutClear.md:9, the web's words. */
export const SIGN_OUT_CLEAR_BODY =
  "Your key, your draft, any opinions you kept pending and what you've seen are cleared from this browser. To act with this account here again you'll need your recovery code.";

export function SignOutClear({
  onLeave,
  onDismiss,
  pressed = false,
  slow = false,
}: {
  /** `Sign out`: the session ends and this browser is cleared. */
  onLeave: () => void;
  /** `Cancel`, the scrim, Escape or Back: still signed in, nothing cleared. */
  onDismiss: () => void;
  /** `Sign out` was pressed and runs: the dialog holds and no answer takes a press. */
  pressed?: boolean;
  /** The sign-out has waited past 200ms. */
  slow?: boolean;
}) {
  const waiting = pressed && slow;
  const node: DataNode = waiting ? { ...DIALOG, key: "signing" } : DIALOG;
  return (
    <DialogSurface
      title={SIGN_OUT_CLEAR_TITLE}
      body={[SIGN_OUT_CLEAR_BODY]}
      locked={pressed}
      onDismiss={onDismiss}
      node={node}
      actions={
        <>
          <button
            type="button"
            aria-disabled={pressed || undefined}
            onClick={() => {
              if (!pressed) onDismiss();
            }}
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(node, "cancel"))}
          >
            Cancel
          </button>
          <button
            type="button"
            aria-disabled={pressed || undefined}
            aria-busy={pressed || undefined}
            onClick={() => {
              if (!pressed) onLeave();
            }}
            className={buttonClassName({ variant: "primary" })}
            {...testAttributes(part(node, "leave"))}
          >
            {waiting ? SIGNING_OUT : "Sign out"}
          </button>
        </>
      }
    />
  );
}
