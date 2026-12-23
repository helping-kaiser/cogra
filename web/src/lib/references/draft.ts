// The drafted reference as every referencing surface carries it: the
// cited node's L2 id, enough of the target to render a chip, and the two
// parameters that ride `ReferenceInput` (api-spec.md: `pDirected` is
// effort `f`, surfaced as RELEVANCE; `pInterest` is enthusiasm `e`,
// surfaced as SUPPORT — D1). The defaults mirror the server's own, so an
// untouched pair commits exactly what omitting the fields would have.
//
// D20 fixes the vocabulary: the user-facing word is Reference, never
// "cite" or "citation", and a reference whose target is a person is a
// MENTION. D21 fixes the range: topics are TAGGED, not referenced.
//
// A reference is never withdrawn by deletion. Its author withdraws
// it through netting (D4, D11), so a removal is the severance shape:
// counter-records until the `(author, artifact, target)` bundle reaches
// `(0, 0)`. That is why the edit surfaces come out of here as acts
// rather than as a diff to apply.

import { exactSum } from "@/lib/stance/exact";
import { localLanding } from "@/lib/stance/landing";
import { ORIGIN, samePair, type StancePair } from "@/lib/stance/model";
import type { StanceLanding } from "@/lib/stance/stance-data";

/**
 * The classes a reference may point at (`union ReferenceTarget`).
 * D21: a topic is TAGGED, never referenced — referencing is for the
 * other passive node classes.
 */
export type ReferenceTargetKind = "Post" | "Comment" | "User";

/**
 * What a chip needs to render without re-reading the target: its class,
 * the route it opens, and its label. Null `kind` is a claim CoGra
 * carries no display row for — it renders as a plain, non-navigating
 * chip off `targetId` alone (D16).
 */
export type ReferenceTargetView = {
  readonly kind: ReferenceTargetKind | null;
  /** `@handle` or a snippet — already in the reader's words. */
  readonly label: string;
  /** Where the chip navigates; null for a target with no route. */
  readonly href: string | null;
  /**
   * A profile target renders as the ACTOR CHIP (D16), which needs the
   * handle and display name rather than a flat label. Absent for every
   * other class, and for a target with no display row.
   */
  readonly handle?: string;
  readonly displayName?: string | null;
  /**
   * THE PICKER'S ROW (ReferencePicker.jsx): a post's or comment's own words
   * without the label's attribution, its author, when it was made, and a
   * post's cover still — read only where the candidate lookup selects them,
   * absent everywhere else.
   */
  readonly name?: string;
  readonly author?: string;
  readonly createdAt?: string;
  readonly cover?: string | null;
  /**
   * The cited post or comment was removed: `label` is the removal mark, the
   * name is gone, and `href` is null (`normalize.ts`, `removedTargetView`).
   */
  readonly removed?: boolean;
  /**
   * Who removed it (`RemovalAgent`), where `removed` is set. The reference
   * row reads its own line by it (`refs-sheet.tsx`); the edit's staged row
   * keeps `label` for every agent (design backlog 352, jakob's).
   */
  readonly removedBy?: string;
};

export type ReferenceDraft = {
  /** The cited node's L2 id — what `ReferenceInput.target` names. */
  readonly targetId: string;
  readonly target: ReferenceTargetView;
  /** Effort `f`, the `pDirected` slot, bipolar over the census range. */
  readonly relevance: number;
  /** Enthusiasm `e`, the `pInterest` slot, bipolar over the census range. */
  readonly support: number;
  /**
   * How many counter-records withdrawing this reference stages —
   * `ReferenceClaim.withdrawalCost`, served off the RAW bundle sums the
   * clipped pair above has already lost. One for anything not yet
   * standing: a reference the author drafted in this session nets in a
   * single record, and dropping one before submitting stages nothing at
   * all.
   */
  readonly withdrawalCost: number;
  /**
   * The bundle's raw sums before the clip (`ReferenceClaim.rawRelevance` /
   * `rawSupport`) — what a withdrawal's counter-records must net to zero,
   * and so what the device checks them against (intent.ts). A reference
   * drafted in this session stands nowhere yet: its sums are its own pair.
   */
  readonly rawRelevance: number;
  readonly rawSupport: number;
  /**
   * THE ONE RECORD THIS EDIT ADDS TO A CITATION THAT ALREADY STANDS
   * (RefPairEdit.md): a citation's records net, so what an edit signs is the
   * pick, and `relevance` / `support` above are what the citation then reads
   * as. Absent on a citation the edit has not revised, and on every citation
   * that does not stand yet, whose pair is the whole of its first record.
   */
  readonly added?: StancePair;
};

