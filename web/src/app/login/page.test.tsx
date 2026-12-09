// THE FRAME BEFORE THE QUERY IS READ (jakob 2026-12-09, RULINGS.md "a post's own
// page is a seeing…", point 2): while the query is unread — the prerendered
// frame a cold open paints — the page stands empty, never the plain sign-in.

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import LoginPage from "./page";

// The query's reading suspends, as it does in the prerender.
vi.mock("./login-from-query", () => ({
  LoginFromQuery: () => {
    throw new Promise<never>(() => {});
  },
}));

describe("the sign-in page before its query is read", () => {
  it("stands an empty frame: no sign-in field, no title, no way back", () => {
    const { container } = render(<LoginPage />);
    const frame = container.querySelector("main");
    expect(frame).not.toBeNull();
    expect(frame).toBeEmptyDOMElement();
    expect(frame).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector("input")).toBeNull();
    expect(screen.queryByText("Sign in to CoGra")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
