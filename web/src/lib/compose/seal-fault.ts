// What became of a seal's press, when it did not leave the seal — the failure
// pack's reading of a refusal (jakob 2026-09-30/10-01; copy-voice, *Faults by
// code*; SealFaultRow.md, SealFaultBug.md).
//
// THREE REFUSALS READ NOTHING ALIKE, so the seal tells them apart here, from
// the contract's own error codes and field paths, rather than printing the
// first error's sentence:
// - the WRITE RULE (`WRITE_RULE_FAILED`): a rule working as meant, nothing
//   failed and nothing was spent — the notice, never Retry;
// - ONE STAGED CITATION whose target is gone (`NOT_FOUND` on
//   `references.<index>.target`): a target that landed never stops answering,
//   so this is a cited post or comment that never landed — said on its row;
// - an ANSWERED refusal of the whole act (`notThrough`, carrying its line):
//   FORBIDDEN, INTERNAL, SIGNATURE_INVALID or a BAD_INPUT naming no field read
//   `That didn't go through. Try again.`, EMAIL_NOT_VERIFIED reads its own
//   line, with Retry in the commit's place — never the no-answer line,
//   because the server answered, and never a row (NetworkError.md:13-19);
// - ANY OTHER refusal of a staged act: a bug the picking stage should have
//   blocked — the notice in the bug's own words, and no row marked.

import { pathIndex } from "@/lib/api/field-errors";
import { hasCode, type Outcome, type UserError } from "@/lib/api/outcome";
import { expiredWhole, faultReading } from "@/lib/compose/same-signing";
import type { ReferenceDraft } from "@/lib/references/draft";
import type { WriteResult } from "@/lib/signing/write-signer";
import {
  answeredFaultLine,
  NO_ANSWER_LINE,
  NO_WORD_BACK_LINE,
  NOT_THROUGH_LINE,
  outcomeFaultLine,
  wholeActLine,
} from "@/lib/ui/error-messages";

export type SealFault =
  /** `noWordBack`: an approval may have left, and nothing says what became of it (NetworkError.md:13). */
  | { readonly kind: "offline"; readonly noWordBack?: true }
  | { readonly kind: "notThrough"; readonly line: string }
  | { readonly kind: "row"; readonly targetId: string }
  /**
   * `partOut`: something of the press was out, so nothing is said of what was
   * signed: a tag or a citation of the post taken without the post
   * (SealFaultBug.md:73-75), or the post or the reply itself, expired since.
   */
  | { readonly kind: "bug"; readonly partOut?: true }
  | { readonly kind: "writeRule" }
  /** The attempt limit stopped the signing: a line above the commit, which stays (NetworkError.md:91). */
  | { readonly kind: "limited" };

export function sealFaultOf(
  errors: readonly UserError[],
  references: readonly ReferenceDraft[],
): SealFault {
  if (errors.some((error) => error.code === "WRITE_RULE_FAILED")) return { kind: "writeRule" };
  const line = wholeActLine(errors);
  if (line !== null) return { kind: "notThrough", line };
  for (const error of errors) {
    const index = pathIndex(error.field, "references");
    const onTarget = error.field !== null && error.field.length === 3 && error.field[2] === "target";
    const reference = index === null ? undefined : references[index];
    if (error.code === "NOT_FOUND" && onTarget && reference !== undefined) {
      return { kind: "row", targetId: reference.targetId };
    }
  }
  return { kind: "bug" };
}

/**
 * A refusal at a seal's prepare. A rate limit is no bug of ours and no limit
 * of the write rule's (copy-voice, *Faults by code*, `RATE_LIMITED`).
 */
export function sealFaultOfPrepare(
  errors: readonly UserError[],
  references: readonly ReferenceDraft[],
): SealFault {
  const read = sealFaultOf(errors, references);
  return read.kind === "bug" && errors.some((error) => error.code === "RATE_LIMITED") ? { kind: "limited" } : read;
}

