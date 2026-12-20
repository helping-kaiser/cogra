// @vitest-environment node

// Two tabs over one browser: two device-lock engines, each with its own
// custody-store instance (its own IndexedDB connection), over ONE shared
// fake-indexeddb, ONE token slot and ONE fake server. Cross-tab exclusion is
// the engine's default — `navigator.locks` — modelled as the Web Locks API
// specifies an exclusive request: one holder per name across the origin,
// later requests granted in order, the lock held until the callback's promise
// settles (https://w3c.github.io/web-locks/#api-lock-manager-request). The
// degraded path, a browser without `navigator.locks`, runs the same races.
//
// The invariant every test checks: the stored lock id, the server's row and
// the locked set belong together, so the next sign-in opens the set.

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { afterEach, describe, expect, it, vi } from "vitest";

import { failed, refused, success, type Outcome } from "@/lib/api/outcome";
import type { IssuedLock } from "@/lib/api/device-lock-api";
import { equalBytes, randomBytes } from "@/lib/crypto/bytes";
import { createComposeDraftStore } from "@/lib/compose/draft-store";
import { createDeviceLockEngine, type DeviceLockEngine } from "./device-lock";
import { createIdentityStore, type IdentityStore } from "./store";

const A = "11111111-1111-4111-8111-111111111111";
const PASSWORD = "correct horse battery";

type Gate = { reached: Promise<void>; open: () => void };

function gate(): Gate & { arrive: () => Promise<void> } {
  let reach!: () => void;
  let open!: () => void;
  const reached = new Promise<void>((r) => (reach = r));
  const opened = new Promise<void>((r) => (open = r));
  return {
    reached,
    open,
    arrive: async () => {
      reach();
      await opened;
    },
  };
}

/** The Web Locks API's exclusive `request(name, callback)`, shared by every tab of the origin. */
function fakeLockManager() {
  const names = new Map<string, { held: boolean; waiting: (() => void)[] }>();
  return {
    /** Requests waiting while another holds their name. */
    get queued() {
      return [...names.values()].reduce((n, s) => n + s.waiting.length, 0);
    },
    async request<T>(name: string, callback: () => Promise<T>): Promise<T> {
      const slot = names.get(name) ?? { held: false, waiting: [] };
      names.set(name, slot);
      if (slot.held) await new Promise<void>((grant) => slot.waiting.push(grant));
      else slot.held = true;
      try {
        return await callback();
      } finally {
        const next = slot.waiting.shift();
        if (next === undefined) slot.held = false;
        else next();
      }
    },
  };
}

/** The server's half (`crates/api`): one row per issue, released behind the password. */
function fakeServer(active: () => string | null) {
  const locks = new Map<string, { account: string; secret: Uint8Array }>();
  let issueGate: (Gate & { arrive: () => Promise<void> }) | null = null;
  const accountOf = (token: string | undefined) =>
    token === undefined ? active() : token.replace(/^token-/, "");
  return {
    locks,
    rowsOf: (account: string) =>
      [...locks].filter(([, row]) => row.account === account).map(([id]) => id),
    /** The next issue mints its row, then its answer waits — a slow network, a tab put to sleep. */
    holdNextIssue(): Gate {
      issueGate = gate();
      return issueGate;
    },
    api: {
      async issue(token?: string): Promise<Outcome<IssuedLock>> {
        const account = accountOf(token);
        if (account === null) return failed(new Error("no session"));
        const id = crypto.randomUUID();
        const secret = randomBytes(32);
        locks.set(id, { account, secret });
        const g = issueGate;
        issueGate = null;
        if (g !== null) await g.arrive();
        return success({ id, secret: secret.slice() });
      },
      async release(lock: string, password: string, token?: string): Promise<Outcome<Uint8Array>> {
        const account = accountOf(token);
        if (account === null || password !== PASSWORD) {
          return refused([{ code: "INVALID_CREDENTIALS", message: "no", field: ["password"] }]);
        }
        const row = locks.get(lock);
        if (row === undefined || row.account !== account) {
          return refused([{ code: "NOT_FOUND", message: "no lock", field: ["lock"] }]);
        }
        return success(row.secret.slice());
      },
      async discard(lock: string, token?: string): Promise<Outcome<true>> {
        const account = accountOf(token);
        if (account === null) return failed(new Error("no session"));
        if (locks.get(lock)?.account === account) locks.delete(lock);
        return success(true as const);
      },
    },
  };
}

type Tab = { identity: IdentityStore; engine: DeviceLockEngine };

function browser() {
  const idb = new IDBFactory();
  // The token slot is shared storage: clearing it in one tab signs every tab out.
  const tokens = { account: A as string | null };
  const resolve = () => tokens.account;
  const server = fakeServer(resolve);
  const tab = (wrap: (store: IdentityStore) => IdentityStore = (s) => s): Tab => {
    const identity = wrap(createIdentityStore({ activeAccountId: resolve, idb: () => idb }));
    const drafts = createComposeDraftStore({ activeAccountId: resolve, idb: () => idb });
    const engine = createDeviceLockEngine({ identity, drafts, idb: () => idb, api: server.api });
    return { identity, engine };
  };
  const clearTokens = () => {
    tokens.account = null;
  };
  return { tokens, server, tab, clearTokens };
}

