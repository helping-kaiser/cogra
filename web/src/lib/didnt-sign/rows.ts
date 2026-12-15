"use client";

// THE `Didn't sign` ROWS (DidntSign.md; SigningAfterClose.md:3): a signed act
// whose surface was closed while it signed, and that did not go through,
// stands as one row on the `Didn't sign` page and nowhere else. This module
// is the rows' store; the feed's door card counts them (Feed.md:3) and the
// page lists them. Each feeder writes through `addDidntSignRow` or
// `markDidntSignInFlight` below: the profile change (`profile/profile-change.ts`)
// first; the pad, the kept batch and the seals each in their own change.
//
// - PER ACCOUNT (SignOutConfirm.md:41: "an act belongs to the account that
//   pressed it: its wait, its row on DidntSign … stand under that account
//   alone, hidden under another account and there again when it returns").
//   Every key names its account, and every read names the account it reads.
// - THE DRAFT'S CUSTODY TIER (DidntSign.md:45: a row "is sealed with the key
//   under Sign out, keep them locked"; auth.md "Sign-out", "Device lock"):
//   the rows ride the compose draft's own IndexedDB store under their own
//   `didntSign:<account>:` keys, beside the kept picks and the carried
//   expectations, so `draft-custody.ts` locks, restores and removes them with
//   the draft, a don't-remember sign-out clears them, and a remembered
//   sign-out keeps them. The don't-remember purge is how a backed key's
//   sign-out drops them with the key (jakob 2026-12-11, seam 650 point 5);
//   `Sign out, keep them locked` seals them, never erases (SignOutConfirm.md:19).
// - NO CONTROL GIVES A ROW UP (DidntSign.md:45): a row leaves when its act is
//   taken, when the server expires it, or with its key. A row with nothing
//   staged on the server leaves about an hour after its press, the window of
//   a prepared act (`STAGED_WRITE_GC_EPOCHS`, development.md: "about one hour
//   at a 3-second epoch clock"; jakob 2026-12-11, seam 650 point 3).
// - A ROW KEEPS WHAT ITS RETRY NEEDS (seam 650 point 2): the staged writes'
//   ids and their prepare-time expectation, or — when nothing of the first
//   try is staged and alive on the server — the act's own content
//   (`unstaged`: a reply's words and pictures, a picture's bytes), for as
//   long as the row exists and never longer.
// - AN ACT CLOSED WHILE IT SIGNS IS WRITTEN DOWN AT ONCE (seam 650 point 1),
//   as an in-flight entry that is no row yet: its wait stands where the act
//   lands. When the app opens again with such an entry left by an earlier
//   load, the device asks the server ONCE what became of it
//   (`resolveDidntSignInFlight`): taken → the entry goes and nothing shows;
//   expired → the did-not-land card's (DidntSign.md:21); otherwise it stands
//   as a row. Nothing here ever signs or sends: only the row's Retry does.
//
// Every mounted reader re-renders when a row is written or leaves, through
// `useSyncExternalStore`; another tab hears it on a `BroadcastChannel`.

import { useEffect, useSyncExternalStore } from "react";

