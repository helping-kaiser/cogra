import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CENTERED, frameOf } from "@/lib/ui2/media/crop";
import { AvatarCrop, AvatarCropRefusal } from "./avatar-crop";

function draw(extra: { opener?: "badge" | "edit"; settling?: boolean } = {}) {
  const handlers = { onCrop: vi.fn(), onNext: vi.fn(), onBack: vi.fn(), onLeave: vi.fn() };
  render(<AvatarCrop picked={{ kind: "fine", src: "blob:face" }} crop={CENTERED} opener={extra.opener ?? "badge"} settling={extra.settling} {...handlers} />);
  return handlers;
}

function drawRefused(extra: { opener?: "badge" | "edit"; settling?: boolean } = {}) {
  const handlers = { onCrop: vi.fn(), onNext: vi.fn(), onBack: vi.fn(), onLeave: vi.fn() };
  render(
    <AvatarCrop
      picked={{ kind: "refused", line: "That file isn't a picture CoGra can read." }}
      crop={CENTERED}
      opener={extra.opener ?? "badge"}
      settling={extra.settling}
      {...handlers}
    />,
  );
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

  // AvatarCrop.md:49-51, :59 — a refused pick: the circle empty, the line
  // under it in the error voice, Next standing dimmed and moving nothing on,
  // no zoom, no Retry, no Remove it; the back arrow the way out.
  it.each(["badge", "edit"] as const)("opens empty under the refusal's line from the %s", (opener) => {
    const handlers = drawRefused({ opener });
    expect(screen.getByTestId("avatar-crop-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("avatarCrop.viewport")).toBeNull();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByTestId("avatarCrop.zoom")).toBeNull();
    const line = screen.getByTestId("avatarCrop.refusal");
    expect(line).toHaveTextContent(/^That file isn't a picture CoGra can read\.$/);
    expect(line).toHaveAttribute("role", "alert");
    expect(line.className).toMatch(/\btext-error\b/);
    // Under the circle, in the zoom's place: before the column's spacer and Next.
    expect(screen.getByTestId("avatar-crop-empty").nextElementSibling).toBe(line);
    const next = screen.getByTestId("avatarCrop.next");
    expect(next).toBeVisible();
    expect(next).toBeDisabled();
    fireEvent.click(next);
    expect(handlers.onNext).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /retry|remove it/i })).toBeNull();
    fireEvent.click(screen.getByTestId("avatarCrop.header.back"));
    expect(handlers.onBack).toHaveBeenCalledTimes(1);
  });

  it("draws the empty circle on the crop's own stage, between its gutters", () => {
    drawRefused();
    const stage = screen.getByTestId("avatar-crop-empty");
    expect(stage.style.aspectRatio).toBe("390 / 390");
    expect(stage).toHaveAttribute("aria-hidden", "true");
    expect(stage.className).toMatch(/-mx-6/);
    const circle = stage.firstElementChild as HTMLElement;
    // The live circle's place at each width (AvatarCrop.md:13, :15): 342 across
    // at a 390 column, scaled with the stage. The stage is square, so one
    // share stands for all four sides.
    const inset = circle.style.inset;
    expect(inset).toMatch(/^[\d.]+%$/);
    for (const [width, diameter] of [[360, 315.692], [390, 342], [672, 589.292]] as const) {
      const across = width * (1 - (2 * parseFloat(inset)) / 100);
      expect(across, `at ${width}`).toBeCloseTo(diameter, 2);
      expect(across, `at ${width}`).toBeCloseTo(frameOf("avatar", 1, width).width, 2);
    }
    expect(circle.className).toMatch(/\brounded-full\b/);
    expect(circle.className).toMatch(/\bbg-surface-container-highest\b/);
  });

  // The board draws `picked` and `last` as independent chips: both lines
  // stand, the refusal under the circle and the settling line over Next.
  it("keeps the settling line over Next when a refused pick meets a settling change", () => {
    drawRefused({ settling: true });
    const refusal = screen.getByTestId("avatarCrop.refusal");
    const settling = screen.getByTestId("avatarCrop.settling");
    const next = screen.getByTestId("avatarCrop.next");
    expect(refusal.compareDocumentPosition(settling) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(settling.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(next).toBeDisabled();
  });

  // nodes.json `AvatarCrop`: every registered path stands in the state that
  // draws it — the picture's state for the frame and the hold, the refused
  // pick's for the refusal.
  it("wears every path the registry gives AvatarCrop", () => {
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    const paths = Object.keys(registry.screens.AvatarCrop!.nodes);
    expect(paths.length).toBeGreaterThan(0);
    const worn = new Set<string>();
    const collect = () =>
      document.querySelectorAll("[data-testid]").forEach((element) => worn.add(element.getAttribute("data-testid")!));
    const fine = render(
      <AvatarCrop picked={{ kind: "fine", src: "blob:face" }} crop={CENTERED} opener="badge" settling onCrop={vi.fn()} onNext={vi.fn()} onBack={vi.fn()} onLeave={vi.fn()} />,
    );
    collect();
    fine.unmount();
    drawRefused();
    collect();
    expect(paths.filter((path) => !worn.has(path))).toEqual([]);
  });

  it("says a refusal in the error voice on its registered line", () => {
    render(<AvatarCropRefusal>{"That file isn't a picture CoGra can read."}</AvatarCropRefusal>);
    const line = screen.getByTestId("avatarCrop.refusal");
    expect(line).toHaveAttribute("role", "alert");
    expect(line.className).toMatch(/\btext-label-small\b/);
    expect(line.className).toMatch(/\btext-error\b/);
  });
});
