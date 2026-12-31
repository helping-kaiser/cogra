// WHAT A `Didn't sign` ROW'S RETRY DOES (DidntSign.md:33-39, :61-63; seam
// 650 point 2, jakob 2026-12-11). The page presses; this module decides what
// is signed, and it signs nothing else.
//
// BY WHAT THE ROW KEPT (`DidntSignRetry`, `rows.ts`):
// - `staged` — the act's writes reached the server: they are asked again,
//   exactly, through `WriteSigner.signAgain`, which reads every id before it
//   signs and signs each write from the state it is in now. A write already
//   relaying or landed answers done (the row leaves as taken); an approval
//   that got no word back is re-sent, the same approval, never a second act
//   (DidntSign.md:63). Nothing is prepared.
// - `unstaged` and `kept` — jakob's rule has two sides (seam 650 point 2):
//   a fresh signing only when nothing of the first try is alive on the
//   server, and when something is, that SAME signing is continued. The
//   server is read first (`User.stagedWrites`, to its last page; it lists
//   the account's writes in every state until a redaction or the collection
//   takes their payload): a row that kept no write ids may still have a
//   first try staged — the app died after Close, before its prepare answered
//   (`w-ds1.md` finding 3) — and the feeder names which writes are its first
//   try. Found relaying or landed, the act was taken. Found in any other
//   state, the row adopts it — its ids and the feeder's rebuilt expectation
//   become the row's `staged` Retry — and it is asked again (`signAgain`); a
//   feeder that cannot rebuild the expectation leaves the row as it was,
//   nothing signed. Only with nothing alive does the feeder sign afresh. A
//   read that does not answer decides nothing and signs nothing. Before a
//   fresh signing signs anything, what it staged is written to the row
//   (`staged`), so every later Retry asks that same signing again and never
//   signs afresh a second time.
// - `none` — no Retry (DidntSign.md:53).
//
// THE FEEDERS PLUG IN HERE (`didnt-sign-sync.tsx`, the profile change first):
// each feeder registers how its rows sign afresh (`registerDidntSignFeeder`)
// and what its kind's landing shows (`registerDidntSignKind`): the snackbar
// "as the act's own landing does" (DidntSign.md:37), never one of the page's
// own, and the door a row's body opens (DidntSign.md:43).

import type { ReactNode } from "react";

import type { Outcome } from "@/lib/api/outcome";
import type { StagedWriteView } from "@/lib/api/writes-api";
import { reportFault } from "@/lib/report-fault";
import type { Expectation } from "@/lib/signing/intent";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";

import { closedOfflineVerdict, readFates, type DidntSignKind, type DidntSignRow, type WriteFate } from "./rows";

/**
 * How one Retry ended: the act was taken; it did not go through again; its
 * approval went out again and got no word back (`noWordBack`, DidntSign.md:61;
 * design, seam 671: a Retry is that approval sent again); or `waiting` — its
 * first try is alive on the server and could be neither continued nor
 * replaced, or its account is no longer the tab's, so the row stands as it was.
 */
export type RetryAnswer = "taken" | "failedAgain" | "noWordBack" | "waiting";

/**
 * How a feeder's fresh signing ended: a Retry's answer, or `unanswered` — its
 * signing, staged on the row, ended with no answer, so the page asks its
 * writes' fates before it says which.
 */
export type FreshSigningAnswer = RetryAnswer | "unanswered";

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
   * Whether a write the server holds for this account (`User.stagedWrites`
   * lists every state, landed ones included) is this row's first try.
   * Recognise it by its canonical proposal against what the row kept, never
   * by its family alone: a write wrongly passed over can land beside a fresh
   * signing, and one wrongly claimed reads as this row's act — taken when it
   * relays or landed.
   */
  firstTry(write: StagedWriteView, row: DidntSignRow): boolean;
  /**
   * Which of the writes `firstTry` named are one signing of this act, oldest
   * first as they are given; empty where none are. Omitted, all of them.
   */
  oneSigning?(writes: readonly StagedWriteView[], row: DidntSignRow): readonly StagedWriteView[];
  /**
   * The prepare-time expectation of the first try's alive writes, rebuilt
   * from what the row kept, so the row can adopt them and ask that same
   * signing again; null when it cannot be rebuilt. It sees the writes as one
   * batch because `signAgain` checks a batch whole against one expectation.
   * Omitted, no first try is ever adopted.
   */
  rebuild?(writes: readonly StagedWriteView[], row: DidntSignRow): Expectation | null;
  /**
   * Signs the row's act afresh from what it kept; taken when it relays or
   * landed. `waiting` when the feeder found, before signing anything, that
   * the row must read otherwise and rewrote it itself (the profile change's
   * picture refused on its way up, DidntSign.md:53): the page then leaves
   * the row as the feeder wrote it.
   */
  signAfresh(row: DidntSignRow, context: FreshSigningContext): Promise<FreshSigningAnswer>;
};

/** The feeder name a `kept` row's Retry goes to: the kept batch's (KeptPicksSeal.md:65). */
export const KEPT_BATCH_FEEDER = "keptBatch";

