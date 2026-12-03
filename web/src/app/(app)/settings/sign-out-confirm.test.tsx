// The sign-out dialog's fault states, stood up on their own: each fault's
// line in the surface's `line` slot and the answer's word (NetworkError.md:67,
// :69; copy-voice *Faults by code*, `RATE_LIMITED`: "The submit stays").

import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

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
    ["limited", "Too many tries. Wait a little, then try again.", "Sign out, keep them locked"],
  ] as const)("%s reads its line in the dialog and the answer reads %s", (fault, line, word) => {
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

  it("the line stands between the body and the answers", () => {
    renderDialog("noAnswer");
    const body = screen.getByTestId("settings.dialog.body");
    const line = screen.getByTestId("settings.dialog.line");
    const answer = screen.getByTestId("settings.dialog.recovery");
    expect(body.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
