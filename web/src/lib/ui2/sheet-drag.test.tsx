import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { useScrimPress } from "./sheet-drag";

// Laid out at y=200..500, x=40..360: the scrim is everything outside it.
const INSIDE = { clientX: 200, clientY: 204 };
const ON_SCRIM = { clientX: 200, clientY: 100 };

function Layer({ onDismiss }: { onDismiss: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const scrim = useScrimPress(ref, onDismiss);
  return (
    <dialog ref={ref} open data-testid="layer" {...scrim}>
      {/* A child that keeps its pointerdown to itself. */}
      <p data-testid="child" onPointerDown={(event) => event.stopPropagation()}>
        Words
      </p>
    </dialog>
  );
}

describe("useScrimPress", () => {
  it("reads where a press began even from a child that stops it", () => {
    const onDismiss = vi.fn();
    render(<Layer onDismiss={onDismiss} />);
    const layer = screen.getByTestId("layer");
    layer.getBoundingClientRect = () => new DOMRect(40, 200, 320, 300);
    fireEvent.pointerDown(screen.getByTestId("child"), INSIDE);
    fireEvent.click(layer, ON_SCRIM);
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.pointerDown(layer, ON_SCRIM);
    fireEvent.click(layer, ON_SCRIM);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
