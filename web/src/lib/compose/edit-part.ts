// AN EDIT OF WHICH A PART LANDED (CommentEdit.md:227-243, :251-257): which
// act of the batch each staged write is, and what the edit stands on once some
// of them are out.
//
// THE BASELINE MOVES, NOTHING IS MARKED. Every count, row, `Withdrawn:` line
// and prepare of an edit is read off what it arrived with against what it now
// holds (`edit-batch.ts`). So a landed act moves the edit's baseline onto what
// landed (`landedOn`), and what is left is then exactly the rest, everywhere
// at once: a landed act is no longer a change, so none is prepared for it.
//
// THREE MOVES, each over the edit as it stands when React applies it:
// - `landedOn`: an act is out. What the reader has changed since its press
//   stays theirs and is a change against what landed.
// - `takenBack`: an act the server had taken never landed after all. It is a
//   change again, so it is counted and not lost without a word.
// - `restOn`: what landed has settled and the comment was read again. The
//   reader's own changes are put on THAT comment, so an act of another device
//   is never read as something this edit takes back (CommentEdit.md:241).

import { exactSum } from "@/lib/stance/exact";
import { clampPair, ORIGIN, samePair, type StancePair } from "@/lib/stance/model";
import { referenceChanges, withAddedPick, type ReferenceChange, type ReferenceDraft } from "@/lib/references/draft";
import { tagChanges, type TagChange, type TagDraft } from "@/lib/topics/draft";
import { editClaims, type EditGallery } from "./comment-edit";
import { referenceActKind, tagActKind, hashtag, wordsName, type LandedAct } from "./edit-batch";

/** The fields an edit's own record carries. */
export type RecordFields = {
  readonly draft: string;
  readonly gallery: EditGallery;
  readonly sensitive: boolean;
  readonly sensitiveReason: string;
};

/** What an edit holds, against what it stands on. */
export type EditStand = RecordFields & {
  /** What the record's fields read on the comment the edit stands on. */
  readonly recordBase: RecordFields;
  readonly recordStaged: boolean;
  readonly loadedTags: readonly TagDraft[];
  readonly tags: readonly TagDraft[];
  readonly loadedReferences: readonly ReferenceDraft[];
  readonly references: readonly ReferenceDraft[];
  /** Grows where `restOn` moved a row, so a sheet opened on one closes rather than set another. */
  readonly standing: number;
};

/** One act of a signed batch, and the staged writes it is made of: a citation's withdrawal is several. */
export type BatchAct = { readonly writes: readonly string[] } & (
  | { readonly kind: "record"; readonly sent: RecordFields; readonly before: RecordFields }
  | { readonly kind: "tag"; readonly change: TagChange; readonly was: TagDraft | undefined }
  | { readonly kind: "citation"; readonly change: ReferenceChange; readonly was: ReferenceDraft | undefined }
);

/** The comment as it was read once what landed had settled. */
export type FreshStand = {
  readonly fields: RecordFields;
  readonly tags: readonly TagDraft[];
  readonly references: readonly ReferenceDraft[];
};

export function recordFields(edit: RecordFields): RecordFields {
  const { draft, gallery, sensitive, sensitiveReason } = edit;
  return { draft, gallery, sensitive, sensitiveReason };
}

/** The same gallery as the record re-states it; one with an upload still out equals none but itself. */
function sameGallery(a: EditGallery, b: EditGallery): boolean {
  if (a === b) return true;
  const claims = editClaims(a);
  return claims !== null && JSON.stringify(claims) === JSON.stringify(editClaims(b));
}

function sameFields(a: RecordFields, b: RecordFields): boolean {
  return (
    a.draft === b.draft &&
    a.sensitive === b.sensitive &&
    a.sensitiveReason === b.sensitiveReason &&
    sameGallery(a.gallery, b.gallery)
  );
}

/** `list` with `item` in the place of the one it replaces, or last. */
function put<T>(list: readonly T[], item: T, same: (one: T) => boolean): readonly T[] {
  return list.some(same) ? list.map((one) => (same(one) ? item : one)) : [...list, item];
}

const pairOf = (reference: ReferenceDraft): StancePair => ({
  pDirected: reference.relevance,
  pInterest: reference.support,
});

