/* DISCARD THIS REPLY? (legacy conversion, lane C) — the one ask the wizard's X
   raises, and only where leaving costs something. The post wizard keeps its
   draft and leaves silently; a reply, a comment edit and a post edit keep
   nothing, so a composer with words in it, or an edit changed since it
   opened, stops to check (`WizardHeader`'s two ways out). The edits ask
   `Discard the changes?` over the same `Nothing is kept.` — the board draws
   the reply's title (the post edit's ask, jakob 2026-10-14).

   THE SAFE ACTION IS THE FILLED ONE, as it is everywhere else in the system —
   `RemoveConfirm`'s weighting. A think-twice dialog exists to make the costly
   answer deliberate, so the destructive word stays quiet and the way back
   carries the weight; a filled Discard would hand the heaviest control on the
   board to the answer the dialog was raised to slow down.

   THE COMPOSER BENEATH IS `ReplyDraft`, the same body `ReplyCompose` draws, so
   the dialog sits over the real stage rather than a copy of it.

   AN EDIT THAT LANDED IN PART ASKS ANOTHER QUESTION (jakob 2026-12-29, answers
   147, point 9): what landed cannot be discarded, so the title names only what
   is left, `Discard the rest?`, over `What landed stays. The rest isn't
   kept.`, the two answers as they stand. The `over` chip draws it on the post's
   edit and on the comment's, each as its board draws `part` =
   `content-landed`: the edit's own record in, the picked tag refused. */
export const PROPS = { over: { editor: "enum", options: ["reply", "post-edit-landed", "comment-edit-landed"], default: "reply" } };
export const VALS = `overReply: this.props.over === "reply" ? "contents" : "none", overPostEdit: this.props.over === "post-edit-landed" ? "contents" : "none", overCommentEdit: this.props.over === "comment-edit-landed" ? "contents" : "none", discardTitle: this.props.over === "reply" ? "Discard this reply?" : "Discard the rest?", discardBody: this.props.over === "reply" ? "Nothing is kept." : "What landed stays. The rest isn't kept.", tagRing: "1px solid var(--error)", tagRefusedShown: "block", tagSecondShown: "inline-flex", withdrawnShown: "none"`;
export function Screen() {
  return (
    <>
      <div style={{ display: "{{overReply}}" }}>
        <ReplyDraft />
      </div>
      <div style={{ display: "{{overPostEdit}}" }}>
        <EditComposeBody tagHoles left={1} />
      </div>
      <div style={{ display: "{{overCommentEdit}}" }}>
        <CommentEditBody tagHoles left={1} />
      </div>
      <DialogSurface
        onScrimPress={() => {}}
        title="{{discardTitle}}"
        body="{{discardBody}}"
        actions={
          <>
            <Button variant="text">Discard</Button>
            <Button>Keep writing</Button>
          </>
        }
      />
    </>
  );
}
