"use client";

// THE DELETION BAND (design/components/navigation/DeletionBand.jsx; its prompt
// and FeedDeleting.md). A confirmed deletion runs at a deadline and can be
// canceled until then, and this band carries that fact on every logged-in
// surface: the when, and the way back.
//
// A SIBLING OF `BorrowedViewBand`, NOT THE SAME BAND: it is filled with the
// shell's own chrome (`surface-bar`, which is `surface-container`) and its line
// is `on-surface`, where the borrowed band is bare and secondary. Never
// `--error` — the reader asked for this, and it is proceeding as asked.
//
// The line is the caller's (`bandLine`), so the forward ladder's count is
// composed once, beside the other deletion words.

import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { InlineAction } from "@/lib/ui2/inline-action";
import { RowLine } from "./row-line";

export function DeletionBand({
  line,
  onCancel,
  busy = false,
  failed = false,
  node,
  testId = "deletion-band",
  className,
}: {
  line: string;
  onCancel: () => void;
  busy?: boolean;
  /**
   * The last Cancel did not go through — LAYOUT B (FeedDeleting.md:21, :25;
   * SettingsDeleting.md:17, :19; jakob 2026-12-16, point 17): the sentence
   * keeps its line whole, and under it, on a line of its own, `That didn't go
   * through.` in the failure voice with Retry at its end (`.fault`,
   * `.fault.retry`), the key card's `attachFault` row; Cancel is gone while
   * it stands. Never the snackbar.
   */
  failed?: boolean;
  /** The registered band (`feed.deletionBand`, `settings.deletionBand`); its parts are `line`, `cancel`, `fault` and `fault.retry`. */
  node?: DataNode;
  testId?: string;
  /** Placement only — the bleed through a padded host's gutter. */
  className?: string;
}) {
  return (
    <div
      {...testAttributes(node, testId)}
      // The row wraps (DeletionBand.jsx `flexWrap`): at rest the line and
      // Cancel share it; failed, the fault takes a line of its own beneath.
      className={`flex flex-wrap items-center gap-2 border-b border-outline-variant bg-surface-container px-6 py-2${className === undefined ? "" : ` ${className}`}`}
    >
      <span
        {...testAttributes(part(node, "line"), `${testId}-line`)}
        className="flex-1 text-body-small text-on-surface"
      >
        {line}
      </span>
      {failed ? (
        <div className="basis-full">
          <RowLine
            state={{ kind: "didntGoThrough", onRetry: () => (busy ? undefined : onCancel()) }}
            node={part(node, "fault")}
            testId={`${testId}-failed`}
          />
        </div>
      ) : (
        <span className="flex flex-none items-center">
          <InlineAction size="sm" onClick={onCancel} busy={busy} node={part(node, "cancel")} testId={`${testId}-cancel`}>
            Cancel
          </InlineAction>
        </span>
      )}
    </div>
  );
}
