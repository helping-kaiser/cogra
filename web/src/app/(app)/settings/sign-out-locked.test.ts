// @vitest-environment node

// `Sign out, keep them locked` over the REAL device-lock engine, custody and
// draft stores on fake-indexeddb (the harness `device-lock.test.ts` uses),
// against an in-memory server half: what the answer leaves behind, and that
// a later sign-in of the same account, online, with its password, unlocks it
// (SignOutConfirm.md:19).

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { CombinedGraphQLErrors } from "@apollo/client/errors";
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
import {
  keepExpiredCards,
  raiseExpiredCard,
  readExpiredCards,
  resetExpiredCardsForTests,
} from "@/lib/didnt-sign/expired-cards";
import { pressAs } from "@/lib/session/act-surface";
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
  server: {
    online: boolean;
    refuseIssue: boolean;
    /** An issue answered with this refusal code (FORBIDDEN) or fault (INTERNAL) instead. */
    issueFault: "FORBIDDEN" | "INTERNAL" | null;
    locks: Map<string, Uint8Array>;
    issued: number;
  };
};

function world(): World {
  const idb = new IDBFactory();
  const active = { account: A as string | null };
  const resolve = () => active.account;
  const server: World["server"] = {
    online: true,
    refuseIssue: false,
    issueFault: null,
    locks: new Map<string, Uint8Array>(),
    issued: 0,
  };
  const api = {
    async issue(): Promise<Outcome<IssuedLock>> {
      // No answer reaches the device: fetch's network error (`answerLost`).
      if (!server.online) return failed(new TypeError("Failed to fetch"));
      // The live-lock cap (32) answers RATE_LIMITED (api-spec `issueDeviceLock`).
      if (server.refuseIssue) return refused([{ code: "RATE_LIMITED", message: "cap", field: null }]);
      if (server.issueFault === "FORBIDDEN") return refused([{ code: "FORBIDDEN", message: "no", field: null }]);
      if (server.issueFault === "INTERNAL") {
        return failed(new CombinedGraphQLErrors({ errors: [{ message: "boom", extensions: { code: "INTERNAL" } }] }));
      }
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

/** The session a press settles: a live token of A's in hand. */
const sessionOf = (w: World) =>
  ({
    activeAccountId: () => w.active.account,
    accessToken: () => `e30.${Buffer.from(JSON.stringify({ sub: A })).toString("base64url")}.x`,
    accessReceivedAt: () => null,
    hearSwitch: () => {},
    dropEndedSession: () => {},
  }) as Parameters<typeof pressAs>[0];

function keepThemLocked(w: World, revoked: string[] = []) {
  return signOutKeepingLocked({
    press: pressAs(sessionOf(w), { run: (send) => send(), prime: async () => {} }, A),
    hold: () => w.engine.hold(A),
    lock: w.engine,
    revoke: async () => {
      revoked.push(A);
      return success(true as const);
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
    // SignOutConfirm.md:27: no answer reaches the device.
    ["offline", (w: World): void => {
      w.server.online = false;
    }, "noAnswer"],
    // :31: the server will not issue the device lock.
    ["the server's limit (the cap of 32)", (w: World): void => {
      w.server.refuseIssue = true;
    }, "limited"],
    // :29: the server answers with a refusal.
    ["refused (FORBIDDEN)", (w: World): void => {
      w.server.issueFault = "FORBIDDEN";
    }, "refused"],
    ["an INTERNAL answered", (w: World): void => {
      w.server.issueFault = "INTERNAL";
    }, "refused"],
  ] as const)("with no lock held and none to be had (%s): stays signed in, nothing sealed, nothing erased", async (_n, fail, fault) => {
    const seed = await onlyCopy(w, { holdLock: false });
    fail(w);
    const revoked: string[] = [];
    expect(await keepThemLocked(w, revoked)).toEqual({ kind: "stayed", fault });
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

// SignOutConfirm.md:39-43: until the revoke has left, another account signed
// in stops it with nothing sealed; after, it goes on under its presser.
describe("another account signs in while the locked sign-out runs", () => {
  const B = "22222222-2222-4222-8222-222222222222";
  const leaving = (w: World, at: { hold?: () => void; prime?: () => void; revoke?: () => void }) => {
    const calls = { revoked: 0, cleared: 0 };
    const guard = { run: <T,>(send: () => Promise<T>) => send(), prime: async () => at.prime?.() };
    const outcome = signOutKeepingLocked({
      press: pressAs(sessionOf(w), guard, A),
      hold: async () => {
        const answer = await w.engine.hold(A);
        at.hold?.();
        return w.active.account === A ? answer : { kind: "lost" };
      },
      lock: w.engine,
      revoke: async () => {
        calls.revoked += 1;
        at.revoke?.();
        return success(true as const);
      },
      clearTokens: () => {
        if (w.active.account === A) w.active.account = null;
        calls.cleared += 1;
      },
    });
    return { calls, outcome };
  };
  const signInB = () => {
    w.active.account = B;
  };

  it.each([
    ["the lock is asked for", { hold: signInB }],
    ["the revoke's session settles", { prime: signInB }],
  ])("while %s: revokes nothing, seals nothing", async (_name, at) => {
    const seed = await onlyCopy(w, { holdLock: false });
    const { calls, outcome } = leaving(w, at);
    expect(await outcome).toEqual({ kind: "lost" });
    expect(calls).toEqual({ revoked: 0, cleared: 0 });
    expect(await w.identity.lockedSet(A)).toBeNull();
    expect(w.active.account).toBe(B);
    w.active.account = A;
    expect(equalBytes((await w.identity.actorSeed())!, seed)).toBe(true);
  });

  it("once the revoke has left: the presser's set is sealed, and the new session stands", async () => {
    await onlyCopy(w);
    const { calls, outcome } = leaving(w, { revoke: signInB });
    expect(await outcome).toEqual({ kind: "signedOut" });
    expect(calls.revoked).toBe(1);
    expect(await w.identity.lockedSet(A)).not.toBeNull();
    expect(await w.identity.lockedSet(B)).toBeNull();
    expect(w.active.account).toBe(B);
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

// SignOutConfirm.md:19 and ComposeExpired.md:23 (the cards with the rows,
// jakob 2026-12-17): every family's did-not-land card is sealed by the lock
// and stands again from the sign-in that opens it, the same cards.
describe("the did-not-land cards under the real lock", () => {
  it("signoutconfirm_md_19_keep_them_locked_then_sign_in_again_stands_the_same_cards", async () => {
    resetExpiredCardsForTests(() => w.idb);
    await onlyCopy(w);
    await raiseExpiredCard(A, "post", 1_000);
    await raiseExpiredCard(A, "profileChange", 2_000);
    keepExpiredCards(A, [{ kind: "comment", name: "The long way home", at: 3_000 }]);
    await waitForCards(3);
    const before = await readExpiredCards(A);

    expect(await keepThemLocked(w)).toEqual({ kind: "signedOut" });
    const locked = (await w.identity.lockedSet(A))!;
    expect(locked.filter((r) => r.kind === "draft" && r.key.startsWith(`didntLand:${A}:`))).toHaveLength(3);
    // Sealed: nothing of them is left in the clear.
    expect(await readExpiredCards(A)).toEqual([]);

    expect((await w.engine.signIn(A, PASSWORD, "token-A", true)).ready).toBe(true);
    const byId = (cards: readonly { id: string }[]) => [...cards].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(await readExpiredCards(A))).toEqual(byId(before));
  });
});

async function waitForCards(count: number) {
  for (let i = 0; i < 50 && (await readExpiredCards(A)).length !== count; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(await readExpiredCards(A)).toHaveLength(count);
}
