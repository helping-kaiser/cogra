// @vitest-environment node

// The device-lock engine (sign-out-custody L1) over the real custody and
// draft stores on fake-indexeddb, against an in-memory server that plays
// issue / release / discard as `crates/api` does: release behind the CURRENT
// password, NOT_FOUND for an unknown or foreign lock, idempotent. Node's
// WebCrypto (Ed25519, HKDF, AES-GCM), as the crypto suites.
//
// The two ruled branches of seam 179 item 3 are pinned by name:
// - PR-61: `a_remote_end_without_a_held_lock_keeps_everything_and_never_destroys_it`
//   (the residual), `a_forget_on_sign_in_is_not_ready_until_a_lock_is_held`
//   (the sign-in refuses to complete);
// - PR-62: `a_dead_lock_completes_the_sign_in_deletes_the_ciphertext_and_reports_it_once`.

import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";

import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { failed, refused, success, type Outcome } from "@/lib/api/outcome";
import type { IssuedLock } from "@/lib/api/device-lock-api";
import { equalBytes, randomBytes } from "@/lib/crypto/bytes";
import { Proposal, StructuralBody } from "@/lib/crypto/handshake";
import { ActId, AddrId } from "@/lib/crypto/identifiers";
import { createComposeDraftStore, type ComposeDraftStore } from "@/lib/compose/draft-store";
import { hasDraftCustody } from "@/lib/compose/draft-custody";
import { createSealedDraftStore, type SealedDraftStore } from "@/lib/compose/sealed-draft";
import { emptyWizard, type WizardState } from "@/lib/compose/wizard";
import { createCarriedExpectationStore } from "@/lib/signing/carried";
import { createKeptPickStore } from "@/lib/stance/kept-picks";
import { createDeviceLockEngine, type DeviceLockEngine, type HoldFault } from "./device-lock";
import { createIdentityStore, type IdentityStore } from "./store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const PASSWORD = "correct horse battery";

/** The server's half: one row per issue, released behind the current password. */
function fakeServer() {
  const locks = new Map<string, { account: string; secret: Uint8Array }>();
  const passwords = new Map<string, string>([
    [A, PASSWORD],
    [B, PASSWORD],
  ]);
  const calls = { issue: 0, release: 0, discard: 0 };
  // `issueAnswer`, when set, is what the next issues answer instead (a refusal, a fault).
  // `heldShut` holds the locks a legal hold keeps shut: those issued before it.
  const state: {
    online: boolean;
    issueAnswer: (() => Outcome<IssuedLock>) | null;
    heldShut: ReadonlySet<string>;
  } = { online: true, issueAnswer: null, heldShut: new Set() };
  /** Every lock id a release named, in order. */
  const releases: string[] = [];
  const frozen = () =>
    failed(
      new CombinedGraphQLErrors({
        errors: [{ message: "frozen", extensions: { code: "ACCOUNT_FROZEN", accountFreeze: "HOLD" } }],
      }),
    );
  // A token names its account; the tab's own session is whoever is active.
  const accountOf = (token: string | undefined, active: () => string | null) =>
    token === undefined ? active() : token.replace(/^token-/, "");

  function api(active: () => string | null) {
    return {
      async issue(token?: string): Promise<Outcome<IssuedLock>> {
        calls.issue += 1;
        if (state.issueAnswer !== null) return state.issueAnswer();
        if (!state.online) return failed(new Error("offline"));
        const account = accountOf(token, active);
        if (account === null) return failed(new Error("no session"));
        const id = crypto.randomUUID();
        const secret = randomBytes(32);
        locks.set(id, { account, secret });
        return success({ id, secret: secret.slice() });
      },
      async release(lock: string, password: string, token?: string): Promise<Outcome<Uint8Array>> {
        calls.release += 1;
        releases.push(lock);
        if (!state.online) return failed(new Error("offline"));
        const account = accountOf(token, active);
        if (account === null || passwords.get(account) !== password) {
          return refused([{ code: "INVALID_CREDENTIALS", message: "no", field: ["password"] }]);
        }
        const row = locks.get(lock);
        if (row === undefined || row.account !== account) {
          return refused([{ code: "NOT_FOUND", message: "no lock", field: ["lock"] }]);
        }
        if (state.heldShut.has(lock)) return frozen();
        return success(row.secret.slice());
      },
      async discard(lock: string, token?: string): Promise<Outcome<true>> {
        calls.discard += 1;
        if (!state.online) return failed(new Error("offline"));
        const account = accountOf(token, active);
        if (state.heldShut.has(lock)) return frozen();
        if (locks.get(lock)?.account === account) locks.delete(lock);
        return success(true as const);
      },
    };
  }
  /** The operator puts the hold on: every lock standing now is shut; ones issued later are not. */
  const putHold = () => {
    state.heldShut = new Set(locks.keys());
  };
  const endHold = () => {
    state.heldShut = new Set();
  };
  return { locks, passwords, calls, releases, state, api, putHold, endHold };
}

type World = {
  idb: IDBFactory;
  identity: IdentityStore;
  drafts: ComposeDraftStore;
  seals: SealedDraftStore;
  engine: DeviceLockEngine;
  server: ReturnType<typeof fakeServer>;
  active: { account: string | null };
  /** Accounts whose seen record the engine dropped. */
  seenForgotten: string[];
};

function world(): World {
  const idb = new IDBFactory();
  const active = { account: A as string | null };
  const resolve = () => active.account;
  const identity = createIdentityStore({ activeAccountId: resolve, idb: () => idb });
  const drafts = createComposeDraftStore({ activeAccountId: resolve, idb: () => idb });
  const seals = createSealedDraftStore({ activeAccountId: resolve, idb: () => idb });
  const server = fakeServer();
  const seenForgotten: string[] = [];
  const engine = createDeviceLockEngine({
    identity,
    drafts,
    idb: () => idb,
    api: server.api(resolve),
    exclusive: (_account, fn) => fn(),
    forgetSeen: async (account) => {
      seenForgotten.push(account);
    },
  });
  return { idb, identity, drafts, seals, engine, server, active, seenForgotten };
}

