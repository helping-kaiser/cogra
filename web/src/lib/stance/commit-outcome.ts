// What a stance's signing did, for every seam that signs one: the pads and the
// kept picks (`apollo-stance-data.ts`) and the approval, whose vouch is an
// Opinion too (`invites/approval-stance-data.ts`).

import { failed, refused, success, type Outcome } from "@/lib/api/outcome";
import { firstIncomplete, type AskedAgain } from "@/lib/compose/same-signing";
import { DeviceRefusalError } from "@/lib/signing/device-refusal";
import type { WriteResult } from "@/lib/signing/write-signer";
import type { StanceCommit } from "./stance-data";

/** What a batch's results say the gesture did. */
export function commitOutcomeOf(results: readonly WriteResult[]): Outcome<StanceCommit> {
  // An expiry beside a write still undecided is not the batch's answer
  // (same-signing.ts `faultReading`): the undecided write's is.
  const incomplete = firstIncomplete(results);
  // A REFUSAL KEEPS ITS CODES. The write rule's is a notice and not a
  // fault (PadWriteRule.md, RowWriteRule.md): the control says `You can't
  // sign right now` with no Retry, which it can only do if the refusal
  // reaches it as one rather than as a generic failure.
  if (incomplete !== undefined && incomplete.kind === "refused") {
    return refused(incomplete.errors);
  }
  // A FAILED LEG KEEPS ITS CAUSE: an INTERNAL the server answered is read as
  // an answer, never as no answer (NetworkError.md:13).
  if (incomplete !== undefined && incomplete.kind === "failed") return failed(incomplete.cause);
  if (incomplete !== undefined && incomplete.kind === "rejectedByDevice") {
    return failed(new DeviceRefusalError(incomplete.reason));
  }
  if (incomplete !== undefined) {
    return failed(new Error(`staged write ${incomplete.id} did not complete: ${incomplete.kind}`));
  }
  return success({ records: results.length });
}

/** An earlier attempt whose state read did not answer: that read's own fault stands, nothing was signed. */
export function unreadOutcome(asked: Extract<AskedAgain, { kind: "unread" }>): Outcome<never> {
  return asked.outcome.kind === "refused"
    ? refused(asked.outcome.errors)
    : failed(asked.outcome.kind === "failed" ? asked.outcome.cause : undefined);
}
