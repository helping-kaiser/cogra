"use client";

// THE KEPT PICKS' BATCH, still signing after its seal was closed, and what
// became of it (KeptPicksSeal.md:61-67, Settings.md:217, DidntSign.md:13,
// SigningAfterClose.md). The pattern is `profile/profile-change.ts`'s.
//
// WHY A MODULE STORE. From the press on `Sign the picks` every way out reads
// `Close` and only closes the seal: "the batch goes on as a whole" and "NEVER
// the act is cancelled" (KeptPicksSeal.md:63). The signing outlives the
// screen that started it, so it runs HERE; the seal, Settings' kept-picks row
// and each target's ring only read it. While the seal is open it owns the
// answer — its own fault states, its own leaving — and no line stands
// anywhere else; once it has closed, each target's face wears the closed ring
// while the batch signs.
//
// A CLOSED BATCH THAT DOES NOT GO THROUGH IS ONE ROW ON `Didn't sign`
// (KeptPicksSeal.md:65; DidntSign.md:13): "the batch stands as one row on
// DidntSign, 4 kept picks AND the feed's head carries its door card AND NEVER
// the snackbar carries the failure", and Settings' kept-picks row is gone
// meanwhile (Settings.md:217). So at Close the batch is written down at once
// as an in-flight entry (`markDidntSignInFlight`, seam 650 point 1) — the
// picks it signs, and once prepared its writes and their expectation, so the
// row's Retry asks that same signing (`signAgain`, w-ds2's rule for this
// bite) — and when the signing ends the entry goes (taken, or expired: the
// kept batch has no did-not-land card drawn, seam 656 choice 1) or becomes
// the row. An answer that never came is asked after once by the writes'
// fates (DidntSign.md:61), as the profile change does.
//
// A BATCH TAKEN is the picks' landing wherever it answers (KeptPicksSeal.md:33):
// they are kept no longer, each target settles, and the snackbar counts the
// batch — the open seal then leaves on its own. The act of a kept-batch row
// is the signing of those picks, so a batch taken from the seal takes such a
// row with it (DidntSign.md:67, "a row leaves when its act is taken"): the
// row's Retry never signs picks already signed.
//
// ONE BATCH PER ACCOUNT. Several accounts share a tab (auth.md "Multi-account
// device custody"), and Close lets the reader switch while a batch signs, so
// each account's batch is kept apart, keyed by the account that pressed: its
// picks are that account's, dropped from that account's slot whoever is signed
// in when it lands; its rings stand only under that account, and its row is
// written under that account alone. Within an account the seal's commit
// refuses a second press until the signing answers (KeptPicksSeal.md:27), so a
// batch that account presses while one still signs joins the one in flight.

import { keepExpiredCards } from "@/lib/didnt-sign/expired-cards";
import { useSyncExternalStore } from "react";

import type { Outcome } from "@/lib/api/outcome";
import { KEPT_BATCH_FEEDER } from "@/lib/didnt-sign/retry";
import {
  closedOfflineVerdict,
  dropDidntSignEntriesBefore,
  markDidntSignInFlight,
  readFates,
  type DidntSignRetry,
  type DidntSignRow,
  type InFlightDidntSign,
  type UnstagedPayload,
  type WriteFate,
} from "@/lib/didnt-sign/rows";
import { tokenStore } from "@/lib/session/token-store";
import type { Expectation } from "@/lib/signing/intent";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { dropSignedPicks } from "./kept-picks";
import { markSettling } from "./settling";
import { announceStanceSigned } from "./signed-events";
import type { KeptBatchProgress, KeptEntry, StanceCommit, StanceTarget } from "./stance-data";
import { stanceActsLanded } from "./stance-row";

/** What the batch's readers see: the closed seal's wait, carried by each target's ring. */
export type KeptBatchState = { readonly kind: "signing"; readonly closed: boolean };

export type KeptBatchCommit = (
  entries: readonly KeptEntry[],
  progress?: KeptBatchProgress,
) => Promise<Outcome<StanceCommit>>;

/** The settled snackbar in its batch form: `Signed 3 things, still settling.` */
export function signedBatchLine(count: number): string {
  return `Signed ${count} ${count === 1 ? "thing" : "things"}, still settling.`;
}

/** The batch's row's name (DidntSign.md:13): `4 kept picks`, `1 kept pick` in the singular. */
export function keptPicksName(count: number): string {
  return `${count} kept ${count === 1 ? "pick" : "picks"}`;
}

/** The name a kept batch's rows carry in their payload, and the shape version this build reads. */
export const KEPT_BATCH_ROW_FEEDER = KEPT_BATCH_FEEDER;
export const KEPT_BATCH_ROW_VERSION = 1;

