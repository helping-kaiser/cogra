"use client";

// THE SEVERANCE CONFIRMATION (`design/components/stance/SeveranceConfirm.jsx`
// and its prompt). It serves both routes to `(0, 0)`: the explicit gesture,
// and an ordinary pick that happens to land the bundle there — the second is
// confirmed, never refused, because the control never prevents a choice. The
// two are the SAME dialog, distinguished only by the pick line the second
// one adds. It asks over the parked pad, so `Keep it` returns to the pick.
// Both need an opinion standing: a pick landing (0, 0) with nothing standing
// walks nothing back and asks `EmptySignConfirm` instead.
//
// The order is fixed: title · the pick line when it was reached by a pick ·
// the consequences · what the reader has said in total (and, only when it
// exceeds the clip, the cap as an aside) · the cost in things · the failure
// line when one exists · the way out.
//
// EVERY WORD OF IT IS THE RECORD FAMILY'S: a person is walked back, a topic
// is disconnected from (`severanceWords`). The SHAPE is the control's.
//
// THE RAW TOTAL LEADS, and these two numbers are THE ONE EXEMPTION FROM GEEK
// MODE (readme §13): they paint in both modes, because the sheet exists to
// show the difference between the raw sum and the fold.
//
// THE SAFE ACTION CARRIES THE EMPHASIS (the destructive-dialog rule): `Keep
// it` is filled and keeps the right-hand slot; the walk-back is a text button
// on the left. Never `error` colouring — severance is a deliberate act.

import { bundleReadout, EMPTY_PICK_LABEL } from "@/lib/stance/anchors";
import type { StancePair } from "@/lib/stance/model";
import { buttonClassName } from "@/lib/ui/button";
import { NO_ANSWER_LINE } from "@/lib/ui/error-messages";
import { nameInText } from "@/lib/ui/names";
import { NoticeBand } from "@/lib/ui/notice-band";
import {
  formatStancePair,
  formatStanceWords,
  severanceWords,
  STANCE_AXES,
  type StanceAxes,
} from "@/lib/ui/stance-format";
import { severanceParts, WRITE_RULE_WORDS, type BundleState } from "@/lib/ui/stance-readout";
import { DialogSurface } from "@/lib/ui2/dialog-surface";

