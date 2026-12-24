// THE TAG CARD'S THREE READS OF ONE TAG TAKE ONE VIEW OF IT (api-spec.md
// `Hashtag.taggedContentCount`, `newestUnremovedContent`): the marks' rows, the
// count and the newest unremoved thing each carry the document's own
// `$includePending`. Were one left at its default, the card's numbers would part.

import { Kind, visit, type DocumentNode, type FieldNode } from "graphql";
import { describe, expect, it } from "vitest";

import { FeedCardsDocument, HistoryPageDocument } from "@/__generated__/graphql";

/** Every field of that name the document selects. */
function fields(document: DocumentNode, name: string): FieldNode[] {
  const found: FieldNode[] = [];
  visit(document, {
    Field(node) {
      if (node.name.value === name) found.push(node);
    },
  });
  return found;
}

/** The variable an argument is bound to; null for a literal or an argument not sent. */
function variableOf(field: FieldNode, argument: string): string | null {
  const value = field.arguments?.find(({ name }) => name.value === argument)?.value;
  return value?.kind === Kind.VARIABLE ? value.name.value : null;
}

describe.each([
  ["FeedCards", FeedCardsDocument as DocumentNode],
  ["HistoryPage", HistoryPageDocument as DocumentNode],
])("%s's read of a tag", (_name, document) => {
  it.each(["taggedContent", "taggedContentCount", "newestUnremovedContent"])(
    "hands the document's own includePending to %s",
    (field) => {
      expect(fields(document, field).map((node) => variableOf(node, "includePending"))).toEqual(["includePending"]);
    },
  );
});
