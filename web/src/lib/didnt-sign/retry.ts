// WHAT A `Didn't sign` ROW'S RETRY DOES (DidntSign.md:25-31, :43-45; seam
// 650 point 2, jakob 2026-12-11). The page presses; this module decides what
// is signed, and it signs nothing else.
//
// BY WHAT THE ROW KEPT (`DidntSignRetry`, `rows.ts`):
// - `staged` — the act's writes reached the server: they are asked again,
//   exactly, through `WriteSigner.signAgain`, which reads every id before it
//   signs and signs each write from the state it is in now. A write already
//   relaying or landed answers done (the row leaves as taken); an approval
//   that got no word back is re-sent, the same approval, never a second act
//   (DidntSign.md:45). Nothing is prepared.
// - `unstaged` and `kept` — the act's feeder signs it afresh from what the
//   row kept, ONLY when nothing of the first try is staged and alive on the
//   server (seam 650 point 2). The server is read first (`User.stagedWrites`,
//   to its last page): a row that kept no write ids may still have a first
//   try staged — the app died after Close, before its prepare answered
//   (`w-ds1.md` finding 3) — and the feeder names which pending writes are
//   its first try. A read that does not answer decides nothing and signs
//   nothing. Before a fresh signing signs anything, what it staged is
//   written to the row (`staged`), so every later Retry asks that same
//   signing again and never signs afresh a second time.
// - `none` — no Retry (DidntSign.md:37).
//
// THE FEEDERS PLUG IN HERE. No surface writes such a row yet; each feeder's
// own change registers how its rows sign afresh (`registerDidntSignFeeder`)
// and what its kind's landing shows (`registerDidntSignKind`): the snackbar
// "as the act's own landing does" (DidntSign.md:29), never one of the page's
// own, and the door a row's body opens (DidntSign.md:33).

import type { Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteSigner } from "@/lib/signing/write-signer";

import type { DidntSignKind, DidntSignRow } from "./rows";

/** How one Retry ended: the act was taken, or it did not go through again. */
export type RetryAnswer = "taken" | "failedAgain";

/** What a feeder's fresh signing is handed. */
export type FreshSigningContext = {
  /** The account the row is under, and the only one whose act is signed. */
  readonly account: string;
  /**
   * Writes what the fresh signing staged to the row, BEFORE anything of it is
   * signed: from then on the row's Retry asks this same signing again
   * (`signAgain`) and never signs afresh. A feeder that prepares must call it
   * between its prepare and its first signature.
   */
  staged(writeIds: readonly string[], expectation: Expectation): Promise<void>;
};

/** A feeder's part in the rows it writes with `unstaged` (or, for the kept batch, `kept`) Retry. */
export type DidntSignFeeder = {
  /** The name its rows carry in `UnstagedPayload.feeder` (the kept batch: {@link KEPT_BATCH_FEEDER}). */
  readonly feeder: string;
  /** The payload shape it reads; a row of another shape has no Retry. Not read for the kept batch. */
  readonly version: number;
  /**
   * Whether a write the server still holds for this account is this row's
   * first try. Answer true whenever it might be: a write wrongly claimed only
   * holds the fresh signing back until it expires, a write wrongly passed
   * over can land beside the fresh one.
   */
  firstTry(write: StagedWriteView, row: DidntSignRow): boolean;
  /** Signs the row's act afresh from what it kept; taken when it relays or landed. */
  signAfresh(row: DidntSignRow, context: FreshSigningContext): Promise<RetryAnswer>;
};

/** The feeder name a `kept` row's Retry goes to: the kept batch's (KeptPicksSeal.md:63). */
export const KEPT_BATCH_FEEDER = "keptBatch";

/** What a kind's landing shows, the act's own (DidntSign.md:29, :33). */
export type DidntSignKindHooks = {
  /** The snackbar the act's own landing shows (`Signed — …`). */
  readonly snackbar: string;
  /** The act wears its ordinary wait where it lands. */
  landed?(row: DidntSignRow): void;
  /** Where a tap on the row's body leads (a post's draft at its seal), or null for no door. */
  opens?(row: DidntSignRow): string | null;
};

const feeders = new Map<string, DidntSignFeeder>();
const kinds = new Map<DidntSignKind, DidntSignKindHooks>();