import type { Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { open, STORE } from "@/lib/compose/draft-store";
import type { Expectation } from "@/lib/signing/intent";

import { feederOf, readFirstTry } from "./retry";

/** What the act was (DidntSign.md:7; the kept batch is its own, KeptPicksSeal.md:63). */
export type DidntSignKind = "post" | "comment" | "edit" | "opinion" | "vouch" | "profileChange" | "keptBatch";

/**
 * The kind's word in `didntSign.unsigned.kind` (DidntSign.md:7: "the kind one
 * of Post, Comment, Edit, Opinion, Vouch or Profile change"). The kept batch
 * has no word in the law: its row reads its age alone on the board
 * (`DidntSign.jsx`), which design has not ruled (ds-plan G5).
 */
export const KIND_WORDS: Readonly<Record<Exclude<DidntSignKind, "keptBatch">, string>> = {
  post: "Post",
  comment: "Comment",
  edit: "Edit",
  opinion: "Opinion",
  vouch: "Vouch",
  profileChange: "Profile change",
};

/**
 * `didntSign.unsigned.mark` (DidntSign.jsx): a post's cover, a person's
 * circle, a comment's glyph, or the kept batch's tile.
 */
export type DidntSignMark =
  | { readonly kind: "cover"; readonly url: string | null }
  | { readonly kind: "person"; readonly handle: string; readonly avatarUrl: string | null }
  | { readonly kind: "comment" }
  | { readonly kind: "keptBatch" };

/**
 * Where the row stands. `inFlight` is no row yet — an act closed while it
 * signs, written down at Close — and is never listed on the page or counted
 * by the door card. The rest are `didntSign.unsigned.state`'s causes
 * (DidntSign.md:29, :35, :41); `Signing…` is the page's own wait, never stored.
 */
export type DidntSignState = "inFlight" | "failed" | "failedAgain" | "noWordBack" | "pictureRefused";

/** A value the custody codec carries through a lock (`identity/custody-codec.ts`). */
export type CustodyValue =
  | null
  | boolean
  | number
  | string
  | ArrayBuffer
  | Uint8Array
  | readonly CustodyValue[]
  | { readonly [key: string]: CustodyValue };

/**
 * An act nothing of which is staged and alive on the server: what its Retry
 * needs to sign afresh, owned and read by the feeder that wrote it.
 */
export type UnstagedPayload = {
  /** Which feeder wrote it, and so which one reads it back. */
  readonly feeder: string;
  /** The feeder's own shape version: a shape it no longer reads is no Retry. */
  readonly version: number;
  readonly data: CustodyValue;
};

/** What the row's Retry signs again (ds-plan Part 4). */
export type DidntSignRetry =
  /** The staged writes, asked first and signed from the state they are in (`signAgain`). */
  | { readonly kind: "staged"; readonly writeIds: readonly string[]; readonly expectation: Expectation }
  /** The kept picks' whole batch, its staged writes where any were staged. */
  | { readonly kind: "kept"; readonly writeIds: readonly string[] }
  /** Nothing staged: a fresh signing from the kept content. */
  | { readonly kind: "unstaged"; readonly payload: UnstagedPayload }
  /** No Retry (DidntSign.md:35, the refused picture). */
  | { readonly kind: "none" };

export type DidntSignRow = {
  readonly id: string;
  readonly kind: DidntSignKind;
  /** What the act was about, `didntSign.unsigned.name`. */
  readonly name: string;
  readonly mark: DidntSignMark;
  /** When the act was pressed (ms since the epoch): the row's age and its order. */
  readonly pressedAt: number;
  readonly state: DidntSignState;
  readonly retry: DidntSignRetry;
};

/** What a feeder writes; the store names the row. */
export type NewDidntSignRow = Omit<DidntSignRow, "id" | "state"> & {
  readonly state?: Exclude<DidntSignState, "inFlight">;
};

/** A change to a standing row: its cause, or what its Retry signs now. */
export type DidntSignPatch = {
  readonly state?: DidntSignState;
  readonly retry?: DidntSignRetry;
};

/**
 * What the server says of one staged write, read for a row:
 * `taken` once approved and relaying or landed (DidntSign.md:27), `expired`
 * once collected — a write this account wrote that the server no longer
 * knows was collected unlanded (`compose/sealed-draft.ts` `fateOf`) —
 * `unconfirmed` while its approval got no word back, `approvable` once it
 * was pre-signed and waits on the approval only the device holding its
 * pre-signature's material can make (SEALING, AWAITING_APPROVAL), `open`
 * while it otherwise waits on the device, `unknown` when the read did not
 * answer.
 */
export type WriteFate = "taken" | "expired" | "unconfirmed" | "approvable" | "open" | "unknown";

/** A `stagedWrite(id)` read, as a write's fate. */
export function writeFateOf(outcome: Outcome<StagedWriteView | null>): WriteFate {
  if (outcome.kind !== "success") return "unknown";
  if (outcome.value === null) return "expired";
  switch (outcome.value.state) {
    case "LANDED":
    case "RELAYING":
      return "taken";
    case "EXPIRED":
      return "expired";
    case "APPROVAL_UNCONFIRMED":
      return "unconfirmed";
    case "SEALING":
    case "AWAITING_APPROVAL":
      return "approvable";
    default:
      return "open";
  }
}

/** A row that left because its act expired: the feed's did-not-land card is its, where one is drawn. */
export type ExpiredDidntSignRow = { readonly kind: DidntSignKind; readonly name: string; readonly at: number };

/**
 * About one hour: `STAGED_WRITE_GC_EPOCHS = 1200` at a 3-second epoch clock
 * (docs/implementation/development.md). A row with nothing staged on the
 * server lives as long as a prepared act would (seam 650 point 3).
 */
export const UNSTAGED_ROW_WINDOW_MS = 1200 * 3000;

/** The stored shape's version — what lets a later build say "not a shape I read". */
const ROW_SCHEMA = 1;
const PREFIX = "didntSign:";
const CHANNEL = "cogra.didntSign";
/** The Web Lock an in-flight act holds while its runner is alive, in any tab. */
const LIVE_LOCK_PREFIX = "cogra-didnt-sign:";

type RowRecord = {
  readonly v: typeof ROW_SCHEMA;
  readonly account: string;
  readonly id: string;
  readonly kind: DidntSignKind;
  readonly name: string;
  readonly mark: DidntSignMark;
  readonly pressedAt: number;
  /** Written strictly after every row before it: the tie-break of two presses in one millisecond. */
  readonly order: number;
  readonly state: DidntSignState;
  readonly retry: DidntSignRetry;
  /** Bumped by every change: a sweep removes only the row it read, never one changed since. */
  readonly rev: number;
  /** The page load that wrote an in-flight entry (`LOAD_ID`); null on rows. */
  readonly load: string | null;
  /**
   * The row's writes whose pre-signature material this device held when its
   * key left it (`noteKeyMaterialLeaving`); absent when none. Written by a
   * later build, so an earlier one reads the record and keeps the field.
   */
  readonly lost?: readonly string[];
};

const KINDS: ReadonlySet<string> = new Set([
  "post",
  "comment",
  "edit",
  "opinion",
  "vouch",
  "profileChange",
  "keptBatch",
]);
const STATES: ReadonlySet<string> = new Set(["inFlight", "failed", "failedAgain", "noWordBack", "pictureRefused"]);
const MARKS: ReadonlySet<string> = new Set(["cover", "person", "comment", "keptBatch"]);

function rowKey(account: string, id: string): string {
  return `${PREFIX}${account}:${id}`;
}

/** Every key of this account's rows, and nothing else in the store. */
export function didntSignRange(account: string): IDBKeyRange {
  return IDBKeyRange.bound(`${PREFIX}${account}:`, `${PREFIX}${account}:￿`);
}

const isIds = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((id) => typeof id === "string");

function retryOk(value: unknown): value is DidntSignRetry {
  if (value === null || typeof value !== "object") return false;
  const retry = value as Record<string, unknown>;
  switch (retry.kind) {
    case "staged":
      return isIds(retry.writeIds) && retry.expectation !== null && typeof retry.expectation === "object";
    case "kept":
      return isIds(retry.writeIds);
    case "unstaged": {
      const payload = retry.payload as Record<string, unknown> | null | undefined;
      return (
        payload !== null &&
        typeof payload === "object" &&
        typeof payload.feeder === "string" &&
        typeof payload.version === "number"
      );
    }
    case "none":
      return true;
    default:
      return false;
  }
}

/** A record of `account`, or null for a shape this build does not read (or another account's). */
function recordOf(value: unknown, account: string): RowRecord | null {
  if (value === null || typeof value !== "object") return null;
  const r = value as Partial<RowRecord>;
  if (r.v !== ROW_SCHEMA || r.account !== account) return null;
  if (typeof r.id !== "string" || typeof r.name !== "string") return null;
  if (typeof r.kind !== "string" || !KINDS.has(r.kind)) return null;
  if (typeof r.state !== "string" || !STATES.has(r.state)) return null;
  if (typeof r.pressedAt !== "number" || typeof r.order !== "number" || typeof r.rev !== "number") return null;
  if (r.mark === null || typeof r.mark !== "object" || !MARKS.has((r.mark as { kind?: string }).kind ?? "")) return null;
  if (!retryOk(r.retry)) return null;
  const lost = isIds(r.lost) && r.lost.length > 0 ? r.lost : undefined;
  return { ...r, load: typeof r.load === "string" ? r.load : null, lost } as RowRecord;
}

function rowOf(record: RowRecord): DidntSignRow {
  return {
    id: record.id,
    kind: record.kind,
    name: record.name,
    mark: record.mark,
    pressedAt: record.pressedAt,
    state: record.state,
    retry: record.retry,
  };
}

/** Newest first (DidntSign.md:5): the later press, and of two in one millisecond the later written. */
function newestFirst(a: RowRecord, b: RowRecord): number {
  return b.pressedAt - a.pressedAt || b.order - a.order;
}

/** The writes whose fate decides the row; none for a row with nothing staged. */
function writesOf(retry: DidntSignRetry): readonly string[] {
  return retry.kind === "staged" || retry.kind === "kept" ? retry.writeIds : [];
}

function transact<T>(
  idb: IDBFactory,
  mode: IDBTransactionMode,
  body: (store: IDBObjectStore) => () => T,
): Promise<T> {
  return open(idb).then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        try {
          const transaction = db.transaction(STORE, mode);
          const result = body(transaction.objectStore(STORE));
          transaction.oncomplete = () => {
            db.close();
            resolve(result());
          };
          transaction.onabort = () => {
            db.close();
            reject(transaction.error ?? new Error("the didn't-sign transaction aborted"));
          };
        } catch (e) {
          db.close();
          reject(e);
        }
      }),
  );
}