/** The picks a row signs, as its payload keeps them. */
export function keptBatchPayload(entries: readonly KeptEntry[]): UnstagedPayload {
  return {
    feeder: KEPT_BATCH_ROW_FEEDER,
    version: KEPT_BATCH_ROW_VERSION,
    data: {
      entries: entries.map(({ target, pick }) => ({
        target: { id: target.id, kind: target.kind },
        pick: { pDirected: pick.pDirected, pInterest: pick.pInterest },
      })),
    },
  };
}

const TARGET_KINDS: ReadonlySet<string> = new Set(["post", "comment", "profile", "topic"]);

/** The picks a kept-batch row signs, or null for a shape this build does not read. */
export function keptBatchEntriesOf(row: Pick<DidntSignRow, "retry">): KeptEntry[] | null {
  const payload = row.retry.kind === "none" ? undefined : row.retry.payload;
  if (payload === undefined || payload.feeder !== KEPT_BATCH_ROW_FEEDER || payload.version !== KEPT_BATCH_ROW_VERSION) {
    return null;
  }
  const data = payload.data as { entries?: unknown } | null;
  if (data === null || typeof data !== "object" || !Array.isArray(data.entries) || data.entries.length === 0) return null;
  const entries: KeptEntry[] = [];
  for (const value of data.entries) {
    const entry = value as { target?: { id?: unknown; kind?: unknown }; pick?: { pDirected?: unknown; pInterest?: unknown } };
    const { target, pick } = entry;
    if (
      typeof target?.id !== "string" ||
      typeof target.kind !== "string" ||
      !TARGET_KINDS.has(target.kind) ||
      typeof pick?.pDirected !== "number" ||
      typeof pick.pInterest !== "number"
    ) {
      return null;
    }
    entries.push({
      target: { id: target.id, kind: target.kind as StanceTarget["kind"] },
      pick: { pDirected: pick.pDirected, pInterest: pick.pInterest },
    });
  }
  return entries;
}

const keyOf = (target: StanceTarget) => `${target.kind}:${target.id}`;

/** One account's batch. */
type Batch = {
  state: KeptBatchState | null;
  /** The targets the state is about. */
  targets: ReadonlySet<string>;
  closed: boolean;
  inFlight: Promise<Outcome<StanceCommit>> | null;
  /** The picks it signs, when it was pressed, and what it staged, for its row. */
  entries: readonly KeptEntry[];
  pressedAt: number;
  staged: { readonly writeIds: readonly string[]; readonly expectation: Expectation } | null;
  /** The in-flight entry written at Close; null before Close, or where none could be written. */
  entry: Promise<InFlightDidntSign | null> | null;
  /** The entry's writes, in the order they were asked for. */
  ops: Promise<void>;
};

/** Each account's batch, by the account that pressed. */
const batches = new Map<string, Batch>();
/** Rings a row's Retry holds, by account (KeptPicksSeal.md:67). */
const rowRings = new Map<string, ReadonlySet<string>>();
const listeners = new Set<() => void>();
/** Every entry write queued so far, for tests to settle. */
let allOps: Promise<void> = Promise.resolve();
/** Runs whose commit answered, still settling what it came to, for tests. */
const answeredRuns = new Set<Promise<unknown>>();

/** One staged write's fate, asked as `owner`, the account that pressed. */
export type KeptBatchFateReader = (writeId: string, owner: string) => Promise<WriteFate>;

/**
 * Reads one staged write's fate on the server (`writeFateOf` over
 * `stagedWrite`), lent by the app (`KeptBatchRowSync`). Absent, a closed
 * batch that ends with no answer is the plain row.
 */
let readFate: KeptBatchFateReader | null = null;

/** Hands the store its fate read; answers the unregister. */
export function registerKeptBatchFateReader(read: KeptBatchFateReader): () => void {
  readFate = read;
  return () => {
    if (readFate === read) readFate = null;
  };
}

function notify(): void {
  for (const listener of listeners) listener();
}

function publish(owner: string, batch: Batch, next: KeptBatchState | null): void {
  batch.state = next;
  // Only this batch's own entry: a reset may have left the slot to another.
  if (next === null && batch.inFlight === null && batches.get(owner) === batch) batches.delete(owner);
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const unsubscribeAccounts = tokenStore.subscribe(listener);
  return () => {
    listeners.delete(listener);
    unsubscribeAccounts();
  };
}

/** The active account's batch, if it has one. */
function active(): Batch | null {
  const account = tokenStore.activeAccountId();
  return account === null ? null : (batches.get(account) ?? null);
}

