/* ONE PATH — level two of the Feed score's drill-down (backlog item 13). A path
   row on `FeedEntry` opens it, and it says what that one route does and what it
   is made of.

   THE STRONGEST PATH IS THE ONE DRAWN, and it is the instructive one: it runs
   through the author herself, so its two steps are of two different kinds — an
   opinion the reader gave, and the author's own publishing of the post. A board
   drawing two opinion steps would have hidden that a publish is a step at all.

   WHY A PUBLISH CARRIES. `feed-ranking.md` §4's traversal table puts Publish
   among the families traversable at the folded weight, and the composer's seal
   already tells the author that signing publishes their own opinion with it
   (`ComposeSealBody`'s "Your opinion" row). So the last step into the post is
   @ada's own — which is also why its age is the post's age.

   THE FACTS COME BEFORE THE STEPS. What the path does is what the reader came
   for; how it is built is the answer underneath. The ages are on the ladder like
   every other timestamp, and the newest one is the path's own last step, because
   only the last step decays (§5.3) — an old friendship with a fresh opinion at
   its end competes at full weight, and that is the fact this block makes
   checkable.

   NO STEP CARRIES A NUMBER OF ITS OWN. A path's contribution is not the product
   of the opinions drawn along it — the per-step weight is damped and tier-bound
   (§3.1) and only the terminal step decays — so a figure on every row would
   invite an arithmetic that does not hold. Each step states what carries it and
   when; the path states what it adds.

   A STEP ANOTHER GAVE NAMES NO GIVER (jakob 2026-11-30, question 12: "i
   dont want wrapping cards there", "always cut off with '...'"). The faces
   above the steps already say who gave each one, so the row gives its one
   line to the thing: `Published it`, `Opinion of @tobias`, `Tagged it
   #saltmaps`. The reader's own steps keep `Your` and `you`; under a
   borrowed view every step takes the giver-less form. The row never wraps
   and is cut at its end with "…" (`ContentRow`'s title, the long-names
   law's case 2).

   REGISTERED under the `feedEntry` prefix (round 7): the held thing `origin`,
   the path's `trace`, its two facts `adds` and `newest`, `The steps`
   `stepsLabel`, and each step a `step` keyed by its place along the path. */
/* THE LEGAL DOORS (jakob 2026-12-22): a guest's page (the `reader` chip) ends
   with `LegalDoors`, above the bottom bar. */
export const NODE = "feedEntry";
export const PROPS = READER_CHIP;
export const VALS = READER_DOORS_VALS;
export function Screen() {
  return (
    <>
      <PageHeader title="One path" backHref="#" backLabel="Back to the paths" node="header" />
      <ScoreColumn>
        <ScoreOrigin />

        <div style={{ display: "flex", justifyContent: "center", padding: "4px 0" }}>
          <PathTrace people={SCORE_PATHS[0].people} size={32} node="trace" />
        </div>

        <PathSummary adds="+6.80" newest="2h" />

        <SectionLabel node="stepsLabel">The steps</SectionLabel>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <ContentRow
            variant="chronicle"
            face={{ pDirected: 0.55, pInterest: 0.2 }}
            title="Your opinion of @ada"
            second="2 opinions behind it"
            trailing="8d"
            onOpen={() => {}}
            node="step"
            nodeKey="1"
          />
          <ContentRow
            variant="chronicle"
            face={{ pDirected: 0.1, pInterest: 0.1 }}
            title="Published it"
            second="@ada's own opinion rides the post"
            trailing="2h"
            onOpen={() => {}}
            node="step"
            nodeKey="2"
          />
        </div>
        <LegalDoors shown="{{doorsShown}}" />
      </ScoreColumn>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
