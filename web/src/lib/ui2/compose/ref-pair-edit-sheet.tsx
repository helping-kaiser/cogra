"use client";

// A STANDING CITATION'S PAIR, ON AN EDIT (`RefPairEdit`:
// design/designs/canonical/screens/RefPairEdit.jsx, behaviour in its sidecar).
//
// NOT `RefPair`. That sheet sets the pair of a citation nobody has signed yet,
// which is the whole of its one record. A citation the post or comment already
// carries has records, and records net: so the pick here is ONE MORE RECORD
// added to what stands, never the pair to reach. It is the stance pad's
// arithmetic, read back the stance pad's way, in three readouts formatted
// alike: `Current`, `Your pick` and, under the field, `Resulting`.
//
// THE PICK OPENS AT THE ORIGIN ON EVERY OPENING, and a `Done` over a pick still
// there stages nothing, as every other way out does.
//
// `Remove citation` IS ITS OWN GESTURE, the row's ×, with what it signs said
// over it: the edit's Sign is the confirmation, so no dialog asks.

import { useId, useRef, useState } from "react";

import { bundleReadout, EMPTY_PICK_LABEL, UNREACHABLE_EMOJI, unreachableHead } from "@/lib/stance/anchors";
import { ORIGIN, samePair, type StancePair } from "@/lib/stance/model";
import type { StanceLanding } from "@/lib/stance/stance-data";
import { citationLanding, type ReferenceDraft } from "@/lib/references/draft";
import { buttonClassName } from "@/lib/ui/button";
import { formatStancePair, formatStanceWords, severanceWords } from "@/lib/ui/stance-format";
import { PICK_LABEL, UNREACHABLE_TAIL, useSettled } from "@/lib/ui/stance-readout";

import { BottomSheet, SHEET_RAISED } from "../bottom-sheet";
import { PillButton, pillClassName } from "../pill-button";
import { PairField } from "./pair-field";
import { CITATION_FAMILY, ExactTracks, SIGNED_WITH } from "./pair-sheet";
import { citationName } from "./staged-reference";

/** The family's names for the bundle's two readouts (`RefPairEdit.jsx`). */
const CURRENT_LABEL = "Current";
const RESULTING_LABEL = "Resulting";

/** What taking the citation off signs, in the walk-back's own count lines (copy-voice). */
export function removalCostLine(cost: number): string {
  return `Removing it signs ${cost} ${cost === 1 ? "thing" : "things"}.`;
}

export function RefPairEditSheet({
  open,
  standing,
  onDone,
  onRemove,
  onDiscard,
  testId,
  signedWith = "post",
}: {
  open: boolean;
  /** The citation as the edit loaded it, whatever this edit has staged since. */
  standing: ReferenceDraft;
  /** Done over a pick moved off the origin: the one record to add. */
  onDone: (pick: StancePair) => void;
  /** `Remove citation`: the host's own act for the row's ×. */
  onRemove: () => void;
  /** Every other way out, and Done over an unmoved pick: nothing is staged. */
  onDiscard: () => void;
  testId: string;
  /** What opened the sheet, named over its foot (RefPairEdit.md:5-7). */
  signedWith?: keyof typeof SIGNED_WITH;
}) {
  const [pick, setPick] = useState(ORIGIN);
  const [exactRoute, setExactRoute] = useState(false);
  const routeRef = useRef<HTMLButtonElement | null>(null);
  const costId = useId();

  // Each opening starts from the origin, adjusted during render as
  // `PairSheet` does it: what a discarded opening picked is gone.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPick(ORIGIN);
      setExactRoute(false);
    }
  }

  const title = citationName(standing.target);
  const { axes, ranges, groupLabel } = CITATION_FAMILY;

  return (
    <BottomSheet
      open={open}
      onClose={onDiscard}
      title={title}
      testId={testId}
      initialFocus={routeRef}
      maxHeight={SHEET_RAISED}
      // The square is a pad: the sheet drags only from its handle and title.
      dragFromHandle
      // Two typed values and a Done, as `PairSheet` holds it (seam 388, point 2).
      keyboard="stays"
      foot={
        <div className="px-6">
          <div className="flex flex-col gap-2.5 border-t border-outline-variant pt-2.5">
            <span data-testid={`${testId}-note`} className="text-body-small text-on-surface-variant">
              {SIGNED_WITH[signedWith]} <span id={costId}>{removalCostLine(standing.withdrawalCost)}</span>
            </span>
            <div className="flex items-center justify-between gap-2">
              {/* The cost is the control's own description, so it is heard with it. */}
              <button
                type="button"
                data-testid={`${testId}-remove`}
                aria-describedby={costId}
                onClick={onRemove}
                className={pillClassName({ variant: "text" })}
              >
                Remove citation
              </button>
              <PillButton
                testId={`${testId}-done`}
                onClick={() => (samePair(pick, ORIGIN) ? onDiscard() : onDone(pick))}
              >
                Done
              </PillButton>
            </div>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <button
          ref={routeRef}
          type="button"
          data-testid={`${testId}-exact-route`}
          aria-pressed={exactRoute}
          onClick={() => setExactRoute((shown) => !shown)}
          // Hidden until focus is SHOWN, one line, the name's end cut: `PairSheet`'s route.
          className={`sr-only focus-visible:not-sr-only max-w-full self-start ${buttonClassName({ variant: "text", size: "sm" })}`}
        >
          <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">Set exact values for {title}</span>
        </button>

        <div aria-live="polite" className="flex flex-col gap-2">
          <Readout
            {...pairReading(CURRENT_LABEL, { pDirected: standing.relevance, pInterest: standing.support })}
            testId={`${testId}-current`}
            partsId={`${testId}-current`}
          />
          <Readout big {...pairReading(PICK_LABEL, pick)} testId={`${testId}-pick`} partsId={testId} />
        </div>

        <div role="group" aria-label={groupLabel} data-testid={`${testId}-group`}>
          {exactRoute ? (
            <ExactTracks pick={pick} onPick={setPick} family={CITATION_FAMILY} testId={`${testId}-tracks`} />
          ) : (
            <PairField
              value={pick}
              onChange={setPick}
              axes={axes}
              ranges={ranges}
              ariaLabel={groupLabel}
              testId={`${testId}-field`}
            />
          )}
        </div>

        <div aria-live="polite">
          <Readout
            {...landingReading(citationLanding(standing, pick))}
            testId={`${testId}-landing`}
            partsId={`${testId}-landing`}
          />
        </div>
      </div>
    </BottomSheet>
  );
}

