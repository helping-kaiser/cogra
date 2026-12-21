/* THE GRACE STATE, drawn on the feed (readme §13, the account-deletion round;
   jakob's ruling 2026-09-11, mechanics in `docs/instances/erasure.md` §5).

   ONE BOARD DEMONSTRATES A MECHANISM THAT BELONGS TO EVERY SURFACE. The
   confirmed deletion waits out seven days during which NOTHING is redacted, and
   the reader may cancel from any logged-in session — so the state is carried by
   a band on every logged-in screen rather than by a screen of its own. The
   canvas draws it once, on the most-seen root, the way `FeedUnread` draws the
   bell's lit state: the band is the master's, and a board per root would be the
   same drawing seventeen times.

   THE BAND RIDES `CograBand`'s CHILDREN, which is `BorrowedViewBand`'s slot and
   its reason — the non-shrinking top block, so the band collapses and returns
   with the header instead of scrolling out of the reader's life. On an inner
   surface, where the header is `PageHeader`, it sits directly under it. The two
   bands never appear together: for a member still borrowing a view, the
   deletion band wins while the grace period runs (jakob 2026-10-07), because
   it carries an act and a deadline and the borrowed band asks for nothing.

   THE FEED UNDERNEATH IS UNCHANGED, AND THAT IS THE RULING DRAWN. During the
   grace period nothing is redacted and nothing is withdrawn — the request is a
   pending intent. A feed that started hiding the reader's own posts would be
   redacting early, and would tell them the decision was already taken.

   REGISTERED under the feed's own prefix (design ⇄ impl seam 080, the
   deletion packet), named as `Feed` names it; the band is `deletionBand`,
   beside the CoGra band rather than inside it, as it stands.

   THE `cancel` CHIP (jakob 2026-12-16, point 17, B): `failed` draws the band
   after a `Cancel` that did not go through. The sentence keeps its line and
   its deadline; under it, on a line of its own, `That didn't go through.`
   with `Retry` at its end, typed as the key card's `attachFault` (a card's
   line for an act on it); `Cancel` is gone while it stands. The line is
   `deletionBand.fault`. */
export const NODE = "feed";
export const PROPS = DELETION_CANCEL_CHIP;
export const VALS = DELETION_CANCEL_VALS;
export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter node="filterTrigger" />} node="band">
        <DeletionBand days={6} {...DELETION_BAND_HOLES} node="deletionBand" />
      </CograBand>
      <FeedList>
        <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} node="card" />
        <PostCard {...TOBIAS_POST} bundle={mkBundle(0.1, 0.1)} node="card" />
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
