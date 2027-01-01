// What an edit stands on once a part of it landed (CommentEdit.md:227-243):
// what is left is exactly the rest, and nothing the reader changed meanwhile,
// nor anything another device landed, is lost or signed twice.

import { describe, expect, it } from "vitest";

import { newReferenceDraft, referenceChanges, withAddedPick, type ReferenceDraft } from "@/lib/references/draft";
import { newTagDraft, tagChanges } from "@/lib/topics/draft";
import { landedOn, landedRow, recordFields, restOn, takenBack, type BatchAct, type EditStand } from "./edit-part";

const fields = { draft: "The headland.", gallery: [], sensitive: false, sensitiveReason: "" };

function edit(over: Partial<EditStand> = {}): EditStand {
  return {
    ...fields,
    recordBase: fields,
    recordStaged: false,
    loadedTags: [],
    tags: [],
    loadedReferences: [],
    references: [],
    standing: 0,
    ...over,
  };
}

function cited(id: string, raw = 0.1, withdrawalCost = 1): ReferenceDraft {
  const reads = Math.min(raw, 1);
  return {
    ...newReferenceDraft(id, { kind: "Post", label: id, href: `/posts/${id}` }),
    relevance: reads,
    support: reads,
    rawRelevance: raw,
    rawSupport: raw,
    withdrawalCost,
  };
}

/** The acts the edit as it stands would sign, each as its own batch's. */
function actsOf(one: EditStand): BatchAct[] {
  return [
    ...(one.recordStaged
      ? [{ kind: "record" as const, writes: ["w-edit"], sent: recordFields(one), before: one.recordBase }]
      : []),
    ...tagChanges(one.loadedTags, one.tags).map((change) => ({
      kind: "tag" as const,
      writes: [`w-${change.tag.name}`],
      change,
      was: one.loadedTags.find((tag) => tag.name === change.tag.name),
    })),
    ...referenceChanges(one.loadedReferences, one.references).map((change) => ({
      kind: "citation" as const,
      writes: [`w-${change.reference.targetId}`],
      change,
      was: one.loadedReferences.find((reference) => reference.targetId === change.reference.targetId),
    })),
  ];
}
const only = (one: EditStand): BatchAct => {
  const acts = actsOf(one);
  expect(acts).toHaveLength(1);
  return acts[0]!;
};

const saltmaps = newTagDraft("saltmaps");
const coastroad = newTagDraft("coastroad");

const EACH_ACT: readonly (readonly [string, EditStand])[] = [
  ["the record", edit({ draft: "The far headland.", recordStaged: true })],
  ["an added tag", edit({ tags: [saltmaps] })],
  ["a revised tag", edit({ loadedTags: [saltmaps], tags: [{ ...saltmaps, relevance: 0.5 }] })],
  ["a withdrawn tag", edit({ loadedTags: [saltmaps] })],
  ["an added citation", edit({ references: [cited("a")] })],
  [
    "a revised citation",
    edit({
      loadedReferences: [cited("a", 0.9)],
      references: [withAddedPick(cited("a", 0.9), { pDirected: 0.5, pInterest: -0.2 })],
    }),
  ],
  ["a withdrawn citation", edit({ loadedReferences: [cited("a", 1.5, 2)] })],
];

