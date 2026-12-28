/* THE PAD, AFTER A SIGNING THAT DID NOT GO THROUGH (the failure pack, jakob
   2026-09-30: a failed signed act re-raises its own surface, with Retry) —
   the pattern board for every pad's Set, the way `NetworkError` is for every
   seal's commit.

   SET WAITS FOR ITS SIGNATURE, SO THE PAD NEVER CLOSED. Past 200ms it read
   `Setting…` and went inert; the answer that came back was a fault, so the
   pad is exactly where it was: the same target, the same standing line, the
   knob still at the reader's pick, the landing line still reading what it
   would come to. Nothing the reader chose is lost.

   THE FAULT TAKES THE COMMIT'S PLACE — `NetworkError`'s grammar, at the
   pad's scale. `TransportError`'s line stands above the commit row in the
   seal's own words, and Set's slot becomes `Retry`, outlined because it is
   not a new commitment but the same one asked again. `Cancel` and the
   walk-away keep their places: the way out is the way out it always was.

   THE FIXTURE IS `PadStanding`'S, deliberately — @ada, one standing edge at
   +1.00 / +1.00, the pick pulling back to −0.55 / −0.15 — so the pair reads
   as one pad in two moments, and the shell beneath is the everyday feed for
   the reason given there.

   THE `moment` CHIP DRAWS THE WAIT BEFORE THE ANSWER, AND ITS WAY OUT
   (jakob 2026-11-11: once Set is pressed the act is done; nothing cancels
   it, and the way out only closes the pad so the reader need not wait).
   `pressed` is the pad inside the first 200ms after Set (jakob 2026-11-11:
   "swap at the press everything else would be missleading"): the way out
   already reads `Close`, in the place `Cancel` stood, while Set still reads
   `Set`, unchanged and refusing a second press — the one exception to the
   200ms law. `setting` is the pad past 200ms: `Setting…` in Set's slot,
   inert and never dimmed, the pick, the field and the landing line as they
   were — and beside it `Close`. `closed` is that Close
   pressed: the pad closes and the act goes on, its wait carried by the
   target's own row — the closed ring around Ada's face, as after a hold,
   `Signing…` spoken only (round 51 act 2), the face still the standing's and the anchor refusing a
   second hold. Signed, the ring goes, the face moves and the snackbar
   confirms; not signed, the ring goes, the face stands as it was, and the
   pick is a row on `DidntSign`, whose `Retry` asks the same pick again, the
   feed's head carrying the door card (jakob 2026-11-30, 16b + 22). A press
   outside the pad, Back and Escape do what Close does, from the press on.
   `failed` is this board's own moment.

   `no-word-back` IS SET'S APPROVAL WITH NO WORD BACK (jakob 2026-11-30, 18a
   + 20): the act may or may not be taken. The line `Can't reach the server —
   this may or may not have gone through.` stands above the commit row, Set's
   slot reads an outlined `Retry`, and the pad stays locked exactly as while
   it signs: the way out reads `Close` and the knob does not move. `Retry` first asks the server what became of the attempt,
   then finishes as taken or signs the same pick again.

   `half-signed` AND `half-signed-walk-back` ARE THE PAD OPENED LATER ON A
   TARGET THAT STILL HAS ONE (jakob 2026-12-28, answers 143: "we ask the user
   if they want to retry or drop it"): an act of the reader toward this target
   was signed once on this device and its approval was never sent. No new
   opinion, walk-back or vouch goes over it, so a notice stands where the
   landing line and the commit row stand, `PadWriteRule`'s place, naming the
   act, over `Drop it` and `Sign it`. The pick stands at the pad's own
   default. `Sign it` asks the same signing again; `Drop it` lets the act go
   without a word and the pad is the ordinary pad. A vouch's notice reads
   `vouch`. The other moments are the pad still open after its own press,
   where a changed pick lets the failed one go with no second notice.

   REGISTERED under the `feed` prefix (round 48, seam 320-16), named as
   `PadStanding` names the same pad over the same feed: the band, its
   `filterTrigger`, the bottom bar, and the post `card` keyed by its id in
   each of the seven `moment` copies, its open pad `card.actionRow.stance.pad.*`.
   The wash stays unnamed. */
