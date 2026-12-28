// A STANDING CITATION'S TARGET CARRIES ITS REMOVAL (design/backlog.md item
// 136: "a standing citation's `ReferenceClaim` has to say its target was
// removed and carry the removal mark"). No contract change was needed —
// `removal` is on Post and Comment — so what keeps the mark reaching every row
// is the selection itself: `ReferenceClaimFields` reads it on both content
// branches of the target union, and every document reading a citation list
// spreads that fragment.

import { Kind, visit, type DocumentNode, type SelectionSetNode } from "graphql";
import { describe, expect, it } from "vitest";

import { CitingRecordsDocument, ReferenceClaimFieldsFragmentDoc } from "@/__generated__/graphql";

function branchSelects(document: DocumentNode, typename: string, field: string): boolean {
  let target: SelectionSetNode | undefined;
  visit(document, {
    Field(node) {
      if (node.name.value === "target" && target === undefined) target = node.selectionSet;
    },
  });
  const branch = target?.selections.find(
    (selection) =>
      selection.kind === Kind.INLINE_FRAGMENT && selection.typeCondition?.name.value === typename,
  );
  return (
    branch?.kind === Kind.INLINE_FRAGMENT &&
    branch.selectionSet.selections.some(
      (selection) => selection.kind === Kind.FIELD && selection.name.value === field,
    )
  );
}

describe("a citation's target as ReferenceClaimFields reads it", () => {
  it.each(["Post", "Comment"])("selects a %s target's removal", (typename) => {
    expect(branchSelects(ReferenceClaimFieldsFragmentDoc as DocumentNode, typename, "removal")).toBe(true);
  });

  // RefsSheet.md:29, :33: a comment's row opens its thread, landed on it. The
  // thread's post is the comment's own field, at any depth of reply.
  it("selects the post a Comment target's thread hangs under", () => {
    expect(branchSelects(ReferenceClaimFieldsFragmentDoc as DocumentNode, "Comment", "post")).toBe(true);
  });

  // CitedBy.md:21, :25, the same from the other end.
  it("selects it for a citing comment too", () => {
    expect(branchSelects(CitingRecordsDocument as DocumentNode, "Comment", "post")).toBe(true);
  });
});
