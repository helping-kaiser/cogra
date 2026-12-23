// Words for a place in another document of this tab.

import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CarriedSnackbar, carrySnackbarAcrossLoads, resetCarriedSnackbarForTests } from "./carried-snackbar";

beforeEach(() => {
  window.sessionStorage.clear();
  resetCarriedSnackbarForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** The browser shows this document again (`persisted`), or for the first time. */
const shown = (persisted: boolean) =>
  act(() => {
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
  });

describe("a snackbar carried across a page load", () => {
  it("is said by the next document that loads, once", () => {
    carrySnackbarAcrossLoads("Said there.");
    render(<CarriedSnackbar />);
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("Said there.");
    expect(window.sessionStorage).toHaveLength(0);
  });

  it("is said by a document the browser kept, when it is shown again", () => {
    render(<CarriedSnackbar />);
    carrySnackbarAcrossLoads("Said there.");
    shown(false);
    expect(screen.queryByTestId("carried-snackbar")).not.toBeInTheDocument();
    shown(true);
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("Said there.");
  });

  it("is dropped, never thrown, where the browser keeps nothing", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(() => carrySnackbarAcrossLoads("Said there.")).not.toThrow();
    render(<CarriedSnackbar />);
    expect(screen.queryByTestId("carried-snackbar")).not.toBeInTheDocument();
  });
});
