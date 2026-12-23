// The landing against its boards (`LandingPage`, design/designs/canonical/
// screens/_shared.jsx) and its law (behavior/Landing.md, cited by line).
// jsdom lays nothing out, so what a width hides is read off the classes: a
// `hidden` the `wide:` variant undoes stands only from 900px.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

import { render, screen, within } from "@testing-library/react";
import jsQR from "jsqr";
import { afterEach, describe, expect, it, vi } from "vitest";

import { APK_HREF } from "@/lib/ui/apk-download";
import { WIDE_QUERY } from "@/lib/ui/walk-drawing";

import type { LandingDevice } from "./device";
import { Landing, LANDING_INTRO, QR_ADDRESS } from "./landing";

const read = (...path: string[]) => readFileSync(join(process.cwd(), ...path), "utf8");
const SHARED = read("..", "design", "designs", "canonical", "screens", "_shared.jsx");
const BOARD = SHARED.slice(SHARED.indexOf("function LandingPage("), SHARED.indexOf("\n}\n", SHARED.indexOf("function LandingPage(")));
const NODES = read("..", "design", "designs", "canonical", "nodes.json");

const collapse = (text: string) => text.replace(/[ \t\r\n]+/g, " ").trim();
/** The board's words: its source without comments and tags. */
const BOARD_WORDS = collapse(
  BOARD.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "")
    .replace(/<[^<>]*>/g, "")
    .replace(/&nbsp;/g, "\u00a0"),
);

const DEVICES: LandingDevice[] = ["any", "iphone", "android"];

/** Whether an element stands at a width, by its own and its ancestors' classes. */
function stands(element: Element, width: "phone" | "wide"): boolean {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const classes = (at.getAttribute("class") ?? "").split(/\s+/);
    if (width === "phone" && classes.includes("hidden")) return false;
    if (width === "wide") {
      if (classes.includes("wide:hidden")) return false;
      if (classes.includes("hidden") && !classes.includes("wide:block") && !classes.includes("wide:flex")) return false;
    }
  }
  return true;
}
const node = (path: string) => screen.getByTestId(`landing.${path}`);
const before = (a: Element, b: Element) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the landing's words", () => {
  it.each([
    "title",
    "lead",
    "signInDoor",
    "invite",
    "browse",
    "install.title",
    "install.open",
    "install.ios.label",
    "install.android.label",
    "install.android.apk",
    "install.android.chrome",
    "foot.inviteOnly",
    "foot.about",
  ])("says %s as the board draws it", (path) => {
    render(<Landing device="any" />);
    const words = collapse(node(path).textContent!);
    expect(words).not.toBe("");
    expect(BOARD_WORDS).toContain(words);
  });

  it("says the three iPhone steps as the board draws them, the menu's sign spoken", () => {
    render(<Landing device="any" />);
    const steps = within(node("install.ios.steps")).getAllByRole("listitem");
    expect(steps.map((step) => collapse(step.textContent!))).toEqual([
      "In Safari, tap , then Share.",
      "Scroll down and tap Add to Home Screen.",
      "Turn on Open as Web App, then tap Add.",
    ]);
    for (const step of steps) expect(BOARD_WORDS).toContain(collapse(step.textContent!));
    expect(within(steps[0]!).getByRole("img", { name: "More" })).toBeInTheDocument();
    expect(within(node("install.android.chrome")).getByRole("img", { name: "More" })).toBeInTheDocument();
  });

  it("carries the four intro cards word for word, in their order", () => {
    const literal = SHARED.match(/const LANDING_INTRO = (\[[\s\S]*?\n\]);/)![1]!;
    expect(LANDING_INTRO).toEqual(JSON.parse(JSON.stringify(runInNewContext(literal))));
    render(<Landing device="any" />);
    const cards = within(node("intro")).getAllByRole("listitem");
    expect(cards.map((card) => within(card).getByRole("heading", { level: 2 }).textContent)).toEqual(
      LANDING_INTRO.map(([heading]) => heading),
    );
    cards.forEach((card, i) => expect(card.textContent).toBe(LANDING_INTRO[i]!.join("")));
  });

  it.each(DEVICES)("draws every registered path once on %s", (device) => {
    render(<Landing device={device} />);
    const paths = [...new Set([...NODES.matchAll(/"(landing\.[A-Za-z.]+)"/g)].map((found) => found[1]!))];
    expect(paths).toHaveLength(26);
    for (const path of paths) expect(screen.getAllByTestId(path), path).toHaveLength(1);
  });
});

