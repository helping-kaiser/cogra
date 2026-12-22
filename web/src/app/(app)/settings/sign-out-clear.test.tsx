// SIGN OUT AND CLEAR THIS BROWSER? stood up on its own (SignOutClear.md): its
// words, its answers' order and weight, its registered parts, the wait's
// `Signing out…`, and the ways out that clear nothing. Which sign-out raises
// it, and what `Sign out` clears, are settings-view.test.tsx's.

import { fireEvent, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/test/providers";
import { SIGN_OUT_CLEAR_BODY, SIGN_OUT_CLEAR_TITLE, SignOutClear } from "./sign-out-clear";

function renderDialog(props: Partial<Parameters<typeof SignOutClear>[0]> = {}) {
  const onLeave = vi.fn();
  const onDismiss = vi.fn();
  renderWithProviders(<SignOutClear onLeave={onLeave} onDismiss={onDismiss} {...props} />);
  return { onLeave, onDismiss };
}

describe("the sign-out-and-clear dialog", () => {
  // :3, :9 (the web's words), :11.
  it("signoutclear_md_3_9_11_reads_its_title_and_body_word_for_word_cancel_quiet_left_sign_out_filled_right", () => {
    renderDialog();
    expect(SIGN_OUT_CLEAR_TITLE).toBe("Sign out and clear this browser?");
    expect(screen.getByTestId("settings.dialog.title")).toHaveTextContent(/^Sign out and clear this browser\?$/);
    expect(screen.getByTestId("settings.dialog.body").textContent).toBe(
      "Your key, your draft, any opinions you kept pending and what you've seen are cleared from this browser. To act with this account here again you'll need your recovery code.",
    );
    expect(SIGN_OUT_CLEAR_BODY).toBe(screen.getByTestId("settings.dialog.body").textContent);
    const cancel = screen.getByTestId("settings.dialog.cancel");
    const leave = screen.getByTestId("settings.dialog.leave");
    expect(cancel).toHaveTextContent(/^Cancel$/);
    expect(leave).toHaveTextContent(/^Sign out$/);
    // Cancel first (left), quiet; Sign out last (right), filled.
    expect(cancel.compareDocumentPosition(leave) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cancel.className).not.toBe(leave.className);
    expect(screen.getByTestId("settings.dialog")).not.toHaveAttribute("data-testid-key");
  });

  // Every part the board registers is worn (nodes.json SignOutClear).
  it("wears every settings.dialog part SignOutClear registers", () => {
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    const parts = Object.keys(registry.screens.SignOutClear!.nodes).filter((path) => path.startsWith("settings.dialog"));
    expect(parts.sort()).toEqual(
      ["settings.dialog", "settings.dialog.body", "settings.dialog.cancel", "settings.dialog.leave", "settings.dialog.title"].sort(),
    );
    renderDialog();
    for (const path of parts) expect(screen.getByTestId(path)).toBeInTheDocument();
  });

  // :13: focus moves to the title as the dialog opens.
  it("signoutclear_md_13_moves_focus_to_its_title", () => {
    renderDialog();
    expect(document.activeElement).toHaveTextContent("Sign out and clear this browser?");
  });

  // :15: Sign out is the one act; :19 Cancel clears nothing.
  it("signoutclear_md_15_19_sign_out_answers_leave_and_cancel_answers_dismiss", () => {
    const { onLeave, onDismiss } = renderDialog();
    fireEvent.click(screen.getByTestId("settings.dialog.cancel"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onLeave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("settings.dialog.leave"));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  // :23 (and Escape, the platform's Back for a dialog): Cancel's way.
  it("signoutclear_md_21_23_escape_takes_cancels_way", () => {
    const { onLeave, onDismiss } = renderDialog();
    fireEvent(screen.getByTestId("settings.dialog"), new Event("cancel", { cancelable: true }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onLeave).not.toHaveBeenCalled();
  });

  // :17: past 200ms the pressed answer reads Signing out… in its own place;
  // the dialog and its parts wear the `signing` key; nothing takes a press.
  it("signoutclear_md_17_a_slow_sign_out_reads_signing_out_and_holds", () => {
    const { onLeave, onDismiss } = renderDialog({ pressed: true, slow: true });
    const leave = screen.getByTestId("settings.dialog.leave");
    expect(leave).toHaveTextContent(/^Signing out…$/);
    expect(leave).toHaveAttribute("aria-busy", "true");
    for (const path of ["", ".title", ".body", ".cancel", ".leave"]) {
      expect(screen.getByTestId(`settings.dialog${path}`)).toHaveAttribute("data-testid-key", "signing");
    }
    fireEvent.click(leave);
    fireEvent.click(screen.getByTestId("settings.dialog.cancel"));
    expect(onLeave).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("before 200ms the pressed answer keeps its word and the dialog no key", () => {
    renderDialog({ pressed: true, slow: false });
    expect(screen.getByTestId("settings.dialog.leave")).toHaveTextContent(/^Sign out$/);
    expect(screen.getByTestId("settings.dialog")).not.toHaveAttribute("data-testid-key");
  });
});
