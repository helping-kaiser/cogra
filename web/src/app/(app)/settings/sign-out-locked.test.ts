// @vitest-environment node

// `Sign out, keep them locked` over the REAL device-lock engine, custody and
// draft stores on fake-indexeddb (the harness `device-lock.test.ts` uses),
// against an in-memory server half: what the answer leaves behind, and that
// a later sign-in of the same account, online, with its password, unlocks it
// (SignOutConfirm.md:19).

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { beforeEach, describe, expect, it } from "vitest";

import { failed, refused, success, type Outcome } from "@/lib/api/outcome";
import type { IssuedLock } from "@/lib/api/device-lock-api";
import { equalBytes, randomBytes } from "@/lib/crypto/bytes";
import { createComposeDraftStore, type ComposeDraftStore } from "@/lib/compose/draft-store";
import { hasDraftCustody } from "@/lib/compose/draft-custody";
import { emptyWizard } from "@/lib/compose/wizard";
import { createDeviceLockEngine, type DeviceLockEngine } from "@/lib/identity/device-lock";
import { createIdentityStore, type IdentityStore } from "@/lib/identity/store";
import { createKeptPickStore, type KeptPickStore } from "@/lib/stance/kept-picks";
import { createDidntSignStore } from "@/lib/didnt-sign/rows";
import { keyMaterialLeaving } from "@/lib/didnt-sign/key-leaving";
import { Proposal, StructuralBody } from "@/lib/crypto/handshake";
import { ActId, AddrId } from "@/lib/crypto/identifiers";
import { signOutKeepingLocked } from "./sign-out-locked";

const A = "11111111-1111-4111-8111-111111111111";
const PASSWORD = "correct horse battery";
const POST = { kind: "post" as const, id: "post-1" };
const PICK = { pDirected: 0.55, pInterest: 0.2 };

type World = {
  idb: IDBFactory;
  identity: IdentityStore;
  drafts: ComposeDraftStore;
  kept: KeptPickStore;
  engine: DeviceLockEngine;
  active: { account: string | null };
  server: { online: boolean; refuseIssue: boolean; locks: Map<string, Uint8Array>; issued: number };
};

function world(): World {
  const idb = new IDBFactory();
  const active = { account: A as string | null };
  const resolve = () => active.account;
  const server = { online: true, refuseIssue: false, locks: new Map<string, Uint8Array>(), issued: 0 };
  const api = {
    async issue(): Promise<Outcome<IssuedLock>> {
      if (!server.online) return failed(new Error("offline"));
      // The live-lock cap (32) answers RATE_LIMITED (api-spec `issueDeviceLock`).
      if (server.refuseIssue) return refused([{ code: "RATE_LIMITED", message: "cap", field: null }]);
      server.issued += 1;
      const id = crypto.randomUUID();
      const secret = randomBytes(32);
      server.locks.set(id, secret);
      return success({ id, secret: secret.slice() });
    },
    async release(lock: string, password: string): Promise<Outcome<Uint8Array>> {
      if (!server.online) return failed(new Error("offline"));
      if (password !== PASSWORD) {
        return refused([{ code: "INVALID_CREDENTIALS", message: "no", field: ["password"] }]);
      }
      const secret = server.locks.get(lock);
      if (secret === undefined) return refused([{ code: "NOT_FOUND", message: "no lock", field: ["lock"] }]);
      return success(secret.slice());
    },
    async discard(lock: string): Promise<Outcome<true>> {
      server.locks.delete(lock);
      return success(true as const);
    },
  };
  const identity = createIdentityStore({ activeAccountId: resolve, idb: () => idb });
  const drafts = createComposeDraftStore({ activeAccountId: resolve, idb: () => idb });
  const engine = createDeviceLockEngine({ identity, drafts, idb: () => idb, api, exclusive: (_a, fn) => fn() });
  return { idb, identity, drafts, kept: createKeptPickStore({ idb: () => idb }), engine, active, server };
}

/** A signed-in "don't remember" account holding the only copy of an unbacked key, a draft and a kept pick. */
async function onlyCopy(w: World, { holdLock = true } = {}) {
  const seed = randomBytes(32);
  await w.identity.saveActor(seed, true);
  await w.identity.setEphemeral(true);
  await w.drafts.save({ ...emptyWizard(), mode: "words", words: "working draft" });
  await w.kept.keep(A, POST, PICK, "opinion");
  if (holdLock) expect(await w.engine.ensureHeld(A)).toBe("held");
  return seed;
}

function keepThemLocked(w: World, revoked: string[] = []) {
  return signOutKeepingLocked({
    account: A,
    lock: w.engine,
    revoke: async () => {
      revoked.push(A);
    },
    clearTokens: () => {
      w.active.account = null;
    },
  });
}

let w: World;
beforeEach(() => {
  w = world();
});