function sampleProposal(author: string): Proposal {
  const body = new StructuralBody({
    author,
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
  return new Proposal(body, new TextEncoder().encode("payload"), []);
}

function words(text: string): WizardState {
  return { ...emptyWizard(), mode: "words", words: text };
}

/**
 * A signed-in "don't remember" account with the whole custody set: an
 * unbacked key (seed retained), a parked blob, a handshake, a sealed copy
 * and a working draft — and, unless told otherwise, a held lock.
 */
async function signedInForget(w: World, opts: { holdLock?: boolean; backed?: boolean } = {}) {
  const seed = randomBytes(32);
  await w.identity.saveActor(seed, !opts.backed);
  await w.identity.setEphemeral(true);
  await w.identity.savePendingBackupBlob(Uint8Array.of(9, 9, 9));
  const key = (await w.identity.actorKey())!;
  const pre = await key.preSign(sampleProposal(await key.address()));
  await w.identity.saveHandshake("staged-1", pre);
  await w.seals.seal(words("sealed post"), { node: "node-1", writes: ["write-1"] });
  await w.drafts.save(words("working draft"));
  if (opts.holdLock !== false) expect(await w.engine.ensureHeld(A)).toBe("held");
  return { seed, pre };
}

const clearTokens = (w: World) => () => {
  w.active.account = null;
};

/** Signs back in as the account: the active account returns, the leg runs. */
async function signInAgain(w: World, account: string, forget: boolean, password = PASSWORD) {
  const leg = await w.engine.signIn(account, password, `token-${account}`, forget);
  if (leg.ready) w.active.account = account;
  return leg;
}

let w: World;
beforeEach(() => {
  w = world();
});

describe("the holding invariant (§3.4)", () => {
  it("forget_on_sign_in_obtains_a_device_lock", async () => {
    w.active.account = null;
    const leg = await signInAgain(w, A, true);
    expect(leg).toEqual({ ready: true, lockLost: false });
    const held = await w.identity.heldLock(A);
    expect(held).not.toBeNull();
    expect(held!.key.extractable).toBe(false);
    expect(w.server.locks.get(held!.id)?.account).toBe(A);
  });

  it("forget_switch_on_obtains_a_lock_and_off_discards_it", async () => {
    expect(await w.engine.ensureHeld(A)).toBe("held");
    const id = (await w.identity.lockIdOf(A))!;
    expect(w.server.locks.has(id)).toBe(true);
    await w.engine.discard(A);
    expect(await w.identity.heldLock(A)).toBeNull();
    expect(await w.identity.lockIdOf(A)).toBeNull();
    expect(w.server.locks.has(id)).toBe(false);
  });

  it("a_missing_lock_is_retried_on_signed_in_start", async () => {
    w.server.state.online = false;
    expect(await w.engine.ensureHeld(A)).toBe("failed");
    expect(await w.identity.heldLock(A)).toBeNull();
    w.server.state.online = true;
    // The start's retry (`DeviceLockKeeper`) is the same call.
    expect(await w.engine.ensureHeld(A)).toBe("held");
    expect(w.server.calls.issue).toBe(2);
  });

  it("a held lock is never re-issued", async () => {
    await w.engine.ensureHeld(A);
    await w.engine.ensureHeld(A);
    expect(w.server.calls.issue).toBe(1);
  });
});

// HOLD'S READING (SignOutConfirm.md:27, :29, :31; NetworkError.md:5): why no
// lock is held, for `Sign out, keep them locked`'s line. `ensureHeld` is the
// same hold, answered as held or failed.
describe("the hold's reading of a lock not held", () => {
  const graphQLError = (code: string) =>
    new CombinedGraphQLErrors({ errors: [{ message: code, extensions: { code } }] });

  const answers: [string, () => Outcome<IssuedLock>, HoldFault][] = [
    ["the server's RATE_LIMITED (issue limit or live-lock cap)", () => refused([{ code: "RATE_LIMITED", message: "cap", field: null }]), "limited"],
    ["another refusal", () => refused([{ code: "FORBIDDEN", message: "no", field: null }]), "refused"],
    ["a network error", () => failed(new TypeError("Failed to fetch")), "noAnswer"],
    ["a timeout", () => failed(new DOMException("timed out", "TimeoutError")), "noAnswer"],
    ["an INTERNAL answered", () => failed(graphQLError("INTERNAL")), "refused"],
    ["a secret this client cannot read", () => failed(new Error("null result without userErrors")), "refused"],
  ];

  it.each(answers)("an issue answered with %s reads its fault, and nothing is held", async (_name, answer, fault) => {
    w.server.state.issueAnswer = answer;
    expect(await w.engine.hold(A)).toEqual({ kind: "notHeld", fault });
    expect(await w.identity.heldLock(A)).toBeNull();
    expect(await w.identity.lockIdOf(A)).toBeNull();
  });

  it.each(answers)("ensureHeld answers failed exactly where hold does not hold: %s", async (_name, answer) => {
    w.server.state.issueAnswer = answer;
    expect(await w.engine.ensureHeld(A)).toBe("failed");
  });

  // SignIn.md:73: the sign-in's answer carries why its lock is not held.
  it.each(answers)("a ticked sign-in is not ready and says why: %s", async (_name, answer, fault) => {
    w.active.account = null;
    w.server.state.issueAnswer = answer;
    expect(await signInAgain(w, A, true)).toEqual({ ready: false, lockLost: false, fault });
    expect(await w.identity.heldLock(A)).toBeNull();
  });

  it("a released lock whose slot another tab locked again is a refusal", async () => {
    await signedInForget(w);
    const lock = (await w.identity.heldLock(A))!;
    await w.engine.lock(A, clearTokens(w));
    // The set stands locked by the time the released lock is held again.
    vi.spyOn(w.engine, "unlock").mockResolvedValueOnce({ kind: "unlocked", lock });
    const issued = w.server.calls.issue;
    expect(await signInAgain(w, A, true)).toEqual({ ready: false, lockLost: false, fault: "refused" });
    expect(w.server.calls.issue).toBe(issued);
    expect(await w.identity.lockedSet(A)).not.toBeNull();
  });

  it("a held lock reads held with no issue call", async () => {
    expect(await w.engine.hold(A)).toEqual({ kind: "held" });
    expect(w.server.calls.issue).toBe(1);
    expect(await w.engine.hold(A)).toEqual({ kind: "held" });
    expect(await w.engine.ensureHeld(A)).toBe("held");
    expect(w.server.calls.issue).toBe(1);
  });

  it("a locked slot reads refused, with no issue call", async () => {
    await signedInForget(w);
    await w.engine.lock(A, clearTokens(w));
    const issued = w.server.calls.issue;
    expect(await w.engine.hold(A)).toEqual({ kind: "notHeld", fault: "refused" });
    expect(await w.engine.ensureHeld(A)).toBe("failed");
    expect(w.server.calls.issue).toBe(issued);
  });

  it("logs nothing on any fault", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    for (const [, answer] of answers) {
      w.server.state.issueAnswer = answer;
      await w.engine.hold(A);
    }
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });
});

describe("LOCK (§3.5)", () => {
  it("keep_them_locked_seals_until_online_reauth", async () => {
    const { seed, pre } = await signedInForget(w);
    expect(await w.engine.lock(A, clearTokens(w))).toBe(true);
    expect(w.active.account).toBeNull();
    // Nothing reads back while signed out…
    expect(await w.identity.lockedSet(A)).not.toBeNull();
    expect(await w.identity.heldLock(A)).toBeNull();
    // …and the sign-in with the current password, online, brings it all back.
    expect(await signInAgain(w, A, true)).toEqual({ ready: true, lockLost: false });
    expect(equalBytes((await w.identity.actorSeed())!, seed)).toBe(true);
    expect(await w.identity.actorKey()).not.toBeNull();
    expect(await w.identity.pendingBackupBlob()).toEqual(Uint8Array.of(9, 9, 9));
    expect((await w.identity.handshake("staged-1"))?.preSignature).toEqual(pre.preSignature);
    expect((await w.drafts.load())?.words).toBe("working draft");
    expect((await w.seals.list()).map((s) => s.state.words)).toEqual(["sealed post"]);
    expect(await w.identity.lockedSet(A)).toBeNull();
    // The released lock is held again — no new one was minted.
    expect(w.server.calls.issue).toBe(1);
    expect(await w.identity.heldLock(A)).not.toBeNull();
  });

  it("a_stored_undefined_handshake_never_blocks_the_unlock", async () => {
    const { seed, pre } = await signedInForget(w);
    await new Promise<void>((resolve, reject) => {
      const req = w.idb.open("cogra.identity");
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("handshake", "readwrite");
        tx.objectStore("handshake").put(undefined, `${A}/x`);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
    expect(await w.engine.lock(A, clearTokens(w))).toBe(true);
    expect(await signInAgain(w, A, true)).toEqual({ ready: true, lockLost: false });
    expect(equalBytes((await w.identity.actorSeed())!, seed)).toBe(true);
    expect((await w.identity.handshake("staged-1"))?.preSignature).toEqual(pre.preSignature);
  });

  it("keep_them_locked_leaves_no_usable_key_draft_or_pick", async () => {
    const { seed } = await signedInForget(w);
    await w.engine.lock(A, clearTokens(w));
    w.active.account = A; // even read as the account, nothing is there
    expect(await w.identity.actorKey()).toBeNull();
    expect(await w.identity.actorSeed()).toBeNull();
    expect(await w.identity.pendingBackupBlob()).toBeNull();
    expect(await w.identity.handshakeIds()).toEqual([]);
    expect(await w.identity.heldLock(A)).toBeNull();
    expect(await w.drafts.load()).toBeNull();
    expect(await w.seals.list()).toEqual([]);
    expect(await hasDraftCustody(w.idb, A)).toBe(false);
    // The locked set holds ciphertext only: the seed's bytes appear nowhere.
    const locked = (await w.identity.lockedSet(A))!;
    expect(locked.map((r) => `${r.kind}/${r.key}`).sort()).toEqual(
      ["draft/" + A, "draft/sealed:" + A + ":write-1", "handshake/staged-1", "identity/actor", "identity/pendingBackup"].sort(),
    );
    for (const { record } of locked) {
      for (let i = 0; i + seed.length <= record.length; i++) {
        expect(equalBytes(record.slice(i, i + seed.length), seed)).toBe(false);
      }
    }
  });

  it("keep_them_locked_works_offline_when_a_lock_is_held", async () => {
    await signedInForget(w);
    w.server.state.online = false;
    const before = { ...w.server.calls };
    expect(await w.engine.lock(A, clearTokens(w))).toBe(true);
    expect(w.server.calls).toEqual(before);
    expect(await w.identity.lockedSet(A)).not.toBeNull();
  });

  it("a lock with no lock held clears the session and changes nothing else", async () => {
    await signedInForget(w, { holdLock: false });
    expect(await w.engine.lock(A, clearTokens(w))).toBe(false);
    expect(w.active.account).toBeNull();
    expect(await w.identity.lockedSet(A)).toBeNull();
    expect(await hasDraftCustody(w.idb, A)).toBe(true);
  });

  it("a_draft_write_racing_the_lock_never_lands_in_plaintext", async () => {
    await signedInForget(w);
    // An autosave that began while signed in, still reading its blobs when
    // the lock clears the tokens.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow: WizardState = {
      ...words("late autosave"),
      mode: "media",
      assets: [
        {
          id: "asset-1",
          file: Object.assign(new Blob([Uint8Array.of(1, 2, 3)], { type: "image/webp" }), {
            arrayBuffer: async () => {
              await gate;
              return Uint8Array.of(1, 2, 3).buffer;
            },
          }),
          upload: { kind: "waiting" },
        } as unknown as WizardState["assets"][number],
      ],
    };
    const racing = w.drafts.save(slow);
    await w.engine.lock(A, clearTokens(w));
    release();
    await racing;
    expect(await hasDraftCustody(w.idb, A)).toBe(false);
  });

  it("an_interrupted_lock_completes_on_next_start", async () => {
    await signedInForget(w);
    // A crash right after step 2: pending marked, tokens gone, nothing locked.
    await w.identity.setLockPending(A, true);
    w.active.account = null;
    expect(await w.identity.lockedSet(A)).toBeNull();
    await w.engine.recover();
    expect(await w.identity.lockedSet(A)).not.toBeNull();
    expect(await w.identity.isLockPending(A)).toBe(false);
    expect(await hasDraftCustody(w.idb, A)).toBe(false);
    expect(await w.identity.custodyOf(A)).toMatchObject({ seed: null, hasActor: false, backupBlob: null });
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect((await w.drafts.load())?.words).toBe("working draft");
  });

  it("a_locked_slot_with_a_leftover_plaintext_draft_deletes_it_on_start", async () => {
    await signedInForget(w);
    await w.engine.lock(A, clearTokens(w));
    // A plaintext draft that landed after the lock (another tab's write).
    w.active.account = A;
    await w.drafts.save(words("leftover"));
    w.active.account = null;
    expect(await hasDraftCustody(w.idb, A)).toBe(true);
    await w.engine.recover();
    expect(await hasDraftCustody(w.idb, A)).toBe(false);
    // The locked set is untouched, and unlocks to the draft it locked.
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect((await w.drafts.load())?.words).toBe("working draft");
  });

  it("a second lock racing the first never overwrites the locked set", async () => {
    await signedInForget(w);
    const held = (await w.identity.heldLock(A))!;
    await w.engine.lock(A, clearTokens(w));
    const first = await w.identity.lockedSet(A);
    // A late commit with what an emptied slot reads now.
    expect(await w.identity.commitLock(A, [], false)).toBe(false);
    expect(await w.identity.lockedSet(A)).toEqual(first);
    expect(held.id).toBe(await w.identity.lockIdOf(A));
  });
});

describe("the remote path (§3.6)", () => {
  it("remote_session_end_never_purges_and_never_asks", async () => {
    const { seed } = await signedInForget(w);
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("locked");
    // Nothing destroyed: the whole set comes back at the next sign-in.
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect(equalBytes((await w.identity.actorSeed())!, seed)).toBe(true);
  });

  it("remote_end_locks_an_unbacked_key_draft_and_kept_picks", async () => {
    await signedInForget(w);
    await w.engine.endLocalSession(A, clearTokens(w));
    const kinds = (await w.identity.lockedSet(A))!.map((r) => `${r.kind}/${r.key}`);
    expect(kinds).toContain("identity/actor");
    expect(kinds).toContain(`draft/${A}`);
    expect(kinds).toContain(`draft/sealed:${A}:write-1`);
    expect(await hasDraftCustody(w.idb, A)).toBe(false);
  });

  it("remote_end_keeps_a_backed_key_in_place_and_locks_everything_with_bytes", async () => {
    const { pre } = await signedInForget(w, { backed: true });
    const address = await (await w.identity.actorKey())!.address();
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("locked");
    // Everything that has bytes is sealed — the parked blob and the handshake
    // too, never purged; the key has none (the seed went at upload) and stays.
    const keys = (await w.identity.lockedSet(A))!.map((r) => `${r.kind}/${r.key}`);
    expect(keys.sort()).toEqual(
      ["draft/" + A, "draft/sealed:" + A + ":write-1", "handshake/staged-1", "identity/pendingBackup"].sort(),
    );
    expect(await w.identity.custodyOf(A)).toMatchObject({ hasActor: true, seed: null, backupBlob: null, handshakes: [] });
    // Refused while signed out: no custody read resolves to the account.
    expect(await w.identity.actorKey()).toBeNull();
    // The same key again at the next sign-in: no restore, and it signs.
    expect(await signInAgain(w, A, true)).toEqual({ ready: true, lockLost: false });
    const back = (await w.identity.actorKey())!;
    expect(await back.address()).toBe(address);
    expect(await back.preSign(sampleProposal(address))).toBeDefined();
    expect((await w.identity.handshake("staged-1"))?.preSignature).toEqual(pre.preSignature);
    expect(await w.identity.pendingBackupBlob()).toEqual(Uint8Array.of(9, 9, 9));
    expect((await w.drafts.load())?.words).toBe("working draft");
    // Still a backed key: the unlock never invents a seed for it.
    expect(await w.identity.actorSeed()).toBeNull();
  });

  it("remote_end_with_unknown_backup_state_locks", async () => {
    // The account's read may say backed, but a retained seed proves
    // nothing (the post-upload wipe is best effort): unknown → lock.
    await signedInForget(w);
    await w.engine.endLocalSession(A, clearTokens(w));
    expect((await w.identity.lockedSet(A))!.map((r) => r.key)).toContain("actor");
  });

  it("remote_end_of_a_remembered_account_changes_nothing", async () => {
    const seed = randomBytes(32);
    await w.identity.saveActor(seed, true);
    await w.drafts.save(words("kept"));
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("kept");
    expect(w.active.account).toBeNull();
    expect(await w.identity.lockedSet(A)).toBeNull();
    w.active.account = A;
    expect(equalBytes((await w.identity.actorSeed())!, seed)).toBe(true);
    expect((await w.drafts.load())?.words).toBe("kept");
  });

  it("a_remote_end_without_a_held_lock_keeps_everything_and_never_destroys_it", async () => {
    // PR-61's residual: the issue never landed and the session died first.
    const { seed } = await signedInForget(w, { holdLock: false });
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("refused");
    // Refused: signed out, no custody read resolves to the account…
    expect(await w.identity.actorKey()).toBeNull();
    expect(await w.drafts.load()).toBeNull();
    // …and nothing destroyed: the material waits for this account's next sign-in.
    expect(await w.identity.lockedSet(A)).toBeNull();
    expect(equalBytes((await w.identity.custodyOf(A)).seed!, seed)).toBe(true);
    expect(await hasDraftCustody(w.idb, A)).toBe(true);
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect((await w.drafts.load())?.words).toBe("working draft");
  });

  it("a_forget_on_remote_end_clears_that_accounts_seen_record_and_never_locks_it", async () => {
    // PR-69 beside the lock: the seen record is a cache of the server's view
    // log, dropped for this account alone, and the lock set never carries it.
    await signedInForget(w);
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("locked");
    expect(w.seenForgotten).toEqual([A]);
    const kinds = (await w.identity.lockedSet(A))!.map((r) => r.kind);
    expect(kinds.every((k) => k !== "seen")).toBe(true);
  });

  it("the residual remote end clears the seen record too, and a remembered end keeps it", async () => {
    await signedInForget(w, { holdLock: false });
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("refused");
    expect(w.seenForgotten).toEqual([A]);
    w.active.account = B;
    expect(await w.engine.endLocalSession(B, clearTokens(w))).toBe("kept");
    expect(w.seenForgotten).toEqual([A]);
  });

  it("a remote end without a lock keeps a backed key too, refused, and the draft", async () => {
    await signedInForget(w, { backed: true, holdLock: false });
    const address = await (await w.identity.actorKey())!.address();
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("refused");
    expect(await w.identity.custodyOf(A)).toMatchObject({ hasActor: true, backupBlob: Uint8Array.of(9, 9, 9) });
    expect((await w.identity.custodyOf(A)).handshakes.map((h) => h.id)).toEqual(["staged-1"]);
    expect(await hasDraftCustody(w.idb, A)).toBe(true);
    expect(await w.identity.actorKey()).toBeNull();
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect(await (await w.identity.actorKey())!.address()).toBe(address);
  });

  it("a remote end racing in a second tab after the lock never purges the kept backed key", async () => {
    // Both tabs learn of the dead session; the second finds no lock held.
    await signedInForget(w, { backed: true });
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("locked");
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("refused");
    expect((await w.identity.custodyOf(A)).hasActor).toBe(true);
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect(await w.identity.actorKey()).not.toBeNull();
  });

  it("an interrupted remote lock of a backed key completes on start and keeps the key", async () => {
    await signedInForget(w, { backed: true });
    // A crash right after the remote lock's step 2 (its pending mark carries no purge).
    await w.identity.setLockPending(A, true);
    w.active.account = null;
    await w.engine.recover();
    expect(await w.identity.lockedSet(A)).not.toBeNull();
    expect(await w.identity.custodyOf(A)).toMatchObject({ hasActor: true, backupBlob: null });
    expect(await w.identity.pendingLockPurgesKey(A)).toBe(false);
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect(await w.identity.actorKey()).not.toBeNull();
    expect((await w.drafts.load())?.words).toBe("working draft");
  });

  it("a dead lock over a kept backed key never claims the key is lost", async () => {
    await signedInForget(w, { backed: true });
    const id = (await w.identity.lockIdOf(A))!;
    await w.engine.endLocalSession(A, clearTokens(w));
    w.server.locks.delete(id);
    expect(await signInAgain(w, A, true)).toEqual({ ready: true, lockLost: false });
    expect(await w.identity.actorKey()).not.toBeNull();
  });

  it("a dead lock over a sealed unbacked key still says so", async () => {
    await signedInForget(w);
    const id = (await w.identity.lockIdOf(A))!;
    await w.engine.endLocalSession(A, clearTokens(w));
    w.server.locks.delete(id);
    expect(await signInAgain(w, A, true)).toEqual({ ready: true, lockLost: true });
    expect(await w.identity.actorKey()).toBeNull();
  });
});

/**
 * THE KEY CURE (RULINGS 2026-12-03): a session ended elsewhere never erases
 * key material, backed or not. On the web every such event — `Sign out
 * everywhere else`, a session revoked from another device, a password
 * changed or reset, a reused refresh token, an expired session, an executed
 * deletion — reaches the device as one refresh answer, REFRESH_TOKEN_INVALID
 * (`refresher.ts`), and so as one call, `endLocalSession`. The matrix is that
 * call over {backed, unbacked} × {lock held, none}.
 */
describe("a session ended elsewhere, every custody state", () => {
  const states = [
    { backed: false, holdLock: true, end: "locked", keySealed: true },
    { backed: false, holdLock: false, end: "refused", keySealed: false },
    { backed: true, holdLock: true, end: "locked", keySealed: false },
    { backed: true, holdLock: false, end: "refused", keySealed: false },
  ] as const;

  it.each(states)(
    "backed=$backed lock=$holdLock: the key stays, refused, and only its own account gets it back",
    async ({ backed, holdLock, end, keySealed }) => {
      const { seed } = await signedInForget(w, { backed, holdLock });
      const address = await (await w.identity.actorKey())!.address();
      expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe(end);

      // What is in the slot: the key, sealed in the set or in place — never gone.
      const custody = await w.identity.custodyOf(A);
      const sealed = ((await w.identity.lockedSet(A)) ?? []).some((r) => r.kind === "identity" && r.key === "actor");
      expect(sealed).toBe(keySealed);
      expect(custody.hasActor).toBe(!keySealed);
      if (!backed && !keySealed) expect(equalBytes(custody.seed!, seed)).toBe(true);

      // What signs while signed out: nothing.
      expect(await w.identity.actorKey()).toBeNull();

      // Another account on the same browser never reads or uses it — not
      // while signed in, not by its own sign-out's purge, not by its own
      // session ended elsewhere.
      const lockedA = await w.identity.lockedSet(A);
      const untouched = async () => {
        expect((await w.identity.custodyOf(A)).hasActor).toBe(!keySealed);
        expect(await w.identity.lockedSet(A)).toEqual(lockedA);
      };
      expect((await signInAgain(w, B, true)).ready).toBe(true);
      await w.identity.setEphemeral(true);
      expect(await w.identity.actorKey()).toBeNull();
      expect(await w.identity.actorSeed()).toBeNull();
      expect(await w.engine.endLocalSession(B, clearTokens(w))).toBe("locked");
      await untouched();
      expect((await signInAgain(w, B, true)).ready).toBe(true);
      await w.identity.purgeIfEphemeral();
      w.active.account = null;
      await untouched();

      // Its own account's next sign-in finds the same key, and it signs.
      expect(await signInAgain(w, A, true)).toEqual({ ready: true, lockLost: false });
      const back = (await w.identity.actorKey())!;
      expect(await back.address()).toBe(address);
      expect(await back.preSign(sampleProposal(address))).toBeDefined();
      expect((await w.drafts.load())?.words).toBe("working draft");
    },
  );

  it("a remembered account's key is untouched, backed or not", async () => {
    for (const backed of [false, true]) {
      w = world();
      await w.identity.saveActor(randomBytes(32), !backed);
      expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("kept");
      w.active.account = A;
      expect(await w.identity.actorKey()).not.toBeNull();
    }
  });
});

describe("the person's own sign-out here is unchanged", () => {
  it("keep_them_locked_still_purges_a_backed_key_and_locks_the_draft", async () => {
    await signedInForget(w, { backed: true });
    expect(await w.engine.lock(A, clearTokens(w))).toBe(true);
    const kinds = (await w.identity.lockedSet(A))!.map((r) => r.kind);
    expect(kinds.every((k) => k === "draft")).toBe(true);
    expect(await w.identity.custodyOf(A)).toMatchObject({ hasActor: false, backupBlob: null, handshakes: [] });
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect(await w.identity.actorKey()).toBeNull();
    expect((await w.drafts.load())?.words).toBe("working draft");
  });

  it("an interrupted own lock of a backed key completes on start as the own lock would", async () => {
    await signedInForget(w, { backed: true });
    await w.identity.setLockPending(A, true, true);
    expect(await w.identity.pendingLockPurgesKey(A)).toBe(true);
    w.active.account = null;
    await w.engine.recover();
    expect(await w.identity.lockedSet(A)).not.toBeNull();
    expect((await w.identity.custodyOf(A)).hasActor).toBe(false);
    expect(await w.identity.pendingLockPurgesKey(A)).toBe(false);
  });

  it("a dead lock after the own sign-out of a backed key still says the key is gone", async () => {
    await signedInForget(w, { backed: true });
    const id = (await w.identity.lockIdOf(A))!;
    await w.engine.lock(A, clearTokens(w));
    w.server.locks.delete(id);
    expect(await signInAgain(w, A, true)).toEqual({ ready: true, lockLost: true });
  });

  it("the explicit don't-remember sign-out purges the key, backed or not", async () => {
    for (const backed of [false, true]) {
      w = world();
      await signedInForget(w, { backed, holdLock: false });
      await w.identity.purgeIfEphemeral();
      expect((await w.identity.custodyOf(A)).hasActor).toBe(false);
    }
  });
});

describe("UNLOCK (§3.5)", () => {
  it("sign_in_with_current_credentials_unlocks_before_the_shell_renders", async () => {
    await signedInForget(w);
    await w.engine.lock(A, clearTokens(w));
    // The leg runs with no active account — the tokens are not committed yet.
    const leg = await w.engine.signIn(A, PASSWORD, `token-${A}`, true);
    expect(w.active.account).toBeNull();
    expect(leg.ready).toBe(true);
    expect(await w.identity.lockedSet(A)).toBeNull();
    expect((await w.identity.custodyOf(A)).seed).not.toBeNull();
  });

  it("an old password never unlocks after a reset", async () => {
    await signedInForget(w);
    await w.engine.lock(A, clearTokens(w));
    w.server.passwords.set(A, "the new one");
    expect((await signInAgain(w, A, true, PASSWORD)).ready).toBe(false);
    expect(await w.identity.lockedSet(A)).not.toBeNull();
    expect((await signInAgain(w, A, true, "the new one")).ready).toBe(true);
  });

  it("sign_in_unlock_without_an_answer_reads_didnt_send_and_retries_without_a_second_login", async () => {
    // The engine half: no answer keeps everything locked and the leg can run
    // again on the same session (the form's half is in login-form.test).
    await signedInForget(w);
    await w.engine.lock(A, clearTokens(w));
    w.server.state.online = false;
    // The release, not the hold: no lock was asked for, so no fault of one.
    expect(await w.engine.signIn(A, PASSWORD, `token-${A}`, true)).toEqual({
      ready: false,
      lockLost: false,
      fault: null,
    });
    expect(await w.identity.lockedSet(A)).not.toBeNull();
    w.server.state.online = true;
    expect((await w.engine.signIn(A, PASSWORD, `token-${A}`, true)).ready).toBe(true);
  });

  it("sign_in_with_the_box_unchecked_unlocks_and_discards_the_lock", async () => {
    await signedInForget(w);
    const id = (await w.identity.lockIdOf(A))!;
    await w.engine.lock(A, clearTokens(w));
    expect((await signInAgain(w, A, false)).ready).toBe(true);
    expect(await w.identity.lockedSet(A)).toBeNull();
    expect(await w.identity.heldLock(A)).toBeNull();
    expect(await w.identity.lockIdOf(A)).toBeNull();
    expect(w.server.locks.has(id)).toBe(false);
    expect((await w.drafts.load())?.words).toBe("working draft");
  });

  it("another_accounts_sign_in_never_touches_a_locked_slot", async () => {
    await signedInForget(w);
    await w.engine.lock(A, clearTokens(w));
    const lockedA = await w.identity.lockedSet(A);
    expect((await signInAgain(w, B, true)).ready).toBe(true);
    await w.drafts.save(words("B's draft"));
    await w.engine.endLocalSession(B, clearTokens(w));
    expect(await w.identity.lockedSet(A)).toEqual(lockedA);
    expect(await hasDraftCustody(w.idb, A)).toBe(false);
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect((await w.drafts.load())?.words).toBe("working draft");
  });

  it("a_forget_on_sign_in_is_not_ready_until_a_lock_is_held", async () => {
    // PR-61: the issue gets no answer, so the sign-in does not complete.
    w.active.account = null;
    w.server.state.issueAnswer = () => failed(new TypeError("Failed to fetch"));
    w.server.passwords.set(A, PASSWORD);
    expect(await w.engine.signIn(A, PASSWORD, `token-${A}`, true)).toEqual({
      ready: false,
      lockLost: false,
      fault: "noAnswer",
    });
    expect(await w.identity.heldLock(A)).toBeNull();
    w.server.state.issueAnswer = null;
    expect((await w.engine.signIn(A, PASSWORD, `token-${A}`, true)).ready).toBe(true);
    expect(await w.identity.heldLock(A)).not.toBeNull();
  });

  it("a_dead_lock_completes_the_sign_in_deletes_the_ciphertext_and_reports_it_once", async () => {
    // PR-62: the server can no longer open the lock (its row is gone).
    await signedInForget(w);
    const id = (await w.identity.lockIdOf(A))!;
    await w.engine.lock(A, clearTokens(w));
    w.server.locks.delete(id);
    const leg = await w.engine.signIn(A, PASSWORD, `token-${A}`, true);
    expect(leg).toEqual({ ready: true, lockLost: true });
    expect(await w.identity.lockedSet(A)).toBeNull();
    // A fresh lock is held for the forget-on account going forward.
    const held = await w.identity.heldLock(A);
    expect(held).not.toBeNull();
    expect(held!.id).not.toBe(id);
    // Once: the set is gone, so a later sign-in has nothing to report.
    expect(await w.engine.signIn(A, PASSWORD, `token-${A}`, true)).toEqual({ ready: true, lockLost: false });
  });

  it("a wrong-account release is NOT_FOUND and so a dead lock, never a foreign unlock", async () => {
    await signedInForget(w);
    const id = (await w.identity.lockIdOf(A))!;
    await w.engine.lock(A, clearTokens(w));
    // The row exists but belongs to B: the server answers NOT_FOUND.
    w.server.locks.set(id, { account: B, secret: randomBytes(32) });
    expect((await w.engine.signIn(A, PASSWORD, `token-${A}`, false)).lockLost).toBe(true);
  });

  it("a locked slot's lock is never discarded", async () => {
    await signedInForget(w);
    const id = (await w.identity.lockIdOf(A))!;
    await w.engine.lock(A, clearTokens(w));
    await w.engine.discard(A);
    expect(w.server.locks.has(id)).toBe(true);
    expect(await w.identity.lockIdOf(A)).toBe(id);
    expect(await w.engine.ensureHeld(A)).toBe("failed");
  });
});

/** Everything the identity database holds under one account's slot, store by store. */
async function slotOf(world: World, account: string): Promise<Record<string, unknown>> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = world.idb.open("cogra.identity");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const slot: Record<string, unknown> = {};
  const tx = db.transaction([...db.objectStoreNames], "readonly");
  for (const name of db.objectStoreNames) {
    const cursor = tx.objectStore(name).openCursor();
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (at === null) return;
      if (String(at.key).startsWith(account)) slot[`${name}:${String(at.key)}`] = at.value;
      at.continue();
    };
  }
  await new Promise<void>((resolve) => (tx.oncomplete = () => resolve()));
  db.close();
  return slot;
}

