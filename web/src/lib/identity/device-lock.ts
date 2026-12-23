// THE DEVICE LOCK ENGINE (sign-out-custody slice L1; auth.md "Device lock").
//
// A "don't remember" account keeps nothing usable in this browser once its
// session ends. Its custody is LOCKED: encrypted under a secret the server
// holds and releases only behind the account's current password, online
// (seam 035 conditions 1-3). A backed key has no bytes left to lock (the
// seed is wiped at upload, `store.ts`): the person's own sign-out purges it,
// and a session ended elsewhere keeps it in place, refused until the account
// signs in here again — that session end never erases key material
// (RULINGS 2026-12-03, "the key cure").
//
// What the engine does, by protocol (sign-out-custody §3.4-§3.6):
// - HOLD: a forget-on account holds a lock (id + non-extractable key) while
//   signed in, because neither a session ended elsewhere nor an offline
//   sign-out can fetch one at the moment it is needed. A slot the server
//   keeps shut carries its lock id and no held key.
// - LOCK: mark the slot pending, clear the tokens (so no tab writes custody
//   for the account again), read and encrypt the custody set, commit it in
//   ONE transaction that also removes the plaintext and the held key, then
//   remove the plaintext draft and clear the pending mark.
// - END LOCAL SESSION (a session ended elsewhere): forget off → nothing;
//   else everything with bytes is locked, and a backed key stays in place,
//   refused. Never asks, never purges.
// - UNLOCK (the sign-in's leg): release the secret with the fresh session's
//   token and the password still in hand, decrypt, put everything back — all
//   before the tokens are committed. While the account is frozen the server
//   keeps the lock shut: the sign-in completes over a slot still locked.
// - RECOVER (every start): finish a lock a crash interrupted; delete a
//   plaintext draft a locked slot left behind.
//
// THE TWO RULED BRANCHES (seam 179 item 3):
// - PR-61 (SC-G1): a forget-on sign-in refuses to complete until the lock is
//   held (the leg answers why none is, the form keeps the session and says
//   so); over a lock the server keeps shut it completes with none
//   held. A session ended elsewhere on a slot that still holds no lock KEEPS
//   its material — refused by the app (no custody read resolves to a
//   signed-out account), NEVER destroyed.
// - PR-62 (SC-G2): a lock the server can no longer open completes the
//   sign-in, deletes the dead ciphertext, and posts a one-time notice.
//
// WHAT THIS ENGINE NEVER DESTROYS: an unbacked key, and any key on a session
// ended elsewhere. The engine's one deletion of locked material is PR-62's, of
// a set nothing can open; its one purge of key material is a backed key's at
// the person's own `Sign out, keep them locked` (the lock's commit with
// `purgeUnsealedKey`), and the lock's commit removes the plaintext only in the
// same transaction that writes its ciphertext. Outside the engine, a "don't
// remember" account's key material is also removed at its own sign-out
// (`use-sign-out.tsx`, never while its slot is locked) and at its deletion
// (`device-removal.ts`, a locked set included), and every account's by
// `Erase everything` (`erase-everything.ts`).

import type { Outcome } from "@/lib/api/outcome";
import { answerLost, hasCode, refusedAsFrozen } from "@/lib/api/outcome";
import type { IssuedLock } from "@/lib/api/device-lock-api";
import { importLockSecret, openLockRecord, sealLockRecord } from "@/lib/crypto/device-lock";
import {
  readDraftCustody,
  removeDraftCustody,
  restoreDraftCustody,
  type DraftRow,
} from "@/lib/compose/draft-custody";
import { decodeCustody, encodeCustody } from "./custody-codec";
import type {
  HandshakeRecord,
  HeldLock,
  IdentityStore,
  LockedRecord,
  UnlockedCustody,
} from "./store";

/** The record kinds a lock binds (the reference's `Binding.kind`). */
const KIND_IDENTITY = "identity";
const KIND_HANDSHAKE = "handshake";
const KIND_DRAFT = "draft";
const KEY_ACTOR = "actor";
const KEY_BACKUP = "pendingBackup";

/** The server calls the engine makes; each may carry an access token other than the tab's. */
export type DeviceLockApi = {
  issue(accessToken?: string): Promise<Outcome<IssuedLock>>;
  release(lock: string, password: string, accessToken?: string): Promise<Outcome<Uint8Array>>;
  discard(lock: string, accessToken?: string): Promise<Outcome<true>>;
};

