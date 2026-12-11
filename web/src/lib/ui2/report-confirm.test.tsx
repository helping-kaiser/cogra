import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { failed, refused } from "@/lib/api/outcome";
import { REPORT_FAULT_LINES, ReportConfirm, reportFaultOf, type ReportFault } from "./report-confirm";

// THE SHEET'S OWN STATES (ReportConfirm.md:11-15; `_shared.jsx` `ReportPostSheet`'s
// `answer` chip): each fault's line above the pair, and the commit's word.

function sheet(fault: ReportFault | null) {
  render(
    <ReportConfirm open onClose={() => {}} onReport={() => {}} sending={false} fault={fault} testId="report" />,
  );
  return screen.getByTestId("report");
}

describe("ReportConfirm", () => {
  it("asks with no line and Report as its commit", () => {
    sheet(null);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("report-report")).toHaveTextContent(/^Report$/);
  });

  it.each([
    ["failed", "That didn't send. Try again.", "Retry"],
    ["refused", "That didn't go through. Try again.", "Retry"],
    ["limited", "You've reached the limit for now. Try again in a little while.", "Report"],
  ] as const)("a %s report reads its line above the pair and the commit %s", (fault, line, commit) => {
    sheet(fault);
    const alert = screen.getByTestId("report-line");
    expect(alert).toHaveTextContent(new RegExp(`^${line.replace(/\./g, "\\.")}$`));
    expect(alert).toHaveAttribute("role", "alert");
    // The failure voice (TransportError): the error role, never a snackbar.
    expect(alert.className).toMatch(/\btext-error\b/);
    expect(screen.getByTestId("report-report")).toHaveTextContent(new RegExp(`^${commit}$`));
    // Above the pair: the line comes before Cancel in the sheet.
    expect(
      alert.compareDocumentPosition(screen.getByTestId("report-cancel")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  // Phone widths (360, 393, 412): the line is free to wrap — nothing in it or its
  // slot holds a width or refuses to break, so the sheet never scrolls sideways.
  it.each([360, 393, 412])("lets the line wrap at %ipx", (width) => {
    Object.defineProperty(window, "innerWidth", { value: width, configurable: true, writable: true });
    sheet("limited");
    const alert = screen.getByTestId("report-line");
    for (const el of [alert, alert.parentElement!]) {
      expect(el.className).not.toMatch(/\b(whitespace-nowrap|truncate|w-\[|min-w-\[)/);
    }
  });
});

describe("reportFaultOf", () => {
  it("reads no answer, a RATE_LIMITED refusal and any other refusal apart", () => {
    expect(reportFaultOf(failed(new Error("net")))).toBe("failed");
    expect(reportFaultOf(refused([{ code: "RATE_LIMITED", message: "slow", field: null }]))).toBe("limited");
    expect(reportFaultOf(refused([{ code: "NOT_FOUND", message: "gone", field: ["target"] }]))).toBe("refused");
    expect(reportFaultOf(refused([{ code: "FORBIDDEN", message: "no", field: null }]))).toBe("refused");
  });

  it("keeps the board's three lines verbatim", () => {
    expect(REPORT_FAULT_LINES).toEqual({
      failed: "That didn't send. Try again.",
      refused: "That didn't go through. Try again.",
      limited: "You've reached the limit for now. Try again in a little while.",
    });
  });
});