/** What a kind's landing shows, the act's own (DidntSign.md:37, :43). */
export type DidntSignKindHooks = {
  /**
   * The snackbar the act's own landing shows (`Signed — …`), or what it reads
   * for a row (the kept batch counts its picks, KeptPicksSeal.md:33). An
   * opinion's says where the reader now stands, so it may read that first and
   * answer later; null shows none. `account` is the one the Retry was pressed as.
   */
  readonly snackbar: string | ((row: DidntSignRow, account?: string) => ReactNode | Promise<ReactNode>);
  /** The landing reads the row's payload, so it stays beside the writes once they are staged. */
  readonly keepsPayload?: boolean;
  /**
   * The act's wait where it lands while the row's Retry signs (the kept batch:
   * the closed ring around each target's face, KeptPicksSeal.md:67), under
   * `account`; answers its end, called once the Retry answers. Null where this
   * very act is being signed already: the press is refused and nothing signs.
   */
  signing?(row: DidntSignRow, account: string): (() => void) | null;
  /** The row's writes were found taken with no Retry asking (the feed's sweep, the next load). */
  foundTaken?(row: DidntSignRow, account: string): void | Promise<void>;
  /** An act the last load left signing now stands as this row. */
  stands?(row: DidntSignRow, account: string): void | Promise<void>;
  /** The act wears its ordinary wait where it lands, under `account`, the one the Retry was pressed as. */
  landed?(row: DidntSignRow, account: string): void;
  /**
   * Whether a newer act of this kind, pressed since the row's own, took its
   * place: the row's Retry signs nothing and the row leaves, with no card
   * (the profile change, jakob 2026-12-15). Read synchronously, so it holds
   * right up to a signing's prepare and signature. Omitted, never.
   */
  superseded?(account: string, row: DidntSignRow): boolean;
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
 * when this build has its feeder, the refused picture never (DidntSign.md:53).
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
  /** The account's staged writes in every state, read to their last page (`fetchViewerStagedWrites`). */
  readonly pending: () => Promise<Outcome<readonly StagedWriteView[]>>;
  /** Writes a fresh signing's staged writes to the row (`updateDidntSignRow`). */
  readonly restage: (writeIds: readonly string[], expectation: Expectation) => Promise<void>;
  /**
   * One staged write's fate on the server (`writeFateOf` over `stagedWrite`),
   * asked once after a signing that ended with no answer. Absent, such a
   * Retry reads as one that did not go through.
   */
  readonly fate?: (writeId: string) => Promise<WriteFate>;
  /**
   * Whether the row's account is still the one the tab would sign and ask as:
   * `settled` once the tab's session has settled, asked before each signing;
   * `stands` as it is now, asked as an answer is read. Another account's
   * session answers nothing about this row. Absent, it is taken to stand.
   */
  readonly asker?: { settled(): Promise<boolean>; stands(): boolean };
};

/** A write the server collected is no first try that could still land. */
const alive = (write: StagedWriteView) => write.state !== "EXPIRED";

/** States in which the act was taken (`rows.ts` `writeFateOf`; DidntSign.md:37). */
const TAKEN: ReadonlySet<StagedWriteView["state"]> = new Set(["RELAYING", "LANDED"]);

/**
 * A Retry's signing that ended with no answer, asked after once by its
 * writes' fates (DidntSign.md:61, seam 671): every write taken → taken; an
 * approval sent and unanswered → no word back; anything else did not go
 * through (DidntSign.md:39). Nothing is signed.
 *
 * A LOOKUP THAT CANNOT REACH THE SERVER CHANGES NOTHING ABOUT WHAT IS KNOWN
 * (design's reading of :57, :59 and SigningAfterClose.md:43, seam 673): a row
 * that already reads no word back holds an approval known to have left with
 * no answer, so while no write is read as anything but unanswered or taken it
 * keeps that sentence. A row whose approval is not known to have left keeps
 * :39's, because the signer's result does not say which leg failed.
 */
async function unansweredRetry(
  writeIds: readonly string[],
  deps: RetryDeps,
  knownUnanswered: boolean,
): Promise<RetryAnswer> {
  const read = deps.fate;
  if (read === undefined || writeIds.length === 0) return "failedAgain";
  const fates = await readFates(read, writeIds);
  const verdict = closedOfflineVerdict(fates);
  if (verdict === "taken" || verdict === "noWordBack") return verdict;
  const nothingNewKnown = fates.every((fate) => fate === "unknown" || fate === "taken");
  return knownUnanswered && nothingNewKnown ? "noWordBack" : "failedAgain";
}

/**
 * The server's own word that an approval of this signing left and got no
 * answer it could settle: whatever stands beside it, the act may have gone
 * through (DidntSign.md:41).
 */
const approvalUnknown = (result: WriteResult) =>
  result.kind === "refused" && result.errors.some((error) => error.code === "APPROVAL_OUTCOME_UNKNOWN");

/**
 * The same signing asked again: taken only when every write is done. A
 * transport fault with no refusal beside it ended with no answer, so the
 * writes' fates say whether the approval left (`unansweredRetry`).
 */