// auth.md "A frozen account", "Device locks under a legal hold";
// AccountFrozenHold.md: "signing in still reaches the legal-hold screen while
// the hold stands … and a device lock made before the hold stays shut until
// the hold ends".
describe("a lock a legal hold keeps shut", () => {
  async function lockedUnderHold() {
    const { seed } = await signedInForget(w);
    const id = (await w.identity.lockIdOf(A))!;
    await w.engine.lock(A, clearTokens(w));
    w.server.putHold();
    return { seed, id, slot: await slotOf(w, A) };
  }

  it.each([true, false])(
    "completes the sign-in with the set and its lock id byte-identical (don't remember %s)",
    async (forget) => {
      const { id, slot } = await lockedUnderHold();
      const { issue, discard } = w.server.calls;
      expect(Object.keys(slot).some((key) => key.startsWith("lockedCustody:"))).toBe(true);

      expect(await signInAgain(w, A, forget)).toEqual({ ready: true, lockLost: false });
      // …a second sign-in, and every page load after it, change nothing either.
      expect(await signInAgain(w, A, forget)).toEqual({ ready: true, lockLost: false });
      await w.engine.recover();
      expect(await w.engine.ensureHeld(A)).toBe("failed");
      await w.engine.discard(A);
      expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("refused");

      expect(await slotOf(w, A)).toEqual(slot);
      expect(await w.identity.lockIdOf(A)).toBe(id);
      // No lock was asked for a slot that is locked, and none was given up.
      expect(w.server.calls).toMatchObject({ issue, discard });
      expect(w.server.locks.has(id)).toBe(true);
    },
  );

  it("releases that same lock once the hold has ended, and the key is back", async () => {
    const { seed, id } = await lockedUnderHold();
    await signInAgain(w, A, false);
    expect(await w.identity.actorKey()).toBeNull();
    w.active.account = null;
    w.server.endHold();
    expect(await signInAgain(w, A, false)).toEqual({ ready: true, lockLost: false });
    expect(equalBytes((await w.identity.actorSeed())!, seed)).toBe(true);
    expect((await w.drafts.load())?.words).toBe("working draft");
    // The slot never asked a lock that did not seal the set.
    expect(new Set(w.server.releases)).toEqual(new Set([id]));
  });

  it("a wrong password under the hold answers as before, and keeps everything", async () => {
    const { slot } = await lockedUnderHold();
    expect(await signInAgain(w, A, false, "wrong")).toEqual({ ready: false, lockLost: false, fault: null });
    expect(await slotOf(w, A)).toEqual(slot);
  });

  it("a slot that is not locked obtains its lock under the hold as on any day", async () => {
    w.server.putHold();
    w.active.account = null;
    expect(await signInAgain(w, A, true)).toEqual({ ready: true, lockLost: false });
    expect(await w.identity.heldLock(A)).not.toBeNull();
    expect(w.server.calls.issue).toBe(1);
  });

  it("a refused discard costs a slot that is not locked no key and no draft", async () => {
    const { seed } = await signedInForget(w);
    w.server.putHold();
    expect(await signInAgain(w, A, false)).toEqual({ ready: true, lockLost: false });
    expect(equalBytes((await w.identity.actorSeed())!, seed)).toBe(true);
    expect((await w.drafts.load())?.words).toBe("working draft");
  });
});