/** The persisted rows; every call names its account. */
export type DidntSignStore = {
  /** The account's entries, in-flight ones included, newest first. */
  records(account: string): Promise<RowRecord[]>;
  /** Writes a new entry; answers its id. */
  add(account: string, row: NewDidntSignRow, state: DidntSignState, load: string | null): Promise<string>;
  /** Changes a standing entry; nothing when it is gone. */
  update(account: string, id: string, patch: DidntSignPatch & { load?: string | null }): Promise<void>;
  /** Removes entries, each only if it is still the revision that was read (or any, with no revision). */
  remove(account: string, entries: readonly { id: string; rev?: number }[]): Promise<void>;
  /** Removes every entry of the account (the don't-remember sign-out). */
  forget(account: string): Promise<void>;
  /** Marks each entry with those of `writeIds` it stages as `lost` (`noteKeyMaterialLeaving`). */
  markLost(account: string, writeIds: readonly string[]): Promise<void>;
};

export function createDidntSignStore(deps: { idb: () => IDBFactory; newId?: () => string }): DidntSignStore {
  const factory = deps.idb;
  const newId = deps.newId ?? (() => crypto.randomUUID());

  function readAll(store: IDBObjectStore, account: string, into: (record: RowRecord) => void): void {
    const cursor = store.openCursor(didntSignRange(account));
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (at === null) return;
      const record = recordOf(at.value, account);
      if (record !== null) into(record);
      at.continue();
    };
  }

  return {
    records(account) {
      return transact(factory(), "readonly", (store) => {
        const records: RowRecord[] = [];
        readAll(store, account, (record) => records.push(record));
        return () => records.sort(newestFirst);
      });
    },

    add(account, row, state, load) {
      const id = newId();
      return transact(factory(), "readwrite", (store) => {
        // Read and written in one transaction, so two writes never share a place.
        let latest = 0;
        const cursor = store.openCursor(didntSignRange(account));
        cursor.onsuccess = () => {
          const at = cursor.result;
          if (at !== null) {
            const record = recordOf(at.value, account);
            if (record !== null) latest = Math.max(latest, record.order);
            at.continue();
            return;
          }
          store.put(
            {
              v: ROW_SCHEMA,
              account,
              id,
              kind: row.kind,
              name: row.name,
              mark: row.mark,
              pressedAt: row.pressedAt,
              order: latest + 1,
              state,
              retry: row.retry,
              rev: 0,
              load,
            } satisfies RowRecord,
            rowKey(account, id),
          );
        };
        return () => id;
      });
    },

    async update(account, id, patch) {
      await transact(factory(), "readwrite", (store) => {
        const key = rowKey(account, id);
        const read = store.get(key);
        read.onsuccess = () => {
          const record = recordOf(read.result, account);
          if (record === null) return;
          store.put(
            {
              ...record,
              state: patch.state ?? record.state,
              retry: patch.retry ?? record.retry,
              load: patch.load === undefined ? record.load : patch.load,
              rev: record.rev + 1,
            } satisfies RowRecord,
            key,
          );
        };
        return () => undefined;
      });
    },

    async remove(account, entries) {
      await transact(factory(), "readwrite", (store) => {
        for (const entry of entries) {
          const key = rowKey(account, entry.id);
          if (entry.rev === undefined) {
            store.delete(key);
            continue;
          }
          const read = store.get(key);
          read.onsuccess = () => {
            const record = recordOf(read.result, account);
            if (record !== null && record.rev === entry.rev) store.delete(key);
          };
        }
        return () => undefined;
      });
    },

    async forget(account) {
      await transact(factory(), "readwrite", (store) => {
        store.delete(didntSignRange(account));
        return () => undefined;
      });
    },

    async markLost(account, writeIds) {
      const leaving = new Set(writeIds);
      if (leaving.size === 0) return;
      await transact(factory(), "readwrite", (store) => {
        const cursor = store.openCursor(didntSignRange(account));
        cursor.onsuccess = () => {
          const at = cursor.result;
          if (at === null) return;
          const record = recordOf(at.value, account);
          const hit = record === null ? [] : writesOf(record.retry).filter((id) => leaving.has(id));
          if (record !== null && hit.length > 0) {
            const lost = [...new Set([...(record.lost ?? []), ...hit])];
            at.update({ ...record, lost, rev: record.rev + 1 } satisfies RowRecord);
          }
          at.continue();
        };
        return () => undefined;
      });
    },

  };
}

