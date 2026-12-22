/* Post · can't reach the server — the post's own page whose first read
   reached no server (jakob 2026-11-30, 18c: `this post`).

   THE TWIN OF `ProfileUnreachable`, AND OF `PostNotFound`'S OPPOSITE. There
   the answer arrived and it was no; here no answer arrived at all. An absence
   gets `EmptyState` and no way on; a fault gets the failure voice and a
   Retry, because trying again is exactly the thing that might work.

   IT IS THE `NetworkError` FAMILY, drawn on the surface that failed —
   `TransportError` for the fact, in the house line's noun form `Can't reach
   the server — this post can't load right now.`, and an outlined Retry for
   the way out, `EmptyState`'s action treatment in the slot that atom would
   have filled. The surface's own chrome stands.

   THE HEADER IS `PostNotFound`'S: the back arrow and no title, since nothing
   about the post has arrived to name it, and no menu, since there is no post
   to act on yet. It is drawn cold: `Back to feed`, the detail's own label;
   opened over the app's state, the arrow names that state by the post
   detail's origin-noun table. */
/* THE LEGAL DOORS (jakob 2026-12-22): a guest's page (the `reader` chip) ends
   with `LegalDoors`, above the bottom bar. */
export const PROPS = READER_CHIP;
export const VALS = READER_DOORS_VALS;
export function Screen() {
  return (
    <>
      <PageHeader backHref="#" backLabel="Back to feed" />
      <div
        style={{
          flex: 1,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: "var(--space-3)",
          padding: "16px 24px",
        }}
      >
        <TransportError message="Can't reach the server — this post can't load right now." />
        <Button variant="outline" size="sm" selfStart>
          Retry
        </Button>
        <LegalDoors shown="{{doorsShown}}" style={{ alignSelf: "center" }} />
      </div>
      <BottomNav active="feed" slots={ALL_SLOTS} inline />
    </>
  );
}
