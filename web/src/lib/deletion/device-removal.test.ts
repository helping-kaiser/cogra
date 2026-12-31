// @vitest-environment node

// What an immediate deletion removes from this browser (DeleteAccount.md:37),
// over the real custody and draft stores and the real device-lock engine on
// fake-indexeddb. Node's WebCrypto, as the engine's own suite.

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { success } from "@/lib/api/outcome";
import { createComposeDraftStore } from "@/lib/compose/draft-store";
import { resetExpiredCardsForTests } from "@/lib/didnt-sign/expired-cards";
import { resetDidntSignForTests } from "@/lib/didnt-sign/rows";
import { createDeviceLockEngine, type DeviceLockEngine } from "@/lib/identity/device-lock";
import { createIdentityStore, type IdentityStore } from "@/lib/identity/store";
import { resetKeptPicksForTests } from "@/lib/stance/kept-picks";
import { deviceThings, plantDeviceThings, plantUnnamedKey } from "@/test/device-things";

import { removalFor } from "./device-removal";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

let active: string | null;
let identity: IdentityStore;
let engine: DeviceLockEngine;

beforeEach(() => {
  const idb = new IDBFactory();
  globalThis.indexedDB = idb;
  resetKeptPicksForTests(() => idb);
  resetDidntSignForTests(() => idb);
  resetExpiredCardsForTests(() => idb);
  active = A;
  const activeAccountId = () => active;
  identity = createIdentityStore({ activeAccountId });
  engine = createDeviceLockEngine({
    identity,
    drafts: createComposeDraftStore({ activeAccountId }),
    idb: () => idb,
    api: {
      issue: async () => success({ id: crypto.randomUUID(), secret: new Uint8Array(32).fill(7) }),
      release: async () => success(new Uint8Array(32).fill(7)),
      discard: async () => success(true as const),
    },
    exclusive: (_account, fn) => fn(),
  });
});

afterEach(() => vi.restoreAllMocks());

const clearTokens = () => {
  active = null;
};

/** The order `leaveDeleted` runs in: the switch read, the session ended, the removal. */
async function leave(account: string, between: () => Promise<void> | void = () => {}) {
  const remove = await removalFor(account);
  await engine.endLocalSession(account, clearTokens);
  await between();
  await remove?.();
  return remove !== null;
}

const STATES = [
  ["an unbacked key, a lock held", { backed: false, held: true }],
  ["an unbacked key, no lock", { backed: false, held: false }],
  ["a backed key, a lock held", { backed: true, held: true }],
  ["a backed key, no lock", { backed: true, held: false }],
] as const;