/**
 * The sweep's verdict on one row (DidntSign.md:45, seam 650 point 3): `taken`
 * and `expired` leave, anything else stays. A row with staged writes is the
 * server's to decide — taken once every write is, expired once any is; one
 * with nothing staged leaves after the prepared act's window.
 */
export function sweepVerdict(
  row: Pick<DidntSignRow, "pressedAt" | "retry">,
  fates: readonly WriteFate[],
  now: number,
): "taken" | "expired" | "stay" {
  if (writesOf(row.retry).length === 0) {
    return now - row.pressedAt >= UNSTAGED_ROW_WINDOW_MS ? "expired" : "stay";
  }
  if (fates.some((fate) => fate === "expired")) return "expired";
  if (fates.length > 0 && fates.every((fate) => fate === "taken")) return "taken";
  return "stay";
}

/**
 * What an in-flight entry left by an earlier load becomes, from its writes'
 * fates (seam 650 point 1): every write taken → it goes; any expired → the
 * did-not-land card's (DidntSign.md:21); an approval with no word back, or a
 * read that did not answer → the row reads `Can't reach the server — this may
 * or may not have gone through.` (DidntSign.md:41); else a plain row.
 */
export function inFlightVerdict(fates: readonly WriteFate[]): "taken" | "expired" | "noWordBack" | "failed" {
  if (fates.some((fate) => fate === "expired")) return "expired";
  if (fates.length > 0 && fates.every((fate) => fate === "taken")) return "taken";
  if (fates.some((fate) => fate === "unconfirmed" || fate === "unknown")) return "noWordBack";
  return "failed";
}

