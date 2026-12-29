/* A HOLD, SIGNING — AND ONE THAT DID NOT SIGN (the failure pack, jakob
   2026-09-30: vehicle (b), the SigningPending-style line on the target's row,
   the Snackbar charter untouched). A reference plate, like `PadPending`: two
   states of the everyday feed drawn so the row can be read, wired nowhere —
   the shell's controls are `Feed`'s, and every hold edge in the graph names
   this plate for its failure.

   A HOLD HAS NO SURFACE TO RE-RAISE. A failed Set keeps its pad and a failed
   seal keeps its seal; a press-and-hold opens nothing, so the only place its
   fault can stand is where the gesture was given — the target's own card,
   in its one row-line slot, inside the card under the action row (jakob
   2026-12-04, questions 4 and 19 (a)): the face never leaves the action
   row's line, level with the other actions, whether the line is one line
   or wraps. A snackbar would have been the other place, and the Snackbar
   charter keeps it for confirmations, save on the stream, which has no calm
   place for a line (jakob 2026-12-09).

   THE FIRST CARD IS STILL SIGNING. Signed acts wait for their signature, so
   the face has not moved: Tobias's post still wears the resting face of a
   reader with no opinion yet. The ring that filled during the hold stays
   closed around the face while the signing runs (jakob 2026-11-17, impl
   354, his A23), and no line stands under it, so the card keeps its height:
   `Signing…` is spoken from a visually hidden status once 200ms pass, never
   drawn. The anchor refuses a second hold until the answer comes. Signed,
   the ring goes, the face moves and the snackbar confirms, as it always
   has.

   THE SECOND CARD DID NOT SIGN. The reader's standing opinion of Ada's post
   is exactly what it was — the face never moved, so nothing has to move back.
   The row line is `SigningPending`'s `row` form: `That didn't sign.` in the
   failure voice, one of the three things `--error` may mean, and `Retry` as
   the bare word ending it, which asks the same hold again — its own wait
   the closed ring again, the line gone. It is short because the row is one
   line of controls by rule.

   THE THIRD CARD IS A COMFORT THAT FAILED (the failure pack: "a comfort
   that fails reverts and says so in the same place"; jakob 2026-10-01,
   backlog item 117). Save, unsave, hide, undo and unhide answer at the tap;
   when the answer is no, the change reverts — here Sol's post, saved from
   its menu, is unsaved again — and the row line says `That didn't
   go through.` in the failure voice with `Retry`, which asks the comfort
   again, never a signature. The face never moved, because a comfort is not
   an opinion. The plate grows to hold the third card.

   THE `hold` CHIP DRAWS THE MOMENT BEFORE (the K13 round): `holding` puts
   the first card a moment earlier — the finger still down on Tobias's face,
   300 of the 500ms gone — and the ring around the face stands three-fifths
   full, `primary`, clockwise from twelve o'clock. Lift before it closes and
   nothing spends; let it close and the card is the `signing` state this
   board draws by default.

   THE `failure` CHIP'S `no-word-back` (jakob 2026-12-03, question 36; on a
   card blessed 2026-12-04, question 4: "i visually do not mind it on the
   card.. the only thing that annoys me there visually is that the face is
   not in one line with the other actions anymore"). The second card's hold
   got no word back, so the signature may or may not have been taken: its
   row line reads the house's no-word-back sentence, `Can't reach the server
   — this may or may not have gone through.`, with a `Retry` that asks the
   server what became of the hold first, as on every other signing surface.
   The sentence is longer than one line, so the line wraps in the slot under
   the action row and the card grows beneath the row. On the stream the
   error snackbar says it instead (`Reel`'s `no-word-back`).

   THE `failure` CHIP'S `two-acts` (jakob 2026-12-08, "Yes, both (a)"): two
   acts on one card failed, the hold that did not sign and a save that did
   not go through. Every line stands in the one slot under the action row,
   one under the other, each with its own `Retry`: the hold's line first,
   the card's own act's under it, the order the web's slot stacks them
   (the stance's lines, then the host's). The card grows beneath the row;
   the row keeps its one line.

   THE `failure` CHIP'S `offline` (jakob 2026-12-28, O): the hold was made on
   a device that knows it has no network, so nothing left it. The row line
   reads `You're offline.` where `That didn't sign.` stands, `Retry` ending
   it as there. */
export const FRAME = { width: 390, height: 1600 };
export const PROPS = {
  hold: { editor: "enum", options: ["signing", "holding"], default: "signing" },
  failure: { editor: "enum", options: ["didnt-sign", "offline", "no-word-back", "two-acts"], default: "didnt-sign" },
};
export const VALS = `holdShown: this.props.hold === "holding" ? "block" : "none", signShown: this.props.hold === "holding" ? "none" : "block", didntSignShown: this.props.failure === "didnt-sign" ? "block" : "none", offlineShown: this.props.failure === "offline" ? "block" : "none", noWordBackShown: this.props.failure === "no-word-back" ? "block" : "none", twoActsShown: this.props.failure === "two-acts" ? "block" : "none"`;

export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter />} />
      <FeedList>
        <div style={{ display: "{{holdShown}}" }}>
          <PostCard {...TOBIAS_POST} stanceHoldProgress={0.6} />
        </div>
        <div style={{ display: "{{signShown}}" }}>
          <PostCard {...TOBIAS_POST} stanceSigning="held" />
        </div>
        <div style={{ display: "{{didntSignShown}}" }}>
          <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} stanceSigning="failed" />
        </div>
        <div style={{ display: "{{offlineShown}}" }}>
          <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} rowLine={<SigningPending row message="You're offline." onRetry={() => {}} />} />
        </div>
        <div style={{ display: "{{noWordBackShown}}" }}>
          <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} stanceSigning="noWordBack" />
        </div>
        <div style={{ display: "{{twoActsShown}}" }}>
          <PostCard
            {...ADA_POST}
            bundle={mkBundle(0.55, 0.2)}
            stanceSigning="failed"
            rowLine={<SigningPending row message="That didn't go through." onRetry={() => {}} />}
          />
        </div>
        <PostCard {...SOL_POST} stanceSigning="comfortFailed" />
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline />
    </>
  );
}
