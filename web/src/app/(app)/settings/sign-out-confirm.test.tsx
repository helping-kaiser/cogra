// The sign-out dialog's fault states, stood up on their own: each fault's
// line in the surface's `line` slot and the answer's word (NetworkError.md:67,
// :69; copy-voice *Faults by code*, `RATE_LIMITED`: "The submit stays").

import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";

import { renderWithProviders } from "@/test/providers";
import { SignOutConfirm } from "./sign-out-confirm";
import type { LockFault } from "./sign-out-locked";

function renderDialog(fault: LockFault | null) {
  return renderWithProviders(
    <SignOutConfirm onMakeCode={vi.fn()} onLock={vi.fn()} onErase={vi.fn()} onDismiss={vi.fn()} fault={fault} />,
  );
}

describe("the sign-out dialog's lock fault", () => {
  it.each([
    ["noAnswer", "That didn't send. Try again.", "Retry"],
    ["refused", "That didn't go through. Try again.", "Retry"],
    ["limited", NOT_A_RETRY_LIMIT_LINE, "Sign out, keep them locked"],
  ] as const)("%s: the line %s in the dialog, the answer reading %s", (fault, line, word) => {
    renderDialog(fault);
    const faultLine = screen.getByTestId("settings.dialog.line");
    expect(faultLine).toHaveTextContent(line);
    expect(faultLine).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("settings.dialog.lock")).toHaveTextContent(word);
    // The pair stays as drawn.
    expect(screen.getByTestId("settings.dialog.recovery")).toHaveTextContent("Make a recovery code");
    expect(screen.getByTestId("settings.dialog.erase")).toHaveTextContent("Erase them and sign out");
  });

  it("no fault, no line, the answer in its own word", () => {
    renderDialog(null);
    expect(screen.queryByTestId("settings.dialog.line")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings.dialog.lock")).toHaveTextContent("Sign out, keep them locked");
  });

  // nodes.json SignOutConfirm: the dialog and its parts wear the `answer`
  // chip's value — the fault's, and `signing` while the pressed answer waits.
  it.each([
    ["noAnswer", "failed"],
    ["refused", "refused"],
    ["limited", "limited"],
  ] as const)("%s keys the dialog and its parts %s", (fault, key) => {
    renderDialog(fault);
    for (const path of ["", ".title", ".body", ".line", ".recovery", ".lock", ".erase"]) {
      expect(screen.getByTestId(`settings.dialog${path}`)).toHaveAttribute("data-testid-key", key);
    }
  });

  it("unpressed and unfaulted, the dialog wears no key", () => {
    renderDialog(null);
    expect(screen.getByTestId("settings.dialog")).not.toHaveAttribute("data-testid-key");
  });

  // SignOutConfirm.md (question 12): the pressed answer, and only it, reads
  // Signing out… once slow; the dialog and its parts keyed `signing`, no line.
  it.each(["lock", "erase"] as const)("a slow %s reads Signing out… in its own place", (pressed) => {
    renderWithProviders(
      <SignOutConfirm
        onMakeCode={vi.fn()}
        onLock={vi.fn()}
        onErase={vi.fn()}
        onDismiss={vi.fn()}
        pressed={pressed}
        slow
        fault="noAnswer"
      />,
    );
    const other = pressed === "lock" ? "erase" : "lock";
    expect(screen.getByTestId(`settings.dialog.${pressed}`)).toHaveTextContent(/^Signing out…$/);
    expect(screen.getByTestId(`settings.dialog.${other}`)).not.toHaveTextContent("Signing out…");
    expect(screen.queryByTestId("settings.dialog.line")).not.toBeInTheDocument();
    for (const path of ["", ".title", ".body", ".recovery", ".lock", ".erase"]) {
      expect(screen.getByTestId(`settings.dialog${path}`)).toHaveAttribute("data-testid-key", "signing");
    }
  });

  it("a press not yet slow keeps the answer's word", () => {
    renderWithProviders(
      <SignOutConfirm onMakeCode={vi.fn()} onLock={vi.fn()} onErase={vi.fn()} onDismiss={vi.fn()} pressed="lock" />,
    );
    expect(screen.getByTestId("settings.dialog.lock")).toHaveTextContent("Sign out, keep them locked");
    expect(screen.getByTestId("settings.dialog")).not.toHaveAttribute("data-testid-key");
  });

  it("the line stands between the body and the answers", () => {
    renderDialog("noAnswer");
    const body = screen.getByTestId("settings.dialog.body");
    const line = screen.getByTestId("settings.dialog.line");
    const answer = screen.getByTestId("settings.dialog.recovery");
    expect(body.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