// ---- the live layer ----------------------------------------------------------

/** This page load: an in-flight entry it wrote is its own runner's, never an earlier load's. */
const LOAD_ID = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());

let idbFactory: () => IDBFactory = () => indexedDB;
let store: DidntSignStore = createDidntSignStore({ idb: () => idbFactory() });
let loadId = LOAD_ID;
const cache = new Map<string, readonly DidntSignRow[]>();
const inFlight = new Map<string, Promise<void>>();
/** Bumped whenever the custody under the cache is replaced (a test's reset or reload). */
let generation = 0;
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;

function notify(): void {
  for (const listener of listeners) listener();
}

function broadcast(account: string): void {
  try {
    channel ??= typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);
    channel?.postMessage({ account });
  } catch {
    // another tab catches up on its next mount
  }
}

/** Re-reads the account's rows; overlapping calls share one read. */
export function refreshDidntSignRows(account: string): Promise<void> {
  const running = inFlight.get(account);
  if (running !== undefined) return running;
  const begun = generation;
  const run = (async () => {
    try {
      const records = await store.records(account);
      // A read begun against a custody since replaced answers for nobody.
      if (begun !== generation) return;
      cache.set(
        account,
        records.filter((record) => record.state !== "inFlight").map(rowOf),
      );
    } catch {
      // custody unreachable: nothing is known to stand
      if (begun === generation) cache.set(account, cache.get(account) ?? []);
    } finally {
      inFlight.delete(account);
    }
    notify();
  })();
  inFlight.set(account, run);
  return run;
}

