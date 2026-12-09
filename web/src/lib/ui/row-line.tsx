// THE ROW LINE (design/components/honesty/TransportError.jsx, `SigningPending`'s
// `row` form; RowSigning.md; the failure pack, jakob 2026-09-30 and
// 2026-10-01): the one line a target's own row carries for what happened to a
// gesture made on it — under the face, in the slot the pending marker uses,
// on one line, because the row is one line of controls by rule.
//
// THREE STATES, ONE MASTER:
// - `signing` — a kept picks' batch still signing after its seal closed
//   (KeptPicksSeal.md:59): `Signing…`, the pending marker's quiet register,
//   announced politely. A hold's own wait draws no line: the closed ring is
//   its sign, `Signing…` spoken unseen (RowSigning.md:5-9, `StanceControl`);
// - `didntSign` — the hold did not sign: `That didn't sign.` in the failure
//   voice and `Retry`, which asks the same hold again;
// - `didntGoThrough` — a read-side comfort (save, unsave, hide, undo,
//   unhide) reverted, or an author's removal that did not go through after
//   its dialog was closed (FeedRemoveConfirm.md:27): `That didn't go
//   through.` and `Retry`, which asks the same act again and signs nothing;
// - `removing` — that removal still on its way once its dialog was closed
//   (FeedRemoveConfirm.md:23): `Removing…`, the pending marker's quiet
//   register, as `signing`.
//
// A failure is announced as an alert, NEVER a snackbar (the Snackbar charter
// keeps that for confirmations), and it stands until Retry, another act on
// the same anchor, or the surface's next fresh load — never on a timer.

import type { DataNode } from "./data-node";
import { part, testAttributes } from "./data-node";
import { InlineAction } from "@/lib/ui2/inline-action";
import { PLATE_CLASS, PLATE_STYLE } from "@/lib/ui2/media/reel-plate";

/** The hold's wait, once 200ms pass without an answer. */
export const SIGNING_ROW = "Signing…";
/** The hold that did not sign. */
export const DIDNT_SIGN_ROW = "That didn't sign.";
/** The comfort that did not go through (copy-voice: "not a code"). */
export const DIDNT_GO_THROUGH_ROW = "That didn't go through.";

/**
 * The write rule refused the hold (RowWriteRule.md): a notice, not a fault —
 * the quiet register, announced politely, and no word to press.
 */
export const WRITE_RULE_ROW = "You can't sign right now.";

/** An author's removal on its way after its dialog was closed (FeedRemoveConfirm.md:23). */
export const REMOVING_ROW = "Removing…";

/** The quiet line's words, per quiet state. */
function quietWords(kind: "signing" | "writeRule" | "removing"): string {
  return kind === "signing" ? SIGNING_ROW : kind === "removing" ? REMOVING_ROW : WRITE_RULE_ROW;
}

export type RowLineState =
  | { readonly kind: "signing" }
  | { readonly kind: "removing" }
  | { readonly kind: "writeRule" }
  | { readonly kind: "didntSign"; readonly onRetry: () => void }
  | { readonly kind: "didntGoThrough"; readonly onRetry: () => void };

export function RowLine({
  state,
  testId,
  node,
  plate = false,
}: {
  state: RowLineState;
  testId: string;
  /** The registered slot the line stands in, where its board names one. */
  node?: DataNode;
  /**
   * THE STREAM'S FORM (Reel.md:65-69; ReelRail.jsx `stanceLine`): over a clip
   * there is no row, so the same line stands on the stream's plate — the
   * words in their own registers, the plate only their ground.
   */
  plate?: boolean;
}) {
  if (plate) {
    const quiet = state.kind === "signing" || state.kind === "writeRule" || state.kind === "removing";
    return (
      <p role={quiet ? "status" : "alert"} {...testAttributes(node, testId)} className={PLATE_CLASS} style={PLATE_STYLE}>
        {quiet ? (
          <span className="text-on-surface-variant">{quietWords(state.kind)}</span>
        ) : (
          // A FAILURE SAYS ITSELF IN THE PLATE'S WHITE, words and `Retry`
          // alike (ReelRail.jsx `ReelPlate`; Reel.md:135, ReelMenu.md:51;
          // jakob 2026-12-03, question 32): the plate's own ink, never the
          // error red, which does not read on its black.
          <>
            <span>{state.kind === "didntSign" ? DIDNT_SIGN_ROW : DIDNT_GO_THROUGH_ROW}</span>
            <InlineAction
              size="sm"
              tone="inherit"
              onClick={state.onRetry}
              node={part(node, "retry")}
              testId={`${testId}-retry`}
            >
              Retry
            </InlineAction>
          </>
        )}
      </p>
    );
  }
  if (state.kind === "signing" || state.kind === "writeRule" || state.kind === "removing") {
    return (
      <p
        role="status"
        {...testAttributes(node, testId)}
        className="m-0 whitespace-nowrap text-label-small text-on-surface-variant"
      >
        {quietWords(state.kind)}
      </p>
    );
  }
  return (
    <p
      role="alert"
      {...testAttributes(node, testId)}
      className="m-0 whitespace-nowrap text-label-small"
    >
      <span className="text-error">
        {state.kind === "didntSign" ? DIDNT_SIGN_ROW : DIDNT_GO_THROUGH_ROW}
      </span>{" "}
      <InlineAction size="sm" onClick={state.onRetry} node={part(node, "retry")} testId={`${testId}-retry`}>
        Retry
      </InlineAction>
    </p>
  );
}
