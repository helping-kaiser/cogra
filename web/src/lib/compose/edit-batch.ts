// One edit, one batch — the EditCompose family's shared law
// (design/designs/canonical/behavior/EditComposeUnchanged.md;
// design/readme.md:5564-5578).
//
// THE GUARD IS THE ACTS BATCH, NEVER A BYTE COMPARISON. An edit signs when its
// batch holds an act, and the edit record is one of those acts the moment the
// author first changes a field the record carries — typed into the title, the
// description or the words, moved a picture, flipped the mark. It STAYS staged
// after that, even if the field is typed back to what it was: comparing bytes
// would refuse the author who typed a word and took it back, accept the one
// whose only change is whitespace no record carries, and have to be re-derived
// per platform from the fields rather than read off the acts. The protocol
// accepts a priced no-op edit (crates/api/tests/content_path.rs
// `an_unchanged_post_edit_is_accepted_and_priced`), so signing one is lawful.
//
// Tags and citations are their OWN acts beside the record (D14): each is read
// off what the content arrived with against what the edit now holds, so a pick
// taken back off unstages itself rather than staging a second, cancelling one.
// A citation's withdrawal counts its real counter-records
// (`ReferenceClaim.withdrawalCost`), never one per gesture.
//
// A VIDEO EDIT'S NEW FACE IS NO ROW (EditActs.jsx, round 24): it rides the
// edit record — the contract's `coverMediaId` on the edit — staging it when
// nothing has yet and adding nothing when it is already staged.

import {
  referenceChanges,
  type ReferenceChange,
  type ReferenceDraft,
} from "@/lib/references/draft";
import { tagChanges, type TagChange, type TagDraft } from "@/lib/topics/draft";

/** The kinds an edit stages, in the order the acts card lists them (copy-voice "The edit's acts"). */
export type EditActKind =
  | "edit"
  | "tagsAdded"
  | "tagsWithdrawn"
  | "tagsRevised"
  | "citationsAdded"
  | "citationsRevised"
  | "citationsWithdrawn";

/** One row of the acts card: a kind, what it names, and the records it signs. */
export type EditActRow = {
  readonly kind: EditActKind;
  readonly label: string;
  readonly value: string;
  readonly count: number;
  /** The singular noun the count is heard as — the row's, never its label's. */
  readonly noun: string;
  /** Every act of the row is out: it reads `Landed` and counts nothing (CommentEdit.md:235). */
  readonly landed?: true;
};

/** An act of the edit that landed while the rest did not: the row it is of, and its name there. */
export type LandedAct = { readonly kind: EditActKind; readonly name: string };

const LABELS: Readonly<Record<EditActKind, string>> = {
  edit: "Edit",
  tagsAdded: "Tags added",
  tagsWithdrawn: "Tags withdrawn",
  tagsRevised: "Tags revised",
  citationsAdded: "Citations added",
  citationsRevised: "Citations revised",
  citationsWithdrawn: "Citations withdrawn",
};

const ORDER: readonly EditActKind[] = [
  "edit",
  "tagsAdded",
  "tagsWithdrawn",
  "tagsRevised",
  "citationsAdded",
  "citationsRevised",
  "citationsWithdrawn",
];

const NOUNS: Readonly<Record<EditActKind, string>> = {
  edit: "edit",
  tagsAdded: "tag",
  tagsWithdrawn: "tag",
  tagsRevised: "tag",
  citationsAdded: "citation",
  citationsRevised: "citation",
  citationsWithdrawn: "thing",
};

/** The row a tag's act is of; `stood`: the comment or post carried the tag before. */
export function tagActKind(change: TagChange, stood: boolean): EditActKind {
  if (change.kind === "untag") return "tagsWithdrawn";
  return stood ? "tagsRevised" : "tagsAdded";
}

/** The row a citation's act is of; `stood`: the citation stood before. */
export function referenceActKind(change: ReferenceChange, stood: boolean): EditActKind {
  if (change.kind === "withdraw") return "citationsWithdrawn";
  return stood ? "citationsRevised" : "citationsAdded";
}

export type EditBatchInput = {
  /** Whether the edit record is staged — sticky once a field it carries moved. */
  readonly recordStaged: boolean;
  /** What the record names on its row: the post's title, or its words. */
  readonly recordName: string;
  readonly loadedTags: readonly TagDraft[];
  readonly tags: readonly TagDraft[];
  readonly loadedReferences: readonly ReferenceDraft[];
  readonly references: readonly ReferenceDraft[];
  /** What of the edit landed already, kept on its rows while the rest is left. */
  readonly landed?: readonly LandedAct[];
};

export function hashtag(name: string): string {
  return name.startsWith("#") ? name : `#${name}`;
}

/** More than any one line shows, so a row's own ellipsis is what cuts the name. */
const WORDS_NAME_MAX = 240;

/**
 * What an edit with no title is named by: its words, null where it has none.
 * The rows that show it on one line cut it themselves (DidntSign.jsx, the
 * acts card); words past the cap say they were cut. The feed's did-not-land
 * card wraps its name and takes {@link wordsCardName}.
 */
