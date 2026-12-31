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
// - THE DRAFT'S CUSTODY TIER (DidntSign.md:67: a row "is sealed with the key
//   under Sign out, keep them locked"; auth.md "Sign-out", "Device lock"):
//   the rows ride the compose draft's own IndexedDB store under their own
//   `didntSign:<account>:` keys, beside the kept picks and the carried
//   expectations, so `draft-custody.ts` locks, restores and removes them with
//   the draft, a don't-remember sign-out clears them, and a remembered
//   sign-out keeps them. The don't-remember purge is how a backed key's
//   sign-out drops them with the key (jakob 2026-12-11, seam 650 point 5);
//   `Sign out, keep them locked` seals them, never erases (SignOutConfirm.md:19).
// - ONE CONTROL GIVES A ROW UP, `Drop it` (DidntSign.md:67; `drop.ts`), and only
//   a half-signed opinion's, walk-back's or vouch's. Any other row leaves when its act is
//   taken, when the server expires it, or with its key — and a profile
//   change's row when a newer profile change of its account is pressed
//   (jakob 2026-12-15: its Retry would sign the old over the new). A row with nothing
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
//   expired → the did-not-land card's (DidntSign.md:29); otherwise it stands
//   as a row. Nothing here ever signs or sends: only the row's Retry does.
//
// Every mounted reader re-renders when a row is written or leaves, through
// `useSyncExternalStore`; another tab hears it on a `BroadcastChannel`.

import { useEffect, useSyncExternalStore } from "react";