describe("the landing's doors", () => {
  it(":11-:19 leads each door where the law sends it", () => {
    render(<Landing device="any" />);
    expect(node("signInDoor")).toHaveAttribute("href", "/login");
    expect(node("invite")).toHaveAttribute("href", "/join");
    expect(node("browse")).toHaveAttribute("href", "/feed");
    expect(node("foot.about")).toHaveAttribute("href", "/about");
    expect(node("install.android.apk")).toHaveAttribute("href", APK_HREF);
    expect(node("install.android.apk")).toHaveAttribute("download");
  });

  it(":21 fills Sign in alone, the invite outlined beside it", () => {
    const { container } = render(<Landing device="any" />);
    expect(node("signInDoor").style.background).toBe("var(--surface-loud)");
    expect(node("invite")).toHaveClass("border-outline");
    expect(node("invite").parentElement).toBe(node("signInDoor").parentElement);
    const filled = [...container.querySelectorAll("a, button")].filter(
      (door) => door.className.split(/\s+/).includes("bg-primary") || (door as HTMLElement).style.background !== "",
    );
    expect(filled).toEqual([node("signInDoor")]);
  });

  it("takes focus door by door in the drawn order, and nowhere else", () => {
    const { container } = render(<Landing device="any" />);
    const stops = [...container.querySelectorAll("a, button, input, select, textarea, [tabindex]")];
    expect(stops).toEqual(
      [
        ...["signInDoor", "invite", "browse", "install.android.apk", "foot.about"],
        ...["foot.legal.imprint", "foot.legal.privacy", "foot.legal.terms"],
      ].map((path) => node(path)),
    );
  });

  it(":53 speaks the wordmark as an image and never links it", () => {
    render(<Landing device="any" />);
    expect(node("wordmark")).toHaveAccessibleName("cogra");
    expect(node("wordmark").closest("a, button")).toBeNull();
    expect(node("wordmark").querySelector("a, button")).toBeNull();
  });

  it(":57-:59 carries no field, form, box, banner or prompt", () => {
    const { container } = render(<Landing device="any" />);
    expect(container.querySelector("form, input, textarea, select, button, dialog, [role=alert], [role=dialog]")).toBeNull();
  });
});

