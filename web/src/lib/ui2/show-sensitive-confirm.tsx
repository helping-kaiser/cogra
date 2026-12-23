"use client";

// SHOW SENSITIVE CONTENT? (design/designs/canonical/screens/
// ShowSensitiveConfirm.jsx; ShowSensitiveConfirm.md): the window a member's
// tap on a veil raises before anything unveils. The same window wherever the
// veil stands, so it is registered once, under `feed`.

import { buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";

import { DialogSurface } from "./dialog-surface";

export const SHOW_SENSITIVE_TITLE = "Show sensitive content?";

const DIALOG: DataNode = { path: "feed.dialog" };

export function ShowSensitiveConfirm({
  onCancel,
  onShow,
  onAlwaysShow,
}: {
  /** `Cancel`, the scrim, Escape or Back: the post stays veiled. */
  onCancel: () => void;
  onShow: () => void;
  onAlwaysShow: () => void;
}) {
  return (
    <DialogSurface
      title={SHOW_SENSITIVE_TITLE}
      stacked
      onDismiss={onCancel}
      node={DIALOG}
      actions={
        <>
          <button
            type="button"
            onClick={onCancel}
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(DIALOG, "cancel"))}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onShow}
            className={buttonClassName({ variant: "primary" })}
            {...testAttributes(part(DIALOG, "show"))}
          >
            Show
          </button>
          <button
            type="button"
            onClick={onAlwaysShow}
            className={buttonClassName({ variant: "text" })}
            {...testAttributes(part(DIALOG, "always"))}
          >
            Always show
          </button>
        </>
      }
    />
  );
}
