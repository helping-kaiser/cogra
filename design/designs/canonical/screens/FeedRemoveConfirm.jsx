/* THE FEED, THE REMOVAL ASKED (seam 248, RM-G9). What the feed's own menu's
   `Remove` raises: `RemoveConfirm`'s dialog on its second host — the same
   `RemoveDialog`, the post's nouns, the safe answer filled and `Remove` a
   text button in no colour — over the feed the tap was made in, @sol's card
   still whole beneath it. A removal that gets no answer fails here as it does
   on the detail, and the same `answer` chip draws it here (round 27, seam
   252): the dialog stays, `That didn't send. Try again.` in its `line` above
   the pair, `Remove` reading `Retry`, the card beneath not removed; one the
   server answered no reads `That didn't go through. Try again.` in the same
   place (`refused`; round 51, jakob 2026-11-17, impl 348).

   REGISTERED under the `feed` prefix: the page as `Feed` names it, the dialog
   `dialog` as every confirm names it, its failed line `dialog.line` — the
   detail's `postDetail.dialog.line` on its second host. 
   THE `answer` CHIP'S `removing` IS THE REMOVAL CLOSED ON (round 37, jakob
   2026-11-11): past 200ms `Remove` reads `Removing…`, and `Keep it` reads
   `Close` from the press itself; it, the scrim, Back and Escape close the
   dialog and the removal goes on, its wait and its answer on the removed
   thing's own row. The copy is drawn unnamed, so no path moves. */
/* THE `answer` CHIP'S `closedFailed` IS THAT REMOVAL FAILING AFTER CLOSE
   (round 74; its words blessed by jakob 2026-12-03, question 20, its
   place 2026-12-04, question 19 (a)): a removal signs nothing (`api-spec.md`,
   `removeContent`), so it is no row on `DidntSign`. The dialog is gone, the
   card stands as it was, and its row line, in the card's one slot under the
   action row (jakob 2026-12-04, question 19 (a); `PostCard`'s `rowLine`),
   reads `That didn't go through.` with `Retry` at its end, which asks the
   same removal again —
   the house line for an act on a card (copy-voice, *One rule for a refused
   or failed act*), the handle change's row line on `Settings`. The dialog's
   own failure while it stands open keeps its words, `That didn't send. Try
   again.` (`failed`). The line is a drawn copy and carries no name. */
export const NODE = "feed";
/* THE `answer` CHIP'S `closedRemoving` IS THAT REMOVAL STILL OUT AFTER THE
   CLOSE (round 83, part c; seam 566, #799): `FeedRemoveConfirm.md`'s
   `Removing…` under the card's words, in the pending marker's quiet
   register (`SigningPending`'s `quiet`, no Retry), in `closedFailed`'s
   place and scroll, the card's row-line slot. A drawn copy, carrying no
   name. */
export const PROPS = { answer: { editor: "enum", options: ["asking", "failed", "refused", "removing", "closedRemoving", "closedFailed"], default: "asking" } };
export const VALS = `askingShown: this.props.answer === "asking" ? "block" : "none", failedShown: this.props.answer === "failed" ? "block" : "none", refusedShown: this.props.answer === "refused" ? "block" : "none", removingShown: this.props.answer === "removing" ? "block" : "none", closedShown: ["closedRemoving", "closedFailed"].includes(this.props.answer) ? "block" : "none", closedRemovingShown: this.props.answer === "closedRemoving" ? "block" : "none", closedFailedShown: this.props.answer === "closedFailed" ? "block" : "none"`;
const OWN_CARD_ROWS = OWN_POST_MENU.filter((row) => row !== LICENSE_ROW);
export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter node="filterTrigger" />} node="band" />
      <FeedList>
        {/* `closedFailed` draws the feed scrolled 96px (`FeedScrolled`'s
            way, the list carried up past its start), so the card's row line
            stands whole above the bottom bar; at rest @sol's card alone
            reaches the bar. A 0-high spacer shown for that value alone, its
            margin taking back the list's 8px gap, so no other value moves. */}
        <div style={{ display: "{{closedShown}}", height: 0, marginTop: -104 }} />
        <PostCard
          {...SOL_POST}
          menuItems={OWN_CARD_ROWS}
          bundle={mkBundle(0.1, 1)}
          rowLineShown="{{closedShown}}"
          rowLine={
            <>
              <div style={{ display: "{{closedFailedShown}}" }}>
                <SigningPending row message="That didn't go through." onRetry={() => {}} />
              </div>
              <div style={{ display: "{{closedRemovingShown}}" }}>
                <SigningPending row quiet message="Removing…" />
              </div>
            </>
          }
          node="card"
        />
        <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} node="card" />
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />

      <div style={{ display: "{{askingShown}}" }} data-node-chip="answer" data-node-key="asking">
        <RemoveDialog kind="post" node="dialog" />
      </div>
      <div style={{ display: "{{failedShown}}" }} data-node-chip="answer" data-node-key="failed">
        <RemoveDialog kind="post" failed node="dialog" />
      </div>
      <div style={{ display: "{{refusedShown}}" }} data-node-chip="answer" data-node-key="refused">
        <RemoveDialog kind="post" refused node="dialog" />
      </div>
      <div style={{ display: "{{removingShown}}" }}>
        <RemoveDialog kind="post" removing />
      </div>
    </>
  );
}