export const DEFAULT_RELEVANCE = 0.1;
export const DEFAULT_SUPPORT = 0.1;

export const RELEVANCE_MIN = -1;
export const RELEVANCE_MAX = 1;
export const SUPPORT_MIN = -1;
export const SUPPORT_MAX = 1;

export function newReferenceDraft(
  targetId: string,
  target: ReferenceTargetView,
): ReferenceDraft {
  return {
    targetId,
    target,
    relevance: DEFAULT_RELEVANCE,
    support: DEFAULT_SUPPORT,
    withdrawalCost: 1,
    rawRelevance: DEFAULT_RELEVANCE,
    rawSupport: DEFAULT_SUPPORT,
  };
}

/** One staged Reference act an edit surface owes the signing flow. */
export type ReferenceChange =
  | { readonly kind: "reference"; readonly reference: ReferenceDraft }
  | { readonly kind: "withdraw"; readonly reference: ReferenceDraft };

/**
 * Where a pick lands a standing citation: its raw sums plus the pick, exact
 * decimals, then clipped — the server's own order (`fold.rs` `project`), so the
 * edit reads the pair the citation reads once the record lands. Off the raw
 * sums and never the served pair, which has already lost what the clip took.
 */
export function citationLanding(
  standing: Pick<ReferenceDraft, "rawRelevance" | "rawSupport">,
  pick: StancePair,
): StanceLanding {
  return localLanding(
    {
      pDirected: exactSum([standing.rawRelevance, pick.pDirected]),
      pInterest: exactSum([standing.rawSupport, pick.pInterest]),
    },
    ORIGIN,
  );
}

/**
 * A standing citation as the edit holds it once `pick` is staged on it: the
 * row reads the pair it comes to, the batch signs the pick.
 */
export function withAddedPick(standing: ReferenceDraft, pick: StancePair): ReferenceDraft {
  const { landing } = citationLanding(standing, pick);
  return { ...standing, relevance: landing.pDirected, support: landing.pInterest, added: pick };
}

/**
 * What an edit surface has to stage: a reference the author added, one whose
 * pair they revised, and one they took off (a withdrawal, which is a BATCH of
 * `withdrawalCost` records). An untouched section yields nothing.
 *
 * A CHANGE'S `relevance` AND `support` ARE WHAT ITS RECORD SIGNS. For a new
 * reference that is its pair; for a standing one it is the pick added to it
 * (RefPairEdit.md:25), because the graph sums a citation's records.
 */
export function referenceChanges(
  original: readonly ReferenceDraft[],
  draft: readonly ReferenceDraft[],
): readonly ReferenceChange[] {
  const before = new Map(original.map((reference) => [reference.targetId, reference]));
  const drafted = new Set(draft.map((reference) => reference.targetId));
  const changes: ReferenceChange[] = [];
  for (const reference of draft) {
    const was = before.get(reference.targetId);
    if (was === undefined) {
      changes.push({ kind: "reference", reference });
    } else if (reference.added !== undefined && !samePair(reference.added, ORIGIN)) {
      const { pDirected, pInterest } = reference.added;
      changes.push({
        kind: "reference",
        reference: { ...was, relevance: pDirected, support: pInterest },
      });
    }
  }
  for (const reference of original) {
    if (!drafted.has(reference.targetId)) changes.push({ kind: "withdraw", reference });
  }
  return changes;
}

/**
 * The act count for a set of staged changes: one act per declaration,
 * and a withdrawal's whole counter-record batch per removal.
 *
 * Exact, because the server quotes it: `ReferenceClaim.withdrawalCost`
 * is `⌈max(|Σ_d|, |Σ_i|)⌉` off the raw bundle sums, the same number
 * `prepareReferenceWithdrawal` then stages. So a removal can be
 * confirmed BEFORE anything is prepared, the order every other
 * multi-act gesture follows.
 */
export function referenceActs(changes: readonly ReferenceChange[]): number {
  return changes.reduce(
    (total, change) =>
      total + (change.kind === "withdraw" ? change.reference.withdrawalCost : 1),
    0,
  );
}
