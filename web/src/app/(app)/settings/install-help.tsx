"use client";

// ADD COGRA TO YOUR HOME SCREEN, WHERE THE BROWSER CANNOT ASK (design/designs/
// canonical/screens/SettingsInstallHelp.jsx; behavior/SettingsInstallHelp.md).
// The help dialog's shape: the row's own words as the title, one paragraph and
// `Close`. No link and no button that installs, because the browser offers a
// page none. The steps are the landing's iPhone steps, word for word.

import { useStageHistory } from "@/lib/compose/stage-history";
import { part, type DataNode } from "@/lib/ui/data-node";
import { Icon } from "@/lib/ui/icons";
import { DialogSurface } from "@/lib/ui2/dialog-surface";
import { PillButton } from "@/lib/ui2/pill-button";

const DIALOG: DataNode = { path: "settings.dialog" };

/** The row's label and the dialog's title. */
export const INSTALL_TITLE = "Add CoGra to your home screen";

export function InstallHelp({ onClose }: { onClose: () => void }) {
  // BACK CLOSES IT AND NEVER LEAVES SETTINGS (`:15`). Safari's Back is a plain
  // step in the history, not the close request a modal dialog hears, so the
  // open dialog stands one entry above the page. That hook hands a Back to the
  // dialog on top, so neither handler has work here; Forward opens nothing.
  useStageHistory({ surface: "settingsInstallHelp", level: 1, onBack: onClose, onForward: () => {} });
  return (
    <DialogSurface
      title={INSTALL_TITLE}
      body={[
        <p key="steps" className="m-0">
          In Safari, tap{" "}
          {/* The drawn ⋯, spoken `More`, never a typed glyph (copy-voice). */}
          <span role="img" aria-label="More" className="inline-flex rotate-90 align-[-0.22em] text-on-surface">
            <Icon name="more_vert" size={16} />
          </span>
          , then Share. Scroll down and tap Add to Home Screen. Turn on Open as Web App, then tap Add.
        </p>,
      ]}
      onDismiss={onClose}
      node={DIALOG}
      actions={
        <PillButton testId="settings-install-close" node={part(DIALOG, "close")} onClick={onClose}>
          Close
        </PillButton>
      }
    />
  );
}
