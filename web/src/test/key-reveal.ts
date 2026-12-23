// What the key step's suites share: the fixed test seed, its two encodings and
// a scripted backup. The seed is the all-zero one the identity suites use,
// never a real key.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { vi } from "vitest";

import type { BackupManager, RevealResult } from "@/lib/identity/backup";
import { secretsFromSeed } from "@/lib/identity/key-export";
import type { IdentityStore } from "@/lib/identity/store";

import { fakeIdentityStore } from "./identity";

export const TEST_SEED = new Uint8Array(32);
export const TEST_SECRETS = secretsFromSeed(TEST_SEED);
export const TEST_PEM = TEST_SECRETS[0].pem;
export const TEST_HEX = TEST_SECRETS[0].hex;
/** The PEM's body line: what a leak would carry whatever happened to the armour. */
export const TEST_PEM_BODY = TEST_PEM.split("\n")[1];
/** A code of the right length; the scripted backup opens under any. */
export const TEST_CODE = "AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE";

/** A backup whose reveals answer as told: the retained seed and the code both open, unless overridden. */
export function fakeReveals(overrides: Partial<BackupManager> = {}): BackupManager {
  const revealed: RevealResult = { kind: "revealed", secrets: TEST_SECRETS };
  return {
    enable: vi.fn(),
    rekey: vi.fn(),
    revealRetained: vi.fn(() => Promise.resolve(revealed)),
    revealFromBackup: vi.fn(() => Promise.resolve(revealed)),
    ...overrides,
  } as BackupManager;
}

/** Whether anything of the key stands in the document: its text, a field's value or any attribute. */
export function keyInDocument(): boolean {
  const held: string[] = [document.documentElement.textContent ?? ""];
  for (const element of document.querySelectorAll("*")) {
    for (const attribute of element.attributes) held.push(attribute.value);
    if (element instanceof HTMLInputElement) held.push(element.value);
  }
  return held.some((text) => text.includes(TEST_HEX) || text.includes(TEST_PEM_BODY));
}

/** Puts a clipboard in the browser that answers as told; `undefined` is a browser with none. */
export function setClipboard(writeText: ((value: string) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, "clipboard", {
    value: writeText === undefined ? undefined : { writeText },
    configurable: true,
  });
}

/** A browser that blocks its storage: neither the key nor the seed can be read. */
export function unreadableStorage(): IdentityStore {
  const blocked = () => Promise.reject(new Error("storage blocked"));
  return { ...fakeIdentityStore(), actorKey: blocked, actorSeed: blocked };
}

/** A browser whose seed goes between the page finding it and reading it, leaving what is told. */
export function seedGoneAtTheRead(leaving: "sealed" | "none" | "unreadable"): IdentityStore {
  const before = fakeIdentityStore({ keyOnDevice: true, seed: TEST_SEED });
  const after = leaving === "unreadable" ? unreadableStorage() : fakeIdentityStore({ keyOnDevice: leaving === "sealed" });
  let seeds = 0;
  let keys = 0;
  return {
    ...before,
    actorSeed: () => (seeds++ === 0 ? before : after).actorSeed(),
    actorKey: () => (keys++ === 0 ? before : after).actorKey(),
  };
}

/** Every path a board registers for its key step (design/designs/canonical/nodes.json). */
export function registeredStepPaths(board: string, step: string): string[] {
  const registry = JSON.parse(
    readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
  ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
  return Object.keys(registry.screens[board]!.nodes)
    .filter((path) => path === step || path.startsWith(`${step}.`))
    .sort();
}

/** The step's paths standing in the document now. */
export function wornStepPaths(step: string): string[] {
  return [...document.querySelectorAll("[data-testid]")]
    .map((element) => element.getAttribute("data-testid")!)
    .filter((path) => path === step || path.startsWith(`${step}.`));
}
