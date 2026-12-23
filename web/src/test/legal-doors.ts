// The line of three doors to the legal pages on a signed-out screen: its words
// and their order (`_shared.jsx` `LegalDoors`), and its registered names.

import { screen, within } from "@testing-library/react";
import { expect } from "vitest";

const DOORS = [
  { door: "imprint", words: "Imprint" },
  { door: "privacy", words: "Privacy Policy" },
  { door: "terms", words: "Terms" },
] as const;

/**
 * The line's three links, checked to be the drawn ones. `node` is the line's
 * registered name; null stands for a screen whose copy of it has none.
 */
export function theLegalDoors(node: string | null): HTMLElement[] {
  const line = node === null ? screen.getByRole("link", { name: "Imprint" }).parentElement! : screen.getByTestId(node);
  const doors = within(line).getAllByRole("link");
  expect(doors.map((door) => door.textContent)).toEqual(DOORS.map(({ words }) => words));
  expect(doors.map((door) => door.getAttribute("data-testid"))).toEqual(
    DOORS.map(({ door }) => (node === null ? null : `${node}.${door}`)),
  );
  expect(line.getAttribute("data-testid")).toBe(node);
  return doors;
}

/** Where the doors lead from a screen that names nothing about itself in their address. */
export const PLAIN_ADDRESSES = ["/imprint", "/privacy", "/terms"];

export const addressesOf = (doors: readonly HTMLElement[]) => doors.map((door) => door.getAttribute("href"));

/** No line of doors stands, by name or by its words. */
export function expectNoLegalDoors(): void {
  expect(screen.queryByRole("link", { name: "Imprint" })).toBeNull();
  expect(document.querySelector('[data-testid$=".legal"]')).toBeNull();
}
