import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { NOT_A_RETRY_LIMIT_LINE, RATE_LIMITED_LINE } from "./task-page";

// The not-a-retry limit's sentence lives in one constant, and every view test
// asserts against that constant; this test pins the constant itself to the law
// lines that spell it (round 87, jakob 2026-12-15), so a wrong wording fails here.
const law = (board: string, line: number): string => {
  const file = join(process.cwd(), "..", "design", "designs", "canonical", "behavior", `${board}.md`);
  return readFileSync(file, "utf8").split("\n")[line - 1] ?? "";
};

describe("NOT_A_RETRY_LIMIT_LINE", () => {
  for (const [board, line] of [
    ["ReportConfirm", 15],
    ["FeedReportConfirm", 15],
    ["SignOutConfirm", 31],
    ["ChangeEmail", 27],
    ["ApplicantEmail", 21],
    ["ChangeEmailConfirm", 48],
    ["DeleteAccount", 25],
    ["DeleteAccountMail", 15],
    ["Join", 87],
    ["JoinErrors", 59],
    ["VerifyExpired", 55],
  ] as const) {
    it(`is the sentence ${board}.md:${line} spells`, () => {
      expect(law(board, line)).toContain(`the line ${NOT_A_RETRY_LIMIT_LINE} stands`);
    });
  }

  it("is not the retry's line, which the registration no longer reads (Join.md:87)", () => {
    expect(NOT_A_RETRY_LIMIT_LINE).not.toBe(RATE_LIMITED_LINE);
    expect(law("Join", 87)).not.toContain(RATE_LIMITED_LINE);
  });
});
