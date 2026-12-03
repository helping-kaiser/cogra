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
   cards in the posts' place — set it beside `didntSign` to see the order. */
export const NODE = "feed";
export const PROPS = { didntSign: { editor: "enum", options: ["none", "one", "two"], default: "none" }, ...FEED_LOAD_CHIP };
export const VALS = `${DIDNT_SIGN_CARD_VALS}, ${FEED_LOAD_VALS}`;
export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter node="filterTrigger" />} node="band" />
      <FeedList>
        <DidntSignCard />
        <FeedFirstPage empty="Nothing here yet — write the first post." />
        <div style={{ display: "{{feedPostsShown}}" }}>
          <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} node="card" />
          <PostCard {...TOBIAS_POST} bundle={mkBundle(0.1, 0.1)} node="card" />
        </div>
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