export const NODE = "feed";
export const PROPS = { moment: { editor: "enum", options: ["failed", "no-word-back", "pressed", "setting", "closed", "half-signed", "half-signed-walk-back"], default: "failed" } };
export const VALS = `failedShown: this.props.moment === "failed" ? "block" : "none", noWordBackShown: this.props.moment === "no-word-back" ? "block" : "none", pressedShown: this.props.moment === "pressed" ? "block" : "none", settingShown: this.props.moment === "setting" ? "block" : "none", closedShown: this.props.moment === "closed" ? "block" : "none", halfSignedShown: this.props.moment === "half-signed" ? "block" : "none", halfSignedWalkBackShown: this.props.moment === "half-signed-walk-back" ? "block" : "none", washShown: this.props.moment === "closed" ? "none" : "block"`;

const PULLED_BACK = { pDirected: -0.55, pInterest: -0.15 };

export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter node="filterTrigger" />} node="band" />
      <FeedList>
        <div style={{ display: "{{failedShown}}" }} data-node-chip="moment" data-node-key="failed">
          <PostCard {...ADA_POST} bundle={mkBundle(1, 1)} stanceOpen stancePadInset={80} stanceDefaultPick={PULLED_BACK} stanceSigning="failed" node="card" />
        </div>
        <div style={{ display: "{{noWordBackShown}}" }} data-node-chip="moment" data-node-key="no-word-back">
          <PostCard {...ADA_POST} bundle={mkBundle(1, 1)} stanceOpen stancePadInset={80} stanceDefaultPick={PULLED_BACK} stanceSigning="noWordBack" node="card" />
        </div>
        <div style={{ display: "{{pressedShown}}" }} data-node-chip="moment" data-node-key="pressed">
          <PostCard {...ADA_POST} bundle={mkBundle(1, 1)} stanceOpen stancePadInset={80} stanceDefaultPick={PULLED_BACK} stanceSigning="pressed" node="card" />
        </div>
        <div style={{ display: "{{settingShown}}" }} data-node-chip="moment" data-node-key="setting">
          <PostCard {...ADA_POST} bundle={mkBundle(1, 1)} stanceOpen stancePadInset={80} stanceDefaultPick={PULLED_BACK} stanceSigning="busy" node="card" />
        </div>
        <div style={{ display: "{{closedShown}}" }} data-node-chip="moment" data-node-key="closed">
          <PostCard {...ADA_POST} bundle={mkBundle(1, 1)} stanceSigning="busy" node="card" />
        </div>
        <div style={{ display: "{{halfSignedShown}}" }} data-node-chip="moment" data-node-key="half-signed">
          <PostCard {...ADA_POST} bundle={mkBundle(1, 1)} stanceOpen stancePadInset={80} stanceDefaultPick={{ pDirected: 0.1, pInterest: 0.1 }} stanceSigning="halfOpinion" node="card" />
        </div>
        <div style={{ display: "{{halfSignedWalkBackShown}}" }} data-node-chip="moment" data-node-key="half-signed-walk-back">
          <PostCard {...ADA_POST} bundle={mkBundle(1, 1)} stanceOpen stancePadInset={80} stanceDefaultPick={{ pDirected: 0.1, pInterest: 0.1 }} stanceSigning="halfWalkBack" node="card" />
        </div>
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />

      {/* The wash sits over the shell; the parked pad (fixed, above it) stays
          sharp. Closed, the pad is gone and so is its wash. */}
      <div aria-hidden="true" style={{ display: "{{washShown}}", position: "absolute", inset: 0, background: "var(--scrim-dialog)" }} />
    </>
  );
}
