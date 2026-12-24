// Which staged citation names a post or comment that never landed
// (EditCompose.md:139, CommentEdit.md:149, SealFaultRow.md).
//
// THE SERVER'S CODES DO NOT SAY IT. It refuses such a target BAD_INPUT at
// `target` (crates/api references.rs), the code and field a topic target, a
// citation of oneself and the bundle's cap share, and it drops an act already
// staged over one STAGED_WRITE_EXPIRED, as it drops any expired act. What does
// say it is the target itself: a post or comment that landed keeps answering,
// removed or not, and one that never landed is deleted as it expires, so
// `nodes(ids)` serves null for it (api-spec.md). A citation was picked from
// something that answered, so an id nothing answers for any more never landed.

import { UnresolvedNode, type GraphIds } from "@/lib/api/graph-ids-api";
import { pathIndex } from "@/lib/api/field-errors";
import type { Outcome, UserError } from "@/lib/api/outcome";
import type { ReferenceDraft } from "@/lib/references/draft";

/**
 * The staged citation a graph-id read did not resolve, or null: a read that
 * failed any other way says nothing of a citation, and a person or a target of
 * no known class has no line of its own.
 */
export function unlandedCitation(
  read: Outcome<GraphIds>,
  cited: readonly ReferenceDraft[],
): string | null {
  if (read.kind !== "failed" || !(read.cause instanceof UnresolvedNode)) return null;
  const { nodeId } = read.cause;
  const citation = cited.find((reference) => reference.targetId === nodeId);
  const kind = citation?.target.kind;
  return kind === "Post" || kind === "Comment" ? nodeId : null;
}

/** The citations a creation's prepare refused at their target (`references.<index>.target`). */
export function refusedTargets(
  errors: readonly UserError[],
  references: readonly ReferenceDraft[],
): readonly ReferenceDraft[] {
  return errors.flatMap((error) => {
    const index = pathIndex(error.field, "references");
    const reference = index === null ? undefined : references[index];
    const onTarget = error.code === "BAD_INPUT" && error.field?.length === 3 && error.field[2] === "target";
    return onTarget && reference !== undefined ? [reference] : [];
  });
}

/** Asks the server which of these refused citations is dead; null while none is known to be. */
export async function askUnlandedCitation(
  read: (ids: readonly string[]) => Promise<Outcome<GraphIds>>,
  refused: readonly ReferenceDraft[],
): Promise<string | null> {
  if (refused.length === 0) return null;
  return unlandedCitation(await read(refused.map((reference) => reference.targetId)), refused);
}
