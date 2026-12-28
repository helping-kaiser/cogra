/* THE FAULT IN PLACE (legacy conversion, lane C) — the pattern board for a
   transport failure, drawn where one actually happens: the post's seal, after
   Sign and publish didn't reach anything.

   IT IS `ComposeSeal`, UNSENT — and now literally so: the board is
   `ComposeSealBody` in its `offline` state (the failure pack, 2026-09-30,
   componentized before it was altered). Same header slots, same acts card,
   same three facts, because the whole point of the pattern is that nothing is
   taken away when a send fails. What the author signed is still exactly what
   they read a moment ago, still there to check, and the fault is added at the
   foot rather than replacing the surface with an error screen.

   THE ALERT IS `TransportError`, which is where the system keeps its failure
   voice — the one place `--error` is spent on a line of prose, and the reason
   a fault reads as a fault rather than as a warning-coloured note.

   THE FOOT IS NOT `SealFooter`. That footer's pair is commit-and-go-back, and
   there is nothing to commit until the send works: what stands here instead is
   the retry, outlined because it is not a new commitment, over the same way
   back the seal has.

   THE GRAMMAR, WHOLE (jakob, the failure pack — the seal's faults speak it).
   A fault is said where the thing it is about stands, and the rest of the
   surface stays readable:
   - a fault about the WHOLE SIGNING — no answer, a server fault, a signature
     that did not verify — takes the commit's place, as drawn here, in its
     code's words (copy-voice, *Faults by code*); Retry asks the same thing
     again;
   - a refusal of ONE STAGED ACT has two cases. A cited post that never
     landed is said on that act's row, with Remove it and no Retry, and the
     commit stays, because a refusal stages nothing (`SealFaultRow`). Any
     other is a bug the picker should have blocked, said in the notice panel
     in the commit's place, with Try again (`SealFaultBug`);
   - the WRITE RULE's refusal is not a fault at all: nothing was staged or
     spent, so the commit's place takes the notice panel and the way out keeps
     the draft (`WriteRuleFailed`).
   Off the seal the grammar holds unchanged: a form keeps its fields and its
   submit, and the fault stands in `SignInError`'s slot above the submit —
   `That didn't send. Try again.` — the submit itself being the retry (jakob
   2026-10-05), a pad keeps its pick with the fault above
   its commit row (`PadFailed`), and a hold, which has no surface to re-raise,
   says it on the target's row (`RowSigning`).

   THREE STATES ON EVERY SIGNING SURFACE (jakob 2026-11-30, 18a + 20: "on
   'did not work' -> retry; on 'still working on it' -> state so and don't
   allow change; on 'no word back' … -> state so and dont allow change").
   It did not work — an answered refusal, or no answer before the approval
   left, so nothing can have been taken: the lines above with `Retry`, and the
   content may be changed. Still working: the wait and the slow line
   (`SealSigningSlow`); nothing changes. No word back on the approval, so the
   act may or may not be taken: the `answer` chip's `no-word-back`, the line
   `Can't reach the server — this may or may not have gone through.` in the
   commit's place over an outlined `Retry`, the seal locked exactly as while
   it signs — the way out reads `Close`, the X is named so, and the fact rows
   do not open. `Retry` first asks the server what became of the attempt,
   then finishes as taken or signs the same act again; `Close` leaves, and the
   act stands as a row on `DidntSign` in the same words.

   THE DEVICE KNOWS IT HAS NO NETWORK (jakob 2026-12-28, O): the `answer`
   chip's `offline`. Nothing left the device, so it is the state that did not
   work, in words that say why: `You're offline. Check your connection and try
   again.` where `That didn't send. Try again.` stands, everything else as
   `unsent` draws it.

   A BATCH THAT LANDED IN PART (jakob 2026-11-30, 25; a PROPOSAL drawn) is
   the `answer` chip's `part-landed`: the attempt read back after a fault
   finds the post and its tags out and the two citations not. The acts card
   marks each landed row `Landed` in its count's slot, the total counts the
   rest (`2 things, signed together`), and the commit signs only the rest,
   `Sign 2 things`; the way out reads `Close`, and after it the rest is one
   row on `DidntSign`. The seal's promise in its "?", that the parts land
   together or none does, stays as written: the L1 author has been asked. */
export const PROPS = { answer: { editor: "enum", options: ["unsent", "offline", "no-word-back", "part-landed"], default: "unsent" } };
export const VALS = `offlineShown: this.props.answer === "offline" ? "contents" : "none", unsentShown: this.props.answer === "unsent" ? "contents" : "none", noWordBackShown: this.props.answer === "no-word-back" ? "contents" : "none", partLandedShown: this.props.answer === "part-landed" ? "contents" : "none"`;
export function Screen() {
  return (
    <>
      <div style={{ display: "{{unsentShown}}" }}>
        <ComposeSealBody state="offline" />
      </div>
      <div style={{ display: "{{offlineShown}}" }}>
        <ComposeSealBody state="noNetwork" />
      </div>
      <div style={{ display: "{{noWordBackShown}}" }}>
        <ComposeSealBody state="noWordBack" />
      </div>
      <div style={{ display: "{{partLandedShown}}" }}>
        <ComposeSealBody state="partLanded" cited={2} />
      </div>
    </>
  );
}
