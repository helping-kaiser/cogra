"use client";

// The reference section every referencing surface shares (D15, D18),
// sibling to the tag section and built the same way: add-as-chip,
// remove-before-send, and the two parameter sliders each reference
// carries. It opens a PICKER rather than a text field, because a
// reference names a node and a node cannot be typed by name (D20).
//
// D15: a mention is authored through this structured picker, NEVER by
// parsing `@handle` out of the body — display content and graph
// structure stay decoupled, and a mention resolves at render time
// against the actor's current handle, which literal body text cannot do.
//
// Purely local state. What the drafted chips become depends on the host:
// the composer batches them onto the minting record under the D7 cap,
// the edit surfaces stage each change as its own act — and a REMOVAL
// there is a withdrawal batch, not a deletion.
//
// A STAGED CITATION'S PAIR IS SET IN A SHEET (`pairs="sheet"`), and which one
// follows from the citation. One nobody has signed yet opens `RefPair`
// (ComposeDetails.md: "WHEN tap composeDetails.references.stagedReference
// -> the citation's pair opens in a sheet over the stage"): the pair is the
// whole of its first record. One the edited content already carries (`loaded`)
// opens `RefPairEdit`: its records net, so the sheet stages the record to add.
// Both commit on Done and drop everything on every other way out.

import { useState, type ReactNode } from "react";

import { withAddedPick, type ReferenceDraft } from "@/lib/references/draft";
import { REFERENCE_BATCH_CAP } from "@/lib/references/normalize";
import { SHEET_RAISED } from "@/lib/ui2/bottom-sheet";
import { CITATION_FAMILY, PairSheet } from "@/lib/ui2/compose/pair-sheet";
import { RefPairEditSheet } from "@/lib/ui2/compose/ref-pair-edit-sheet";
import { InlineAction } from "@/lib/ui2/inline-action";
import { instance, part, testAttributes, type DataNode } from "./data-node";
import { citationName, StagedReference } from "@/lib/ui2/compose/staged-reference";
import { ReferenceParamSliders } from "./reference-param-sliders";

const NONE: readonly ReferenceDraft[] = [];

