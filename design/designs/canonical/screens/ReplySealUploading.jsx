/* THE REPLY'S SEAL, GATED ON ITS PICTURES (jakob's ruling, the night batch
   2026-10-01 — audit K6.2). `Next` pressed while a reply's media is still going
   up reaches this seal — the reply's own, never the post's. The post's gated
   seal says `Sign and publish`, reads one axis, offers no add-rows, backs into
   the post wizard and leaves with "draft kept"; a reply keeps no draft, so
   every one of those would be a wrong word or a wrong way back here.

   IT IS `ReplySeal` WITH THE GATE OVER THE FOOT. `ReplySealBody` at
   `uploading`: the read-back, the acts card with its add-rows, the three
   facts, the note — unchanged — and `UploadStatusLine` above `Sign comment`:
   nothing signs until the content it signs exists. The header's X is the
   reply's own, `Leave — the reply is discarded`, through `DiscardConfirm` as
   from every reply stage.

   THE GATE NAMES ITS CONTENT (jakob 2026-10-02, pads 3): a clip from
   `ReplyVideo` reads `…signing waits for the video.`, pictures `…for the
   pictures.`

   THE COMMIT STAYS ENABLED THROUGH THE GATE (jakob 2026-10-02, the fix-fix
   round's 20), drawn as it is at rest. Pressed, its label swaps in place to
   `Signing comment…` — the failure pack's label-swap idiom (`SealFooter`'s
   `busy`), Back reading `Close` from the press — and signing proceeds the moment the
   bytes land; no second press is asked. The slow line counts from the press
   (jakob 2026-10-02, the residue round's Q6): 5s after it the subline under
   the total swaps to `Still signing — the network is slow right now.`,
   whether the bytes have landed yet or not.

   THE GATE CAN FAIL. An upload that does not land while the reader waits here
   turns the line into its fault reading (`ReplySealUploadFailed`): the fact,
   `Signing waits for it.` and Retry. A press held at the gate drops there
   (jakob 2026-10-02, the residue round's Q5): `Retry` re-gates, and the
   reader presses again.

   A PATTERN EXEMPLAR (readme §13, *Canvas pages and flows*): only the gated
   commit is this board's own; the header, the acts card and the rows are
   `ReplySeal`'s controls, wired on that board. 
   THE `state` CHIP'S `signing` IS A PRESS WHILE THE UPLOADS RUN, CLOSED ON
   (round 37): past 200ms `Signing comment…` stands over `Close`; Close, the
   arrow and the X leave while the pictures finish and the signing proceeds.
   An upload that fails after Close signs nothing and says so at the branch's
   end, as a failed signing does (`SigningAfterClose`). */
export const PROPS = { state: { editor: "enum", options: ["rest", "signing"], default: "rest" } };
export const VALS = `restFootShown: this.props.state === "signing" ? "none" : "flex", signFootShown: this.props.state === "signing" ? "flex" : "none", leaveLabel: this.props.state === "signing" ? "Close" : "Leave — the reply is discarded"`;

export function Screen() {
  return <ReplySealBody uploading={{ done: 1, total: 2 }} signChip />;
}
