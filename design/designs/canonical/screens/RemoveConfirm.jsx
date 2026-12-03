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
   through. Try again.`. The post beneath is not removed. `no-word-back` is
   the removal's approval that got no word back (jakob 2026-11-30, 18a + 20):
   it may or may not be taken, so the dialog stays locked as while it removes
   — `Keep it` reads `Close` — its line `Can't reach the server — this may or
   may not have gone through.`, and `Remove` reads `Retry`, which asks the
   server what became of the attempt before anything is signed again.

   REGISTERED under the `postDetail` prefix (seam 248), named as `RemoveMenu`
   is beneath, the dialog `dialog` as every confirm names it. 
   THE `answer` CHIP'S `removing` IS THE REMOVAL CLOSED ON (round 37, jakob
   2026-11-11): past 200ms `Remove` reads `Removing…`, and `Keep it` reads
   `Close` from the press itself; it, the scrim, Back and Escape close the
   dialog and the removal goes on, its wait on the removed thing's own row;
   if it does not go through, the post stands as it was and the removal is a
   row on `DidntSign` (jakob 2026-11-30, 16b + 22). The copy is drawn
   unnamed, so no path moves. */
export const NODE = "postDetail";
export const PROPS = { answer: { editor: "enum", options: ["asking", "failed", "refused", "no-word-back", "removing"], default: "asking" } };
export const VALS = `askingShown: this.props.answer === "asking" ? "block" : "none", failedShown: this.props.answer === "failed" ? "block" : "none", refusedShown: this.props.answer === "refused" ? "block" : "none", noWordBackShown: this.props.answer === "no-word-back" ? "block" : "none", removingShown: this.props.answer === "removing" ? "block" : "none"`;
export function Screen() {
  return (
    <>
      <DetailHeader items={OWN_POST_MENU} node="header" />
      <DetailColumn>
        <PostCard {...SOL_POST} variant="detail" bundle={mkBundle(0.1, 1)} node="card" />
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
      <div style={{ display: "{{noWordBackShown}}" }} data-node-chip="answer" data-node-key="no-word-back">
        <RemoveDialog kind="post" noWordBack node="dialog" />
      </div>
      <div style={{ display: "{{removingShown}}" }}>
        <RemoveDialog kind="post" removing />
      </div>
    </>
  );
}
