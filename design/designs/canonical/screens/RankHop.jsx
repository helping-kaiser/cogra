/* ONE STEP — level three of the Feed score's drill-down (backlog item 13). A
   step row on `RankPath` opens it, and it answers the question a folded step
   raises the moment a reader sees it: one face stands there, and the row under
   it said two opinions. Which two, and why do they read as one?

   THE FIRST STEP IS THE ONE DRAWN, because it is the reader's own: what they
   said about @ada, twice, over eight days. A step out of somebody else's hands
   would show the same anatomy and teach less.

   THE FOLD IS THE CONTENT OF THIS SCREEN. `feed-ranking.md` §3.2: what carries a
   step is the folded net of every opinion behind it, not the newest one and not
   their average — the same fold the pad already shows a reader as their Current
   opinion. So the block states the folded value, how many records stand behind
   it, and when the newest of them landed; the note says the rest in the word the
   reader owns.

   THE WAY DOWN IS THE `FactRow`'s OWN ACTION, which is the master's slot for
   exactly this: one line, one word at its end. A separate row would have made
   the records look like a fifth fact about the step rather than what the step is
   made of.

   REGISTERED under the `feedEntry` prefix (round 7): the held thing `origin`,
   the step's `trace`, the place line `note`, its three facts `carries`,
   `behind` (with `Show them` as its `action`) and `newest`, and the fold's
   line `foldNote`. */
/* THE LEGAL DOORS (jakob 2026-12-22): a guest's page (the `reader` chip) ends
   with `LegalDoors`, above the bottom bar. */
export const NODE = "feedEntry";
export const PROPS = READER_CHIP;
export const VALS = READER_DOORS_VALS;
export function Screen() {
  return (
    <>
      <PageHeader title="One step" backHref="#" backLabel="Back to the path" node="header" />
      <ScoreColumn>
        <ScoreOrigin />

        <div style={{ display: "flex", justifyContent: "center", padding: "4px 0" }}>
          <PathTrace people={[SCORE_VIEWER, ADA_FACED]} size={32} node="trace" />
        </div>

        <QuietNote node="note">
          <TraceStepLine text="Your opinion of @ada" />
        </QuietNote>

        <StepSummary
          pair={{ pDirected: 0.55, pInterest: 0.2 }}
          behind="2 opinions"
          newest="8d"
          onOpenRecords={() => {}}
        />

        <QuietNote node="foldNote">
          You have given @ada two opinions. They add up to one, and that one is what carries.
        </QuietNote>
        <LegalDoors shown="{{doorsShown}}" />
      </ScoreColumn>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
