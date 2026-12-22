/* COMPOSE OPENED WITH A DRAFT ALREADY ON THE DEVICE (legacy conversion, the
   conformance round; reworked by jakob's re-review 2026-09-15). The wizard
   keeps what was started — leaving it never asks, because nothing is lost — so
   the next opening has to say so and offer both ways: back into the draft, or
   past it.

   THE DRAFT IS A `Card`, AND IT LEADS. It is the answer to a question the
   author has not asked yet ("where did that go?"), so it sits above the fresh
   start rather than beside it, and the pick step goes on underneath at 55% —
   present, clearly not the subject, and the thing Discard hands the author
   back. What the re-review added is the MARK: the card wears the brand's
   `--ring-task` edge, so the reason the screen is held is legible before a word
   of it is read.

   NO LINE STANDS BETWEEN THE CARD AND THE REGION, and no `PickPrompt`: there
   is no escape to offer here — the draft's own pair is the choice on this
   board — and the dimmed region beneath says how a new post starts.

   THE BODY IS `ComposeDraftBody`, drawn once: `ComposeDraftDiscard` is this
   board with the region's own answer raised over it, and a stage copied per
   board is a stage that drifts. The shape it draws is WEB's, on both
   platforms — the pick step's region (`PickRegion` held, jakob 2026-12-21),
   dimmed and out of reach — and the region's shield is what a tap on it
   finds. */
export function Screen() {
  return <ComposeDraftBody />;
}