/** A promise whose settling can be asked about without awaiting it. */
function tracked<T>(promise: Promise<T>) {
  const state = { promise, settled: false };
  promise.then(
    () => (state.settled = true),
    () => (state.settled = true),
  );
  return state;
}

/** Polls until `done` holds — for a state another tab reaches on its own schedule. */
async function until(done: () => boolean) {
  for (let i = 0; i < 2000 && !done(); i++) await new Promise((r) => setTimeout(r, 1));
  expect(done()).toBe(true);
}

/** A signed-in "don't remember" account with an unbacked key: the browser holds its only copy. */
async function unbackedForgetAccount(tab: Tab): Promise<Uint8Array> {
  const seed = randomBytes(32);
  await tab.identity.saveActor(seed, true);
  await tab.identity.setEphemeral(true);
  return seed;
}

/** The next sign-in, with the box ticked: the set must open and the key come back. */
async function expectSignInOpensTheSet(
  w: ReturnType<typeof browser>,
  tab: Tab,
  seed: Uint8Array,
) {
  const leg = await tab.engine.signIn(A, PASSWORD, `token-${A}`, true);
  expect(leg).toEqual({ ready: true, lockLost: false });
  w.tokens.account = A;
  const restored = await tab.identity.actorSeed();
  expect(restored !== null && equalBytes(restored, seed)).toBe(true);
  expect(w.server.rowsOf(A)).toContain(await tab.identity.lockIdOf(A));
}

const modes = [
  ["with Web Locks", true],
  ["without navigator.locks", false],
] as const;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(modes)("two tabs, %s", (_name, webLocks) => {
  let locks: ReturnType<typeof fakeLockManager>;
  const stub = () => {
    locks = fakeLockManager();
    vi.stubGlobal("navigator", webLocks ? { locks } : {});
  };

  it.each(["lock", "endLocalSession"] as const)(
    "a_hold_whose_issue_answers_after_the_other_tab_%s_leaves_the_set_openable",
    async (end) => {
      stub();
      const w = browser();
      const tabA = w.tab();
      const tabB = w.tab();
      const seed = await unbackedForgetAccount(tabA);

      // Tab B starts on a slot that holds no lock; its issue is slow to answer.
      const slow = w.server.holdNextIssue();
      const heldB = tabB.engine.ensureHeld(A);
      await slow.reached;

      // Tab A obtains its own lock and the session ends: the set is locked under it.
      expect(await tabA.engine.ensureHeld(A)).toBe("held");
      if (end === "lock") expect(await tabA.engine.lock(A, w.clearTokens)).toBe(true);
      else expect(await tabA.engine.endLocalSession(A, w.clearTokens)).toBe("locked");
      expect(await tabA.identity.lockedSet(A)).not.toBeNull();

      // Tab B's answer finally lands.
      slow.open();
      const b = await heldB;

      await expectSignInOpensTheSet(w, tabA, seed);
      // A locked slot is never re-keyed: tab B's late lock is refused.
      expect(b).toBe("failed");
    },
  );

  it("a_hold_whose_issue_answers_after_the_other_tab_locked_reads_refused", async () => {
    stub();
    const w = browser();
    const tabA = w.tab();
    const tabB = w.tab();
    const seed = await unbackedForgetAccount(tabA);

    const slow = w.server.holdNextIssue();
    const heldB = tabB.engine.hold(A);
    await slow.reached;
    expect(await tabA.engine.ensureHeld(A)).toBe("held");
    expect(await tabA.engine.lock(A, w.clearTokens)).toBe(true);

    slow.open();
    // The store did not take the late lock: an answered refusal of the device's own.
    expect(await heldB).toEqual({ kind: "notHeld", fault: "refused" });
    await expectSignInOpensTheSet(w, tabA, seed);
  });

  it("a_hold_landing_while_the_other_tab_seals_leaves_the_set_openable", async () => {
    stub();
    const w = browser();
    const commit = gate();
    const tabA = w.tab((s) => ({
      ...s,
      commitLock: async (account, locked, purgeUnsealedKey) => {
        await commit.arrive();
        return s.commitLock(account, locked, purgeUnsealedKey);
      },
    }));
    const tabB = w.tab();
    const seed = await unbackedForgetAccount(tabA);

    // Tab B's issue is answered only once tab A's lock has sealed with its key.
    const slow = w.server.holdNextIssue();
    const heldB = tracked(tabB.engine.ensureHeld(A));
    await slow.reached;
    expect(await tabA.engine.ensureHeld(A)).toBe("held");
    const locking = tabA.engine.lock(A, w.clearTokens);
    await commit.reached;

    slow.open();
    // Tab B either finishes (no exclusion, or it saw A's lock) or waits for A's section.
    await until(() => locks.queued > 0 || heldB.settled);
    commit.open();
    expect(await locking).toBe(true);
    await heldB.promise;

    await expectSignInOpensTheSet(w, tabA, seed);
  });
});