describe("an act that landed", () => {
  it.each(EACH_ACT)("%s is no change any more", (_name, one) => {
    expect(actsOf(landedOn(one, only(one)))).toEqual([]);
  });

  it.each(EACH_ACT)("%s found never landed is the same change again", (_name, one) => {
    const act = only(one);
    expect(actsOf(takenBack(landedOn(one, act), act))).toEqual([act]);
  });

  it("leaves a word typed since as a change against what landed", () => {
    const pressed = edit({ draft: "The far headland.", recordStaged: true });
    const since = { ...pressed, draft: "Third words." };
    const now = landedOn(since, only(pressed));
    expect(now.recordStaged).toBe(true);
    expect(now.recordBase.draft).toBe("The far headland.");
  });

  it("reads a tag taken off since as a withdrawal", () => {
    const pressed = edit({ tags: [saltmaps] });
    const now = landedOn({ ...pressed, tags: [] }, only(pressed));
    expect(tagChanges(now.loadedTags, now.tags)).toEqual([{ kind: "untag", tag: saltmaps }]);
  });

  it("signs only the difference for a citation set again since", () => {
    const pressed = edit({ references: [cited("a", 0.1)] });
    const now = landedOn({ ...pressed, references: [cited("a", 0.4)] }, only(pressed));
    const [change] = referenceChanges(now.loadedReferences, now.references);
    expect(change).toMatchObject({ kind: "reference", reference: { relevance: 0.3, support: 0.3 } });
  });

  it("names its row by what it was", () => {
    expect(EACH_ACT.map(([, one]) => landedRow(only(one)).kind)).toEqual([
      "edit",
      "tagsAdded",
      "tagsRevised",
      "tagsWithdrawn",
      "citationsAdded",
      "citationsRevised",
      "citationsWithdrawn",
    ]);
  });
});

describe("the rest on the comment read again", () => {
  const fresh = { fields, tags: [], references: [] };

  it("changes nothing where the reader changed nothing", () => {
    const now = restOn(edit({ loadedTags: [saltmaps], tags: [saltmaps] }), {
      fields: { ...fields, draft: "Another device's words." },
      tags: [saltmaps, coastroad],
      references: [cited("a")],
    });
    expect(actsOf(now)).toEqual([]);
    expect(now.draft).toBe("Another device's words.");
    expect(now.tags).toEqual([saltmaps, coastroad]);
  });

  it("keeps the reader's own words and takes the mark it did not touch", () => {
    const now = restOn(edit({ draft: "Mine.", recordStaged: true }), {
      ...fresh,
      fields: { ...fields, draft: "Theirs.", sensitive: true, sensitiveReason: "heights" },
    });
    expect(now).toMatchObject({ draft: "Mine.", sensitive: true, sensitiveReason: "heights", recordStaged: true });
  });

  it("puts an added and a withdrawn tag on what stands now", () => {
    const now = restOn(edit({ loadedTags: [coastroad], tags: [saltmaps] }), { ...fresh, tags: [coastroad] });
    expect(tagChanges(now.loadedTags, now.tags).map((change) => [change.kind, change.tag.name])).toEqual([
      ["tag", "saltmaps"],
      ["untag", "coastroad"],
    ]);
  });

  it("never cites twice what stands already", () => {
    const now = restOn(edit({ references: [cited("a")] }), { ...fresh, references: [cited("a")] });
    expect(referenceChanges(now.loadedReferences, now.references)).toEqual([]);
  });

  it("reckons a withdrawal from the citation as it stands now", () => {
    const now = restOn(edit({ loadedReferences: [cited("a", 1.5, 2)] }), { ...fresh, references: [cited("a", 0.5)] });
    expect(referenceChanges(now.loadedReferences, now.references)).toEqual([
      { kind: "withdraw", reference: cited("a", 0.5) },
    ]);
  });

  it("keeps a revision's own pick", () => {
    const pick = { pDirected: 0.2, pInterest: 0.1 };
    const now = restOn(edit({ loadedReferences: [cited("a")], references: [withAddedPick(cited("a"), pick)] }), {
      ...fresh,
      references: [cited("a", 0.3)],
    });
    expect(now.references[0]?.added).toEqual(pick);
  });

  it("closes an open pair only where the rows moved", () => {
    const one = edit({ loadedTags: [saltmaps], tags: [saltmaps] });
    expect(restOn(one, { ...fresh, tags: [saltmaps] }).standing).toBe(0);
    expect(restOn(one, { ...fresh, tags: [saltmaps, coastroad] }).standing).toBe(1);
  });
});
