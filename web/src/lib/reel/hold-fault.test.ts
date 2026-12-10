// Whose hold the stream's error snackbar says (Reel.md, jakob 2026-12-09):
// a failure is owned by its clip; only that clip's own report takes it away,
// and a newer failure anywhere replaces it.

import { describe, expect, it } from "vitest";

import type { RowLineState } from "@/lib/ui/row-line";
import { reportHoldLine, type HoldOwner } from "./hold-fault";

const failed = (): RowLineState => ({ kind: "didntSign", onRetry: () => {} });

/** Clip A's hold has failed: the snackbar stands for it. */
function aFailed() {
  const line = failed();
  const report = reportHoldLine(null, "a", line);
  expect(report.effect).toBe("raise");
  return { owner: report.owner as HoldOwner, line };
}

describe("reportHoldLine", () => {
  it("leaves A's failure standing when another clip's control mounts and reports null", () => {
    const { owner, line } = aFailed();
    const report = reportHoldLine(owner, "b", null);
    expect(report.effect).toBe("none");
    expect(report.owner).toEqual({ clip: "a", line });
  });

  it("leaves A's failure standing when another clip's own line goes or only waits", () => {
    const { owner } = aFailed();
    expect(reportHoldLine(owner, "b", { kind: "signing" }).effect).toBe("none");
    expect(reportHoldLine(owner, "b", null).owner).toBe(owner);
  });

  it("lets another clip's new failure replace A's, the newer standing", () => {
    const { owner } = aFailed();
    const refused: RowLineState = { kind: "writeRule" };
    const report = reportHoldLine(owner, "b", refused);
    expect(report).toEqual({ effect: "raise", owner: { clip: "b", line: refused } });
    // A's later null then touches nothing: the snackbar is B's.
    expect(reportHoldLine(report.owner, "a", null).effect).toBe("none");
  });

  it("takes A's failure away on A's own null (Retry, another act, its control gone)", () => {
    const { owner } = aFailed();
    expect(reportHoldLine(owner, "a", null)).toEqual({ effect: "clear", owner: null });
  });

  it("raises A's failure once, however often the same line is reported", () => {
    const { owner, line } = aFailed();
    expect(reportHoldLine(owner, "a", line).effect).toBe("none");
    expect(reportHoldLine(owner, "a", failed()).effect).toBe("raise");
  });
});
