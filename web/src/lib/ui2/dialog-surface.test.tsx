import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DialogSurface } from "./dialog-surface";

// A surface laid out at y=200..500, x=40..360: the scrim is everything outside
// it, and the surface's own padding targets the dialog just as the scrim does.
const INSIDE = { clientX: 200, clientY: 204 };
const ON_SCRIM = { clientX: 200, clientY: 100 };

function raise({ locked = false } = {}) {
  const onDismiss = vi.fn();
  render(
    <DialogSurface title="Title" actions={null} onDismiss={onDismiss} locked={locked} testId="dialog">
      <p data-testid="words">Words</p>
    </DialogSurface>,
  );
  const dialog = screen.getByTestId("dialog");
  vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
    top: 200, bottom: 500, left: 40, right: 360, width: 320, height: 300, x: 40, y: 200,
  } as DOMRect);
  return { dialog, onDismiss };
}

describe("DialogSurface's scrim", () => {
  it("drops on a press that starts and ends on the scrim", () => {
    const { dialog, onDismiss } = raise();
    fireEvent.pointerDown(dialog, ON_SCRIM);
    fireEvent.click(dialog, ON_SCRIM);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("stays up on a press on its own padding", () => {
    const { dialog, onDismiss } = raise();
    fireEvent.pointerDown(dialog, INSIDE);
    fireEvent.click(dialog, INSIDE);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("stays up, locked, wherever it is pressed", () => {
    const { dialog, onDismiss } = raise({ locked: true });
    for (const point of [ON_SCRIM, INSIDE]) {
      fireEvent.pointerDown(dialog, point);
      fireEvent.click(dialog, point);
    }
    expect(onDismiss).not.toHaveBeenCalled();
  });

  // UI Events: a press and release on two elements click their common
  // ancestor, so a selection dragged out of the surface arrives as a click on
  // the dialog, at the release point.
  it("stays up when a press begun inside is released on the scrim", () => {
    const { dialog, onDismiss } = raise();
    fireEvent.pointerDown(screen.getByTestId("words"), INSIDE);
    fireEvent.click(dialog, ON_SCRIM);
    fireEvent.pointerDown(dialog, INSIDE);
    fireEvent.click(dialog, ON_SCRIM);
    expect(onDismiss).not.toHaveBeenCalled();

    // The next press is read on its own.
    fireEvent.pointerDown(dialog, ON_SCRIM);
    fireEvent.click(dialog, ON_SCRIM);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("stays up when a press begun on the scrim is released inside", () => {
    const { dialog, onDismiss } = raise();
    fireEvent.pointerDown(dialog, ON_SCRIM);
    fireEvent.click(dialog, INSIDE);
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