describe("Sign out, keep them locked — over the real engine", () => {
  it("ends the session with the key, the draft and the kept pick still here and LOCKED", async () => {
    await onlyCopy(w);
    const revoked: string[] = [];
    expect(await keepThemLocked(w, revoked)).toEqual({ kind: "signedOut" });
    expect(revoked).toEqual([A]);
    expect(w.active.account).toBeNull();
    const locked = (await w.identity.lockedSet(A))!;
    expect(locked.map((r) => `${r.kind}/${r.key}`)).toEqual(
      expect.arrayContaining(["identity/actor", `draft/${A}`, `draft/kept:${A}:post:post-1`]),
    );
    // Sealed: even read as the account, nothing usable is left in the clear.
    w.active.account = A;
    expect(await w.identity.actorKey()).toBeNull();
    expect(await w.drafts.load()).toBeNull();
    expect(await w.kept.list(A)).toEqual([]);
    expect(await hasDraftCustody(w.idb, A)).toBe(false);
  });

  it("a later sign-in of the same account, online, with its password, puts everything back", async () => {
    const seed = await onlyCopy(w);
    await keepThemLocked(w);
    const leg = await w.engine.signIn(A, PASSWORD, "token-A", true);
    expect(leg).toEqual({ ready: true, lockLost: false });
    w.active.account = A;
    expect(equalBytes((await w.identity.actorSeed())!, seed)).toBe(true);
    expect((await w.drafts.load())?.words).toBe("working draft");
    expect((await w.kept.list(A)).map((k) => [k.target, k.pick])).toEqual([[POST, PICK]]);
    expect(await w.identity.lockedSet(A)).toBeNull();
  });

  it("a sign-in offline, or with a wrong password, opens nothing", async () => {
    await onlyCopy(w);
    await keepThemLocked(w);
    w.server.online = false;
    expect((await w.engine.signIn(A, PASSWORD, "token-A", true)).ready).toBe(false);
    w.server.online = true;
    expect((await w.engine.signIn(A, "wrong", "token-A", true)).ready).toBe(false);
    expect(await w.identity.lockedSet(A)).not.toBeNull();
  });

  it("seals offline when the lock is already held — no server call is needed", async () => {
    await onlyCopy(w);
    w.server.online = false;
    expect(await keepThemLocked(w)).toEqual({ kind: "signedOut" });
    expect(await w.identity.lockedSet(A)).not.toBeNull();
  });

  it.each([
    ["offline", (w: World) => (w.server.online = false)],
    ["refused (the cap of 32)", (w: World) => (w.server.refuseIssue = true)],
  ])("with no lock held and none to be had (%s): stays signed in, nothing sealed, nothing erased", async (_n, fail) => {
    const seed = await onlyCopy(w, { holdLock: false });
    fail(w);
    const revoked: string[] = [];
    // The engine answers `failed` for both; the page reads it as no answer (`sign-out-locked.ts`).
    expect(await keepThemLocked(w, revoked)).toEqual({ kind: "stayed", fault: "noAnswer" });
    expect(revoked).toEqual([]);
    expect(w.active.account).toBe(A);
    expect(await w.identity.lockedSet(A)).toBeNull();
    expect(equalBytes((await w.identity.actorSeed())!, seed)).toBe(true);
    expect((await w.drafts.load())?.words).toBe("working draft");
    expect((await w.kept.list(A)).length).toBe(1);
  });

  it("with no lock held but one to be had, obtains it and seals", async () => {
    await onlyCopy(w, { holdLock: false });
    expect(await keepThemLocked(w)).toEqual({ kind: "signedOut" });
    expect(w.server.issued).toBe(1);
    expect(await w.identity.lockedSet(A)).not.toBeNull();
  });
});

// SignOutConfirm.md:19: the rows on DidntSign stay on this device, sealed
// with the key and the draft, standing again from the next sign-in there.
describe("the Didn't sign rows under the real lock", () => {
  const ROW = {
    kind: "opinion" as const,
    name: "A post about rivers",
    mark: { kind: "cover" as const, url: null },
    pressedAt: 1_800_000_000_000,
    retry: { kind: "none" as const },
  };

  it("are sealed by the lock and stand again after the sign-in that opens it", async () => {
    const rows = createDidntSignStore({ idb: () => w.idb });
    await onlyCopy(w);
    await rows.add(A, ROW, "failed", null);
    expect(await keepThemLocked(w)).toEqual({ kind: "signedOut" });
    const locked = (await w.identity.lockedSet(A))!;
    expect(locked.some((r) => r.kind === "draft" && r.key.startsWith(`didntSign:${A}:`))).toBe(true);
    // Sealed: nothing of it is left in the clear.
    expect(await rows.records(A)).toEqual([]);
    expect((await w.engine.signIn(A, PASSWORD, "token-A", true)).ready).toBe(true);
    expect((await rows.records(A)).map((r) => r.name)).toEqual(["A post about rivers"]);
  });
});