/**
 * A transport fault, read: an answer the server gave on its `errors` array
 * (an INTERNAL) is `notThrough`; only a fault with no answer behind it is the
 * no-answer line (NetworkError.md:3, :13).
 */
export function sealFaultOfFailure(cause: unknown): SealFault {
  const line = answeredFaultLine(cause);
  return line === null ? { kind: "offline" } : { kind: "notThrough", line };
}

/**
 * What a signed batch that did not all go through reads as: its first
 * refusal by `sealFaultOf`, then a device's own refusal as not through,
 * else a failed leg by `sealFaultOfFailure`.
 */
export function sealFaultOfResults(
  answered: readonly WriteResult[],
  references: readonly ReferenceDraft[],
): SealFault {
  // An expiry beside a write still undecided is not the batch's answer.
  const results = faultReading(answered);
  const refused = results.find((result) => result.kind === "refused");
  if (refused !== undefined && refused.kind === "refused") return sealFaultOf(refused.errors, references);
  // The device's own signer refused the bytes: an answer, not through (seam 355).
  if (results.some((result) => result.kind === "rejectedByDevice")) {
    return { kind: "notThrough", line: NOT_THROUGH_LINE };
  }
  for (const result of results) {
    if (result.kind !== "failed") continue;
    const fault = sealFaultOfFailure(result.cause);
    if (fault.kind === "notThrough") return fault;
  }
  return { kind: "offline" };
}

/** A signing found expired under its open seal: the line of an answered refusal, with Retry (NetworkError.md:89). */
export const EXPIRED_FAULT: SealFault = { kind: "notThrough", line: NOT_THROUGH_LINE };

/** The server's own answer that this write expired. */
export const isExpired = (result: WriteResult | undefined) =>
  result?.kind === "refused" && result.errors.some((error) => error.code === "STAGED_WRITE_EXPIRED");

/** A signing found expired whole: the server answered so for every write of it. */
export const foundExpired = (results: readonly WriteResult[]) => results.length > 0 && results.every(isExpired);

/**
 * The seal of a post or a reply that is out itself while everything left of its
 * press expired. The server's own answer for every write says so, never a
 * clock and never a read that got no answer.
 */
const onlyExpiryLeft = (results: readonly WriteResult[]) => results[0]?.kind === "done" && restOver(results);

/**
 * What an OPEN seal says where an act of the rest expired beside one still to be
 * signed (NetworkError.md:89): its line at once, since Retry signs both. Only
 * over the two lines that say no more than it does: an approval with no word
 * back, the limit, a notice and a line of its own stand.
 */
export function sealFaultOverExpiry(results: readonly WriteResult[], said: SealFault): SealFault {
  const saysNoMore =
    (said.kind === "offline" && said.noWordBack !== true) || (said.kind === "notThrough" && said.line === NOT_THROUGH_LINE);
  return saysNoMore && results[0]?.kind === "done" && results.some(isExpired) ? EXPIRED_FAULT : said;
}

/** An approval that may have left with no word back (NetworkError.md:13). */
export const NO_WORD_BACK_FAULT: SealFault = { kind: "offline", noWordBack: true };

/** The attempt limit stopped this write: no refusal of the act it signs (NetworkError.md:91). */
export const isLimited = (result: WriteResult) =>
  result.kind === "refused" && result.errors.some((error) => error.code === "RATE_LIMITED");

/**
 * The reply's seal. `unheard`: the reply is out, and an approval of the rest got
 * no word back (`restUnheard`), which is said before anything else is.
 *
 * The limit is what the seal says only where no other act was answered for
 * itself: a refusal of one tells the reader what no later press mends.
 */
export function sealFaultOfReply(
  results: readonly WriteResult[],
  references: readonly ReferenceDraft[],
  unheard = false,
): SealFault {
  if (onlyExpiryLeft(results)) return EXPIRED_FAULT;
  if (unheard || results.some(outcomeUnknown)) return NO_WORD_BACK_FAULT;
  if (!results.some(isLimited)) return sealFaultOfResults(results, references);
  const others = faultReading(results).filter((result) => !isLimited(result));
  return others.some((result) => result.kind === "refused" || result.kind === "rejectedByDevice")
    ? sealFaultOfResults(others, references)
    : { kind: "limited" };
}

