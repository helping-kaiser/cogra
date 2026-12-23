"use client";

// ALWAYS SHOW SENSITIVE CONTENT? (design/designs/canonical/screens/
// AlwaysShowConfirm.jsx; AlwaysShowConfirm.md): the window the switch raises
// before it turns on. Turning it off asks nothing.

import { DialogSurface } from "@/lib/ui2/dialog-surface";
import { buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";

export const ALWAYS_SHOW_TITLE = "Always show sensitive content?";

const DIALOG: DataNode = { path: "settings.dialog" };

export function AlwaysShowConfirm({
  onTurnOn,
  onDismiss,
}: {
  onTurnOn: () => void;
  /** `Cancel`, the scrim, Escape or Back: the switch stays off. */
  onDismiss: () => void;
}) {
  return (
    <DialogSurface
      title={ALWAYS_SHOW_TITLE}
      onDismiss={onDismiss}
      node={DIALOG}
      actions={
        <>
          <button
            type="button"
            onClick={onDismiss}
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(DIALOG, "cancel"))}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onTurnOn}
            className={buttonClassName({ variant: "primary" })}
            {...testAttributes(part(DIALOG, "unveil"))}
          >
            Turn on
          </button>
        </>
      }
    />
  );
}
