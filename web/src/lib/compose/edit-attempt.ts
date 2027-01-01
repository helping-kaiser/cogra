// What an edit reads of its own signing beyond the refusal codes: whether the
// batch's record was dropped for an edit prepared somewhere else, whether an
// approval got no word back, and which citation an act was refused for. The
// two editors share it (`post-edit-route.tsx`, `comment-editor.tsx`).

import type { StagedWriteView } from "@/lib/api/writes-api";
import { fromBase64 } from "@/lib/crypto/bytes";
import { decodeProposal } from "@/lib/crypto/wire";
import { sealFaultOfResults } from "@/lib/compose/seal-fault";
import { readFates, type WriteFate } from "@/lib/didnt-sign/rows";
import { expiredWhole, type SigningAttempt } from "@/lib/compose/same-signing";
import { bestEffort } from "@/lib/report-fault";
import type { BatchAct } from "@/lib/compose/edit-part";
import type { ReferenceDraft } from "@/lib/references/draft";
import type { WriteResult } from "@/lib/signing/write-signer";

/** What the batch's writes are, remembered beside its `SigningAttempt`. */
export type EditActs = {
  /** The edit record's staged write; null where the batch holds none. */
  readonly record: string | null;
  /** The citation each citation act names, by its staged write's id. */
  readonly cited: ReadonlyMap<string, ReferenceDraft>;
};

/**
 * Lets go of a signing whose edit is discarded, as a retire does: this device
 * drops what it kept to finish each write with, so the feed's Resume, which
 * signs whatever is still kept, never signs a discarded edit. A write whose
 * approval already went out is beyond this; the server holds that one.
 */
export async function letGoOf(attempt: SigningAttempt, clear: (id: string) => Promise<void>): Promise<void> {
  for (const id of attempt.writes) {
    await bestEffort("edit: letting go of a discarded edit", () => clear(id));
  }
}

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
 * The tags picked in this edit that a signing answered as never landed, by
 * their staged writes: what reads `This tag didn't land.` (CommentEdit.md:227,
 * :251). A tag that stood before is no pick to remove, so it is not among them.
 *
 * With nothing landed (`partOut` false) a batch that expired whole is the
 * signing's own answer (NetworkError.md:89), and an act still undecided keeps
 * the batch to ask again; neither is one tag's.
 */
export function refusedTagNames(
  results: readonly WriteResult[],
  acts: readonly BatchAct[],
  partOut: boolean,
): ReadonlyMap<string, string> {
  const ended = results.every((result) => result.kind === "refused" || result.kind === "rejectedByDevice");
  if (!partOut && (!ended || expiredWhole(results))) return new Map();
  const codes = ["STAGED_WRITE_EXPIRED", "NOT_FOUND", ...(partOut ? ["SIGNATURE_INVALID", "FORBIDDEN"] : [])];
  return new Map(
    results.flatMap((result) => {
      const act = acts.find((one) => one.writes.includes(result.id));
      const added = act?.kind === "tag" && act.was === undefined && act.change.kind === "tag";
      return added && refusedWith(result, codes) ? [[result.id, act.change.tag.name] as const] : [];
    }),
  );
}

/** Whether a signing of a write got no answer at all, no answered fault among them. */
export function unheardOf(result: WriteResult): boolean {
  return result.kind === "failed" && sealFaultOfResults([result], []).kind === "offline";
}

/**
 * What became of a batch's approval where the signing does not say
 * (NetworkError.md:11, the third state): the host's own unknown is no word
 * back; a write with no answer at all is asked after once, since the signer
 * does not say which leg went unanswered. `notSent` is that answer when it
 * shows no approval out; `unknown` where the server does not say.
 *
 * `standing`: an earlier signing of this batch already got no word back. A
 * refusal of the re-ask then says nothing of that approval, so every write
 * neither taken nor expired is asked after, and only the server's answer for
 * all of them reads `notSent`. An expiry needs no asking: the server never
 * expires a write whose approval may still land (api-spec.md `approveActs`).
 */
export async function approvalReading(
  results: readonly WriteResult[],
  read: (id: string) => Promise<WriteFate>,
  standing: boolean,
): Promise<"noWordBack" | "taken" | "notSent" | "unknown"> {
  if (results.some((result) => refusedWith(result, ["APPROVAL_OUTCOME_UNKNOWN"]))) return "noWordBack";
  const asked = results.filter(
    (result) =>
      result.kind === "failed" ||
      (standing && result.kind !== "done" && !refusedWith(result, ["STAGED_WRITE_EXPIRED"])),
  );
  if (asked.length === 0) return "notSent";
  const fates = await readFates(read, asked.map((result) => result.id));
  if (fates.some((fate) => fate === "unconfirmed")) return "noWordBack";
  if (fates.some((fate) => fate === "unknown")) return "unknown";
  const whole = results.every((result) => result.kind === "done" || asked.includes(result));
  return whole && fates.every((fate) => fate === "taken") ? "taken" : "notSent";
}