describe("the carried expectation rides the draft (PR-88)", () => {
  function carriedOf(world: World) {
    return createCarriedExpectationStore({
      activeAccountId: () => world.active.account,
      idb: () => world.idb,
    });
  }

  it("a_carried_expectation_is_locked_with_the_draft_and_put_back_by_the_unlock", async () => {
    await signedInForget(w);
    const carried = carriedOf(w);
    await carried.save("carried-1", Uint8Array.of(7, 7, 7));
    expect(await w.engine.lock(A, clearTokens(w))).toBe(true);
    const keys = (await w.identity.lockedSet(A))!.map((r) => `${r.kind}/${r.key}`);
    expect(keys).toContain(`draft/carried:${A}:carried-1`);
    // No plaintext left behind, even read as the account.
    w.active.account = A;
    expect(await carried.get("carried-1")).toBeNull();
    w.active.account = null;
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect(await carried.get("carried-1")).toEqual(Uint8Array.of(7, 7, 7));
  });

  it("a_backed_remote_end_keeps_the_key_and_locks_the_carried_expectation_with_the_draft", async () => {
    await signedInForget(w, { backed: true });
    await carriedOf(w).save("carried-1", Uint8Array.of(7, 7, 7));
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("locked");
    const keys = (await w.identity.lockedSet(A))!.map((r) => `${r.kind}/${r.key}`);
    expect(keys).toContain(`draft/carried:${A}:carried-1`);
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect(await carriedOf(w).get("carried-1")).toEqual(Uint8Array.of(7, 7, 7));
  });
});