/**
 * The new post's seal: a refusal while a tag or a citation of it is out says
 * nothing of what was signed (SealFaultBug.md:61, :75).
 */
export function sealFaultOfPost(
  results: readonly WriteResult[],
  references: readonly ReferenceDraft[],
  unheard = false,
): SealFault {
  const fault = sealFaultOfReply(results, references, unheard);
  return fault.kind === "bug" && results.some((result) => result.kind === "done") ? { kind: "bug", partOut: true } : fault;
}

/**
 * The fault as a part-landed seal draws it: a step that ended without the
 * batch's own answer, or at the limit, takes nothing back from an approval of
 * the rest that is still without word (NetworkError.md:97).
 */
export function faultOverPart(fault: SealFault | null, part: { readonly unheard: boolean } | null): SealFault | null {
  return part?.unheard === true && (fault?.kind === "offline" || fault?.kind === "limited") ? NO_WORD_BACK_FAULT : fault;
}

/** The line a fault puts in the commit's place, over Retry (NetworkError.md:13, :27, :37-43). */
export function retryLineOf(fault: Extract<SealFault, { kind: "offline" | "notThrough" }>): string {
  if (fault.kind === "notThrough") return fault.line;
  return fault.noWordBack === true ? NO_WORD_BACK_LINE : NO_ANSWER_LINE;
}

/**
 * The server's own word that an approval left and that it does not know what
 * became of it: no refusal, whatever the seal reads it as.
 */
export const outcomeUnknown = (result: WriteResult) =>
  result.kind === "refused" && result.errors.some((error) => error.code === "APPROVAL_OUTCOME_UNKNOWN");

/**
 * Whether an approval of what did not land left with no word back
 * (DidntSign.md:61): the server does not know its outcome, which the row's own
 * Retry ranks first too (`didnt-sign/retry.ts`), or the press ended with no answer.
 *
 * `before` is what the last press OF THE SAME BATCH was read to be. An act out
 * by then has no approval left to send, so `failed` on it is its READ that got
 * no answer: the signer reads the whole batch before it signs any of it, and
 * one unread write means that nothing was sent (`signAgain`). What was known
 * of the approvals before then stands. Neither the limit nor the device's own
 * refusal of one act says anything of another's approval.
 */
export function restUnheard(
  results: readonly WriteResult[],
  before: { readonly landed: PartLanded; readonly unheard: boolean } | null = null,
): boolean {
  if (before !== null) {
    const out = [true, ...before.landed.tags, ...before.landed.references];
    if (results.some((result, place) => result.kind === "failed" && out[place] === true)) return before.unheard;
  }
  if (results.some(outcomeUnknown)) return true;
  const others = results.filter((result) => !isLimited(result) && result.kind !== "rejectedByDevice");
  return (
    sealFaultOfResults(others, []).kind === "offline" &&
    results.some((result) => result.kind === "failed" && result.approvalNeverLeft !== true)
  );
}

/**
 * What of a press landed once the post or the reply itself did, by the staged
 * acts' places: true where that tag or citation is out too.
 */
export type PartLanded = {
  readonly tags: readonly boolean[];
  readonly references: readonly boolean[];
};

/**
 * What landed of a batch that did not all go through (NetworkError.md:81;
 * SealFaultBug.md:61; ReplySeal.md:53). `results` stand in relay order: the
 * minting record first, then the tags, then the citations, each as they were
 * staged (api-spec.md; `crates/api` `prepare_post`). Null where the post or
 * the reply itself did not land, whatever else did (SealFaultBug.md:73), and
 * where the batch is not the one these counts name.
 *
 * `before` is what an earlier press OF THE SAME BATCH was read to have landed.
 * It stands in only for a write that got no answer this time (`failed`): an
 * answer, whatever it says, is newer than what is remembered, so a post since
 * expired is never read as landed.
 */
