import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StanceAlternates } from "./stance-alternates";

// The layer laid out at y=200..500, x=40..360: the scrim is everything outside it.
const PAD_POINT = { clientX: 200, clientY: 204 };
const SCRIM_POINT = { clientX: 200, clientY: 100 };

function layOut() {
  const onDrop = vi.fn();
  render(
    <StanceAlternates
      mode="sliders"
      pick={{ pDirected: 0, pInterest: 0 }}
      onPick={() => {}}
      onCommit={() => {}}
      onCancel={onDrop}
    />,
  );
  const dialog = screen.getByTestId("stance-alternates");
  dialog.getBoundingClientRect = () => new DOMRect(40, 200, 320, 300);
  return { dialog, onDrop };
}

describe("StanceAlternates's scrim press", () => {
  it("drops on a press that starts and ends on the scrim", () => {
    const { dialog, onDrop } = layOut();
    fireEvent.pointerDown(dialog, SCRIM_POINT);
    fireEvent.click(dialog, SCRIM_POINT);
    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it("stays up on a press on its own padding", () => {
    const { dialog, onDrop } = layOut();
    fireEvent.pointerDown(dialog, PAD_POINT);
    fireEvent.click(dialog, PAD_POINT);
    expect(onDrop).not.toHaveBeenCalled();
  });

  // A press and release on two elements click their common ancestor, so a
  // selection dragged out of the layer arrives as a click on the dialog.
  it("stays up when a press begun inside is released on the scrim", () => {
    const { dialog, onDrop } = layOut();
    fireEvent.pointerDown(screen.getByRole("heading", { level: 2 }), PAD_POINT);
    fireEvent.click(dialog, SCRIM_POINT);
    fireEvent.pointerDown(dialog, PAD_POINT);
    fireEvent.click(dialog, SCRIM_POINT);
    expect(onDrop).not.toHaveBeenCalled();

    // The next press is read on its own.
    fireEvent.pointerDown(dialog, SCRIM_POINT);
    fireEvent.click(dialog, SCRIM_POINT);
    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it("stays up when a press begun on the scrim is released inside", () => {
    const { dialog, onDrop } = layOut();
    fireEvent.pointerDown(dialog, SCRIM_POINT);
    fireEvent.click(dialog, PAD_POINT);
    expect(onDrop).not.toHaveBeenCalled();
  });
});