export function wordsName(words: string): string | null {
  const whole = [...words.trim()];
  if (whole.length === 0) return null;
  return whole.length <= WORDS_NAME_MAX ? whole.join("") : `${whole.slice(0, WORDS_NAME_MAX).join("")}…`;
}

/** What the feed's did-not-land card quotes of those words, inside its sentence. */
const CARD_NAME_MAX = 60;

/** The card's own name for an edit named by its words; undefined where the row's name is it. */
export function wordsCardName(words: string): string | undefined {
  const whole = words.trim();
  return whole.length <= CARD_NAME_MAX ? undefined : whole.slice(0, CARD_NAME_MAX);
}

/** The acts the batch holds, one row per kind present, in the card's order. */
export function editActRows(input: EditBatchInput): readonly EditActRow[] {
  const loadedTagNames = new Set(input.loadedTags.map((tag) => tag.name));
  const loadedRefIds = new Set(input.loadedReferences.map((ref) => ref.targetId));
  const rows = new Map<EditActKind, { names: string[]; count: number; landed: boolean }>();
  const out = new Set<string>();
  const add = (kind: EditActKind, name: string, count: number, landed = false) => {
    const row = rows.get(kind) ?? { names: [], count: 0, landed: true };
    // A name that landed and is changed again is named once.
    if (landed || !out.has(`${kind} ${name}`)) row.names.push(name);
    row.count += count;
    row.landed &&= landed;
    rows.set(kind, row);
  };

  for (const act of input.landed ?? []) {
    const name = `${act.kind} ${act.name}`;
    if (!out.has(name)) add(act.kind, act.name, 0, true);
    out.add(name);
  }
  if (input.recordStaged) add("edit", input.recordName, 1);
  for (const change of tagChanges(input.loadedTags, input.tags)) {
    add(tagActKind(change, loadedTagNames.has(change.tag.name)), hashtag(change.tag.name), 1);
  }
  for (const change of referenceChanges(input.loadedReferences, input.references)) {
    add(
      referenceActKind(change, loadedRefIds.has(change.reference.targetId)),
      change.reference.target.label,
      change.kind === "withdraw" ? change.reference.withdrawalCost : 1,
    );
  }

  return ORDER.flatMap((kind) => {
    const row = rows.get(kind);
    return row === undefined
      ? []
      : [
          {
            kind,
            label: LABELS[kind],
            value: row.names.join(", "),
            count: row.count,
            noun: NOUNS[kind],
            ...(row.landed ? { landed: true as const } : {}),
          },
        ];
  });
}

/** What one signature commits, in records — the footer's and the sheet's one number. */
export function editActCount(rows: readonly EditActRow[]): number {
  return rows.reduce((total, row) => total + row.count, 0);
}

/**
 * The foot's sentence (`ActsFooter.jsx`): `Nothing to sign yet` at zero — and
 * then the line is no control — `You're signing 1 thing`, `You're signing N
 * things`.
 */
export function actsFooterLine(count: number): string {
  if (count === 0) return "Nothing to sign yet";
  return count === 1 ? "You're signing 1 thing" : `You're signing ${count} things`;
}

/** The acts sheet's title (copy-voice "What one signature commits"). */
export function actsSheetTitle(count: number): string {
  return count === 1 ? "1 thing, signed" : `${count} things, signed together`;
}

/** The tags the edit withdrew — each a `Withdrawn:` line with its `Undo`. */
export function withdrawnTags(
  loaded: readonly TagDraft[],
  tags: readonly TagDraft[],
): readonly TagDraft[] {
  const kept = new Set(tags.map((tag) => tag.name));
  return loaded.filter((tag) => !kept.has(tag.name));
}

/** The citations the edit withdrew — each a `Withdrawn:` line with its `Undo`. */
export function withdrawnReferences(
  loaded: readonly ReferenceDraft[],
  references: readonly ReferenceDraft[],
): readonly ReferenceDraft[] {
  const kept = new Set(references.map((reference) => reference.targetId));
  return loaded.filter((reference) => !kept.has(reference.targetId));
}

/**
 * Undo on a `Withdrawn:` line: the item returns AS IT STOOD — the loaded
 * claim, its own parameters — so the withdrawal unstages and nothing new is
 * staged in its place.
 */
export function undoTagWithdrawal(
  loaded: readonly TagDraft[],
  tags: readonly TagDraft[],
  name: string,
): readonly TagDraft[] {
  const original = loaded.find((tag) => tag.name === name);
  if (original === undefined || tags.some((tag) => tag.name === name)) return tags;
  return [...tags, original];
}

export function undoReferenceWithdrawal(
  loaded: readonly ReferenceDraft[],
  references: readonly ReferenceDraft[],
  targetId: string,
): readonly ReferenceDraft[] {
  const original = loaded.find((reference) => reference.targetId === targetId);
  if (original === undefined || references.some((reference) => reference.targetId === targetId)) {
    return references;
  }
  return [...references, original];
}

/** The staged tag and citation changes, for the prepare loop. */
export function stagedChanges(input: EditBatchInput): {
  readonly tags: readonly TagChange[];
  readonly references: readonly ReferenceChange[];
} {
  return {
    tags: tagChanges(input.loadedTags, input.tags),
    references: referenceChanges(input.loadedReferences, input.references),
  };
}
