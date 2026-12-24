// THE CRASH PAGE (design/designs/canonical/behavior/AppCrash.md), at the one
// place where nothing of the app stands around it: Next.js puts `global-error`
// in the root layout's place, document and all.

import { readdirSync } from "node:fs";
import { join } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEVICE_DARK, STRIP_GROUND } from "@/lib/settings/status-bar";
import { EXACT_VALUES_STORAGE_KEY, THEME_STORAGE_KEY } from "@/lib/settings/theme-boot";

import GlobalError from "./global-error";

vi.mock("next/font/google", () => ({ Figtree: () => ({ variable: "font-figtree" }) }));

const reload = vi.fn();
const retry = vi.fn();
const reset = vi.fn();

/** What Next.js hands the page: the thrown value and its two ways back in, neither of them the page's. */
function crash(error: unknown = new Error("broke")) {
  const props = { error, retry, reset };
  return render(<GlobalError {...props} />, { container: document });
}

beforeEach(() => {
  for (const spy of [reload, retry, reset]) spy.mockReset();
  vi.stubGlobal("location", { ...window.location, reload });
  vi.stubGlobal("matchMedia", (query: string) => {
    expect(query).toBe(DEVICE_DARK);
    return Object.assign(new EventTarget(), { matches: false });
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the crash page", () => {
  it("AppCrash.md:3, :7 says the bug notice's first line and nothing else", () => {
    crash();
    expect(screen.getByRole("heading", { level: 1 })).toBe(screen.getByTestId("crash.title"));
    expect(screen.getByTestId("crash.title")).toHaveTextContent(/^This shouldn't have happened$/);
    expect(document.body.textContent).toBe("This shouldn't have happenedReload");
  });

  it("AppCrash.md:5 carries one action, outlined at the column's width under the line", () => {
    crash();
    expect(screen.getAllByRole("button")).toEqual([screen.getByTestId("crash.reload")]);
    const button = screen.getByTestId("crash.reload");
    expect(button).toHaveTextContent(/^Reload$/);
    expect(button).toHaveClass("w-full", "border-outline", "text-primary");
    expect(
      screen.getByTestId("crash.title").compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("AppCrash.md:7 stands with no header, no bottom bar and no door", () => {
    crash();
    for (const role of ["banner", "navigation", "link"]) expect(screen.queryByRole(role)).toBeNull();
  });

  // The page is a document of its own: the family and the size it is read at
  // come from it or from nowhere.
  it("wears the app's family, language and phone width", () => {
    crash();
    expect(document.documentElement).toHaveClass("font-figtree");
    expect(document.documentElement).toHaveAttribute("lang", "en");
    expect(document.querySelector('meta[name="viewport"]')).toHaveAttribute(
      "content",
      "width=device-width, initial-scale=1, viewport-fit=cover",
    );
  });

  it("AppCrash.md:9 takes neither the error colour nor an alert's voice", () => {
    crash();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/\b(text|bg|border)-error/);
  });

  it("AppCrash.md:11 reloads the page at the press, asking nothing and never by the boundary's own retry", () => {
    crash();
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("crash.reload"));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(retry).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // React takes every attribute off the document element when the page's own
  // stands in for the layout's, the chosen theme's among them.
  it.each([
    ["dark", "dark", STRIP_GROUND.dark],
    ["light", "light", STRIP_GROUND.light],
    [null, undefined, STRIP_GROUND.light],
  ])("AppCrash.md:7 keeps the plain page surface of the chosen theme: %s", async (stored, worn, strip) => {
    if (stored !== null) window.localStorage.setItem(THEME_STORAGE_KEY, stored);
    window.localStorage.setItem(EXACT_VALUES_STORAGE_KEY, "on");
    crash();
    expect(document.documentElement.dataset.theme).toBe(worn);
    await waitFor(() => expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", strip));
  });

  it("leaves a trace that quotes nothing of the fault", () => {
    crash(new TypeError("token=s3cr3t"));
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith("cogra: the app failed (TypeError)");
  });

  // A route's own `error` file is drawn inside the root layout, so inside the
  // shell and its bottom bar (Next.js docs, "error.js": it does not wrap the
  // layout above it), and it would catch the fault before this page could.
  it("AppCrash.md:7 is the one crash page: no route keeps a fault inside the shell", () => {
    const files = readdirSync(join(process.cwd(), "src/app"), { recursive: true, encoding: "utf-8" });
    expect(files.length).toBeGreaterThan(20);
    expect(files.filter((file) => /(^|[\\/])error\.[jt]sx?$/.test(file))).toEqual([]);
  });
});
