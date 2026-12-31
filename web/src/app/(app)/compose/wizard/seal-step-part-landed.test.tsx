// The seal once part of a press landed: the post itself is out and a tag or a
// citation of it is not (NetworkError.md:81; SealFaultBug.md:61-69; the boards
// NetworkError `part-landed` and SealFaultBug `landed` = `part`).

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { PartLanded } from "@/lib/compose/seal-fault";
import { emptyWizard } from "@/lib/compose/wizard";
import { newReferenceDraft } from "@/lib/references/draft";
import { newTagDraft } from "@/lib/topics/draft";
import { SealStep, type SealFault } from "./seal-step";

const citation = (id: string, label: string) =>
  newReferenceDraft(id, { kind: "Post" as const, label, href: `/p/${id}` });

const STATE = {
  ...emptyWizard(),
  title: "Salt maps of the coast road",
  tags: [newTagDraft("saltmaps")],
  references: [citation("p-1", "The long way home"), citation("p-2", "Tide tables")],
};
const PART: PartLanded = { tags: [true], references: [false, false] };

function renderStep(
  extra: Partial<{ fault: SealFault | null; landed: PartLanded | null; signing: boolean; swapped: boolean; state: typeof STATE }> = {},
) {
  const act = {
    onSheet: vi.fn(), onLicense: vi.fn(), onReferences: vi.fn(), onTags: vi.fn(), onStagedPDirected: vi.fn(),
    onSetStance: vi.fn(), onKeepAdjusting: vi.fn(), onSetAnyway: vi.fn(), onStanceHelp: vi.fn(), onSensitive: vi.fn(),
    onHelp: vi.fn(), onLicenseHelp: vi.fn(), onKeyHelp: vi.fn(), onWriteRuleHelp: vi.fn(), onSign: vi.fn(),
    onRetry: vi.fn(), onRetryUploads: vi.fn(), onBack: vi.fn(), onRestoreKey: vi.fn(), onKeepDraft: vi.fn(),
    onRemoveRefused: vi.fn(), onReport: vi.fn(), onDiscard: vi.fn(), onDiscardConfirmed: vi.fn(),
    onKeepDiscarding: vi.fn(), onClose: vi.fn(),
  };
  render(
    <SealStep
      state={STATE}
      sheet="none"
      stagedPDirected={0.1}
      confirmingUnreachable={false}
      signing={false}
      swapped={false}
      slow={false}
      keyOnDevice
      fault={null}
      landed={PART}
      discarding={false}
      {...act}
      {...extra}
    />,
  );
  return act;
}

const slotOf = (testId: string) => screen.getByTestId(testId).lastElementChild!;