// Without `navigator.locks` these two stay open: nothing keeps the other tab
// out between a check and its write. Every browser this app supports ships
// Web Locks in a secure context.
describe("two tabs, with Web Locks: a tab paused between its check and its write", () => {
  it("a_hold_paused_after_its_check_never_rekeys_the_other_tabs_set", async () => {
    const locks = fakeLockManager();
    vi.stubGlobal("navigator", { locks });
    const w = browser();
    const hold = gate();
    const tabA = w.tab();
    const tabB = w.tab((s) => ({
      ...s,
      holdLock: async (account, lock) => {
        await hold.arrive();
        return s.holdLock(account, lock);
      },
    }));
    const seed = await unbackedForgetAccount(tabA);

    // Tab B has its answer and found the slot empty; it is about to hold.
    const heldB = tabB.engine.ensureHeld(A);
    await hold.reached;

    // Tab A obtains a lock and its session ends — or it waits for B's section.
    const ending = tracked(
      (async () => {
        await tabA.engine.ensureHeld(A);
        return tabA.engine.lock(A, w.clearTokens);
      })(),
    );
    await until(() => locks.queued > 0 || ending.settled);
    hold.open();
    expect(await heldB).toBe("held");
    expect(await ending.promise).toBe(true);

    await expectSignInOpensTheSet(w, tabA, seed);
  });


  it("a_sign_in_whose_re_hold_lands_after_another_tabs_sign_in_keeps_a_live_lock", async () => {
    const locks = fakeLockManager();
    vi.stubGlobal("navigator", { locks });
    const w = browser();
    const rehold = gate();
    let armed = false;
    const tabA = w.tab((s) => ({
      ...s,
      holdLock: async (account, lock) => {
        if (armed) await rehold.arrive();
        return s.holdLock(account, lock);
      },
    }));
    const tabB = w.tab();
    const seed = await unbackedForgetAccount(tabA);
    expect(await tabA.engine.ensureHeld(A)).toBe("held");
    expect(await tabA.engine.lock(A, w.clearTokens)).toBe(true);

    // Tab A's sign-in has unlocked the set and is about to hold the released lock again.
    armed = true;
    const signingInA = tabA.engine.signIn(A, PASSWORD, `token-${A}`, true);
    await rehold.reached;
    armed = false;

    // Tab B signs in to the same account meanwhile — or waits for A's section.
    const signingInB = tracked(tabB.engine.signIn(A, PASSWORD, `token-${A}`, true));
    await until(() => locks.queued > 0 || signingInB.settled);
    rehold.open();
    expect(await signingInA).toEqual({ ready: true, lockLost: false });
    expect(await signingInB.promise).toEqual({ ready: true, lockLost: false });
    w.tokens.account = A;

    // The session ends again: the lock this slot holds must still open the set.
    expect(await tabA.engine.lock(A, w.clearTokens)).toBe(true);
    await expectSignInOpensTheSet(w, tabA, seed);
    expect(w.server.rowsOf(A)).toHaveLength(1);
  });

  it("a_discard_paused_between_its_check_and_its_drop_never_strands_the_other_tabs_set", async () => {
    const locks = fakeLockManager();
    vi.stubGlobal("navigator", { locks });
    const w = browser();
    const drop = gate();
    const tabA = w.tab();
    const tabB = w.tab((s) => ({
      ...s,
      dropLock: async (account) => {
        await drop.arrive();
        return s.dropLock(account);
      },
    }));
    const seed = await unbackedForgetAccount(tabA);
    expect(await tabA.engine.ensureHeld(A)).toBe("held");

    // Tab B turns the switch off; it checked "not locked" and is about to drop.
    const discarding = tabB.engine.discard(A);
    await drop.reached;

    // Meanwhile tab A's session ends; it either locks or waits for B's section.
    const locking = tracked(tabA.engine.lock(A, w.clearTokens));
    await until(() => locks.queued > 0 || locking.settled);
    drop.open();
    await discarding;
    const locked = await locking.promise;

    if (locked) {
      await expectSignInOpensTheSet(w, tabA, seed);
    } else {
      // The opt-in ended first: nothing was locked, and the key stayed in place.
      expect(await tabA.identity.lockedSet(A)).toBeNull();
      w.tokens.account = A;
      const kept = await tabA.identity.actorSeed();
      expect(kept !== null && equalBytes(kept, seed)).toBe(true);
      expect(w.server.rowsOf(A)).toEqual([]);
    }
  });
});

describe("two tabs, with Web Locks: holds", () => {
  it("two_tabs_obtaining_a_lock_at_once_keep_one_and_leave_no_orphan", async () => {
    vi.stubGlobal("navigator", { locks: fakeLockManager() });
    const w = browser();
    const tabA = w.tab();
    const tabB = w.tab();
    await unbackedForgetAccount(tabA);
    const results = await Promise.all([tabA.engine.ensureHeld(A), tabB.engine.ensureHeld(A)]);
    expect(results).toEqual(["held", "held"]);
    const held = await tabA.identity.heldLock(A);
    expect(held).not.toBeNull();
    expect(w.server.rowsOf(A)).toEqual([held!.id]);
  });
});

