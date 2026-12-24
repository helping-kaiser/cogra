// What an edit reads of its own signing beyond the refusal codes: whether the
// batch's record was dropped for an edit prepared somewhere else, whether an
// approval got no word back, and which citation an act was refused for. The
// two editors share it (`post-edit-route.tsx`, `comment-editor.tsx`).

import type { StagedWriteView } from "@/lib/api/writes-api";
import { fromBase64 } from "@/lib/crypto/bytes";
import { decodeProposal } from "@/lib/crypto/wire";
import { readFates, type WriteFate } from "@/lib/didnt-sign/rows";
import type { ReferenceDraft } from "@/lib/references/draft";
import type { WriteResult } from "@/lib/signing/write-signer";

/** What the batch's writes are, remembered beside its `SigningAttempt`. */
export type EditActs = {
  /** The edit record's staged write; null where the batch holds none. */
  readonly record: string | null;
  /** The citation each citation act names, by its staged write's id. */
  readonly cited: ReadonlyMap<string, ReferenceDraft>;
};

/** The node an edit is of, or null for a write that is no edit: a first version asserts no parent. */
function editOf(write: StagedWriteView): string | null {
  try {
    const { body } = decodeProposal(fromBase64(write.canonicalProposal));
    return body.assertedParents.length === 0 ? null : `${body.family} ${body.target.toString()}`;
  } catch {
    return null;
  }
}

/**
 * Whether the server dropped this edit because the same post's or comment's
 * edit was prepared somewhere else (EditCompose.md:173, CommentEdit.md:183):
 * a newer prepare expires the unsigned one before it (postgres-store
 * staged.rs `supersede_unsigned_on`), so the account's writes, newest first,
 * hold an edit of the same node that is not this batch's, ahead of the
 * batch's own expired record. An edit that expired alone has nothing ahead.
 */
export function editedElsewhere(
  record: string,
  batch: readonly string[],
  newestFirst: readonly StagedWriteView[],
): boolean {
  const at = newestFirst.findIndex((write) => write.id === record);
  const mine = newestFirst[at];
  if (mine === undefined || mine.state !== "EXPIRED") return false;
  const node = editOf(mine);
  return (
    node !== null &&
    newestFirst.slice(0, at).some((write) => !batch.includes(write.id) && editOf(write) === node)
  );
}

function refusedWith(result: WriteResult, codes: readonly string[]): boolean {
  return result.kind === "refused" && result.errors.some((error) => codes.includes(error.code));
}

/** Whether a signing answered that the edit record is gone unsigned. */
export function recordExpired(results: readonly WriteResult[], record: string | null): boolean {
  return results.some((result) => result.id === record && refusedWith(result, ["STAGED_WRITE_EXPIRED"]));
}

/** The citations whose acts a signing refused as gone: over a dead target, or merely expired. */
export function refusedCitations(
  results: readonly WriteResult[],
  cited: EditActs["cited"],
): readonly ReferenceDraft[] {
  return results.flatMap((result) => {
    const citation = cited.get(result.id);
    return citation !== undefined && refusedWith(result, ["STAGED_WRITE_EXPIRED", "NOT_FOUND"]) ? [citation] : [];
  });
}

/**
 * What became of a batch's approval where the signing does not say
 * (NetworkError.md:11, the third state): the host's own unknown is no word
 * back; a write with no answer at all is asked after once, since the signer
 * does not say which leg went unanswered. `notSent` is that answer when it
 * shows no approval out, as an expired write is; `unknown` where the results
 * and the server say neither.
 */
export async function approvalReading(
  results: readonly WriteResult[],
  read: (id: string) => Promise<WriteFate>,
): Promise<"noWordBack" | "taken" | "notSent" | "unknown"> {
  if (results.some((result) => refusedWith(result, ["APPROVAL_OUTCOME_UNKNOWN"]))) return "noWordBack";
  const unanswered = results.filter((result) => result.kind === "failed").map((result) => result.id);
  if (unanswered.length === 0) {
    return results.some((result) => refusedWith(result, ["STAGED_WRITE_EXPIRED"])) ? "notSent" : "unknown";
  }
  const fates = await readFates(read, unanswered);
  if (fates.some((fate) => fate === "unconfirmed")) return "noWordBack";
  if (fates.some((fate) => fate === "unknown")) return "unknown";
  const whole = results.every((result) => result.kind === "done" || result.kind === "failed");
  return whole && fates.every((fate) => fate === "taken") ? "taken" : "notSent";
}
