import React from "react";
import { DialogSurface } from "../core/JoinPrompt.jsx";
import { buttonStyle, BUTTON_CLASS } from "../core/Button.jsx";
import {
  bundleReadout,
  EMPTY_PICK_LABEL,
  severanceParts,
  severanceWords,
  formatStancePair,
  formatStanceWords,
  STANCE_AXIS_NAMES,
  SR_ONLY,
  WRITE_RULE_WORDS,
} from "./StanceReadout.jsx";

// The severance confirmation (guidelines/stance-control.md, *Severance*). It serves both routes to (0, 0):
// the explicit gesture, and an ordinary pick that happens to land the bundle
// there — the second is confirmed, never refused, because the control never
// prevents a choice (the same section). The two are the SAME dialog, distinguished only by
// the pick line the second one adds. Both need an opinion standing: a pick that lands
// (0, 0) with nothing standing walks nothing back and asks `EmptySignConfirm` instead.
//
// The order is fixed (Android parity): title · the pick line when it was reached
// by a pick · the consequences · what the reader has said in total (and, only when
// it exceeds the clip, the cap as an aside) · the cost · the failure line when one
// exists · the way out, Keep it.
//
// EVERY WORD OF IT IS THE RECORD FAMILY'S (jakob 2026-09-15). The dialog's
// title, its two sentences and the button that confirms come from the family's
// own severance words, the way its axes already do: a person is walked back, a
// topic is disconnected from, and neither register is made to serve the other.
// The SHAPE is the control's and does not vary — same order, same safe action
// on the right, same raw-total-first arithmetic.
//
// THE RAW TOTAL LEADS. *Two numbers, never one* requires the raw sums on every surface that explains
// cost, because they are what a walk back to zero actually walks — but stating the
// clipped fold first and the raw sum second reads as broken arithmetic ("my opinion
// is +1.00, so why does walking it back take +1.40?"). The total is what the
// reader built up; the cap is what routing reads of it. In that order it explains
// itself.
//
// DIVERGENCE FROM THE SOURCE, deliberate: the source draws both actions as text
// buttons of equal weight. On a destructive dialog that is a coin flip — two
// identical-looking words, one of which is irreversible and priced. Here the SAFE
// action carries the emphasis (filled) and keeps the right-hand slot the thumb
// goes to by habit, while the way out stays a text button on the left. It is still
// reachable in one tap, so the control still never prevents the choice; it just
// stops being the default-looking one. No new colour is introduced — severance is
// a deliberate act, not a failure, so `error` stays off this surface (readme §4, *Colour*).
//
// The batch size is the legible cost — each counter-record is its own priced act,
// so the count is what the reader needs before signing. And the line above it
// states the RAW SUMS, not the clipped fold: they are what a walk back to zero
// actually walks.