describe("the install block", () => {
  it(":25 an iPhone: the steps first, then the download as one quiet line, no Chrome line, no labels", () => {
    render(<Landing device="iphone" />);
    expect(stands(node("install.ios.steps"), "phone")).toBe(true);
    expect(before(node("install.ios"), node("install.android"))).toBe(true);
    expect(stands(node("install.android.apk"), "phone")).toBe(true);
    expect(node("install.android.apk")).not.toHaveClass("bg-surface");
    for (const path of ["install.android.chrome", "install.ios.label", "install.android.label"]) {
      expect(stands(node(path), "phone"), path).toBe(false);
    }
  });

  it(":27 an Android phone: the download first as a pill, then the Chrome line, no iPhone steps, no labels", () => {
    render(<Landing device="android" />);
    expect(node("install.android.apk")).toHaveClass("bg-surface", "min-h-12");
    expect(stands(node("install.android.apk"), "phone")).toBe(true);
    expect(stands(node("install.android.chrome"), "phone")).toBe(true);
    expect(before(node("install.android.apk"), node("install.android.chrome"))).toBe(true);
    for (const path of ["install.ios", "install.ios.steps", "install.ios.label", "install.android.label"]) {
      expect(stands(node(path), "phone"), path).toBe(false);
    }
  });

  it(":29 an unknown phone: every way under its label, Android first", () => {
    render(<Landing device="any" />);
    for (const path of [
      "install.android.label",
      "install.android.apk",
      "install.android.chrome",
      "install.ios.label",
      "install.ios.steps",
    ]) {
      expect(stands(node(path), "phone"), path).toBe(true);
    }
    expect(before(node("install.android"), node("install.ios"))).toBe(true);
    expect(node("install.android.apk")).toHaveClass("bg-surface");
  });

  it("keeps the address line and the code for the wide window", () => {
    render(<Landing device="any" />);
    expect(stands(node("install.open"), "phone")).toBe(false);
    expect(stands(node("install.qr"), "phone")).toBe(false);
  });

  it.each(DEVICES)(":31 a wide window shows every way side by side, whatever %s says", (device) => {
    render(<Landing device={device} />);
    for (const path of [
      "install.title",
      "install.open",
      "install.qr",
      "install.ios",
      "install.ios.label",
      "install.ios.steps",
      "install.android.label",
      "install.android.apk",
      "install.android.chrome",
    ]) {
      expect(stands(node(path), "wide"), path).toBe(true);
    }
    expect(node("install.ios")).toHaveClass("wide:col-start-1", "wide:row-start-2");
    expect(node("install.android")).toHaveClass("wide:col-start-2", "wide:row-start-2");
    // The iPhone's quiet line is a phone's: here it is the pill again.
    const pill = node("install.android.apk").classList;
    expect(pill.contains("bg-surface") || pill.contains("wide:bg-surface")).toBe(true);
  });

  it(":33 draws the code at the board's size, of the bare address, and leaves it unspoken", () => {
    render(<Landing device="any" />);
    const code = node("install.qr");
    expect(QR_ADDRESS).toBe("https://cogra.me");
    expect(code).toHaveAttribute("width", "120");
    expect(code).toHaveAttribute("height", "120");
    expect(code).toHaveAttribute("aria-hidden", "true");
    // Whole pixels a module, and four modules of quiet round the symbol.
    const [x, y, w, h] = code.getAttribute("viewBox")!.split(" ").map(Number);
    expect(120 / w!).toBe(4);
    expect([y, h]).toEqual([x, w]);
    expect(-x!).toBeGreaterThanOrEqual(4);
    expect(code.querySelector("path")!.getAttribute("d")).toMatch(/^(M\d+ \d+h1v1h-1z)+$/);
  });

  // The picture on the page, painted to pixels at the board's size and read
  // back by a decoder that is not the encoder's.
  it(":33 decodes to the address and nothing else", () => {
    render(<Landing device="any" />);
    const code = node("install.qr");
    const side = Number(code.getAttribute("width"));
    const [left, top, span] = code.getAttribute("viewBox")!.split(" ").map(Number);
    const scale = side / span!;
    const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
    for (const [, x, y] of code.querySelector("path")!.getAttribute("d")!.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
      const px = (Number(x) - left!) * scale;
      const py = (Number(y) - top!) * scale;
      expect([px % 1, py % 1]).toEqual([0, 0]);
      for (let row = py; row < py + scale; row += 1) {
        for (let at = px; at < px + scale; at += 1) pixels.fill(0, (row * side + at) * 4, (row * side + at) * 4 + 3);
      }
    }
    expect(jsQR(pixels, side, side)?.data).toBe("https://cogra.me");
  });

  it("keeps the encoder on the server: one file imports it, and only the server page imports that", () => {
    const src = join(process.cwd(), "src");
    const sources = readdirSync(src, { recursive: true, encoding: "utf8" })
      .map((name) => name.replaceAll("\\", "/"))
      .filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."));
    const importing = (what: RegExp) => sources.filter((name) => what.test(read("src", name)));
    expect(importing(/["']uqr["']/)).toEqual(["app/landing/landing.tsx"]);
    expect(importing(/["'][^"']*landing\/landing["']/)).toEqual(["app/page.tsx"]);
    for (const name of ["landing/landing.tsx", "page.tsx"]) {
      expect(read("src", "app", name), name).not.toMatch(/^\s*["']use client["']/m);
    }
  });

  it("keeps the code dark on light in both dark themes", () => {
    const css = read("src", "app", "landing", "landing.css");
    expect(css.match(/--landing-qr-ground: var\(--inverse-surface\)/g)).toHaveLength(2);
    expect(css.match(/--landing-qr-ink: var\(--inverse-on-surface\)/g)).toHaveLength(2);
  });
});

it("turns wide at one width everywhere", () => {
  expect(WIDE_QUERY).toBe("(min-width: 900px)");
  expect(read("src", "app", "globals.css")).toContain("--breakpoint-wide: 900px;");
  expect(read("src", "app", "landing", "landing.css")).toContain("@media (min-width: 900px)");
});