async function askAgain(
  writeIds: readonly string[],
  expectation: Expectation,
  deps: RetryDeps,
  knownUnanswered: boolean,
): Promise<RetryAnswer> {
  if (deps.signer.signAgain === undefined || writeIds.length === 0) return "failedAgain";
  if (deps.asker !== undefined && !(await deps.asker.settled())) return "waiting";
  let results;
  try {
    results = await deps.signer.signAgain(writeIds, expectation);
  } catch (cause) {
    reportFault("a row's signing asked again", cause);
    return "failedAgain";
  }
  if (results.length === writeIds.length && results.every((result) => result.kind === "done")) return "taken";
  if (results.some(approvalUnknown)) return "noWordBack";
  const unanswered =
    results.some((result) => result.kind === "failed") &&
    results.every((result) => result.kind === "done" || result.kind === "failed");
  return unanswered ? unansweredRetry(writeIds, deps, knownUnanswered) : "failedAgain";
}

/**
 * What the server holds of a row's first try, as its feeder recognises it:
 * nothing alive; every alive write relaying or landed (the act was taken);
 * or alive writes still to be signed, with their prepare-time expectation
 * where the feeder can rebuild it (null where it cannot).
 */
export type FirstTryReading =
  | { readonly kind: "none" }
  | { readonly kind: "taken" }
  | {
      readonly kind: "alive";
      readonly writeIds: readonly string[];
      readonly expectation: Expectation | null;
    };

/**
 * Reads a row's first try out of the account's staged writes
 * (`User.stagedWrites`, every state) — the one reading the page's Retry and
 * the store's sweep share, so both adopt, take or give up the same act.
 */
export function readFirstTry(
  row: DidntSignRow,
  feeder: DidntSignFeeder,
  writes: readonly StagedWriteView[],
): FirstTryReading {
  const own = new Set(row.retry.kind === "kept" ? row.retry.writeIds : []);
  // The server lists newest first; a batch is signed in the order it was
  // prepared, oldest first.
  const named = writes
    .filter((write) => alive(write) && (own.has(write.id) || feeder.firstTry(write, row)))
    .reverse();
  const firstTry = feeder.oneSigning?.(named, row) ?? named;
  if (firstTry.length === 0) return { kind: "none" };
  if (firstTry.every((write) => TAKEN.has(write.state))) return { kind: "taken" };
  return {
    kind: "alive",
    writeIds: firstTry.map((write) => write.id),
    expectation: feeder.rebuild?.(firstTry, row) ?? null,
  };
}

/**
 * Signs the row's act again — the same signing, or a fresh one only when
 * nothing of the first try is alive — and answers whether it was taken. One
 * that did not go through while its account was no longer the tab's was
 * refused to another account: the row waits, unmarked.
 */
export async function retryDidntSignRow(row: DidntSignRow, deps: RetryDeps): Promise<RetryAnswer> {
  const answer = await signingAgain(row, deps);
  return answer === "failedAgain" && deps.asker?.stands() === false ? "waiting" : answer;
}

async function signingAgain(row: DidntSignRow, deps: RetryDeps): Promise<RetryAnswer> {
  const retry = row.retry;
  if (retry.kind === "none") return "failedAgain";
  if (retry.kind === "staged") return askAgain(retry.writeIds, retry.expectation, deps, row.state === "noWordBack");

  const feeder = feederOf(row);
  if (feeder === undefined) return "failedAgain";
  const read = await deps.pending().catch((cause: unknown) => ({ kind: "failed" as const, cause }));
  if (read.kind !== "success") return "failedAgain";
  const firstTry = readFirstTry(row, feeder, read.value);
  // SOMETHING OF THE FIRST TRY IS ALIVE: that same signing is continued,
  // never a second one beside it (seam 650 point 2). Relaying or landed,
  // the act was taken.
  if (firstTry.kind === "taken") return "taken";
  if (firstTry.kind === "alive") {
    // A feeder that cannot rebuild the expectation cannot ask the same
    // signing again, and must not start another: the row stands as it was.
    if (firstTry.expectation === null) return "waiting";
    // Otherwise the row adopts it: its writes and their prepare-time
    // expectation become the row's Retry, then they are asked again.
    await deps.restage(firstTry.writeIds, firstTry.expectation);
    return askAgain(firstTry.writeIds, firstTry.expectation, deps, row.state === "noWordBack");
  }
  // What the fresh signing staged, so an answer that never came is asked after.
  let fresh: readonly string[] = [];
  const staged = async (writeIds: readonly string[], expectation: Expectation) => {
    fresh = [...writeIds];
    await deps.restage(writeIds, expectation);
  };
  if (deps.asker !== undefined && !(await deps.asker.settled())) return "waiting";
  let answer: FreshSigningAnswer;
  try {
    answer = await feeder.signAfresh(row, { account: deps.account, staged });
  } catch (cause) {
    reportFault("a row's fresh signing", cause);
    return "failedAgain";
  }
  return answer === "unanswered" ? unansweredRetry(fresh, deps, row.state === "noWordBack") : answer;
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