export function SeveranceConfirm({
  pick = null,
  targetLabel,
  bundle,
  records = 1,
  alreadySevered = false,
  busy = false,
  failed = false,
  /* THE WRITE RULE REFUSED THE WALK-BACK (seam 245, ask 15). Its pre-check
     staged nothing and spent nothing, so it is a notice, not a fault, and it
     answers in the write rule's register: where the fault line would stand,
     the row's quiet words in the pending marker's ink, `role="status"`, with
     the one fact the cost line above makes a reader ask — nothing was signed
     or spent (`WRITE_RULE_WORDS.dialog`). NO RETRY: asking again at once
     meets the same answer, so the act dims — the second true refusal this
     dialog has, beside a bundle already at nothing — and `Keep it` is the
     way out, back to the pick still parked on the pad. Additive — absent,
     the dialog renders exactly as before. */
  writeRule = false,
  /* THE APPROVAL GOT NO WORD BACK (jakob 2026-11-30, 18a + 20; round 74,
     *proposed*): the walk-back may or may not be taken, so the dialog stays
     locked as while it signs — `Keep it` reads `Close` — the line `Can't
     reach the server — this may or may not have gone through.` stands where
     the fault line would, in the failure voice, and the act's slot reads
     `Retry`, which asks the server first. Additive — absent, the dialog
     renders exactly as before. */
  noWordBack = false,
  onConfirm,
  onCancel,
  inline = false,
  names = STANCE_AXIS_NAMES,
}) {
  /* THE COST IS COUNTED IN THINGS, NOT IN ACTIONS (jakob's ruling, the geek
     round). "Signed action" is the repo's word for a record; what the reader
     has is a pile of things they said, each of which has to be said back. */
  const cost = records === 1 ? "It signs 1 thing, paid on its own." : `It signs ${records} things, each paid separately.`;
  /* The pick wears the face every pair wears (`bundleReadout`): a pick with
     one number at zero thinks, as it does on the pad. A pick of (0, 0) reaches
     this dialog only over a standing already at (0, 0) — an empty sign's —
     and there it says nothing, as it does on the pad; with nothing standing it
     asks `EmptySignConfirm` instead. */
  const sever = severanceWords(names);
  const title = sever.title(targetLabel);
  const pickAnchor = pick === null ? null : bundleReadout(pick, EMPTY_PICK_LABEL);
  const read = severanceParts(bundle, targetLabel);
  return (
    /* THE SHELL LAYS IT OUT (readme §11, *Dialogs*): the order below is the
       body's, and the size, alignment and body colour are `DialogSurface`'s.
       The scrim, Escape and Back take `Keep it`, the safe answer. */
    <DialogSurface
      inline={inline}
      onScrimPress={onCancel}
      title={title}
      body={[
        pickAnchor !== null && (
          <p style={{ margin: 0 }}>
            <span aria-hidden="true">
              Your pick: {pickAnchor.emoji} {formatStancePair(pick)}
            </span>
            <span style={SR_ONLY}>{`Your pick: ${pickAnchor.label}, ${formatStanceWords(pick, names)}`}</span>
          </p>
        ),
        sever.effect(targetLabel),
        /* The RAW total leads and the cap is derived from it. The other order —
           the fold first, the sum second — reads as arithmetic that does not
           work: "my opinion is +1.00, so why does walking it back take +1.40?"
           The two lines are one statement, so they keep a tight 4px apart. */
        read.sentence !== undefined ? (
          <p style={{ margin: 0, fontSize: "var(--text-body-small)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", lineHeight: "var(--text-body-small--line-height)" }}>{read.sentence}</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-1)", fontSize: "var(--text-body-small)", letterSpacing: "var(--text-body-small--letter-spacing)", fontWeight: "var(--text-body-small--font-weight)", lineHeight: "var(--text-body-small--line-height)" }}>
            <p style={{ margin: 0 }}>{sever.sum(targetLabel, read.raw)}</p>
            {read.capped && <p style={{ margin: 0 }}>Your feed reads it capped at {read.folded}.</p>}
          </div>
        ),
        alreadySevered ? "You are already at nothing here." : cost,
        /* A FAILED SIGNING RE-RAISES ITS OWN SURFACE WITH RETRY (jakob, the
           failure pack). The dialog never closed — the act waits for its
           answer — so the fault line stands above the pair and the
           commitment's own slot reads `Retry`: the same act, asked again, from
           where it was asked. The safe action keeps its place. */
        failed && (
          <p role="alert" style={{ margin: 0, color: "var(--text-failure)" }}>
            That didn&apos;t send. Try again.
          </p>
        ),
        noWordBack && (
          <p role="alert" style={{ margin: 0, color: "var(--text-failure)" }}>
            Can&apos;t reach the server — this may or may not have gone through.
          </p>
        ),
        writeRule && (
          <p role="status" style={{ margin: 0, color: "var(--text-secondary)" }}>
            {WRITE_RULE_WORDS.dialog}
          </p>
        ),
      ].filter(Boolean)}
      actions={
        <>
          {/* IN FLIGHT THE LABEL SAYS WHAT IS HAPPENING (jakob, the failure
              pack): the family's own present participle — "Walking it back…",
              "Disconnecting…" — and the control inert, never dimmed. Dimming is
              kept for the true refusals: a bundle already at nothing, and the
              write rule's no. */}
          <button
            type="button"
            disabled={alreadySevered || writeRule}
            onClick={busy ? undefined : onConfirm}
            aria-busy={busy || undefined}
            aria-disabled={busy || undefined}
            className={BUTTON_CLASS}
            style={buttonStyle({ variant: "text", disabled: alreadySevered || writeRule, busy })}
          >
            {busy ? sever.busy ?? "Signing…" : failed || noWordBack ? "Retry" : sever.control}
          </button>
          {/* ONCE `Walk it back` IS PRESSED THE WALK-BACK IS DONE (jakob
              2026-11-11): nothing cancels it. While it signs, `Keep it` reads
              `Close` in the same place, live, and it — the scrim, Escape and
              Back too — closes the dialog and the pad beneath, so the reader
              need not wait: the whole batch goes on, its wait on the target's
              row as the pad's is. */}
          <button
            type="button"
            onClick={onCancel}
            className={BUTTON_CLASS}
            style={buttonStyle({ variant: "primary" })}
          >
            {busy || noWordBack ? "Close" : "Keep it"}
          </button>
        </>
      }
    />
  );
}
