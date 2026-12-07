/* Remove — the think-twice dialog. The SAFE action is the filled one.

   AND `Remove` CARRIES NO COLOUR (jakob 2026-09-15: "probabely non
   destructive? a removal is not an error no?"). §11's rule needs no exception
   here: the error role is for something that went wrong, and a reader removing
   their own post is doing exactly what they meant to. What makes this dialog
   careful is the emphasis — the safe action filled, the removal a text button
   — and the two sentences above it, not a red word. `SeveranceConfirm` and
   `RejectConfirm` were already drawn this way.

   THE DIALOG IS `_shared.jsx`'s `RemoveDialog`, the post's kind of it: the
   comment's confirm (`CommentRemoveConfirm`) draws the same anatomy with its
   own nouns.

   THE `answer` CHIP DRAWS THE REMOVAL THAT DID NOT GO THROUGH (seam 248; the
   chip's name is `SeveranceConfirm`'s). `asking` is the dialog as raised;
   `failed` is the same dialog after a removal that got no answer — still up,
   `That didn't send. Try again.` in its `line` slot above the pair, `Remove`
   reading `Retry`. `refused` is the removal the server answered no (round
   51, jakob 2026-11-17, impl 348): the same dialog, its line `That didn't go
   through. Try again.`. The post beneath is not removed. A removal signs
   nothing (`api-spec.md`, `removeContent`): it is an ordinary request,
   and removing a removed record answers the same, so the dialog has no
   no-word-back state; those two are what it can answer (round 74,
   *proposed*).

   REGISTERED under the `postDetail` prefix (seam 248), named as `RemoveMenu`
   is beneath, the dialog `dialog` as every confirm names it. 
   THE `answer` CHIP'S `removing` IS THE REMOVAL CLOSED ON (round 37, jakob
   2026-11-11): past 200ms `Remove` reads `Removing…`, and `Keep it` reads
   `Close` from the press itself; it, the scrim, Back and Escape close the
   dialog and the removal goes on, its wait on the removed thing's own row;
   if it does not go through, the post stands as it was and the line under
   its words reads `That didn't go through.` with `Retry`, the act on a
   card's form (round 74, *proposed*; `FeedRemoveConfirm`'s `closedFailed`
   draws it). The copy is drawn unnamed, so no path moves.

   ITS `closedRemoving` AND `closedFailed` ARE THAT ROAD ON THE POST'S PAGE
   (round 83, part g; jakob 2026-12-04, questions 18 and 19 (a)): the dialog
   gone, the post's row line stands in the card's one slot under its action
   row, `FeedRemoveConfirm`'s two lines word for word — `Removing…` quiet
   while the removal is out, `That didn't go through.` with `Retry` when it
   fails. Drawn copies carrying no name, as the feed's are. */
export const NODE = "postDetail";
export const PROPS = { answer: { editor: "enum", options: ["asking", "failed", "refused", "removing", "closedRemoving", "closedFailed"], default: "asking" } };
export const VALS = `askingShown: this.props.answer === "asking" ? "block" : "none", failedShown: this.props.answer === "failed" ? "block" : "none", refusedShown: this.props.answer === "refused" ? "block" : "none", removingShown: this.props.answer === "removing" ? "block" : "none", closedShown: ["closedRemoving", "closedFailed"].includes(this.props.answer) ? "block" : "none", closedRemovingShown: this.props.answer === "closedRemoving" ? "block" : "none", closedFailedShown: this.props.answer === "closedFailed" ? "block" : "none"`;
export function Screen() {
  return (
    <>
      <DetailHeader items={OWN_POST_MENU} node="header" />
      <DetailColumn>
        <PostCard
          {...SOL_POST}
          variant="detail"
          bundle={mkBundle(0.1, 1)}
          rowLineShown="{{closedShown}}"
          rowLine={
            <>
              <div style={{ display: "{{closedFailedShown}}" }}>
                <SigningPending row message="That didn't go through." onRetry={() => {}} />
              </div>
              <div style={{ display: "{{closedRemovingShown}}" }}>
                <SigningPending row quiet message="Removing…" />
              </div>
            </>
          }
          node="card"
        />
      </DetailColumn>
      <div style={{ display: "{{askingShown}}" }} data-node-chip="answer" data-node-key="asking">
        <RemoveDialog kind="post" node="dialog" />
      </div>
      <div style={{ display: "{{failedShown}}" }} data-node-chip="answer" data-node-key="failed">
        <RemoveDialog kind="post" failed node="dialog" />
      </div>
      <div style={{ display: "{{refusedShown}}" }} data-node-chip="answer" data-node-key="refused">
        <RemoveDialog kind="post" refused node="dialog" />
      </div>
      <div style={{ display: "{{removingShown}}" }}>
        <RemoveDialog kind="post" removing />
      </div>
    </>
  );
}