async function changed(account: string): Promise<void> {
  inFlight.delete(account);
  await refreshDidntSignRows(account);
  broadcast(account);
}

/** The account's rows as custody holds them now, newest first; in-flight entries are no rows. */
export async function listDidntSignRows(account: string): Promise<DidntSignRow[]> {
  return (await store.records(account)).filter((record) => record.state !== "inFlight").map(rowOf);
}

/** Writes a row for an act that did not go through after its surface closed; answers its id. */
export async function addDidntSignRow(account: string, row: NewDidntSignRow): Promise<string> {
  const id = await store.add(account, row, row.state ?? "failed", null);
  await changed(account);
  return id;
}

/** Changes a row: its cause after a Retry, or what its Retry signs now. */
export async function updateDidntSignRow(account: string, id: string, patch: DidntSignPatch): Promise<void> {
  await store.update(account, id, patch);
  await changed(account);
}

/** Removes a row whose act was taken. */
export async function removeDidntSignRow(account: string, id: string): Promise<void> {
  await store.remove(account, [{ id }]);
  await changed(account);
}

/** Drops every row of the account (the don't-remember sign-out). */
export async function forgetDidntSignRows(account: string): Promise<void> {
  await store.forget(account);
  await changed(account);
}

/**
 * The account's key is about to leave this device with its pre-signature
 * material (`Sign out, keep them locked` on a backed key, `device-lock.ts`):
 * every row and in-flight entry staging one of `writeIds` — the writes this
 * device holds that material for — is marked, so the sweep can tell, once
 * the account is back, which rows only that material could have finished.
 */
export async function noteKeyMaterialLeaving(account: string, writeIds: readonly string[]): Promise<void> {
  await store.markLost(account, writeIds);
  await changed(account);
}

/** An act closed while it signs, written down at Close: what its runner holds until it answers. */
export type InFlightDidntSign = {
  readonly id: string;
  /** What the act stages as it goes on: its writes' ids once prepared, and their expectation. */
  update(retry: DidntSignRetry): Promise<void>;
  /** The act was taken: the entry goes and nothing shows. */
  taken(): Promise<void>;
  /** The act did not go through: the entry becomes a row. */
  failed(state?: Exclude<DidntSignState, "inFlight">, retry?: DidntSignRetry): Promise<void>;
};

function holdLive(id: string): () => void {
  let release: () => void = () => {};
  if (typeof navigator !== "undefined" && navigator.locks !== undefined) {
    const held = new Promise<void>((resolve) => (release = resolve));
    void navigator.locks.request(`${LIVE_LOCK_PREFIX}${id}`, () => held).catch(() => {});
  }
  return () => release();
}

/**
 * Writes an act down at its Close (seam 650 point 1): an in-flight entry,
 * no row, marked with this load and holding a Web Lock while the runner is
 * alive, so neither this tab nor another reads it as left behind.
 */
