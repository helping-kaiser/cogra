/* The everyday feed — a member signed in, the filter's trigger at rest on the
   band's right edge (item 19: the band never spends its full width on identity
   alone; the trigger scrolls away and back with it). At the default it reads
   just the kinds: "Posts".

   A CALIBRATION SCREEN (design ⇄ impl seam 002): `NODE` registers the board,
   so its named elements carry `feed.…` data-node paths into the built board and
   `nodes.json`.

   THE `didntSign` CHIP IS THE DOOR TO `DidntSign` (jakob 2026-11-30, 16b +
   22): a task card at the feed's head, `1 thing didn't sign.` or `{n} things
   didn't sign.` with `Review`, which opens the page. It stands as long as the
   page holds a row and has no dismiss. It is the last of the head cards —
   after the security notice, the applicant's cards and the vouch card —
   directly above the feed's own lines and posts. It keeps the feed card's
   ground, as its sibling the did-not-land card does (`ComposeExpired`): it
   says how the reader's own acts stand, and nothing is owed — an act left
   unsigned costs nothing and the server expires it — so the olive keeps its
   force for a step the reader still owes. `Review` is the card's one filled
   action, at its end, `Open the draft`'s place.

   THE `load` CHIP IS THE FEED'S OWN FIRST PAGE (jakob 2026-11-30, 16e;
   `FeedFirstPage`): the wait, the failed first read, the failed refresh
   above the first post and the member's empty feed, each under the head
   cards in the posts' place — set it beside `didntSign` to see the order.

   ITS `more` IS THE FEED'S NEXT PAGE, NOT COMING (round 83, part g; jakob
   2026-12-04, question 8): the posts on screen stay and `Couldn't load
   more — Retry` ends the list, the line Saved and the profile's chronicle
   say for the same moment (`Saved.md`, `Profile.md`; `ProfileMoreFailed`'s
   row, its quiet rung and inset), never `--error`. The row ends the list,
   the last post over it, on screen; the list's top stands where `loaded`
   stands, and only a list taller than the screen (the head cards over it)
   is drawn scrolled to its end. Named `moreFault`
   and its `retry` under the `load` chip's value `more`, as `Notifications`
   keys its own; `ApplicantFeed` keeps the shared chip's five values. */
export const NODE = "feed";
export const PROPS = { didntSign: { editor: "enum", options: ["none", "one", "two"], default: "none" }, load: { ...FEED_LOAD_CHIP.load, options: [...FEED_LOAD_CHIP.load.options, "more"] } };
export const VALS = `${DIDNT_SIGN_CARD_VALS}, ${FEED_LOAD_VALS}, feedListShown: this.props.load === "loaded" || this.props.load === "refresh-failed" || this.props.load === "more" ? "contents" : "none", feedMoreShown: this.props.load === "more" ? "block" : "none", feedListEnd: this.props.load === "more" ? "flex-end" : "flex-start"`;
export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter node="filterTrigger" />} node="band" />
      <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "{{feedListEnd}}", gap: 8, padding: "8px 0 0 0" }}>
        <DidntSignCard />
        <FeedFirstPage empty="Nothing here yet — write the first post." />
        <div style={{ display: "{{feedListShown}}" }}>
          <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} node="card" />
          <PostCard {...TOBIAS_POST} bundle={mkBundle(0.1, 0.1)} node="card" />
        </div>
        <div style={{ display: "{{feedMoreShown}}", padding: "0 12px" }} data-node-chip="load" data-node-key="more">
          <p style={PROFILE_TAB_FAULT} data-node="moreFault">
            Couldn&apos;t load more <span aria-hidden="true">—</span> <InlineAction size="sm" node="retry">Retry</InlineAction>
          </p>
        </div>
        {/* THE LIST'S END NEVER MOVES ITS TOP (round 83 part h; jakob
            2026-12-07, his look at `more`): a list shorter than the screen
            stands from the top, as `loaded` stands, this spacer taking the
            free room under the row (its -8px takes back the column's gap);
            only a list taller than the screen is drawn scrolled to its end. */}
        <div aria-hidden="true" style={{ flex: "1 0 0", marginTop: -8 }} />
      </div>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
