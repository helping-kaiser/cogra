"use client";

// REPORT, CONFIRMED BEFORE IT GOES (design/designs/canonical/screens/
// ReportConfirm.jsx; ruling 75). What a menu's tail row opens: one sheet naming
// the thing, and the pair Report / Cancel under it.
//
// A SHEET, NOT A THINK-TWICE DIALOG. Reporting destroys nothing, so it takes the
// sheet's grammar: the menu closes and this rises in its place, the scrim, the
// swipe, Back and Escape drop it with nothing sent, `Report` is the filled
// commit and `Cancel` the quiet way out — the inverse of `RemoveConfirm`'s pair,
// because a removal destroys and a report does not.
//
// IT NEVER CONNECTS TO REPORT-A-PROBLEM: reporting content must not read as
// reporting the app, so nothing here names or opens it.
//
// A REPORT THAT DOES NOT GO OUT KEEPS THE SHEET UP (ReportConfirm.md:11-15,
// FeedReportConfirm.md:11-15): its line stands in the sheet above the pair,
// never on the snackbar, which only ever says a report went out. No answer
// and an answered refusal (the thing gone) turn `Report` into `Retry`; the
// day's reports spent keeps `Report`, since asking again at once meets the
// same answer.

import { useCallback, useRef, useState } from "react";

import { hasCode, type Outcome } from "@/lib/api/outcome";
import { type ActPress, useActSurface } from "@/lib/session/act-surface";
import { NO_ANSWER_LINE, NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { part, type DataNode } from "@/lib/ui/data-node";
import { TransportError } from "@/lib/ui/transport-error";
import { BottomSheet } from "./bottom-sheet";
import { PillButton } from "./pill-button";
import { NOT_A_RETRY_LIMIT_LINE } from "./task-page";

/** Why the last press did not go out: no answer, refused or gone, or the day's rate limit spent. */
export type ReportFault = "failed" | "refused" | "limited";

/** The board's `REPORT_FAULT_LINES` (`_shared.jsx` `ReportPostSheet`), verbatim. */
export const REPORT_FAULT_LINES: Record<ReportFault, string> = {
  failed: NO_ANSWER_LINE,
  refused: NOT_THROUGH_LINE,
  limited: NOT_A_RETRY_LIMIT_LINE,
};

/** The fault a report's non-success outcome reads as. */
export function reportFaultOf(outcome: Outcome<unknown>): ReportFault {
  if (outcome.kind === "failed") return "failed";
  return hasCode(outcome, "RATE_LIMITED") ? "limited" : "refused";
}

/**
 * The report's commit, shared by every host: one press sends one report; gone
 * out, `onReported` closes the sheet and says so; otherwise the fault stays
 * for the sheet to show until it is closed (`clear`) or the next press. A
 * `send` that answers null has nothing to report yet, and the press does nothing.
 * The sheet (`open`, `close`) is its opener's: another account finds it closed,
 * with no line and no wait, and the report still out answers its presser alone.
 */
export function useReportCommit({
  open,
  close,
  send,
  onReported,
}: {
  open: boolean;
  close: () => void;
  send: (press: ActPress) => Promise<Outcome<unknown>> | null;
  onReported: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [fault, setFault] = useState<ReportFault | null>(null);
  const flight = useRef<ActPress | null>(null);
  const pressed = useActSurface(open, {
    close: () => {
      flight.current = null;
      setSending(false);
      setFault(null);
      close();
    },
  });
  const commit = async () => {
    if (sending) return;
    const press = pressed();
    const sent = press === null ? null : send(press);
    if (press === null || sent === null) return;
    flight.current = press;
    setSending(true);
    const outcome = await sent;
    const waiting = flight.current === press;
    if (waiting) {
      flight.current = null;
      setSending(false);
    }
    if (outcome.kind === "success") {
      if (waiting) setFault(null);
      if (press.mine()) onReported();
      else if (waiting) close();
    } else if (waiting && press.still()) {
      setFault(reportFaultOf(outcome));
    }
  };
  const clear = useCallback(() => setFault(null), []);
  return { sending, fault, commit, clear };
}

export function ReportConfirm({
  open,
  onClose,
  onReport,
  sending,
  fault = null,
  title = "Report this post?",
  node,
  stacked = false,
  testId,
}: {
  open: boolean;
  /** Cancel, the scrim, the swipe, Back and Escape: nothing is sent. */
  onClose: () => void;
  /** The commit. */
  onReport: () => void;
  /** A report is in flight: the commit stands down so one tap sends one mail. */
  sending: boolean;
  /** The last press did not go out: its line stands above the pair. */
  fault?: ReportFault | null;
  /** The heading names the thing (ReportConfirm.md:5). */
  title?: string;
  /** The registered sheet (`postDetail.reportSheet`); its parts follow. */
  node?: DataNode;
  /**
   * Raised over another sheet — a comment's Report over the thread
   * (CommentMenu.md:29: `postDetail.reportSheet` rises stacked over the thread).
   */
  stacked?: boolean;
  testId: string;
}) {
  return (
    <BottomSheet open={open} onClose={onClose} title={title} testId={testId} node={node} stacked={stacked}>
      {/* The title, then the answers (_shared.jsx `ReportPostSheet`; seam 314:
          the sheet says nothing more about where a report goes). The fault line
          is drawn unnamed, so no registered path moves. */}
      {fault !== null && (
        <div className="pt-2">
          <TransportError testId={`${testId}-line`} message={REPORT_FAULT_LINES[fault]} />
        </div>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <PillButton
          testId={`${testId}-cancel`}
          node={part(node, "cancel")}
          variant="text"
          onClick={onClose}
        >
          Cancel
        </PillButton>
        <PillButton
          testId={`${testId}-report`}
          node={part(node, "report")}
          disabled={sending}
          onClick={onReport}
        >
          {fault === "failed" || fault === "refused" ? "Retry" : "Report"}
        </PillButton>
      </div>
    </BottomSheet>
  );
}