export function ReferenceEntryField({
  references,
  loaded = NONE,
  onChange,
  fieldErrors,
  cap = REFERENCE_BATCH_CAP,
  testIdPrefix,
  node,
  pairs = "inline",
  onOpenPicker,
  after,
  edit,
  locked = false,
}: {
  /** Nothing here is free to change: the pair's sheet closes, no change taken. */
  locked?: boolean;
  /**
   * Which edit the section stands on, named over its sheet's foot
   * (RefPairEdit.md:5-7); absent on a composer.
   */
  edit?: "post" | "comment";
  /**
   * What the section holds under its own controls: the edit's `Withdrawn:`
   * lines, which the edit boards draw inside the section (`postEdit.references.withdrawn`).
   */
  after?: ReactNode;
  /**
   * The `+ Cite something` door (ComposeDetails:
   * "composeDetails.references.add"): opens the citation picker
   * (`ReferencePicker`) the host draws.
   */
  onOpenPicker: () => void;
  /**
   * The registered section node on a registered screen
   * (`composeDetails.references`): its `label`, each staged chip as its
   * `stagedReference` (keyed by position, counted from 1), and its `add`.
   */
  node?: DataNode;
  /**
   * Where a staged citation's pair is set: `"sheet"` opens it over the host
   * (tap the citation, set the pair, Done); `"inline"` draws sliders under
   * the row, for citations nobody has signed yet.
   */
  pairs?: "sheet" | "inline";
  references: readonly ReferenceDraft[];
  /**
   * What the edited content already carries, as the edit read it: a citation
   * found here stands, and its pair is revised by a record added to it.
   */
  loaded?: readonly ReferenceDraft[];
  onChange: (references: readonly ReferenceDraft[]) => void;
  /** Per-index refusal, keyed by the server's `["references", i, …]` path. */
  fieldErrors?: Readonly<Record<number, string>>;
  /**
   * The creation batch's cap (D7). `null` where the references are not
   * one batch — an edit surface stages a separate act per change.
   */
  cap?: number | null;
  testIdPrefix: string;
}) {
  // Which chip has its pair open — its inline sliders, or its sheet; a chip
  // is tapped to adjust it.
  const [adjusting, setAdjusting] = useState<number | null>(null);
  // Closed during render (React, "adjusting some state when a prop changes"),
  // so the sheet leaves by its own way out and stays down once it is free.
  if (locked && adjusting !== null) setAdjusting(null);
  // The citation the sheet last showed, kept past its close so the title
  // holds through the sheet's exit.
  const [sheetIndex, setSheetIndex] = useState(0);
  const sheetReference = pairs === "sheet" ? references[sheetIndex] : undefined;
  // The standing citation whose sheet was opened last, kept past its leaving
  // the row (`Remove citation`) for the same reason.
  const [standing, setStanding] = useState<ReferenceDraft | null>(null);
  const standingOf = (reference: ReferenceDraft) =>
    loaded.find((claim) => claim.targetId === reference.targetId);

  const select = (index: number) => {
    if (pairs === "sheet") {
      setSheetIndex(index);
      setStanding(standingOf(references[index]!) ?? null);
      setAdjusting(index);
      return;
    }
    setAdjusting(adjusting === index ? null : index);
  };

  const removeAt = (index: number) => {
    onChange(references.filter((_, i) => i !== index));
    setAdjusting(null);
  };

  const adjustAt = (index: number, next: { relevance: number; support: number }) => {
    onChange(
      references.map((reference, i) => (i === index ? { ...reference, ...next } : reference)),
    );
  };

  return (
    <div
      className="flex flex-col gap-1.5"
      {...testAttributes(node, `${testIdPrefix}-reference-entry`)}
    >
      <span className="text-label-large" {...testAttributes(part(node, "label"))}>
        References
      </span>
      {references.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0" data-testid={`${testIdPrefix}-reference-list`}>
          {references.map((reference, index) => {
            // A standing citation this edit has not revised reads as it was
            // served, one taken off and picked again included.
            const claim = standingOf(reference);
            const shown = claim === undefined || reference.added !== undefined ? reference : claim;
            return (
              <li key={reference.targetId} className="flex flex-col gap-1">
                <StagedReference
                  target={reference.target}
                  relevance={shown.relevance}
                  support={shown.support}
                  onRemove={() => removeAt(index)}
                  onEdit={() => select(index)}
                  expanded={adjusting === index}
                  testId={`${testIdPrefix}-reference-${index}`}
                  node={instance(node, "stagedReference", String(index + 1))}
                />
                {pairs === "inline" && adjusting === index && (
                  <ReferenceParamSliders
                    relevance={reference.relevance}
                    support={reference.support}
                    onChange={(next) => adjustAt(index, next)}
                    forLabel={citationName(reference.target)}
                    testIdPrefix={`${testIdPrefix}-reference-${index}`}
                  />
                )}
                {fieldErrors?.[index] !== undefined && (
                  <p
                    role="alert"
                    data-testid={`${testIdPrefix}-reference-error-${index}`}
                    className="text-body-small text-error"
                  >
                    {fieldErrors[index]}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {/* The composers' own word and weight (`ComposeDetailsBody`, `EditCompose`,
          `ReplySeal`): a quiet "+ Cite something" under the staged rows,
          opening the citation picker. The picker carries the cap itself, so
          its door stays open. */}
      <InlineAction
        testId={`${testIdPrefix}-reference-add`}
        node={part(node, "add")}
        size="sm"
        onClick={onOpenPicker}
      >
        + Cite something
      </InlineAction>
      {after}
      {standing !== null && (
        <RefPairEditSheet
          open={adjusting !== null}
          standing={standing}
          // One record to add: a later pick takes an earlier one's place.
          onDone={(pick) => {
            onChange(
              references.map((reference) =>
                reference.targetId === standing.targetId ? withAddedPick(standing, pick) : reference,
              ),
            );
            setAdjusting(null);
          }}
          onRemove={() => removeAt(sheetIndex)}
          onDiscard={() => setAdjusting(null)}
          testId={`${testIdPrefix}-reference-pair`}
          signedWith={edit}
        />
      )}
      {standing === null && sheetReference !== undefined && standingOf(sheetReference) === undefined && (
        <PairSheet
          open={adjusting !== null}
          title={citationName(sheetReference.target)}
          value={{ pDirected: sheetReference.relevance, pInterest: sheetReference.support }}
          family={CITATION_FAMILY}
          // Done is the one way the sheet's pair reaches the staged citation.
          onDone={(pair) => {
            adjustAt(sheetIndex, { relevance: pair.pDirected, support: pair.pInterest });
            setAdjusting(null);
          }}
          // Scrim, swipe down, Back, Escape: the citation keeps what it had.
          onDiscard={() => setAdjusting(null)}
          testId={`${testIdPrefix}-reference-pair`}
          signedWith={edit}
          // A citation added on an edit (no batch cap) takes the edit's raised
          // 88% class; the composer's `RefPair` keeps the default.
          maxHeight={cap === null ? SHEET_RAISED : undefined}
        />
      )}
    </div>
  );
}