export function SeveranceConfirm({
  pick,
  targetLabel,
  bundle,
  records,
  alreadySevered = false,
  busy = false,
  slow = false,
  failed = false,
  failedLine = NO_ANSWER_LINE,
  writeRule = false,
  axes = STANCE_AXES,
  onConfirm,
  onCancel,
}: {
  /** The pick that reached this dialog; null on the explicit gesture. */
  pick: StancePair | null;
  /** Already in the reader's words — "this post", "@ada", "#saltmaps". */
  targetLabel: string;
  /** The standing, for the line that states its raw total. */
  bundle: BundleState;
  /** How many things reaching zero signs. */
  records: number;
  /** The fold reports nothing left to walk back — the one true refusal. */
  alreadySevered?: boolean;
  /** The signing is in flight: the confirm is inert, and `Keep it` reads `Close`. */
  busy?: boolean;
  /** …and has waited past 200ms: the confirm says what is happening. */
  slow?: boolean;
  /** The signing did not complete; the dialog stays open and says so. */
  failed?: boolean;
  /** What it says: the no-answer line, or FORBIDDEN's not-through line (NetworkError.md:13). */
  failedLine?: string;
  /**
   * THE WRITE RULE REFUSED THE WALK-BACK (SeveranceConfirm.md, round 21): a
   * notice, not a fault. Its pre-check staged and spent nothing, so the quiet
   * line stands where the fault line would, in the pending marker's ink and
   * announced politely; the act dims, and no Retry is offered — asking again
   * at once meets the same answer. `Keep it` returns to the pick.
   */
  writeRule?: boolean;
  /** The record family's words, its way out included. */
  axes?: StanceAxes;
  onConfirm: () => void;
  /** `Keep it`, the scrim, Escape and Back — and, while `busy`, `Close`. */
  onCancel: () => void;
}) {
  const sever = severanceWords(axes);
  // THE COST IS COUNTED IN THINGS, NOT IN ACTIONS (the geek round).
  const cost =
    records === 1
      ? "It signs 1 thing."
      : `It signs ${records} things.`;
  // The pick wears the face every pair wears: one zero thinks, as on the pad.
  // A pick of (0, 0) reaches this dialog only over a standing already at
  // (0, 0) — an empty sign's — and there it says nothing, as on the pad; with
  // nothing standing it asks `EmptySignConfirm` instead.
  const pickReadout = pick === null ? null : bundleReadout(pick, EMPTY_PICK_LABEL);
  const read = severanceParts(bundle, targetLabel);

  return (
    <DialogSurface
      title={sever.title(targetLabel)}
      onDismiss={onCancel}
      testId="severance-confirm"
      body={[
        ...(pick !== null && pickReadout !== null
          ? [
              <p key="pick" data-testid="severance-pick" className="m-0">
                <span aria-hidden="true">
                  Your pick: {pickReadout.emoji} {formatStancePair(pick)}
                </span>
                <span className="sr-only">{`Your pick: ${pickReadout.label}, ${formatStanceWords(pick, axes)}`}</span>
              </p>,
            ]
          : []),
        <p key="effect" data-testid="severance-consequences" className="m-0">
          {nameInText(sever.effect(targetLabel))}
        </p>,
        // The RAW total leads and the cap is derived from it; the two lines
        // are one statement, so they keep a tight 4px apart.
        "sentence" in read ? (
          <p key="total" data-testid="severance-raw" className="m-0 text-body-small">
            {read.sentence}
          </p>
        ) : (
          <div key="total" data-testid="severance-raw" className="flex flex-col gap-1 text-body-small">
            <p className="m-0">{sever.sum(targetLabel, read.raw)}</p>
            {read.capped && <p className="m-0">Your feed reads it capped at {read.folded}.</p>}
          </div>
        ),
        <p key="cost" data-testid="severance-cost" className="m-0">
          {alreadySevered ? "You are already at nothing here." : cost}
        </p>,
        // A FAILED SIGNING RE-RAISES ITS OWN SURFACE WITH RETRY: the fault
        // stands above the pair, and the confirm's slot reads Retry.
        ...(failed
          ? [
              <p key="failed" role="alert" data-testid="severance-failed" className="m-0 text-error">
                {failedLine}
              </p>,
            ]
          : []),
        ...(writeRule
          ? [
              <NoticeBand key="writeRule" testId="severance-write-rule">
                {WRITE_RULE_WORDS.dialog}
              </NoticeBand>,
            ]
          : []),
      ]}
      actions={
        <>
          {/* IN FLIGHT THE LABEL SAYS WHAT IS HAPPENING — the family's own
              present participle — and the control is inert, never dimmed.
              Dimming is kept for the true refusals: a bundle already at
              nothing, and the write rule's no. */}
          <button
            type="button"
            data-testid="severance-proceed"
            disabled={alreadySevered || writeRule}
            aria-disabled={busy || undefined}
            aria-busy={slow || undefined}
            onClick={() => {
              if (!busy) onConfirm();
            }}
            className={buttonClassName({ variant: "text" })}
          >
            {slow ? sever.busy : failed ? "Retry" : sever.control}
          </button>
          {/* ONCE `Walk it back` IS PRESSED NOTHING CANCELS IT
              (SeveranceConfirm.md:47-55): from the press itself `Keep it`
              reads `Close`, filled and live, and it — the scrim, Escape and
              Back too — leaves; the host closes the pad beneath and the
              walk-back goes on, carried by the target's row. */}
          <button
            type="button"
            data-testid="severance-cancel"
            onClick={onCancel}
            className={buttonClassName({ variant: "primary" })}
          >
            {busy ? "Close" : "Keep it"}
          </button>
        </>
      }
    />
  );
}
