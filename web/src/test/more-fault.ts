// A list's next page that did not arrive reads alike on every list (Feed.md:25;
// ProfileMoreFailed.md:5, :7), so every list's test asks it here.

import { within } from "@testing-library/react";
import { expect } from "vitest";

/** The line is the quiet row with its inline Retry; answers the Retry. */
export function expectQuietMoreFault(line: HTMLElement, retry: string): HTMLElement {
  expect(line).toHaveTextContent(/^Couldn't load more — Retry$/);
  expect(line).toHaveAttribute("role", "alert");
  expect(line).toHaveClass("text-body-medium", "text-on-surface-variant");
  expect(line.className).not.toContain("error");
  const action = within(line).getByTestId(retry);
  expect(action).toHaveTextContent(/^Retry$/);
  // Inline at the line's own end, never a button's pill beside it.
  expect(action).toHaveClass("text-label-small", "p-0");
  return action;
}

/** `line` ends the list: it stands after `last`, the last row on screen. */
export function expectAfter(last: Element, line: Element): void {
  expect(last.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
}
