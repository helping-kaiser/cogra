// @vitest-environment node
// THE THREE LEGAL DOORS STAND IN KEY PLACES ONLY (jakob 2026-12-23). This census
// fails when a screen starts wearing the line without a board that draws it.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const NODES = readFileSync(new URL("../../../../design/designs/canonical/nodes.json", import.meta.url), "utf-8");

/** Every source that draws the line, with the registered names it gives it. */
const HOSTS: Record<string, readonly string[]> = {
  "app/about/about-view.tsx": ["about.legal"],
  "app/landing/landing-doors.tsx": ["landing.foot.legal"],
  "app/legal/legal-view.tsx": ["imprint.legal", "privacy.legal", "terms.legal"],
  "app/login/login-form.tsx": ["signIn.legal"],
  "lib/ui/join-prompt.tsx": ["guestGate.legal"],
};

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__generated__" ? [] : sources(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

describe("the three legal doors' hosts", () => {
  it("are the key places, and no other screen", () => {
    const drawing = sources(SRC)
      .filter((path) => /<(Guest)?LegalDoors\b/.test(readFileSync(path, "utf-8")))
      .map((path) => relative(SRC, path).split("\\").join("/"))
      .filter((path) => path !== "lib/ui2/legal-doors.tsx")
      .sort();
    expect(drawing).toEqual(Object.keys(HOSTS).sort());
  });

  it("are the places the registry names", () => {
    const named = new Set(Array.from(NODES.matchAll(/"([\w.]+\.legal)"/g), ([, path]) => path));
    expect([...named].sort()).toEqual(Object.values(HOSTS).flat().sort());
  });
});