/**
 * The batch landed: the picks it SIGNED are kept no longer, and the owner sees
 * them settle. A changed batch's Retry may find the first batch landing
 * (`StanceCommit.landed`): that batch is the one counted and dropped. A pick it
 * did not hold — one kept since, or a target's pick changed since — was never
 * signed and stays kept (repo rule "never erase silently"). `snackbar` false
 * where the caller shows the landing's line itself (the row's page);
 * `confirmed` false where the server holds no word on its approval, so the
 * picks' own rows stand.
 */
export async function landKeptBatch(
  by: string,
  signed: readonly KeptEntry[],
  { snackbar = true, confirmed = true }: { snackbar?: boolean; confirmed?: boolean } = {},
): Promise<void> {
  const targets = signed.map((entry) => entry.target);
  if (tokenStore.activeAccountId() === by) {
    markSettling(targets);
    announceStanceSigned();
    if (snackbar) carrySnackbar(signedBatchLine(signed.length));
  }
  // A row of one of these very picks would sign it a second time.
  if (confirmed) {
    await stanceActsLanded(
      by,
      signed.map(({ target, pick }) => ({ target, act: { act: "pick", pick, asked: "none" } as const })),
    );
  }
  await dropSignedPicks(by, signed, "opinion");
}

/** What the batch's row's Retry signs, as far as the signing has come. */
function retryOf(batch: Batch): DidntSignRetry {
  const payload = keptBatchPayload(batch.entries);
  return batch.staged === null
    ? { kind: "kept", writeIds: [], payload }
    : { kind: "staged", ...batch.staged, payload };
}

/** Queues one write to the batch's entry, in order; nothing before Close. */
function onEntry(batch: Batch, write: (entry: InFlightDidntSign) => Promise<void>): Promise<void> {
  const entry = batch.entry;
  if (entry === null) return batch.ops;
  batch.ops = batch.ops
    .then(async () => {
      const written = await entry;
      if (written !== null) await write(written);
    })
    .catch(() => {});
  const ops = batch.ops;
  allOps = allOps.then(() => ops);
  return ops;
}

/** Writes the closed batch down at once (seam 650 point 1), as far as it has come. */
function writeDown(owner: string, batch: Batch): void {
  if (batch.entry !== null || batch.entries.length === 0) return;
  batch.entry = markDidntSignInFlight(owner, {
    kind: "keptBatch",
    name: keptPicksName(batch.entries.length),
    mark: { kind: "keptBatch" },
    pressedAt: batch.pressedAt,
    retry: retryOf(batch),
  }).catch(() => null);
  const written = batch.entry;
  batch.ops = batch.ops.then(() => written).then(() => undefined);
  const ops = batch.ops;
  allOps = allOps.then(() => ops);
}

const EXPIRED = "STAGED_WRITE_EXPIRED";

/**
 * What a closed batch that did not go through becomes (DidntSign.md:29, :61):
 * expired, its row turns into the picks' did-not-land card (ComposeExpired.md
 * :17, DidntSign.md:31; round 88 lane D); an answer that never came, asked after once by its writes'
 * fates — taken after all, it lands; an approval sent and unanswered reads no
 * word back; anything else is the plain row.
 */
async function closedAnswer(
  by: string,
  batch: Batch,
  outcome: Outcome<StanceCommit>,
): Promise<"taken" | "expired" | "noWordBack" | "failed"> {
  if (outcome.kind === "refused") {
    return outcome.errors.some((error) => error.code === EXPIRED) ? "expired" : "failed";
  }
  if (outcome.kind !== "failed") return "failed";
  const read = readFate;
  if (read === null || batch.staged === null || batch.staged.writeIds.length === 0) return "failed";
  return closedOfflineVerdict(await readFates((id) => read(id, by), batch.staged.writeIds));
}

/**
 * Signs the kept batch for the active account and answers what it came to.
 * Closed before the answer (`closeKeptBatchSeal`), the answer is the batch's
 * readers' instead: taken, it lands; anything else stands as the batch's row
 * on `Didn't sign`, whose Retry asks the same signing again.
 */