// THE CORNER (w-ds1 finding; jakob 2026-12-15), established over the real
// engine: a BACKED key's `Sign out, keep them locked` purges the key and every
// write's pre-signature material, while the rows are sealed and stand again.
describe("a backed key's sign-out: the rows only its material could finish", () => {
  const staged = (name: string, writeIds: string[]) => ({
    kind: "opinion" as const,
    name,
    mark: { kind: "cover" as const, url: null },
    pressedAt: 1_800_000_000_000,
    retry: { kind: "staged" as const, writeIds, expectation: { kind: "expectation" as const, writes: [], netting: [] } },
  });

  /** A forget-on account whose key is backed (no seed kept), with one write pre-signed here. */
  async function backedWithAPreSignedWrite(w: World) {
    const seed = randomBytes(32);
    await w.identity.saveActor(seed, false);
    await w.identity.setEphemeral(true);
    const key = (await w.identity.actorKey())!;
    const body = new StructuralBody({
      author: await key.address(),
      seq: 1n,
      family: "registration",
      middle: null,
      target: new AddrId("bb".repeat(20)),
      pD: 0.5,
      pI: 0.25,
      settlementRef: null,
      license: null,
      assertedParents: [new ActId("cc".repeat(20), 4n, "opinion")],
    });
    await w.identity.saveHandshake("w-pre", await key.preSign(new Proposal(body, new TextEncoder().encode("p"), [])));
    expect(await w.engine.ensureHeld(A)).toBe("held");
    return seed;
  }

  it("the facts: the key and the material are gone, the rows stand again, and a Restore brings the key back but never the material", async () => {
    const rows = createDidntSignStore({ idb: () => w.idb });
    const seed = await backedWithAPreSignedWrite(w);
    await rows.add(A, staged("pre-signed here", ["w-pre"]), "failed", null);
    await rows.add(A, staged("not pre-signed", ["w-fresh"]), "failed", null);
    expect(
      await signOutKeepingLocked({
        account: A,
        lock: w.engine,
        revoke: async () => {},
        clearTokens: () => (w.active.account = null),
        keyLeaving: keyMaterialLeaving({ custodyOf: (a) => w.identity.custodyOf(a), mark: (a, ids) => rows.markLost(a, ids) }),
      }),
    ).toEqual({ kind: "signedOut" });
    expect((await w.engine.signIn(A, PASSWORD, "token-A", true)).ready).toBe(true);
    w.active.account = A;
    // No key here, no material: both purged by the lock (`purgeBacked`).
    expect(await w.identity.custodyOf(A)).toMatchObject({ hasActor: false, handshakes: [] });
    // Both rows stand again; only the one whose write was pre-signed here is marked.
    const back = await rows.records(A);
    expect(back.map((r) => [r.name, r.lost])).toEqual(
      expect.arrayContaining([
        ["pre-signed here", ["w-pre"]],
        ["not pre-signed", undefined],
      ]),
    );
    // The Restore (`restorer.ts`: `saveActor(seed, false)`) puts the key back, never the material.
    await w.identity.saveActor(seed, false);
    expect(await w.identity.actorKey()).not.toBeNull();
    expect(await w.identity.handshake("w-pre")).toBeNull();
  });

  it("an unbacked key is sealed with its material and back at sign-in: nothing is marked", async () => {
    const rows = createDidntSignStore({ idb: () => w.idb });
    await onlyCopy(w);
    await rows.add(A, staged("pre-signed here", ["w-pre"]), "failed", null);
    const leaving = keyMaterialLeaving({ custodyOf: (a) => w.identity.custodyOf(a), mark: (a, ids) => rows.markLost(a, ids) });
    expect(
      await signOutKeepingLocked({ account: A, lock: w.engine, revoke: async () => {}, clearTokens: () => (w.active.account = null), keyLeaving: leaving }),
    ).toEqual({ kind: "signedOut" });
    expect((await w.engine.signIn(A, PASSWORD, "token-A", true)).ready).toBe(true);
    expect((await rows.records(A)).map((r) => r.lost)).toEqual([undefined]);
  });

  it("marks before the lock, and a marking that fails never stops the sign-out", async () => {
    const order: string[] = [];
    const outcome = await signOutKeepingLocked({
      account: A,
      lock: {
        ensureHeld: async () => "held",
        lock: async (_account, clear) => {
          order.push("lock");
          clear();
          return true;
        },
      },
      revoke: async () => {},
      clearTokens: () => {},
      keyLeaving: async () => {
        order.push("mark");
        throw new Error("custody unreachable");
      },
    });
    expect(outcome).toEqual({ kind: "signedOut" });
    expect(order).toEqual(["mark", "lock"]);
  });
});