describe("the seal with its post landed and a part of it not", () => {
  it("NetworkError.md:81 each landed row reads Landed in its count's slot, the total and the commit count the rest", () => {
    const { onSign, onClose } = renderStep();
    for (const row of ["wizard-seal-post", "wizard-seal-tags"]) {
      expect(slotOf(row)).toHaveTextContent(/^Landed$/);
      // The count's own quiet register (ActsCard.jsx).
      expect(slotOf(row).className).toBe("flex-none text-label-small text-on-surface-variant");
    }
    expect(slotOf("wizard-open-cited")).toHaveTextContent("2 citations");
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent(/^2 things, signed together$/);
    expect(screen.getByTestId("wizard-sign")).toHaveTextContent(/^Sign 2 things$/);
    expect(screen.queryByTestId("wizard-back")).toBeNull();
    fireEvent.click(screen.getByTestId("wizard-sign"));
    expect(onSign).toHaveBeenCalledOnce();
    expect(screen.getByTestId("wizard-close")).toHaveTextContent(/^Close$/);
    fireEvent.click(screen.getByTestId("wizard-close"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("counts one thing left in the total's own singular", () => {
    renderStep({
      state: { ...STATE, references: [citation("p-1", "The long way home")] },
      landed: { tags: [true], references: [false] },
    });
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent(/^1 thing, signed$/);
    expect(screen.getByTestId("wizard-sign")).toHaveTextContent(/^Sign 1 thing$/);
  });

  it("a row some of whose acts landed counts the ones left, never Landed", () => {
    renderStep({ landed: { tags: [true], references: [true, false] } });
    expect(slotOf("wizard-open-cited")).toHaveTextContent("1 citation");
    expect(slotOf("wizard-open-cited")).not.toHaveTextContent("Landed");
  });

  it.each([
    ["NetworkError.md:27", { kind: "offline" } as const, "That didn't send. Try again."],
    ["NetworkError.md:13", { kind: "offline", noWordBack: true } as const, "Can't reach the server — this may or may not have gone through."],
  ])("%s no answer reads its line with Retry in the commit's place, over Close, and nothing reads as unsigned", (_rule, fault, line) => {
    const { onRetry, onSign, onClose } = renderStep({ fault });
    expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(line);
    expect(screen.queryByTestId("wizard-sign")).toBeNull();
    expect(screen.queryByTestId("wizard-back")).toBeNull();
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(screen.queryByText(/Nothing was signed/)).toBeNull();
    fireEvent.click(screen.getByTestId("wizard-retry"));
    fireEvent.click(screen.getByTestId("wizard-close"));
    expect([onRetry, onClose, onSign].map((spy) => spy.mock.calls.length)).toEqual([1, 1, 0]);
  });

  it.each([
    ["NetworkError.md:37-41", "That didn't go through. Try again."],
    ["NetworkError.md:43", "Verify your email first — the link is in your inbox."],
  ])("%s an answered fault reads its line with Retry in the commit's place, over Close, the landed rows kept", (_rule, line) => {
    const { onRetry, onSign, onClose } = renderStep({ fault: { kind: "notThrough", line } });
    expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(line);
    expect(screen.queryByTestId("wizard-sign")).toBeNull();
    expect(screen.queryByTestId("wizard-back")).toBeNull();
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent(/^2 things, signed together$/);
    fireEvent.click(screen.getByTestId("wizard-retry"));
    fireEvent.click(screen.getByTestId("wizard-close"));
    expect([onRetry, onClose, onSign].map((spy) => spy.mock.calls.length)).toEqual([1, 1, 0]);
  });

  it("the commit reads its participle while it signs, and Close refuses with it", () => {
    const { onSign, onClose } = renderStep({ signing: true, swapped: true });
    expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Signing and publishing…");
    fireEvent.click(screen.getByTestId("wizard-sign"));
    fireEvent.click(screen.getByTestId("wizard-close"));
    expect(onSign).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("SealFaultBug.md:61-69 the notice drops its claim; Try again, Report a problem and Close, never Discard the post", () => {
    const { onRetry, onReport, onClose, onDiscard } = renderStep({ fault: { kind: "bug" } });
    const notice = screen.getByTestId("wizard-seal-bug");
    expect(notice).toHaveTextContent("This shouldn't have happened");
    expect(notice).toHaveTextContent("That's a fault on our side, not yours. Telling us helps us fix it.");
    expect(notice).not.toHaveTextContent("Nothing was signed");
    expect(slotOf("wizard-seal-post")).toHaveTextContent("Landed");
    expect(screen.queryByTestId("wizard-discard")).toBeNull();
    fireEvent.click(within(notice).getByTestId("wizard-try-again"));
    fireEvent.click(screen.getByTestId("wizard-report"));
    fireEvent.click(screen.getByTestId("wizard-close"));
    expect([onRetry, onReport, onClose].map((spy) => spy.mock.calls.length)).toEqual([1, 1, 1]);
    expect(onDiscard).not.toHaveBeenCalled();
    expect(screen.queryByTestId("wizard-discard-confirm")).toBeNull();
  });

  it("SealFaultBug.md:73 with no landed part every row, the total and the ways out read as before", () => {
    renderStep({ landed: null, fault: { kind: "bug" } });
    expect(screen.queryByText("Landed")).toBeNull();
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("4 things, signed together");
    expect(screen.getByTestId("wizard-discard")).toHaveTextContent("Discard the post");
    expect(screen.queryByTestId("wizard-close")).toBeNull();
  });

  it("the rule and the master spell the words the seal shows", () => {
    const canonical = join(process.cwd(), "..", "design", "designs", "canonical");
    const law = readFileSync(join(canonical, "behavior", "SealFaultBug.md"), "utf8");
    expect(law).toContain("That's a fault on our side, not yours. Telling us helps us fix it.");
    expect(readFileSync(join(canonical, "behavior", "NetworkError.md"), "utf8")).toContain("Sign 2 things");
  });
});