export async function markDidntSignInFlight(account: string, row: NewDidntSignRow): Promise<InFlightDidntSign> {
  const id = await store.add(account, row, "inFlight", loadId);
  const release = holdLive(id);
  return {
    id,
    update: (retry) => store.update(account, id, { retry }),
    async taken() {
      await store.remove(account, [{ id }]);
      release();
      await changed(account);
    },
    async failed(state = "failed", retry) {
      await store.update(account, id, { state, retry, load: null });
      release();
      await changed(account);
    },
  };
}

async function heldLiveLocks(): Promise<ReadonlySet<string>> {
  if (typeof navigator === "undefined" || navigator.locks === undefined) return new Set();
  try {
    const { held = [], pending = [] } = await navigator.locks.query();
    return new Set([...held, ...pending].map((lock) => lock.name ?? ""));
  } catch {
    return new Set();
  }
}

/**
 * The app opened again (seam 650 point 1): every in-flight entry an earlier
 * load left — no runner of this load or of another open tab holds it — is
 * asked after ONCE and becomes what the server says. Nothing is signed or
 * sent. Answers the entries that expired, for their did-not-land cards.
 */
export async function resolveDidntSignInFlight(
  account: string,
  fate: (writeId: string) => Promise<WriteFate>,
): Promise<ExpiredDidntSignRow[]> {
  const live = await heldLiveLocks();
  const left = (await store.records(account)).filter(
    (record) => record.state === "inFlight" && record.load !== loadId && !live.has(`${LIVE_LOCK_PREFIX}${record.id}`),
  );
  if (left.length === 0) return [];
  const expired: ExpiredDidntSignRow[] = [];
  const gone: { id: string; rev: number }[] = [];
  for (const record of left) {
    const fates: WriteFate[] = [];
    for (const id of writesOf(record.retry)) fates.push(await fate(id));
    const verdict = inFlightVerdict(fates);
    if (verdict === "taken" || verdict === "expired") {
      gone.push({ id: record.id, rev: record.rev });
      if (verdict === "expired") expired.push({ kind: record.kind, name: record.name, at: Date.now() });
    } else {
      await store.update(account, record.id, { state: verdict, load: null });
    }
  }
  if (gone.length > 0) await store.remove(account, gone);
  await changed(account);
  return expired;
}

/**
 * WHETHER A ROW LEFT WITH ITS KEY (DidntSign.md:47, "when its key is erased
 * … from this device"; jakob 2026-12-15): one of its writes is pre-signed
 * and waits on its approval (`approvable`), the pre-signature's material for
 * it left this device with the key (`lost`), and it is not here now. Only
 * that material can approve the write (write-signer.ts: "handshake material
 * lost"), so the row's Retry can never succeed again. A write still waiting
 * for its pre-signature signs afresh and keeps the row; a write whose
 * material was spent by an answer, not taken by the key, is never `lost`.
 */
async function leftWithItsKey(
  record: RowRecord,
  fates: readonly WriteFate[],
  holdsMaterial: (writeId: string) => Promise<boolean>,
): Promise<boolean> {
  const lost = new Set(record.lost ?? []);
  const writes = writesOf(record.retry);
  for (let i = 0; i < writes.length; i += 1) {
    if (fates[i] !== "approvable" || !lost.has(writes[i])) continue;
    try {
      if (!(await holdsMaterial(writes[i]))) return true;
    } catch {
      // a store that does not answer decides nothing
    }
  }
  return false;
}

/**
 * The sweep on feed open (DidntSign.md:45, seam 650 point 3): every row is
 * asked after — one read per staged write, none for a row with nothing
 * staged — and a taken row leaves, an expired one leaves and is answered for
 * its did-not-land card. A read that did not answer decides nothing.
 * In-flight entries are not rows and are left to `resolveDidntSignInFlight`.
 *
 * A ROW WITH NOTHING STAGED THAT IS DUE is not expired on the clock alone
 * when `pending` is given: its first try may be staged on the server all the
 * same (the app died after Close, before its prepare answered), so the
 * account's staged writes are read ONCE for the sweep and the row's feeder
 * says which are its first try (`readFirstTry`, the page's own reading).
 * Relaying or landed → the row leaves as taken, no card; alive → it stays,
 * adopted as the page adopts it where its expectation can be rebuilt (its
 * Retry then asks that same signing again), nothing signed here; nothing
 * alive → it expires as ruled. A read that does not answer keeps the row.
 */
