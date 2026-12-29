/* DISCARD THIS POST? (jakob 2026-10-01, the bug register's third way out) —
   the ask `Discard the post` raises on `SealFaultBug`. Losing a draft is
   costly and cannot be undone, so it asks first: the undo-vs-confirm rule
   (§11, *Dialogs*), at post scale over the seal.

   IT IS THE DRAFT DISCARD'S DIALOG, RAISED FROM THE SEAL. `DiscardConfirm` asks
   at reply scale and `ComposeDraftDiscard` asks from the pick region, where its words
   are about picking pictures; neither says what discarding from the seal
   means, so this board says it — the whole post goes, with what it cited and
   tagged, and nothing was ever signed.

   THE SAFE ACTION IS THE FILLED ONE — `DiscardConfirm`'s weighting and §11's
   rule — and both words take their object, `ComposeDraftDiscard`'s reason: the
   seal behind the scrim carries `Discard the post` of its own, inert under the
   wash. No `error` colour: a reader discarding a post they no longer want is
   doing what they meant to.

   THE STAGE BENEATH IS `ComposeSealBody` in its bug state, the same body
   `SealFaultBug` draws, so the dialog sits over the real screen.

   A TAG TAKEN, ITS NEW POST NOT (jakob 2026-12-29, answers 147, point 10): the
   `landed` chip's `tag-alone`. Something was signed, so the body ends after
   what the draft takes with it, over the seal as `SealFaultBug` draws it. */
export const PROPS = { landed: { editor: "enum", options: ["none", "tag-alone"], default: "none" } };
export const VALS = `noneLandedShown: this.props.landed === "none" ? "contents" : "none", tagAloneShown: this.props.landed === "tag-alone" ? "contents" : "none", discardBody: this.props.landed === "tag-alone" ? "The draft goes, with its pictures, tags and citations." : "The draft goes, with its pictures, tags and citations. Nothing was signed, so nothing else changes."`;
export function Screen() {
  return (
    <>
      <div style={{ display: "{{noneLandedShown}}" }}>
        <ComposeSealBody state="bug" />
      </div>
      <div style={{ display: "{{tagAloneShown}}" }}>
        <ComposeSealBody state="bugTagAlone" />
      </div>
      <DialogSurface
        onScrimPress={() => {}}
        title="Discard this post?"
        body="{{discardBody}}"
        actions={
          <>
            <Button variant="text">Discard it</Button>
            <Button>Keep the draft</Button>
          </>
        }
      />
    </>
  );
}
