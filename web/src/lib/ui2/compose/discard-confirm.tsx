"use client";

// DiscardConfirm — the one question asked before writing that keeps no draft
// is lost: a reply, a comment edit, a post edit.
//
// WHY IT EXISTS AT ALL, given those have no drafts. Precisely because they
// have none: the post wizard's X is safe to press because the draft survives
// it, and a reply's or an edit's X is not, so the two cannot share the same
// silent behaviour. The boards route EVERY leave edge in the reply flow and
// the edits through this dialog when something is at stake — ReplyCompose,
// ReplyPictures(Web), ReplyVideo, ReplyMediaErrors, ReplySeal, CommentEdit and
// the EditCompose family all carry the same pair: "something to lose — the
// confirm", "nothing — leaves at once".
//
// ONLY THE QUESTION VARIES (DiscardConfirm.md): the reply asks for itself, and
// both edits ask `Discard the changes?` — the post edit reuses the comment
// edit's sibling rather than drawing a dialog of its own. An edit of which a
// part landed asks for the rest alone, and says what stays (CommentEdit.md:257).
//
// IT ASKS ONLY WHEN THERE IS SOMETHING TO LOSE. An empty composer leaves at
// once, because a confirmation over nothing trains an author to dismiss the
// dialog without reading it — which is exactly what makes it useless on the day
// it matters.
//
// The copy is the board's, and its two lines do different work: the question
// names what is being discarded, and "Nothing is kept" answers the question an
// author actually has — whether this comes back. It does not.

import { useEffect, useRef } from "react";

import { useCoversSurface } from "../covering-layer";
import { PillButton } from "../pill-button";

/** What the dialog asks about — the only thing that varies between its surfaces. */
export type DiscardSubject = "reply" | "edit" | "rest";

const QUESTIONS: Readonly<Record<DiscardSubject, string>> = {
  reply: "Discard this reply?",
  edit: "Discard the changes?",
  rest: "Discard the rest?",
};

const ANSWERS: Readonly<Record<DiscardSubject, string>> = {
  reply: "Nothing is kept.",
  edit: "Nothing is kept.",
  rest: "What landed stays. The rest isn't kept.",
};

export function DiscardConfirm({
  open,
  onKeepWriting,
  onDiscard,
  subject = "reply",
  testId = "discard-confirm",
}: {
  open: boolean;
  onKeepWriting: () => void;
  onDiscard: () => void;
  subject?: DiscardSubject;
  testId?: string;
}) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  // A dialog over a surface suspends its stage (Feed.md:31, `covering-layer.tsx`).
  useCoversSurface(open, "suspend");

  // A NATIVE `dialog`, opened with `showModal`, so the platform supplies the
  // focus trap, the backdrop and the Escape key rather than this component
  // re-implementing three things browsers already do correctly.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      data-testid={testId}
      aria-labelledby={`${testId}-title`}
      // Escape closes without discarding: the destructive answer is never the
      // one a stray keypress reaches.
      onCancel={(event) => {
        event.preventDefault();
        onKeepWriting();
      }}
      // A close request the dialog may not refuse still closes it — the
      // platform makes `cancel` uncancelable without a recent user
      // activation, as an Android back gesture can arrive. Closed while still
      // asked to be open is that close, and it is the safe answer; without it
      // the dialog would be shut while the flow believed it open, and the X
      // could never raise it again.
      onClose={() => {
        if (open) onKeepWriting();
      }}
      className="cg-dialog-in m-auto w-[calc(100%-3.375rem)] max-w-[22rem] rounded-extra-large border-0 bg-surface-container-high p-6 text-on-surface backdrop:bg-scrim/50"
    >
      {/* `headline-small` is a dialog heading's role; `title-medium` is a
          card's (readme §13, the audit answers, and the type table). */}
      <h2 id={`${testId}-title`} className="m-0 text-headline-small">
        {QUESTIONS[subject]}
      </h2>
      <p className="mt-2 mb-6 text-body-medium text-on-surface-variant">{ANSWERS[subject]}</p>
      <div className="flex justify-end gap-2">
        {/* Keep writing leads the pair and carries the emphasis: the safe
            answer is the easy one to hit, and the destructive one is never a
            default. */}
        <PillButton testId={`${testId}-discard`} variant="text" onClick={onDiscard}>
          Discard
        </PillButton>
        <PillButton testId={`${testId}-keep`} onClick={onKeepWriting}>
          Keep writing
        </PillButton>
      </div>
    </dialog>
  );
}