export async function sweepDidntSignRows(
  account: string,
  fate: (writeId: string) => Promise<WriteFate>,
  now: number = Date.now(),
  pending?: () => Promise<Outcome<readonly StagedWriteView[]>>,
  holdsMaterial?: (writeId: string) => Promise<boolean>,
): Promise<ExpiredDidntSignRow[]> {
  const rows = (await store.records(account)).filter((record) => record.state !== "inFlight");
  const expired: ExpiredDidntSignRow[] = [];
  const gone: { id: string; rev: number }[] = [];
  let read: Promise<Outcome<readonly StagedWriteView[]>> | null = null;
  const readOnce = (ask: () => Promise<Outcome<readonly StagedWriteView[]>>) =>
    (read ??= ask().catch((cause: unknown): Outcome<readonly StagedWriteView[]> => ({ kind: "failed", cause })));
  let adopted = false;
  for (const record of rows) {
    const fates: WriteFate[] = [];
    for (const id of writesOf(record.retry)) fates.push(await fate(id));
    let verdict = sweepVerdict(record, fates, now);
    if (verdict === "stay" && holdsMaterial !== undefined && (await leftWithItsKey(record, fates, holdsMaterial))) {
      gone.push({ id: record.id, rev: record.rev });
      continue;
    }
    const feeder = verdict === "expired" && fates.length === 0 ? feederOf(record) : undefined;
    if (feeder !== undefined && pending !== undefined) {
      const answer = await readOnce(pending);
      if (answer.kind !== "success") continue;
      const firstTry = readFirstTry(rowOf(record), feeder, answer.value);
      if (firstTry.kind === "taken") verdict = "taken";
      else if (firstTry.kind === "alive") {
        if (firstTry.expectation !== null) {
          await store.update(account, record.id, {
            retry: { kind: "staged", writeIds: firstTry.writeIds, expectation: firstTry.expectation },
          });
          adopted = true;
        }
        continue;
      }
    }
    if (verdict === "stay") continue;
    gone.push({ id: record.id, rev: record.rev });
    if (verdict === "expired") expired.push({ kind: record.kind, name: record.name, at: now });
  }
  if (gone.length === 0) {
    if (adopted) await changed(account);
    return [];
  }
  // Removed only as read: a row a Retry changed meanwhile stays for the next sweep.
  await store.remove(account, gone);
  await changed(account);
  return expired;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  let hear: BroadcastChannel | null = null;
  try {
    hear = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);
  } catch {
    hear = null;
  }
  if (hear !== null) {
    hear.onmessage = (event: MessageEvent<{ account?: unknown }>) => {
      if (typeof event.data?.account === "string") void refreshDidntSignRows(event.data.account);
    };
  }
  return () => {
    listeners.delete(listener);
    hear?.close();
  };
}

/**
 * The account's rows, live, newest first — null until the first read
 * answers, or with nobody signed in. Each mount re-reads, so a lock or an
 * unlock in between is never served from a stale copy.
 */
export function useDidntSignRows(account: string | null): readonly DidntSignRow[] | null {
  const rows = useSyncExternalStore(
    subscribe,
    () => (account === null ? null : (cache.get(account) ?? null)),
    () => null,
  );
  useEffect(() => {
    if (account !== null) void refreshDidntSignRows(account);
  }, [account]);
  return rows;
}

/** A fresh, empty custody for each test, a fresh page load, and nothing remembered from the last. */
export function resetDidntSignForTests(factory: () => IDBFactory, newId?: () => string): void {
  idbFactory = factory;
  store = createDidntSignStore({ idb: () => idbFactory(), newId });
  loadId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());
  generation += 1;
  cache.clear();
  inFlight.clear();
  channel?.close();
  channel = null;
}

/** A fresh page load over the same custody: what a reload looks like to the store. */
export function reloadDidntSignForTests(): void {
  loadId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());
  generation += 1;
  cache.clear();
  inFlight.clear();
}