export type DeviceLockDeps = {
  identity: IdentityStore;
  /** The draft store whose in-flight saves a lock abandons. */
  drafts: { abandonPendingSaves(): void };
  /** The IndexedDB the draft lives in, read per call. */
  idb: () => IDBFactory;
  api: DeviceLockApi;
  /** Cross-tab mutual exclusion; the default is the Web Locks API where present. */
  exclusive?: <T>(account: string, fn: () => Promise<T>) => Promise<T>;
  /**
   * Drops one account's seen record and watermark (PR-69). The record is
   * NEVER part of the lock set — it is a cache of the server's view log,
   * which re-seeds it — so a forget-on session end clears it instead.
   */
  forgetSeen?: (account: string) => Promise<void>;
};

/** What a session ended elsewhere did to the account's custody. */
export type LocalSessionEnd =
  /** Not a "don't remember" account: nothing changed. */
  | "kept"
  /** The custody set is locked; a backed key, which has no bytes to lock, stays in place, refused. */
  | "locked"
  /** No lock was held (PR-61's residual): everything stays, refused until the next sign-in. */
  | "refused";

/** Why HOLD left no lock held: the three readings of `Sign out, keep them locked` (SignOutConfirm.md:27, :29, :31). */
export type HoldFault = "noAnswer" | "refused" | "limited";

/** HOLD's answer with its reason (the phone app's `HoldAnswer`). */
export type HoldAnswer = { readonly kind: "held" } | { readonly kind: "notHeld"; readonly fault: HoldFault };

/** The sign-in leg's answer; not ready, `fault` says why no lock is held, or null when the locked set could not be opened. */
export type SignInLeg =
  | { readonly ready: true; readonly lockLost: boolean }
  | { readonly ready: false; readonly lockLost: boolean; readonly fault: HoldFault | null };

export type UnlockOutcome =
  /** The slot was not locked. */
  | { readonly kind: "none" }
  /** Everything is back; `lock` is the released lock, for the caller to re-hold or discard. */
  | { readonly kind: "unlocked"; readonly lock: HeldLock }
  /** PR-62: the server could no longer open the lock; its ciphertext is deleted. */
  | { readonly kind: "dead" }
  /**
   * The server keeps the lock shut while the account is frozen (auth.md "A
   * frozen account"). The locked set and its lock id stay as they are, for the
   * first sign-in after the freeze.
   */
  | { readonly kind: "shut" }
  /** No answer, or one that settles nothing: keep the session in hand and retry. */
  | { readonly kind: "failed" };

export type DeviceLockEngine = {
  /** HOLD (§3.4): a forget-on slot obtains a lock unless it holds one. */
  ensureHeld(account: string, accessToken?: string): Promise<"held" | "failed">;
  /**
   * HOLD, answering why no lock is held when none is (SignOutConfirm.md:27,
   * :29, :31): no answer reaching the device, the server's RATE_LIMITED (its
   * issue limit or the live-lock cap), or any other refusal, a locked slot
   * and a hold the store did not take counting as refusals.
   */
  hold(account: string, accessToken?: string): Promise<HoldAnswer>;
  /** Ends the opt-in: the server half discarded (best effort), the local half dropped. */
  discard(account: string, accessToken?: string): Promise<void>;
  /** LOCK (§3.5). `clearTokens` is its step 2. Answers false when no lock was held. */
  lock(account: string, clearTokens: () => void): Promise<boolean>;
  /** The remote path (§3.6): runs where a refresh learns the session is dead. */
  endLocalSession(account: string, clearTokens: () => void): Promise<LocalSessionEnd>;
  /** UNLOCK (§3.5), the sign-in's leg. */
  unlock(account: string, password: string, accessToken: string): Promise<UnlockOutcome>;
  /**
   * The whole sign-in leg, run with the fresh session in hand and BEFORE its
   * tokens are committed: unlock, then the opt-in's lock — re-held or
   * obtained when `forget` is ticked (PR-61: the sign-in is `ready` only once
   * one is held, or over a lock the server keeps shut), discarded when it is
   * not. A `ready: false` keeps the session for a retry without a second
   * login, its `fault` saying why no lock is held; `lockLost` reports PR-62's
   * dead lock when it leaves no key here, which happens once and must be said once.
   */
  signIn(
    account: string,
    password: string,
    accessToken: string,
    forget: boolean,
  ): Promise<SignInLeg>;
  /** On every start: interrupted locks finished, leftover plaintext drafts of locked slots removed. */
  recover(): Promise<void>;
};