/** A citation that stands nowhere yet: its pair is the whole of its one record. */
function asNew(reference: ReferenceDraft, pair: StancePair = pairOf(reference)): ReferenceDraft {
  const { targetId, target } = reference;
  return {
    targetId,
    target,
    relevance: pair.pDirected,
    support: pair.pInterest,
    withdrawalCost: 1,
    rawRelevance: pair.pDirected,
    rawSupport: pair.pInterest,
  };
}

/** The citation as it stands once `change` landed over `was`; its next read says the same. */
function standingAfter(change: ReferenceChange, was: ReferenceDraft | undefined): ReferenceDraft {
  if (was === undefined) return asNew(change.reference);
  const pick = pairOf(change.reference);
  const { relevance, support } = withAddedPick(was, pick);
  const rawRelevance = exactSum([was.rawRelevance, pick.pDirected]);
  const rawSupport = exactSum([was.rawSupport, pick.pInterest]);
  const withdrawalCost = Math.max(1, Math.ceil(Math.abs(rawRelevance)), Math.ceil(Math.abs(rawSupport)));
  return { ...was, relevance, support, rawRelevance, rawSupport, withdrawalCost };
}

/**
 * `standing` revised so that it reads `pair`, by the one record that takes it
 * there: a citation's records are summed, so the reader's own pick over what
 * stood before would land beside what has landed since.
 */
function towards(standing: ReferenceDraft, pair: StancePair): ReferenceDraft {
  if (samePair(pairOf(standing), pair)) return standing;
  const pick = clampPair({
    pDirected: exactSum([pair.pDirected, -standing.rawRelevance]),
    pInterest: exactSum([pair.pInterest, -standing.rawSupport]),
  });
  return samePair(pick, ORIGIN) ? standing : withAddedPick(standing, pick);
}

/** What the reader reads of a citation the edit holds: a standing one not revised reads as it stands. */
function readingOf(reference: ReferenceDraft, standing: ReferenceDraft | undefined): StancePair {
  return pairOf(standing === undefined || reference.added !== undefined ? reference : standing);
}

const named = (name: string) => (tag: TagDraft) => tag.name === name;
const cites = (targetId: string) => (reference: ReferenceDraft) => reference.targetId === targetId;

/** The held citation at `targetId`, put as `to` says, where the edit still holds one. */
function held(
  references: readonly ReferenceDraft[],
  targetId: string,
  to: (reference: ReferenceDraft) => ReferenceDraft,
): readonly ReferenceDraft[] {
  return references.map((reference) => (reference.targetId === targetId ? to(reference) : reference));
}

/** The edit once `act` is out. */
export function landedOn<T extends EditStand>(edit: T, act: BatchAct): T {
  if (act.kind === "record") {
    return { ...edit, recordBase: act.sent, recordStaged: !sameFields(edit, act.sent) };
  }
  if (act.kind === "tag") {
    const { tag, kind } = act.change;
    const same = named(tag.name);
    return {
      ...edit,
      loadedTags: kind === "tag" ? put(edit.loadedTags, tag, same) : edit.loadedTags.filter((one) => !same(one)),
    };
  }
  const { targetId } = act.change.reference;
  const before = edit.loadedReferences.find(cites(targetId));
  if (act.change.kind === "withdraw") {
    return {
      ...edit,
      loadedReferences: edit.loadedReferences.filter((one) => one.targetId !== targetId),
      references: held(edit.references, targetId, (one) => asNew(one, readingOf(one, before))),
    };
  }
  const after = standingAfter(act.change, before);
  return {
    ...edit,
    loadedReferences: put(edit.loadedReferences, after, cites(targetId)),
    references: held(edit.references, targetId, (one) => towards(after, readingOf(one, before))),
  };
}