describe("DeleteAccount.md:37, the switch on", () => {
  it.each(STATES)("removes everything of the account, sealed or not: %s", async (_name, { backed, held }) => {
    await plantDeviceThings(A, { forget: true, backed });
    if (held) expect(await engine.ensureHeld(A)).toBe("held");
    expect((await deviceThings(A)).length).toBeGreaterThanOrEqual(10);
    expect(await leave(A)).toBe(true);
    expect(await deviceThings(A)).toEqual([]);
  });

  it.each(STATES)("leaves another account's things as they stood: %s", async (_name, { backed, held }) => {
    await plantDeviceThings(A, { forget: true, backed });
    await plantDeviceThings(B, { forget: true, backed });
    if (held) {
      expect(await engine.ensureHeld(A)).toBe("held");
      expect(await engine.ensureHeld(B)).toBe("held");
    }
    const before = await deviceThings(B);
    await leave(A);
    expect(await deviceThings(B)).toEqual(before);
    expect((await identity.custodyOf(B)).hasActor).toBe(true);
  });

  it("removes by name: another tab signing another account in meanwhile loses nothing", async () => {
    await plantDeviceThings(A, { forget: true });
    await plantDeviceThings(B, { forget: true });
    const before = await deviceThings(B);
    await leave(A, () => {
      active = B;
    });
    expect(await deviceThings(A)).toEqual([]);
    expect(await deviceThings(B)).toEqual(before);
  });

  it("removes the set another tab sealed first", async () => {
    await plantDeviceThings(A, { forget: true });
    await engine.ensureHeld(A);
    expect(await engine.endLocalSession(A, clearTokens)).toBe("locked");
    expect(await identity.lockedSet(A)).not.toBeNull();
    expect(await leave(A)).toBe(true);
    expect(await deviceThings(A)).toEqual([]);
  });

  it("leaves no lock another tab could still seal a copy under", async () => {
    await plantDeviceThings(A, { forget: true });
    await engine.ensureHeld(A);
    await leave(A);
    expect(await identity.heldLock(A)).toBeNull();
    expect(await identity.commitLock(A, [{ kind: "identity", key: "actor", record: new Uint8Array(1) }], false)).toBe(
      false,
    );
    expect(await identity.lockedSet(A)).toBeNull();
  });

  it("never draws in, and so never removes, a key that names no account", async () => {
    await plantUnnamedKey();
    await plantDeviceThings(A, { forget: true });
    await engine.ensureHeld(A);
    await leave(A);
    expect(await deviceThings("current")).toEqual(["actor:current"]);
  });

  it("a draft store that will not open keeps the key's removal, and rejects nothing", async () => {
    await plantDeviceThings(A, { forget: true });
    await plantDeviceThings(B, { forget: true });
    const before = await deviceThings(B);
    const opened = indexedDB.open.bind(indexedDB);
    await leave(A, () => {
      vi.spyOn(indexedDB, "open").mockImplementation((name, version) => {
        if (name === "cogra.compose") throw new Error("storage unavailable");
        return opened(name, version);
      });
    });
    vi.restoreAllMocks();
    const left = await deviceThings(A);
    expect(left.length).toBeGreaterThan(0);
    expect(left.every((entry) => !/^(actor|pendingBackup|handshake|ux|deviceLockKey|lockedCustody):/.test(entry))).toBe(
      true,
    );
    expect(await deviceThings(B)).toEqual(before);
  });
});

describe("DeleteAccount.md:37, the switch off", () => {
  it.each(STATES)("removes nothing: %s", async (_name, { backed, held }) => {
    await plantDeviceThings(A, { forget: false, backed });
    if (held) await engine.ensureHeld(A);
    const before = await deviceThings(A);
    expect(await leave(A)).toBe(false);
    expect(await deviceThings(A)).toEqual(before);
  });

  it("turned off while the session ended, the removal removes nothing", async () => {
    await plantDeviceThings(A, { forget: true });
    const before = await deviceThings(A);
    await leave(A, () => plantDeviceThings(A, { forget: false }));
    expect(await deviceThings(A)).toEqual(before);
  });
});

// The approval marks name no account (signing/approval-marks.ts): the switch
// takes them all, and their word with them.
describe("the approval marks and their start word", () => {
  let kept: Map<string, string>;
  beforeEach(() => {
    kept = new Map([
      ["cogra.approvalWord", "a word"],
      ["cogra.approvalStarted.w1", String(Date.now())],
      ["cogra.approvalStarted.w2", String(Date.now())],
      ["cogra.theme", "dark"],
    ]);
    vi.stubGlobal("localStorage", {
      get length() {
        return kept.size;
      },
      key: (index: number) => [...kept.keys()][index] ?? null,
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("go with the switch on", async () => {
    await plantDeviceThings(A, { forget: true });
    expect(await leave(A)).toBe(true);
    expect([...kept.keys()]).toEqual(["cogra.theme"]);
  });

  it("stay with the switch off", async () => {
    await plantDeviceThings(A, { forget: false });
    expect(await leave(A)).toBe(false);
    expect(kept.size).toBe(4);
  });

  it("stay where it was turned off while the session ended", async () => {
    await plantDeviceThings(A, { forget: true });
    await leave(A, () => plantDeviceThings(A, { forget: false }));
    expect(kept.size).toBe(4);
  });
});

describe("a session ended elsewhere (auth.md \"Sign-out\")", () => {
  it.each(STATES)("still keeps a don't-remember account's things: %s", async (_name, { backed, held }) => {
    await plantDeviceThings(A, { forget: true, backed });
    if (held) await engine.ensureHeld(A);
    await engine.endLocalSession(A, clearTokens);
    const left = await deviceThings(A);
    if (held) expect(left).toContain(`lockedCustody:${A}`);
    if (!held || backed) expect(left).toContain(`actor:${A}`);
  });
});
