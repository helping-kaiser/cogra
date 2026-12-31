// The reply's seal once the reply itself is out and a tag or a citation of it
// is not (ReplySeal.md:53-57; the board ReplySeal `bug-part-landed`).

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { emptyReply, type ReplyTarget } from "@/lib/compose/reply-wizard";
import type { PartLanded, SealFault } from "@/lib/compose/seal-fault";
import { newReferenceDraft } from "@/lib/references/draft";
import { newTagDraft } from "@/lib/topics/draft";
import { ReplySealStep } from "./reply-seal-step";

const TARGET: ReplyTarget = {
  id: "p-1",
  kind: "post",
  label: "The long way home",
  authorHandle: "ada",
  authorName: "Ada",
  avatarUrl: null,
  snippet: "Salt maps of the coast road.",
};
const STATE = {
  ...emptyReply(TARGET),
  step: "seal" as const,
  words: "Still here.",
  tags: [newTagDraft("saltmaps")],
  references: [newReferenceDraft("p-2", { kind: "Post" as const, label: "Tide tables", href: "/p/p-2" })],
};
const PART: PartLanded = { tags: [true], references: [false] };

function renderSeal(extra: Partial<{ fault: SealFault | null; landed: PartLanded | null; signing: boolean; swapped: boolean }> = {}) {
  const act = {
    onSheet: vi.fn(), onLicense: vi.fn(), onStagedStance: vi.fn(), onSetStance: vi.fn(), onTags: vi.fn(),
    onReferences: vi.fn(), onOpenTagPicker: vi.fn(), onOpenReferencePicker: vi.fn(), onSensitive: vi.fn(),
    onSensitiveReason: vi.fn(), onSensitiveHelp: vi.fn(), onKeyHelp: vi.fn(), onSign: vi.fn(), onRetry: vi.fn(),
    onRetryUploads: vi.fn(), onWriteRuleHelp: vi.fn(), onNotNow: vi.fn(), onReport: vi.fn(), onBack: vi.fn(),
    onDiscard: vi.fn(), onRestoreKey: vi.fn(), onClose: vi.fn(),
  };
  render(
    <ReplySealStep
      state={STATE}
      sheet="none"
      stagedStance={{ pDirected: 0.1, pInterest: 0.1 }}
      blocked={null}
      uploads={{ pending: 0, failed: 0, done: 0, total: 0, video: false, refused: false }}
      signing={false}
      swapped={false}
      slow={false}
      keyOnDevice
      fault={null}
      landed={PART}
      {...act}
      {...extra}
    />,
  );
  return act;
}

const slotOf = (testId: string) => screen.getByTestId(testId).lastElementChild!;

describe("the reply's seal with the reply landed and a part of it not", () => {
  it("ReplySeal.md:53-57 Landed rows, the rest counted, the notice without its claim, Close in the discard's place", () => {
    const { onRetry, onReport, onClose, onDiscard } = renderSeal({ fault: { kind: "bug" } });
    expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    expect(slotOf("reply-seal-tags")).toHaveTextContent(/^Landed$/);
    expect(slotOf("reply-seal-reference")).toHaveTextContent("1 citation");
    expect(screen.getByTestId("reply-seal-acts-total")).toHaveTextContent(/^1 thing, signed$/);
    // The board keeps both action rows.
    expect(screen.getByTestId("reply-open-tags")).toBeInTheDocument();
    expect(screen.getByTestId("reply-open-references")).toBeInTheDocument();
    const notice = screen.getByTestId("reply-seal-bug");
    expect(notice).toHaveTextContent("That's a fault on our side, not yours. Telling us helps us fix it.");
    expect(notice).not.toHaveTextContent("Nothing was signed");
    expect(screen.queryByTestId("reply-discard")).toBeNull();
    fireEvent.click(within(notice).getByTestId("reply-try-again"));
    fireEvent.click(screen.getByTestId("reply-report"));
    expect(screen.getByTestId("reply-close")).toHaveTextContent(/^Close$/);
    fireEvent.click(screen.getByTestId("reply-close"));
    expect([onRetry, onReport, onClose].map((spy) => spy.mock.calls.length)).toEqual([1, 1, 1]);
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it.each([
    ["NetworkError.md:27", { kind: "offline" } as const, "That didn't send. Try again."],
    ["NetworkError.md:13", { kind: "offline", noWordBack: true } as const, "Can't reach the server — this may or may not have gone through."],
  ])("%s no answer reads its line with Retry in the commit's place, over Close", (_rule, fault, line) => {
    const { onRetry, onSign, onClose } = renderSeal({ fault });
    expect(screen.getByTestId("reply-transport-error")).toHaveTextContent(line);
    expect(screen.queryByTestId("reply-sign")).toBeNull();
    expect(screen.queryByTestId("reply-back")).toBeNull();
    expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    fireEvent.click(screen.getByTestId("reply-retry"));
    fireEvent.click(screen.getByTestId("reply-close"));
    expect([onRetry, onClose, onSign].map((spy) => spy.mock.calls.length)).toEqual([1, 1, 0]);
  });

  it("NetworkError.md:81 with no fault the commit signs the rest beside Close", () => {
    const { onSign, onClose } = renderSeal();
    expect(screen.queryByTestId("reply-transport-error")).toBeNull();
    expect(screen.queryByTestId("reply-back")).toBeNull();
    expect(screen.getByTestId("reply-sign")).toHaveTextContent(/^Sign 1 thing$/);
    fireEvent.click(screen.getByTestId("reply-sign"));
    fireEvent.click(screen.getByTestId("reply-close"));
    expect(onSign).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    ["NetworkError.md:37-41", "That didn't go through. Try again."],
    ["NetworkError.md:43", "Verify your email first — the link is in your inbox."],
  ])("%s an answered fault reads its line with Retry in the commit's place, over Close, the landed rows kept", (_rule, line) => {
    const { onRetry, onSign, onClose } = renderSeal({ fault: { kind: "notThrough", line } });
    expect(screen.getByTestId("reply-transport-error")).toHaveTextContent(line);
    expect(screen.queryByTestId("reply-sign")).toBeNull();
    expect(screen.queryByTestId("reply-back")).toBeNull();
    expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("reply-seal-acts-total")).toHaveTextContent(/^1 thing, signed$/);
    fireEvent.click(screen.getByTestId("reply-retry"));
    fireEvent.click(screen.getByTestId("reply-close"));
    expect([onRetry, onClose, onSign].map((spy) => spy.mock.calls.length)).toEqual([1, 1, 0]);
  });

  it("while it signs the commit reads its participle and Close refuses", () => {
    const { onClose } = renderSeal({ signing: true, swapped: true });
    expect(screen.getByTestId("reply-sign")).toHaveTextContent("Signing comment…");
    fireEvent.click(screen.getByTestId("reply-close"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("with no landed part the notice, the rows and the discard read as before", () => {
    renderSeal({ landed: null, fault: { kind: "bug" } });
    expect(screen.queryByText("Landed")).toBeNull();
    expect(screen.getByTestId("reply-seal-bug")).toHaveTextContent("Nothing was signed");
    expect(screen.getByTestId("reply-discard")).toBeInTheDocument();
    expect(screen.queryByTestId("reply-close")).toBeNull();
  });
});