/** The edit once the server says that `act`, taken before, never landed. */
export function takenBack<T extends EditStand>(edit: T, act: BatchAct): T {
  if (act.kind === "record") return { ...edit, recordBase: act.before, recordStaged: true };
  if (act.kind === "tag") {
    const same = named(act.change.tag.name);
    return {
      ...edit,
      loadedTags:
        act.was === undefined ? edit.loadedTags.filter((one) => !same(one)) : put(edit.loadedTags, act.was, same),
    };
  }
  const { change, was } = act;
  const { targetId } = change.reference;
  const before = edit.loadedReferences.find(cites(targetId));
  const unchanged = (one: ReferenceDraft) =>
    change.kind === "reference" && samePair(readingOf(one, before), pairOf(standingAfter(change, was)));
  return {
    ...edit,
    loadedReferences:
      was === undefined
        ? edit.loadedReferences.filter((one) => one.targetId !== targetId)
        : put(edit.loadedReferences, was, cites(targetId)),
    references: held(edit.references, targetId, (one) => {
      if (was === undefined) return asNew(one, readingOf(one, before));
      // The pick itself where nothing was changed since: the clip may have hidden a part of it.
      return unchanged(one) ? withAddedPick(was, pairOf(change.reference)) : towards(was, readingOf(one, before));
    }),
  };
}

/** `merged` in the order the edit holds its rows, what is new to it last. */
function inOrder<T>(edit: readonly T[], merged: ReadonlyMap<string, T>, key: (one: T) => string): readonly T[] {
  const mine = edit.map(key).filter((name) => merged.has(name));
  const known = new Set(mine);
  return [...mine, ...[...merged.keys()].filter((name) => !known.has(name))].map((name) => merged.get(name)!);
}

/** The reader's own changes, put on the comment as it was read again. */
export function restOn<T extends EditStand>(edit: T, fresh: FreshStand): T {
  const { recordBase: base, recordStaged } = edit;
  const holds = recordFields(edit);
  const mine = <K extends "draft" | "sensitive" | "sensitiveReason">(field: K): RecordFields[K] =>
    recordStaged && holds[field] !== base[field] ? holds[field] : fresh.fields[field];

  const tags = new Map(fresh.tags.map((tag) => [tag.name, tag]));
  for (const change of tagChanges(edit.loadedTags, edit.tags)) {
    if (change.kind === "tag") tags.set(change.tag.name, change.tag);
    else tags.delete(change.tag.name);
  }

  const references = new Map(fresh.references.map((reference) => [reference.targetId, reference]));
  for (const change of referenceChanges(edit.loadedReferences, edit.references)) {
    const { targetId } = change.reference;
    const stands = references.get(targetId);
    const isNew = !edit.loadedReferences.some(cites(targetId));
    if (change.kind === "withdraw") references.delete(targetId);
    else if (stands === undefined) references.set(targetId, asNew(change.reference));
    else {
      const pair = pairOf(change.reference);
      references.set(targetId, isNew ? towards(stands, pair) : withAddedPick(stands, pair));
    }
  }

  const next = {
    draft: mine("draft"),
    gallery: recordStaged && !sameGallery(edit.gallery, base.gallery) ? edit.gallery : fresh.fields.gallery,
    sensitive: mine("sensitive"),
    sensitiveReason: mine("sensitiveReason"),
    recordBase: fresh.fields,
    loadedTags: fresh.tags,
    tags: inOrder(edit.tags, tags, (tag) => tag.name),
    loadedReferences: fresh.references,
    references: inOrder(edit.references, references, (reference) => reference.targetId),
  };
  const rows = (one: Pick<EditStand, "tags" | "references" | "loadedReferences">) =>
    JSON.stringify([
      one.tags.map((tag) => tag.name),
      one.references.map((reference) => reference.targetId),
      one.loadedReferences.map((reference) => [reference.targetId, reference.rawRelevance, reference.rawSupport]),
    ]);
  return {
    ...edit,
    ...next,
    // Typed back to what landed, it is no change to sign again, as in `landedOn`.
    recordStaged: recordStaged && !sameFields(next, fresh.fields),
    standing: rows(next) === rows(edit) ? edit.standing : edit.standing + 1,
  };
}

/** The row a landed act keeps on the acts sheet (CommentEdit.md:235). */
export function landedRow(act: BatchAct): LandedAct {
  if (act.kind === "record") return { kind: "edit", name: wordsName(act.sent.draft) ?? "Your comment" };
  if (act.kind === "tag") {
    return { kind: tagActKind(act.change, act.was !== undefined), name: hashtag(act.change.tag.name) };
  }
  return {
    kind: referenceActKind(act.change, act.was !== undefined),
    name: act.change.reference.target.label,
  };
}