describe("the kept picks ride the draft (auth.md \"Sign-out\", PadKeyAbsent.md)", () => {
  const POST = { kind: "post" as const, id: "post-1" };
  const PICK = { pDirected: 0.55, pInterest: 0.2 };

  it("a_kept_pick_is_locked_with_the_draft_and_put_back_by_the_unlock", async () => {
    await signedInForget(w);
    const kept = createKeptPickStore({ idb: () => w.idb });
    await kept.keep(A, POST, PICK, "opinion");
    expect(await w.engine.lock(A, clearTokens(w))).toBe(true);
    const keys = (await w.identity.lockedSet(A))!.map((r) => `${r.kind}/${r.key}`);
    expect(keys).toContain(`draft/kept:${A}:post:post-1`);
    // Sealed: nothing of it is readable while locked.
    expect(await kept.list(A)).toEqual([]);
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    const back = await kept.list(A);
    expect(back.map((k) => [k.target, k.pick, k.family])).toEqual([[POST, PICK, "opinion"]]);
  });

  it("a_backed_remote_end_keeps_the_key_and_locks_the_kept_picks_never_destroying_one", async () => {
    await signedInForget(w, { backed: true });
    const kept = createKeptPickStore({ idb: () => w.idb });
    await kept.keep(A, POST, PICK, "opinion");
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("locked");
    const keys = (await w.identity.lockedSet(A))!.map((r) => `${r.kind}/${r.key}`);
    expect(keys).toContain(`draft/kept:${A}:post:post-1`);
    expect((await signInAgain(w, A, true)).ready).toBe(true);
    expect((await kept.list(A)).length).toBe(1);
  });

  it("a_remembered_session_end_keeps_every_kept_pick_in_place", async () => {
    const kept = createKeptPickStore({ idb: () => w.idb });
    await kept.keep(A, POST, PICK, "opinion");
    expect(await w.engine.endLocalSession(A, clearTokens(w))).toBe("kept");
    expect((await kept.list(A)).length).toBe(1);
  });

  it("one_accounts_kept_picks_never_reach_another_accounts_lock", async () => {
    await signedInForget(w);
    const kept = createKeptPickStore({ idb: () => w.idb });
    await kept.keep(B, POST, PICK, "opinion");
    expect(await w.engine.lock(A, clearTokens(w))).toBe(true);
    const keys = (await w.identity.lockedSet(A))!.map((r) => `${r.kind}/${r.key}`);
    expect(keys.some((k) => k.includes("kept:"))).toBe(false);
    expect((await kept.list(B)).length).toBe(1);
  });
});
