/* WHAT LANDED — level four, the floor of the Feed score's drill-down (backlog
   item 13). The two signed records behind one step, and below them there is
   nothing but the network's own published sequence.

   THIS IS THE HONESTY CASE'S LAST SCREEN. `architecture.md`'s feed query hands
   the client raw records and lets it rank them; `feed-ranking.md` §6.1 binds
   every implementation to compute the sum exactly rather than sample it, and §11
   says why: so any consumer can spot-check any ranking claim from public records
   alone. A drill-down that stopped at a summary would have asked to be believed.
   This one stops at the evidence.

   THE ARITHMETIC CLOSES HERE TOO. +0.10 / +0.10 and +0.45 / +0.10 add to the
   +0.55 / +0.20 the step carries — the fold a reader already meets as their
   current opinion, spelled out in the two records that make it.

   EACH RECORD NAMES THE ACT IT WAS, OLDEST FIRST (jakob 2026-12-10, records
   1 to 3; 2026-12-11, B3): the first, `Your first opinion of @ada`, then the
   later one, `You added to your opinion of @ada`, which holds the change it
   added, not the new value. The words for every step family are copy-voice's
   *The records' own words*; this board draws the opinion's and the feeling's.

   THE ROWS ARE INERT. A record is a fact with no destination of its own
   (`ContentRow`'s rule), and what a reader would chase is its identity, which
   the row states rather than hiding behind a tap.

   THE OLDER RECORD WEARS A DATE, not a rung of the ladder: past thirty days
   recency stops being a feeling and history takes over (copy-voice, *Ages*).

   THE KEY IS DISPLAY-ONLY (jakob 2026-09-12). It is drawn in mono because a
   reader checking a claim has to be able to see it, and the control that copies
   it arrives with the spot-check tooling that would give a copied key somewhere
   to go — a control that fills a clipboard nothing can yet read promises a
   workflow the product does not have.

   A FEELING ABOUT A TOPIC KEEPS THE LINE (jakob 2026-12-09, question 10): its
   two records open under `The two records behind how you feel about
   #saltmaps.`, as an opinion's do. The `step` chip draws it once; its two
   copies wrap only the unnamed line, so no named node moves into a chip copy,
   and its records read `How you first felt about #saltmaps` and `You added to
   how you feel about #saltmaps`.

   REGISTERED under the `feedEntry` prefix (round 7): the held thing `origin`,
   the opening line `note`, each record a `record` keyed by the key it prints,
   and the closing line `closingNote`. */
/* THE LEGAL DOORS (jakob 2026-12-22): a guest's page (the `reader` chip) ends
   with `LegalDoors`, above the bottom bar. */
export const NODE = "feedEntry";
export const PROPS = { ...READER_CHIP,
  step: { editor: "enum", options: ["opinion", "feeling"], default: "opinion" },
};
export const VALS = `opinionShown: this.props.step === "feeling" ? "none" : "contents", feelingShown: this.props.step === "feeling" ? "contents" : "none", recordFirst: this.props.step === "feeling" ? "How you first felt about #saltmaps" : "Your first opinion of @ada", recordLater: this.props.step === "feeling" ? "You added to how you feel about #saltmaps" : "You added to your opinion of @ada", ${READER_DOORS_VALS}`;
const STEP_RECORDS = [
  {
    what: "{{recordFirst}}",
    pair: { pDirected: 0.1, pInterest: 0.1 },
    when: "14.02.2026",
    key: "a0417be2c9d3f16b",
  },
  {
    what: "{{recordLater}}",
    pair: { pDirected: 0.45, pInterest: 0.1 },
    when: "8d",
    key: "3f9c2a41b77e0d58",
  },
];

export function Screen() {
  return (
    <>
      <PageHeader title="What landed" backHref="#" backLabel="Back to the step" node="header" />
      <ScoreColumn>
        <ScoreOrigin />
        <QuietNote node="note">
          <span style={{ display: "{{opinionShown}}" }} data-node-chip="step" data-node-key="opinion">
            <TraceStepLine text="The two records behind your opinion of @ada." />
          </span>
          <span style={{ display: "{{feelingShown}}" }} data-node-chip="step" data-node-key="feeling">
            <TraceStepLine text="The two records behind how you feel about #saltmaps." />
          </span>
        </QuietNote>

        <ActionLog records={STEP_RECORDS} />

        <QuietNote node="closingNote">
          These records are public. Anyone can run the same sum and land on the same number.
        </QuietNote>
        <LegalDoors shown="{{doorsShown}}" />
      </ScoreColumn>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