/** Registers a feeder; answers its removal. */
export function registerDidntSignFeeder(feeder: DidntSignFeeder): () => void {
  feeders.set(feeder.feeder, feeder);
  return () => {
    if (feeders.get(feeder.feeder) === feeder) feeders.delete(feeder.feeder);
  };
}

/** Registers what a kind's landing shows; answers its removal. */
export function registerDidntSignKind(kind: DidntSignKind, hooks: DidntSignKindHooks): () => void {
  kinds.set(kind, hooks);
  return () => {
    if (kinds.get(kind) === hooks) kinds.delete(kind);
  };
}

export function didntSignKindHooks(kind: DidntSignKind): DidntSignKindHooks | undefined {
  return kinds.get(kind);
}

/** The feeder that signs this row afresh, if this build has one for its shape. */
export function feederOf(row: Pick<DidntSignRow, "retry">): DidntSignFeeder | undefined {
  if (row.retry.kind === "kept") return feeders.get(KEPT_BATCH_FEEDER);
  if (row.retry.kind !== "unstaged") return undefined;
  const feeder = feeders.get(row.retry.payload.feeder);
  return feeder !== undefined && feeder.version === row.retry.payload.version ? feeder : undefined;
}

/**
 * Whether the row carries a Retry: a staged act always, one to sign afresh
 * when this build has its feeder, the refused picture never (DidntSign.md:37).
 */
export function hasRetry(row: Pick<DidntSignRow, "retry">): boolean {
  switch (row.retry.kind) {
    case "staged":
      return true;
    case "none":
      return false;
    default:
      return feederOf(row) !== undefined;
  }
}

export type RetryDeps = {
  readonly account: string;
  readonly signer: Pick<WriteSigner, "signAgain">;
  /** The account's pending staged writes, read to their last page (`fetchPendingStagedWrites`). */
  readonly pending: () => Promise<Outcome<readonly StagedWriteView[]>>;
  /** Writes a fresh signing's staged writes to the row (`updateDidntSignRow`). */
  readonly restage: (writeIds: readonly string[], expectation: Expectation) => Promise<void>;
};

/** A write the server collected is no first try that could still land. */
const alive = (write: StagedWriteView) => write.state !== "EXPIRED";

/**
 * Signs the row's act again — the same signing, or a fresh one only when
 * nothing of the first try is alive — and answers whether it was taken.
 */
export async function retryDidntSignRow(row: DidntSignRow, deps: RetryDeps): Promise<RetryAnswer> {
  const retry = row.retry;
  if (retry.kind === "none") return "failedAgain";
  if (retry.kind === "staged") {
    if (deps.signer.signAgain === undefined || retry.writeIds.length === 0) return "failedAgain";
    try {
      const results = await deps.signer.signAgain(retry.writeIds, retry.expectation);
      return results.length === retry.writeIds.length && results.every((result) => result.kind === "done")
        ? "taken"
        : "failedAgain";
    } catch {
      return "failedAgain";
    }
  }

  const feeder = feederOf(row);
  if (feeder === undefined) return "failedAgain";
  const own = new Set(retry.kind === "kept" ? retry.writeIds : []);
  const read = await deps.pending().catch((cause: unknown) => ({ kind: "failed" as const, cause }));
  if (read.kind !== "success") return "failedAgain";
  const firstTryAlive = read.value.some(
    (write) => alive(write) && (own.has(write.id) || feeder.firstTry(write, row)),
  );
  if (firstTryAlive) return "failedAgain";
  try {
    return await feeder.signAfresh(row, { account: deps.account, staged: deps.restage });
  } catch {
    return "failedAgain";
  }
}

/**
 * Runs `body` as the only Retry of this row in any open tab of this browser
 * (Web Locks): a second tab's press while it runs is refused and answers
 * null. Without Web Locks, the page's own one-at-a-time refusal stands alone.
 */
export async function exclusively<T>(rowId: string, body: () => Promise<T>): Promise<T | null> {
  if (typeof navigator === "undefined" || navigator.locks === undefined) return body();
  return navigator.locks.request(`cogra-didnt-sign-retry:${rowId}`, { ifAvailable: true }, (lock) =>
    lock === null ? null : body(),
  );
}

/** Forgets every registration — for tests. */
export function resetDidntSignRetryForTests(): void {
  feeders.clear();
  kinds.clear();
}