export function partLandedOf(
  results: readonly WriteResult[],
  tags: number,
  references: number,
  before: PartLanded | null = null,
): PartLanded | null {
  if (results.length !== 1 + tags + references) return before;
  const known = before === null ? [] : [true, ...before.tags, ...before.references];
  const landed = results.map(
    (result, index) => result.kind === "done" || (result.kind === "failed" && known[index] === true),
  );
  if (landed[0] !== true) return null;
  // Every write out is no part: what the last press read stands until the
  // batch itself answers whole.
  if (landed.every(Boolean)) return before;
  return { tags: landed.slice(1, 1 + tags), references: landed.slice(1 + tags) };
}

/**
 * `partLandedOf`, for a batch whose post or reply was read as out before: only
 * its own expiry says that it is out no more (NetworkError.md:89), and any other
 * answer about it says nothing of what landed. What the rest answered is taken
 * as it came.
 */
export function partStandingOf(
  results: readonly WriteResult[],
  tags: number,
  references: number,
  before: PartLanded | null,
): PartLanded | null {
  const [first, ...rest] = results;
  if (before === null || first === undefined || isExpired(first)) return partLandedOf(results, tags, references, before);
  return partLandedOf([{ kind: "done", id: first.id, state: "RELAYING" }, ...rest], tags, references, before);
}

/**
 * What is known of a batch whose post or reply was read as out. The two are
 * apart: that it was out keeps every later press from preparing, whatever
 * became of it, and `expired`, that it was last read as expired, keeps the
 * seal from ever showing it as landed again.
 */
export type WasOut<Reading> = { readonly batch: string; readonly reading: Reading; readonly expired: boolean };

/**
 * Whether nothing of a batch is left to sign after a press: every write is out
 * or expired, and at least one expired (`faultReading` leaves an expiry out
 * beside anything else). Only its did-not-land cards are left to say.
 */
export function restOver(results: readonly WriteResult[]): boolean {
  if (expiredWhole(results)) return true;
  const read = faultReading(results);
  return read.length < results.length && read.every((result) => result.kind === "done");
}

/** One batch of staged writes, named by the writes themselves: a fresh prepare is another batch. */
export function batchOf(writes: readonly string[]): string {
  return writes.join(" ");
}

/** How many of the staged acts are still to be signed. */
export function restOf(landed: PartLanded): number {
  return unlandedOf(landed.tags) + unlandedOf(landed.references);
}

/** How many acts of one row did not land. */
export function unlandedOf(acts: readonly boolean[]): number {
  return acts.filter((landed) => !landed).length;
}

/**
 * One row's count slot: every act out reads `Landed`, otherwise the slot
 * counts what is left of the row. A ROW LANDED IN PART HAS NO DRAWN STATE (it
 * is with design); this is the one place that reads it, and it never claims
 * more landed than did.
 */
export function slotOf(acts: readonly boolean[] | undefined, count: number): { count: number; landed: boolean } {
  if (acts === undefined) return { count, landed: false };
  const left = unlandedOf(acts);
  return { count: left, landed: left === 0 };
}

/** The bug notice's fact once part of the press landed: nothing is said of what was signed (SealFaultBug.md:61). */
export const PART_LANDED_BUG_FACT = "That's a fault on our side, not yours. Telling us helps us fix it.";

/**
 * A read the commit waits on, not answered with what it needed: an answered
 * whole-act fault is `notThrough`, the attempt limit its own line
 * (NetworkError.md:91), anything else the no-answer line.
 */
export function sealFaultOfOutcome(outcome: Outcome<unknown>): SealFault {
  if (hasCode(outcome, "RATE_LIMITED")) return { kind: "limited" };
  const line = outcomeFaultLine(outcome);
  return line === null ? { kind: "offline" } : { kind: "notThrough", line };
}