import type { Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { open, STORE } from "@/lib/compose/draft-store";
import { idbTransact } from "@/lib/idb-transact";
import type { Expectation } from "@/lib/signing/intent";

import { didntSignKindHooks, feederOf, readFirstTry } from "./retry";

/** What the act was (DidntSign.md:7; the kept batch is its own, KeptPicksSeal.md:65). */
export type DidntSignKind =
  | "post"
  | "comment"
  | "edit"
  | "opinion"
  | "walkBack"
  | "vouch"
  | "profileChange"
  | "keptBatch";

/**
 * The kind's word in `didntSign.unsigned.kind` (DidntSign.md:7: "the kind one
 * of Post, Comment, Edit, Opinion, Walk-back, Vouch or Profile change"; a
 * walk-back is its own kind, :15). The kept batch has no word: its row reads
 * its age alone (:7, :13; jakob 2026-12-11).
 */
export const KIND_WORDS: Readonly<Record<Exclude<DidntSignKind, "keptBatch">, string>> = {
  post: "Post",
  comment: "Comment",
  edit: "Edit",
  opinion: "Opinion",
  walkBack: "Walk-back",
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
 * (DidntSign.md:39, :45, :53, :61); `Signing…` is the page's own wait, never
 * stored. `citationRefused` is a post refused for a staged citation or tag
 * after its seal was closed (:43, jakob 2026-12-11): no Retry, its body opens
 * the draft at its seal.
 */
export type DidntSignState =
  | "inFlight"
  | "failed"
  | "failedAgain"
  | "noWordBack"
  | "pictureRefused"
  | "citationRefused"
  /**
   * An upload of the act the server stopped with RATE_LIMITED past the
   * client's bounded re-sends after its seal was closed (DidntSign.md:77;
   * jakob 2026-12-17): `Limit reached for now.` WITH Retry, the act's own
   * (:33), in the place of the refused picture's row.
   */
  | "uploadLimited";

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
  /**
   * The staged writes, asked first and signed from the state they are in
   * (`signAgain`); `payload`, where a feeder keeps one, is what its landing
   * reads (the kept batch: the picks it signs).
   */
  | {
      readonly kind: "staged";
      readonly writeIds: readonly string[];
      readonly expectation: Expectation;
      readonly payload?: UnstagedPayload;
    }
  /** The kept picks' whole batch, nothing of it staged yet: the picks in `payload`. */
  | { readonly kind: "kept"; readonly writeIds: readonly string[]; readonly payload?: UnstagedPayload }
  /** Nothing staged: a fresh signing from the kept content. */
  | { readonly kind: "unstaged"; readonly payload: UnstagedPayload }
  /** No Retry (DidntSign.md:45, :53: a refused citation or tag, the refused picture). */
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
  /**
   * The signer's word on the failed signing of `retry`'s writes, every one of
   * them: its approval never left (`WriteResult.approvalNeverLeft`). Absent
   * where nothing is known, as on every row an earlier build kept. It shows
   * `Drop it` and decides nothing at its press (`drop.ts`).
   */
  readonly approvalNeverLeft?: boolean;
};

/**
 * One act of a press that landed in part, as its own did-not-land card names it
 * (ComposeExpired.md:13): a tag or a citation is no kind of row, only of card.
 */
export type RestAct = { readonly kind: "tag" | "citation"; readonly name: string };

/** What a feeder writes; the store names the row. */
export type NewDidntSignRow = Omit<DidntSignRow, "id" | "state"> & {
  /** What the feed's did-not-land card calls the act, where that is not `name`. */
  readonly cardName?: string;
  /**
   * The rest of a press that landed in part (:17): the acts of `retry`'s
   * writes, place by place, null at the post or the reply itself.
   */
  readonly restActs?: readonly (RestAct | null)[];
  readonly state?: Exclude<DidntSignState, "inFlight">;
};

/** A change to a standing row: its cause, or what its Retry signs now. */
export type DidntSignPatch = {
  readonly state?: DidntSignState;
  readonly retry?: DidntSignRetry;
  /** Omitted it stands, but a new `retry` clears it: it was said of the writes before. */
  readonly approvalNeverLeft?: boolean;
};

/**
 * What the server says of one staged write, read for a row:
 * `taken` once approved and relaying or landed (DidntSign.md:37), `expired`
 * once collected — a write this account wrote that the server no longer
 * knows was collected unlanded (`compose/sealed-draft.ts` `fateOf`) —
 * `withdrawn` once its author took it back (`drop.ts`), `unconfirmed` while
 * its approval got no word back, `open` while it waits on the device,
 * `unknown` when the read did not answer.
 */
export type WriteFate = "taken" | "expired" | "withdrawn" | "unconfirmed" | "open" | "unknown";

/** A `stagedWrite(id)` read, as a write's fate. */
export function writeFateOf(outcome: Outcome<StagedWriteView | null>): WriteFate {
  if (outcome.kind !== "success") return "unknown";
  if (outcome.value === null) return "expired";
  switch (outcome.value.state) {
    case "LANDED":
    case "RELAYING":
      return "taken";
    case "EXPIRED":
      return outcome.value.withdrawn === true ? "withdrawn" : "expired";
    case "APPROVAL_UNCONFIRMED":
      return "unconfirmed";
    default:
      return "open";
  }
}

/** A row that left because its act expired: the feed's did-not-land card is its, where one is drawn. */
export type ExpiredDidntSignRow = {
  readonly kind: DidntSignKind | RestAct["kind"];
  readonly name: string;
  readonly at: number;
  /** The staged write of one act of a rest, by which its card is one whoever raises it. */
  readonly write?: string;
};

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
  /** Absent where the card reads `name`, as on every row an earlier build kept. */
  readonly cardName?: string;
  /** Present only on the rest of a press that landed in part. */
  readonly restActs?: readonly (RestAct | null)[];
  readonly mark: DidntSignMark;
  readonly pressedAt: number;
  /** Written strictly after every row before it: the tie-break of two presses in one millisecond. */
  readonly order: number;
  readonly state: DidntSignState;
  readonly retry: DidntSignRetry;
  /** Written only where it is true. */
  readonly approvalNeverLeft?: boolean;
  /** Bumped by every change: a sweep removes only the row it read, never one changed since. */
  readonly rev: number;
  /** The page load that wrote an in-flight entry (`LOAD_ID`); null on rows. */
  readonly load: string | null;
};

const KINDS: ReadonlySet<string> = new Set([
  "post",
  "comment",
  "edit",
  "opinion",
  "walkBack",
  "vouch",
  "profileChange",
  "keptBatch",
]);
const STATES: ReadonlySet<string> = new Set([
  "inFlight",
  "failed",
  "failedAgain",
  "noWordBack",
  "pictureRefused",
  "citationRefused",
  "uploadLimited",
]);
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

const isPayload = (value: unknown): boolean => {
  const payload = value as Record<string, unknown> | null | undefined;
  return (
    payload !== null &&
    typeof payload === "object" &&
    typeof payload.feeder === "string" &&
    typeof payload.version === "number"
  );
};

