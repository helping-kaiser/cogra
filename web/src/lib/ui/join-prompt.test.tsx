import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { JoinPrompt } from "./join-prompt";

// GuestGate.md:21 — "WHEN tap the scrim or press system Back or Escape -> the
// ask closes AND the read stands where it was". The scrim is the dialog's own
// `::backdrop`, so a tap on it targets the dialog, outside its box.
describe("JoinPrompt", () => {
  it("closes on a tap on its scrim", () => {
    const onClose = vi.fn();
    render(<JoinPrompt open onClose={onClose} />);
    const dialog = screen.getByTestId("join-prompt") as HTMLDialogElement;
    dialog.getBoundingClientRect = () => new DOMRect(40, 300, 320, 180);
    fireEvent.click(dialog, { clientX: 200, clientY: 120 });
    expect(dialog.open).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stays up on a tap on its own surface's padding", () => {
    const onClose = vi.fn();
    render(<JoinPrompt open onClose={onClose} />);
    const dialog = screen.getByTestId("join-prompt") as HTMLDialogElement;
    dialog.getBoundingClientRect = () => new DOMRect(40, 300, 320, 180);
    fireEvent.click(dialog, { clientX: 200, clientY: 310 });
    expect(dialog.open).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });
});

// The layer laid out at y=200..500, x=40..360: the scrim is everything outside it.
const PAD_POINT = { clientX: 200, clientY: 204 };
const SCRIM_POINT = { clientX: 200, clientY: 100 };

function layOut() {
  const onDrop = vi.fn();
  render(
    <JoinPrompt open onClose={onDrop} />,
  );
  const dialog = screen.getByTestId("join-prompt");
  dialog.getBoundingClientRect = () => new DOMRect(40, 200, 320, 300);
  return { dialog, onDrop };
}

describe("JoinPrompt's scrim press", () => {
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
    fireEvent.pointerDown(screen.getByText("Join the conversation"), PAD_POINT);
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