async function webLock<T>(account: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks !== undefined) {
    return await navigator.locks.request(`cogra-device-lock:${account}`, fn);
  }
  return fn();
}

const encode = (value: unknown) => encodeCustody(value);

/**
 * Which session end a lock serves: the person's own sign-out here (`own`),
 * or a session ended elsewhere (`remote`). Only `own` purges a backed key.
 */
type LockEnding = "own" | "remote";

export function createDeviceLockEngine(deps: DeviceLockDeps): DeviceLockEngine {
  const { identity, drafts, idb, api } = deps;
  const exclusive = deps.exclusive ?? webLock;

  /**
   * Steps 3-4: read the custody set, encrypt it, commit it.
   *
   * `remote` (a session ended elsewhere) locks everything it finds that has
   * bytes and never purges: a backed key — an actor record without its seed —
   * stays in place, refused, and no "backed" fact is read at all.
   *
   * `own` (the person's `Sign out, keep them locked`) purges a backed key, as
   * the explicit sign-out does: the backup is positively known only when an
   * actor record exists without its seed (the seed is wiped only after an
   * upload, `store.ts`), and then the key material is purged and only the
   * draft is locked. Anything else — a retained seed, no key here at all —
   * locks everything it finds: a lock is reversible, a purge is not.
   */
  async function sealAndCommit(account: string, key: CryptoKey, ending: LockEnding): Promise<boolean> {
    const custody = await identity.custodyOf(account);
    const purgeBacked = ending === "own" && custody.hasActor && custody.seed === null;
    const plain: { kind: string; key: string; bytes: Uint8Array }[] = [];
    if (!purgeBacked) {
      if (custody.seed !== null) plain.push({ kind: KIND_IDENTITY, key: KEY_ACTOR, bytes: custody.seed });
      if (custody.backupBlob !== null) {
        plain.push({ kind: KIND_IDENTITY, key: KEY_BACKUP, bytes: custody.backupBlob });
      }
      for (const { id, record } of custody.handshakes) {
        plain.push({ kind: KIND_HANDSHAKE, key: id, bytes: encode(record) });
      }
    }
    for (const row of await readDraftCustody(idb(), account)) {
      plain.push({ kind: KIND_DRAFT, key: row.key, bytes: encode(row.value) });
    }
    // Encrypted BEFORE the commit's transaction opens (IndexedDB auto-commits
    // a transaction across an await on anything but its own requests).
    const locked: LockedRecord[] = [];
    for (const p of plain) {
      locked.push({
        kind: p.kind,
        key: p.key,
        record: await sealLockRecord(key, { account, kind: p.kind, key: p.key }, p.bytes),
      });
    }
    return identity.commitLock(account, locked, purgeBacked);
  }

  /** The plaintext draft goes only through an abandoned save generation, never a raw delete alone. */
  async function removePlaintextDraft(account: string): Promise<void> {
    drafts.abandonPendingSaves();
    await removeDraftCustody(idb(), account);
  }

  async function lockHeld(
    account: string,
    held: HeldLock,
    clearTokens: () => void,
    ending: LockEnding,
  ): Promise<void> {
    // The pending mark records which lock this is, so a start that finishes
    // it after a crash never purges what a remote end would have kept.
    await identity.setLockPending(account, true, ending === "own");
    clearTokens();
    drafts.abandonPendingSaves();
    await sealAndCommit(account, held.key, ending);
    // Only a slot that IS locked loses its plaintext draft: a commit that
    // found its key already gone (a racing discard) locked nothing, and the
    // draft is then the only copy.
    if ((await identity.lockedSet(account)) !== null) await removePlaintextDraft(account);
    await identity.setLockPending(account, false);
  }

  async function discardServerHalf(lock: string, accessToken?: string): Promise<void> {
    try {
      await api.discard(lock, accessToken);
    } catch {
      // best effort: an orphaned row opens nothing without this device's
      // ciphertext, and it dies with the account
    }
  }

  /**
   * THE INVARIANT: the stored lock id, the server's row and the locked set
   * belong together — no path replaces or drops a lock id while a set locked
   * under it is stored. Every hold therefore reads the slot again inside the
   * section every lock and unlock runs in, and only then writes: a lock
   * another tab already holds is kept, a locked slot is never re-keyed. The
   * id left unused is discarded after the section (never the one stored),
   * so the network never holds up a sign-out in another tab.
   */
  async function holdInSection(account: string, lock: HeldLock, accessToken?: string) {
    const section = await exclusive(account, async () => {
      let held = true;
      let unused: string | null = lock.id;
      if ((await identity.heldLock(account)) === null) {
        if ((await identity.lockedSet(account)) !== null) held = false;
        else unused = await identity.holdLock(account, lock);
      }
      return { held, unused: unused === (await identity.lockIdOf(account)) ? null : unused };
    });
    if (section.unused !== null) await discardServerHalf(section.unused, accessToken);
    return section.held;
  }

  const engine: DeviceLockEngine = {
    async signIn(account, password, accessToken, forget) {
      const unlocked = await engine.unlock(account, password, accessToken);
      if (unlocked.kind === "failed") return { ready: false, lockLost: false, fault: null };
      // THE SIGN-IN COMPLETES WITH THE SET STILL LOCKED, ticked or not: the
      // slot keeps the one lock that opens it, so it is neither re-keyed nor
      // discarded here (the invariant at `holdInSection`).
      if (unlocked.kind === "shut") return { ready: true, lockLost: false };
      // The notice says the locked KEY is gone (`LOCK_LOST_NOTICE`), so it is
      // posted only when no key is left here: a backed key a session ended
      // elsewhere kept in place outlives its dead set, and claiming its loss
      // would send the reader to a restore they do not need.
      const lockLost = unlocked.kind === "dead" && !(await identity.custodyOf(account)).hasActor;
      if (unlocked.kind === "unlocked" && forget) {
        // The released lock stays this slot's lock: it is held again, and no
        // new one is minted (§3.5 UNLOCK step 3).
        const held = await holdInSection(account, unlocked.lock, accessToken);
        return held ? { ready: true, lockLost } : { ready: false, lockLost, fault: "refused" };
      }
      if (forget) {
        const answer = await engine.hold(account, accessToken);
        return answer.kind === "held" ? { ready: true, lockLost } : { ready: false, lockLost, fault: answer.fault };
      }
      await engine.discard(account, accessToken);
      return { ready: true, lockLost };
    },

    async ensureHeld(account, accessToken) {
      return (await engine.hold(account, accessToken)).kind === "held" ? "held" : "failed";
    },

    async hold(account, accessToken) {
      if ((await identity.heldLock(account)) !== null) return { kind: "held" };
      // A slot that is locked is never re-keyed: a fresh lock there would
      // leave the locked set with no id to release it by.
      if ((await identity.lockedSet(account)) !== null) return { kind: "notHeld", fault: "refused" };
      const issued = await api.issue(accessToken);
      if (issued.kind === "refused") {
        return { kind: "notHeld", fault: hasCode(issued, "RATE_LIMITED") ? "limited" : "refused" };
      }
      // A failure is no answer only when no response was read (`answerLost`);
      // an INTERNAL, a server error or a secret this client cannot read was
      // answered (NetworkError.md:5).
      if (issued.kind === "failed") return { kind: "notHeld", fault: answerLost(issued) ? "noAnswer" : "refused" };
      const key = await importLockSecret(issued.value.secret);
      issued.value.secret.fill(0);
      // The issue's await is a window in which another tab may hold and lock.
      return (await holdInSection(account, { id: issued.value.id, key }, accessToken))
        ? { kind: "held" }
        : { kind: "notHeld", fault: "refused" };
    },

    async discard(account, accessToken) {
      // Checked and dropped in one section (the invariant at `holdInSection`):
      // NEVER while locked, since the server half is then the only way back
      // to the locked set, and discarding it would erase the key.
      const id = await exclusive(account, async () => {
        const held = await identity.lockIdOf(account);
        if (held === null || (await identity.lockedSet(account)) !== null) return null;
        await identity.dropLock(account);
        return held;
      });
      if (id !== null) await discardServerHalf(id, accessToken);
    },

    lock(account, clearTokens) {
      return exclusive(account, async () => {
        const held = await identity.heldLock(account);
        if (held === null) {
          clearTokens();
          return false;
        }
        await lockHeld(account, held, clearTokens, "own");
        return true;
      });
    },

    endLocalSession(account, clearTokens) {
      return exclusive(account, async (): Promise<LocalSessionEnd> => {
        if (!(await identity.isEphemeralFor(account))) {
          clearTokens();
          return "kept";
        }
        const held = await identity.heldLock(account);
        let end: LocalSessionEnd;
        if (held !== null) {
          await lockHeld(account, held, clearTokens, "remote");
          end = "locked";
        } else {
          // PR-61's residual: no lock to lock with. Everything — the key,
          // backed or not, the draft — stays, unreachable to the app until
          // this account signs in here again.
          clearTokens();
          end = "refused";
        }
        // The seen record is never locked: a forget-on end drops it either
        // way, as the explicit don't-remember sign-out does (PR-69).
        try {
          await deps.forgetSeen?.(account);
        } catch {
          // a cache; the custody step above is what must not fail
        }
        return end;
      });
    },

    unlock(account, password, accessToken) {
      return exclusive(account, async (): Promise<UnlockOutcome> => {
        const locked = await identity.lockedSet(account);
        if (locked === null) return { kind: "none" };
        const lockId = await identity.lockIdOf(account);
        const released =
          lockId === null ? null : await api.release(lockId, password, accessToken);
        if (released !== null && released.kind !== "success") {
          if (hasCode(released, "NOT_FOUND")) return dead(account);
          return { kind: refusedAsFrozen(released) ? "shut" : "failed" };
        }
        if (released === null || lockId === null) return dead(account);
        const key = await importLockSecret(released.value);
        released.value.fill(0);
        let opened: { kind: string; key: string; bytes: Uint8Array }[];
        try {
          opened = await Promise.all(
            locked.map(async (r) => ({
              kind: r.kind,
              key: r.key,
              bytes: await openLockRecord(key, r.record, { account, kind: r.kind, key: r.key }),
            })),
          );
        } catch {
          // The server released its secret and the ciphertext still does not
          // open under it: nothing can open this set any more.
          return dead(account);
        }
        const custody: {
          seed: Uint8Array | null;
          backupBlob: Uint8Array | null;
          handshakes: { id: string; record: HandshakeRecord }[];
        } = { seed: null, backupBlob: null, handshakes: [] };
        const draftRows: DraftRow[] = [];
        for (const o of opened) {
          if (o.kind === KIND_IDENTITY && o.key === KEY_ACTOR) custody.seed = o.bytes;
          else if (o.kind === KIND_IDENTITY && o.key === KEY_BACKUP) custody.backupBlob = o.bytes;
          else if (o.kind === KIND_HANDSHAKE) {
            custody.handshakes.push({ id: o.key, record: decodeCustody<HandshakeRecord>(o.bytes) });
          } else if (o.kind === KIND_DRAFT) draftRows.push({ key: o.key, value: decodeCustody(o.bytes) });
        }
        // The draft first: a crash between the two leaves the locked set in
        // place (and the next unlock restores again), never a set removed
        // with its draft not yet back.
        await restoreDraftCustody(idb(), account, draftRows);
        await identity.commitUnlock(account, custody satisfies UnlockedCustody);
        return { kind: "unlocked", lock: { id: lockId, key } };
      });
    },

    async recover() {
      for (const account of await identity.lockSlots()) {
        await exclusive(account, async () => {
          if ((await identity.isLockPending(account)) && (await identity.lockedSet(account)) === null) {
            const held = await identity.heldLock(account);
            // The pending mark is written while the key is held, and the key
            // goes only in the commit — so a pending, unlocked slot still
            // holds it, and the lock finishes with it.
            const ending = (await identity.pendingLockPurgesKey(account)) ? "own" : "remote";
            if (held !== null) await sealAndCommit(account, held.key, ending);
          }
          if ((await identity.lockedSet(account)) !== null) await removePlaintextDraft(account);
          await identity.setLockPending(account, false);
        });
      }
    },
  };
  return engine;

  async function dead(account: string): Promise<UnlockOutcome> {
    await identity.deleteDeadLockedSet(account);
    return { kind: "dead" };
  }
}