function retryOk(value: unknown): value is DidntSignRetry {
  if (value === null || typeof value !== "object") return false;
  const retry = value as Record<string, unknown>;
  const payloadOk = retry.payload === undefined || isPayload(retry.payload);
  switch (retry.kind) {
    case "staged":
      return (
        isIds(retry.writeIds) && retry.expectation !== null && typeof retry.expectation === "object" && payloadOk
      );
    case "kept":
      return isIds(retry.writeIds) && payloadOk;
    case "unstaged":
      return isPayload(retry.payload);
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
  return { ...r, load: typeof r.load === "string" ? r.load : null } as RowRecord;
}

/** What the did-not-land card of an expired row quotes. */
function cardNameOf(record: Pick<RowRecord, "name" | "cardName">): string {
  return typeof record.cardName === "string" ? record.cardName : record.name;
}

/**
 * The cards an expired row turns into. The rest of a press that landed in part
 * is one card for each of its acts that expired (ComposeExpired.md:13): the
 * post or the reply is out, so none says that it did not land, unless it
 * expired itself, and then it stands alone (:21). Null while an act of such a
 * rest may still be signed, or was not read: the row stands.
 */
function cardsOf(
  record: Pick<RowRecord, "kind" | "name" | "cardName" | "restActs" | "retry">,
  fates: readonly WriteFate[],
  at: number,
): readonly ExpiredDidntSignRow[] | null {
  const own = [{ kind: record.kind, name: cardNameOf(record), at }];
  const acts = record.restActs;
  if (acts === undefined || !fates.includes("expired")) return own;
  if (fates.some((fate, place) => fate === "expired" && (acts[place] ?? null) === null)) return own;
  if (fates.some((fate) => fate !== "expired" && fate !== "taken")) return null;
  const writes = writesOf(record.retry);
  return fates.flatMap((fate, place) => {
    const act = acts[place] ?? null;
    return fate === "expired" && act !== null ? [{ kind: act.kind, name: act.name, at, write: writes[place] }] : [];
  });
}

/**
 * The cards of a rest that expired before any row of it was written: the ones
 * the sweep would have raised for that row. None while an act of it may still
 * be signed, nor for a press its author took back.
 */
export function expiredRestCards(
  row: NewDidntSignRow,
  fates: readonly WriteFate[],
  at: number,
): readonly ExpiredDidntSignRow[] {
  if (!fates.includes("expired") || fates.includes("withdrawn")) return [];
  return cardsOf(row, fates, at) ?? [];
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
    ...(record.approvalNeverLeft === true ? { approvalNeverLeft: true } : {}),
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
  return idbTransact(open(idb), STORE, mode, "the didn't-sign", body);
}

/** The persisted rows; every call names its account. */
export type DidntSignStore = {
  /** The account's entries, in-flight ones included, newest first. */
  records(account: string): Promise<RowRecord[]>;
  /**
   * Writes a new entry; answers its id. The rest of a press (`restActs`) is
   * one row per batch: where a row of the same writes stands, it is written in
   * that row's place, under its id and its age, and no second one is added.
   */
  add(account: string, row: NewDidntSignRow, state: DidntSignState, load: string | null): Promise<string>;
  /** Changes a standing entry; nothing when it is gone. */
  update(account: string, id: string, patch: DidntSignPatch & { load?: string | null }): Promise<void>;
  /**
   * Removes entries, each only if it is still the revision that was read (or
   * any, with no revision); answers the ids it removed, one asked for with no
   * revision always among them.
   */
  remove(account: string, entries: readonly { id: string; rev?: number }[]): Promise<ReadonlySet<string>>;
  /** Removes every entry of the account (the don't-remember sign-out). */
  forget(account: string): Promise<void>;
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
      let written = id;
      return transact(factory(), "readwrite", (store) => {
        // Read and written in one transaction, so two writes never share a place.
        let latest = 0;
        let standing: RowRecord | null = null;
        const writes = row.restActs === undefined ? null : writesOf(row.retry).join(" ");
        const cursor = store.openCursor(didntSignRange(account));
        cursor.onsuccess = () => {
          const at = cursor.result;
          if (at !== null) {
            const record = recordOf(at.value, account);
            if (record !== null) latest = Math.max(latest, record.order);
            if (
              record !== null &&
              writes !== null &&
              record.restActs !== undefined &&
              writesOf(record.retry).join(" ") === writes
            ) {
              standing = record;
            }
            at.continue();
            return;
          }
          store.put(
            {
              v: ROW_SCHEMA,
              account,
              id: standing?.id ?? id,
              kind: row.kind,
              name: row.name,
              ...(row.cardName === undefined ? {} : { cardName: row.cardName }),
              ...(row.restActs === undefined ? {} : { restActs: row.restActs }),
              mark: row.mark,
              pressedAt: standing?.pressedAt ?? row.pressedAt,
              order: standing?.order ?? latest + 1,
              state,
              retry: row.retry,
              ...(row.approvalNeverLeft === true ? { approvalNeverLeft: true } : {}),
              rev: standing === null ? 0 : standing.rev + 1,
              load,
            } satisfies RowRecord,
            rowKey(account, standing?.id ?? id),
          );
          written = standing?.id ?? id;
        };
        return () => written;
      });
    },

    async update(account, id, patch) {
      await transact(factory(), "readwrite", (store) => {
        const key = rowKey(account, id);
        const read = store.get(key);
        read.onsuccess = () => {
          const record = recordOf(read.result, account);
          if (record === null) return;
          const { approvalNeverLeft: known, ...rest } = record;
          const neverLeft = patch.approvalNeverLeft ?? (patch.retry === undefined && known === true);
          store.put(
            {
              ...rest,
              ...(neverLeft ? { approvalNeverLeft: true } : {}),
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

    remove(account, entries) {
      return transact(factory(), "readwrite", (store) => {
        const removed = new Set<string>();
        for (const entry of entries) {
          const key = rowKey(account, entry.id);
          if (entry.rev === undefined) {
            store.delete(key);
            removed.add(entry.id);
            continue;
          }
          const read = store.get(key);
          read.onsuccess = () => {
            const record = recordOf(read.result, account);
            if (record === null || record.rev !== entry.rev) return;
            store.delete(key);
            removed.add(entry.id);
          };
        }
        return () => removed;
      });
    },

    async forget(account) {
      await transact(factory(), "readwrite", (store) => {
        store.delete(didntSignRange(account));
        return () => undefined;
      });
    },

  };
}

/**
 * The kinds whose row turns into its did-not-land card about an hour from the
 * press, whether or not anything of it reached the server (DidntSign.md:31).
 */
const HOURLY_KINDS: ReadonlySet<DidntSignKind> = new Set(["post", "profileChange"]);

/**
 * The sweep's verdict on one row (DidntSign.md:31, seam 650 point 3): `taken`,
 * `withdrawn` and `expired` leave, anything else stays. A row with staged
 * writes is the server's to decide — taken once every write is, withdrawn once
 * any is (the row was dropped: DidntSign.md:87), expired once any is; one
 * with nothing staged leaves after the prepared act's window. A post's or a
 * profile change's staged row past that window expires too while every write
 * still waits, open or with its approval unconfirmed (jakob 2026-12-11); a
 * write the server took, or a read that did not answer, keeps it.
 */
export function sweepVerdict(
  row: Pick<DidntSignRow, "kind" | "pressedAt" | "retry">,
  fates: readonly WriteFate[],
  now: number,
): "taken" | "withdrawn" | "expired" | "stay" {
  if (writesOf(row.retry).length === 0) {
    return now - row.pressedAt >= UNSTAGED_ROW_WINDOW_MS ? "expired" : "stay";
  }
  if (fates.some((fate) => fate === "withdrawn")) return "withdrawn";
  if (fates.some((fate) => fate === "expired")) return "expired";
  if (fates.length > 0 && fates.every((fate) => fate === "taken")) return "taken";
  if (
    HOURLY_KINDS.has(row.kind) &&
    now - row.pressedAt >= UNSTAGED_ROW_WINDOW_MS &&
    fates.length > 0 &&
    fates.every((fate) => fate === "open" || fate === "unconfirmed")
  ) {
    return "expired";
  }
  return "stay";
}

/** Whether the server holds the write as over, and it never lands now. */
export const isOver = (fate: WriteFate) => fate === "expired" || fate === "withdrawn";

/**
 * What an in-flight entry left by an earlier load becomes, from its writes'
 * fates (seam 650 point 1): every write taken → it goes; any expired → the
 * did-not-land card's (DidntSign.md:29); an approval with no word back, or a
 * read that did not answer → the row reads `Can't reach the server — this may
 * or may not have gone through.` (DidntSign.md:61); else a plain row.
 */
export function inFlightVerdict(fates: readonly WriteFate[]): "taken" | "expired" | "noWordBack" | "failed" {
  if (fates.some(isOver)) return "expired";
  if (fates.length > 0 && fates.every((fate) => fate === "taken")) return "taken";
  if (fates.some((fate) => fate === "unconfirmed" || fate === "unknown")) return "noWordBack";
  return "failed";
}

/** Each write's fate, asked one after the other in the order given; a read that throws is `unknown`. */
export async function readFates(
  read: (writeId: string) => Promise<WriteFate>,
  writeIds: readonly string[],
): Promise<WriteFate[]> {
  const fates: WriteFate[] = [];
  for (const id of writeIds) fates.push(await read(id).catch((): WriteFate => "unknown"));
  return fates;
}

/**
 * What a closed act whose signing ended with no answer (`offline`) becomes,
 * from its staged writes' fates, read once as it ends (DidntSign.md:61: the
 * no-word-back sentence "GIVEN the act's approval got no word back, before or
 * after its surface closed"): every write taken → it was taken after all; any
 * expired → the did-not-land card's (DidntSign.md:29); an approval sent and
 * unanswered → `noWordBack`; anything else, an act that never reached its
 * approval included, a plain row (SigningAfterClose.md:51). A read that did
 * not answer proves no approval left, and the law names no sentence for that
 * case at the close, so it stays the plain row as before (an open question to
 * design; the reopen path, SigningAfterClose.md:43, is another case).
 */
export function closedOfflineVerdict(fates: readonly WriteFate[]): "taken" | "expired" | "noWordBack" | "failed" {
  if (fates.length === 0) return "failed";
  if (fates.some(isOver)) return "expired";
  if (fates.every((fate) => fate === "taken")) return "taken";
  if (fates.some((fate) => fate === "unconfirmed")) return "noWordBack";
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

/** Removes a row whose act was taken, or dropped (`drop.ts`). */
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
 * Removes every entry of `kind` pressed before `before`, rows and in-flight
 * entries alike, whatever their state or Retry: what a newer act of the kind
 * supersedes (the profile change, jakob 2026-12-15). A runner whose entry
 * went writes into nothing from then on, so it never becomes a row.
 */
export async function dropDidntSignEntriesBefore(account: string, kind: DidntSignKind, before: number): Promise<void> {
  const older = (await store.records(account)).filter((record) => record.kind === kind && record.pressedAt < before);
  if (older.length === 0) return;
  await store.remove(
    account,
    older.map((record) => ({ id: record.id })),
  );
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
      if (verdict === "expired") expired.push({ kind: record.kind, name: cardNameOf(record), at: Date.now() });
    } else {
      await store.update(account, record.id, { state: verdict, load: null });
    }
  }
  if (gone.length > 0) await store.remove(account, gone);
  await changed(account);
  return expired;
}

/**
 * The sweep on feed open (DidntSign.md:31, seam 650 point 3): every row is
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
): Promise<ExpiredDidntSignRow[]> {
  const rows = (await store.records(account)).filter((record) => record.state !== "inFlight");
  const expired: { readonly id: string; readonly cards: readonly ExpiredDidntSignRow[] }[] = [];
  const gone: { id: string; rev: number }[] = [];
  let read: Promise<Outcome<readonly StagedWriteView[]>> | null = null;
  const readOnce = (ask: () => Promise<Outcome<readonly StagedWriteView[]>>) =>
    (read ??= ask().catch((cause: unknown): Outcome<readonly StagedWriteView[]> => ({ kind: "failed", cause })));
  let adopted = false;
  for (const record of rows) {
    // SUPERSEDED BY A NEWER ACT OF ITS KIND (the profile change, jakob
    // 2026-12-15): it leaves with no read and no card — it did not expire,
    // a newer change took its place.
    if (didntSignKindHooks(record.kind)?.superseded?.(account, rowOf(record)) === true) {
      gone.push({ id: record.id, rev: record.rev });
      continue;
    }
    const fates: WriteFate[] = [];
    for (const id of writesOf(record.retry)) fates.push(await fate(id));
    let verdict = sweepVerdict(record, fates, now);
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
    const cards = verdict === "expired" ? cardsOf(record, fates, now) : [];
    if (cards === null) continue;
    gone.push({ id: record.id, rev: record.rev });
    if (cards.length > 0) expired.push({ id: record.id, cards });
  }
  if (gone.length === 0) {
    if (adopted) await changed(account);
    return [];
  }
  // Removed only as read: a row a Retry changed meanwhile stays for the next
  // sweep. A card is raised for a row this sweep removed and no other: one
  // dropped meanwhile "turns into no did-not-land card" (DidntSign.md:87).
  const removed = await store.remove(account, gone);
  await changed(account);
  return expired.filter(({ id }) => removed.has(id)).flatMap(({ cards }) => cards);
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