export function signKeptBatch(commit: KeptBatchCommit, entries: readonly KeptEntry[]): Promise<Outcome<StanceCommit>> {
  const by = tokenStore.activeAccountId();
  // No account, no batch to keep: nothing outlives the screen.
  if (by === null) return commit(entries);
  const existing = batches.get(by);
  if (existing?.inFlight) return existing.inFlight;
  const batch: Batch = {
    state: null,
    targets: new Set(entries.map((entry) => keyOf(entry.target))),
    closed: false,
    inFlight: null,
    entries,
    pressedAt: Date.now(),
    staged: null,
    entry: null,
    ops: Promise.resolve(),
  };
  batches.set(by, batch);
  const progress: KeptBatchProgress = {
    staged(writeIds, expectation) {
      batch.staged = { writeIds: [...writeIds], expectation };
      return onEntry(batch, (entry) => entry.update(retryOf(batch)));
    },
  };
  const run = (async () => {
    const outcome = await commit(entries, progress).catch(
      (cause: unknown): Outcome<StanceCommit> => ({ kind: "failed", cause }),
    );
    // Answered: what it came to is settling from here (tests await it).
    if (batch.inFlight !== null) answeredRuns.add(batch.inFlight);
    // ANSWERED, THE RINGS GO AT ONCE (KeptPicksSeal.md:65: "each ring goes, the
    // faces as they were"), before the row or the landing is written.
    batch.state = null;
    notify();
    const answer = outcome.kind === "success" ? "taken" : batch.closed ? await closedAnswer(by, batch, outcome) : null;
    if (answer === "taken") {
      // Taken: the picks leave their slot. A kept-batch row of the account
      // signed these same picks: it goes too.
      await landKeptBatch(by, outcome.kind === "success" ? (outcome.value.landed ?? entries) : entries, {
        confirmed: outcome.kind !== "success" || outcome.value.unconfirmed !== true,
      });
      await onEntry(batch, (entry) => entry.taken());
      await dropDidntSignEntriesBefore(by, "keptBatch", Number.MAX_SAFE_INTEGER).catch(() => {});
    } else if (answer === "expired") {
      await onEntry(batch, (entry) => entry.taken());
      // The row leaves and its card arrives on the feed (ComposeExpired.md:17).
      keepExpiredCards(by, [{ kind: "keptBatch", name: keptPicksName(entries.length), at: Date.now() }]);
    } else if (answer !== null) {
      const state = answer === "noWordBack" ? "noWordBack" : "failed";
      await onEntry(batch, (entry) => entry.failed(state, retryOf(batch)));
    }
    batch.inFlight = null;
    publish(by, batch, null);
    return outcome;
  })();
  batch.inFlight = run;
  void run.finally(() => answeredRuns.delete(run));
  publish(by, batch, { kind: "signing", closed: false });
  return run;
}

/**
 * The seal closed while its batch signs: the batch's rings carry the wait, and
 * the batch is written down at once, so neither a failure nor a reload loses
 * it. `owner` is the account the seal pressed as; the active one by default.
 */
export function closeKeptBatchSeal(owner: string | null = tokenStore.activeAccountId()): void {
  const batch = owner === null ? undefined : batches.get(owner);
  if (owner === null || batch === undefined || batch.state?.kind !== "signing" || batch.closed) return;
  batch.closed = true;
  writeDown(owner, batch);
  publish(owner, batch, { kind: "signing", closed: true });
}

/**
 * A kept-batch row's Retry signs (KeptPicksSeal.md:67): "each target's wait is
 * carried by the closed ring around its face until the batch answers". Answers
 * the end of that wait.
 */
export function holdKeptBatchRings(account: string, entries: readonly KeptEntry[]): () => void {
  const held = new Set(entries.map((entry) => keyOf(entry.target)));
  rowRings.set(account, held);
  notify();
  return () => {
    if (rowRings.get(account) === held) rowRings.delete(account);
    notify();
  };
}

/** The active account's batch, outside React; null where nothing stands. */
export function readKeptBatch(): KeptBatchState | null {
  return active()?.state ?? null;
}

/** The active account's batch; null where nothing stands. */
export function useKeptBatch(): KeptBatchState | null {
  return useSyncExternalStore(subscribe, readKeptBatch, () => null);
}

/** Whether `target`'s face wears the closed ring for a batch in flight (KeptPicksSeal.md:63, :67). */
export function keptBatchSigning(target: StanceTarget): boolean {
  const account = tokenStore.activeAccountId();
  if (account === null) return false;
  if (rowRings.get(account)?.has(keyOf(target)) === true) return true;
  const batch = batches.get(account);
  return batch?.state?.kind === "signing" && batch.closed && batch.targets.has(keyOf(target));
}

export function useKeptBatchSigning(target: StanceTarget): boolean {
  return useSyncExternalStore(subscribe, () => keptBatchSigning(target), () => false);
}

/** Settles the batches' entry writes — for tests. */
export async function keptBatchRowsSettledForTests(): Promise<void> {
  await allOps;
  await Promise.all([...answeredRuns]);
  await allOps;
}

export function resetKeptBatchForTests(): void {
  batches.clear();
  rowRings.clear();
  readFate = null;
  allOps = Promise.resolve();
  answeredRuns.clear();
}
