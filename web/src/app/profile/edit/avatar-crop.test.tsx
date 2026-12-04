import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CENTERED } from "@/lib/ui2/media/crop";
import { AvatarCrop, AvatarCropRefusal } from "./avatar-crop";

function draw(extra: { opener?: "badge" | "edit"; settling?: boolean } = {}) {
  const handlers = { onCrop: vi.fn(), onNext: vi.fn(), onBack: vi.fn(), onLeave: vi.fn() };
  render(<AvatarCrop src="blob:face" crop={CENTERED} opener={extra.opener ?? "badge"} settling={extra.settling} {...handlers} />);
  return handlers;
}

// AvatarCrop.jsx / AvatarCrop.md: `Your picture`, the circle on the 390 × 390
// stage, the zoom track under it, no shape chips, Next pinned in the foot.
describe("AvatarCrop", () => {
  it("stands as its board draws it", () => {
    draw();
    expect(screen.getByRole("heading", { name: "Your picture" })).toHaveFocus();
    expect(screen.getByTestId("avatarCrop.viewport").style.aspectRatio).toBe("390 / 390");
    expect(screen.getByRole("slider", { name: "Zoom" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "The post's shape" })).not.toBeInTheDocument();
    // No VISIBLE line says how to move the picture (round 44); the stage's
    // visually hidden key description stays (seam 323, G3, kept as today).
    const lines = [...screen.getByTestId("avatarCrop").querySelectorAll("p")].filter(
      (p) => !p.classList.contains("sr-only"),
    );
    expect(lines).toEqual([]);
    const column = screen.getByTestId("avatarCrop.next").parentElement!;
    expect(column.lastElementChild).toBe(screen.getByTestId("avatarCrop.next"));
  });

  it("hands each way out to its host", () => {
    const handlers = draw();
    fireEvent.click(screen.getByTestId("avatarCrop.next"));
    expect(handlers.onNext).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText("Back to your profile"));
    expect(handlers.onBack).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText("Leave"));
    expect(handlers.onLeave).toHaveBeenCalledTimes(1);
  });

  // AvatarCrop.md:35-37 — the arrow names the screen it returns to.
  it.each([
    ["badge", "Back to your profile"],
    ["edit", "Back to the edit"],
  ] as const)("names its arrow for the %s entrance", (opener, label) => {
    draw({ opener });
    expect(screen.getByTestId("avatarCrop.header.back")).toHaveAccessibleName(label);
  });

  // AvatarCrop.md:23-25 — the hold: Next visible and inert under the quiet
  // settling line, announced as a status and never in the failure voice.
  it("holds Next under the settling line while the last change settles", () => {
    const handlers = draw({ settling: true });
    const settling = screen.getByTestId("avatarCrop.settling");
    expect(settling).toHaveAttribute("role", "status");
    expect(screen.getByTestId("avatarCrop.settling.line")).toHaveTextContent(/^Your last change is still settling\.$/);
    expect(screen.getByTestId("avatarCrop.settling.line").className).not.toMatch(/text-error/);
    const next = screen.getByTestId("avatarCrop.next");
    expect(next).toBeVisible();
    expect(next).toBeDisabled();
    fireEvent.click(next);
    expect(handlers.onNext).not.toHaveBeenCalled();
    // Over Next.
    expect(settling.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("draws no settling line when nothing settles", () => {
    draw();
    expect(screen.queryByTestId("avatarCrop.settling")).toBeNull();
    expect(screen.getByTestId("avatarCrop.next")).toBeEnabled();
  });

  it("says a refusal in the error voice on its registered line", () => {
    render(<AvatarCropRefusal>{"That file isn't a picture CoGra can read."}</AvatarCropRefusal>);
    const line = screen.getByTestId("avatarCrop.refusal");
    expect(line).toHaveAttribute("role", "alert");
    expect(line.className).toMatch(/\btext-label-small\b/);
    expect(line.className).toMatch(/\btext-error\b/);
  });
});
