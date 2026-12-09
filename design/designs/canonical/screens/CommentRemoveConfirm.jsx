/* REMOVE THIS COMMENT? — the think-twice dialog behind your own comment's
   `Remove` (the comment-removal round, 2026-10-01).

   THE POST'S CONFIRM WITH THE NOUNS SWAPPED (`RemoveDialog`, the confirm-nouns
   rule): the same title shape, the same two sentences, the same pair — the safe
   answer filled, `Remove` a text button in no colour. The one change the kind
   makes is where the mark keeps its place: a comment has one spot, in its own
   thread, where a post's place stands in threads (copy-voice, the whole-comment
   confirm).

   THE SURFACE BENEATH IS THE THREAD, whole and inert, still where the reader
   opened the menu (`REMOVED_COMMENT_SCROLL`): the menu has closed, and the
   dialog comes up over the sheet the reader asked from — lifted above it the
   way `ReplyKeyAbsent`'s notice is.

   THE `answer` CHIP DRAWS THE REMOVAL THAT DID NOT GO THROUGH (seam 248,
   RM-G7): the post's state at comment scale, `RemoveConfirm`'s chip — the
   dialog stays up over the thread, `That didn't send. Try again.` above the
   pair, `Remove` reading `Retry`, and @sol's comment still whole beneath.

   REGISTERED under the `postDetail` prefix (seam 248), once the thread was
   named: the detail as `CommentMenu` names it, the thread `threadSheet`, and
   the dialog `dialog` — raised over the sheet, not inside it, as the post's
   is over the detail. 
   THE `answer` CHIP'S `removing` IS THE REMOVAL CLOSED ON (round 37, jakob
   2026-11-11): past 200ms `Remove` reads `Removing…`, and `Keep it` reads
   `Close` from the press itself; it, the scrim, Back and Escape close the
   dialog and the removal goes on, its wait and its answer on the removed
   thing's own row: a removal signs nothing, so its failure is the line
   under the comment's words, `That didn't go through.` with `Retry`, and no
   row on `DidntSign` (round 74, *proposed*). The copy is drawn unnamed, so
   no path moves.

   ITS `closedRemoving` AND `closedFailed` ARE THAT ROAD IN THE THREAD (round
   83, part h; jakob 2026-12-07, point 5 (a), and 2026-12-04, questions 18
   and 19 (a)): the dialog gone, the comment's row line stands in the comment
   card's one slot under its action row, `RemoveConfirm`'s two lines word for
   word — `Removing…` quiet while the removal is out, `That didn't go
   through.` with `Retry` when it fails. Drawn copies carrying no name, as
   the post's are. */
export const NODE = "postDetail";
export const PROPS = { answer: { editor: "enum", options: ["asking", "failed", "refused", "removing", "closedRemoving", "closedFailed"], default: "asking" } };
export const VALS = `askingShown: this.props.answer === "asking" ? "block" : "none", failedShown: this.props.answer === "failed" ? "block" : "none", refusedShown: this.props.answer === "refused" ? "block" : "none", removingShown: this.props.answer === "removing" ? "block" : "none", closedShown: ["closedRemoving", "closedFailed"].includes(this.props.answer) ? "block" : "none", closedRemovingShown: this.props.answer === "closedRemoving" ? "block" : "none", closedFailedShown: this.props.answer === "closedFailed" ? "block" : "none"`;
export function Screen() {
  return (
    <>
      <ThreadDetail />
      <CommentsThreadSheet
        scrolledBy={REMOVED_COMMENT_SCROLL}
        solRowLineShown="{{closedShown}}"
        solRowLine={
          <>
            <div style={{ display: "{{closedFailedShown}}" }}>
              <SigningPending row message="That didn't go through." onRetry={() => {}} />
            </div>
            <div style={{ display: "{{closedRemovingShown}}" }}>
              <SigningPending row quiet message="Removing…" />
            </div>
          </>
        }
        node="threadSheet"
      />
      <div style={{ display: "{{askingShown}}" }} data-node-chip="answer" data-node-key="asking">
        <RemoveDialog kind="comment" overSheet node="dialog" />
      </div>
      <div style={{ display: "{{failedShown}}" }} data-node-chip="answer" data-node-key="failed">
        <RemoveDialog kind="comment" overSheet failed node="dialog" />
      </div>
      {/* `refused` (round 51): the server answered no — the line reads
          `That didn't go through. Try again.`, the rest as `failed`. */}
      <div style={{ display: "{{refusedShown}}" }} data-node-chip="answer" data-node-key="refused">
        <RemoveDialog kind="comment" overSheet refused node="dialog" />
      </div>
      <div style={{ display: "{{removingShown}}" }}>
        <RemoveDialog kind="comment" overSheet removing />
      </div>
    </>
  );
}