type Reading = {
  readonly label?: string;
  readonly face?: string;
  /** The exact pair, geek mode's to paint. */
  readonly exact?: string;
  /** What stands in words where no pair does. */
  readonly words?: string;
  readonly spoken: string;
};

/**
 * A readout of a pair. Its face is the stance table's, and it is spoken by the
 * citation's two questions and never by an anchor's word, which names a feeling
 * (`RefPairEdit.jsx`, `anchorWord: false`).
 */
function pairReading(label: string, pair: StancePair): Reading {
  return {
    label,
    face: bundleReadout(pair, EMPTY_PICK_LABEL).emoji,
    exact: formatStancePair(pair),
    spoken: `${label}: ${formatStanceWords(pair, CITATION_FAMILY.axes)}`,
  };
}

/** The result, in the master's order (`landingParts`): nothing left, then one zero, then the pair. */
function landingReading({ landing, severed, inert }: StanceLanding): Reading {
  if (severed) {
    const words = severanceWords(CITATION_FAMILY.axes).landing;
    return { words, spoken: words };
  }
  if (inert) {
    const words = `${unreachableHead(landing)} — ${UNREACHABLE_TAIL}`;
    return {
      label: RESULTING_LABEL,
      face: UNREACHABLE_EMOJI,
      words,
      spoken: `${RESULTING_LABEL}: ${words}`,
    };
  }
  return pairReading(RESULTING_LABEL, landing);
}

/**
 * One labelled readout, as the stance pad draws its three (`ReadoutBlock`): the
 * quantity's name over the face and the numbers. It redraws at once and is
 * spoken once the pick has rested.
 */
function Readout({
  label,
  face,
  exact,
  words,
  spoken,
  big = false,
  testId,
  partsId,
}: Reading & {
  /** The pick's own readout reads one rung larger. */
  big?: boolean;
  testId: string;
  /** The parts' prefix: the pick's keep the ids every pair sheet's pick wears. */
  partsId: string;
}) {
  const said = useSettled(spoken);
  return (
    <div data-testid={testId} className="flex flex-col">
      {label !== undefined && (
        <span
          aria-hidden="true"
          data-testid={`${testId}-label`}
          className="text-label-small text-on-surface-variant"
        >
          {label}
        </span>
      )}
      <span aria-hidden="true" className="inline-flex items-baseline gap-2">
        {face !== undefined && (
          <span
            data-testid={`${partsId}-face`}
            className={`flex-none ${big ? "text-title-large" : "text-title-medium"} [line-height:1.2]`}
          >
            {face}
          </span>
        )}
        {exact !== undefined && (
          <span
            data-testid={`${partsId}-exact`}
            className={`cg-exact whitespace-nowrap text-body-small ${big ? "text-on-surface" : "text-on-surface-variant"}`}
          >
            {exact}
          </span>
        )}
        {words !== undefined && <span className="text-body-small text-on-surface-variant">{words}</span>}
      </span>
      <span data-testid={`${partsId}-spoken`} className="sr-only">
        {said}
      </span>
    </div>
  );
}
