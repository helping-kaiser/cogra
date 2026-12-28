/* Page · no such page — an address of the web app that names nothing (jakob
   2026-12-28, F: one page in the not-found family, one line and one way to the
   app's root). `PostNotFound`'s construction with the noun this surface is
   about: `PostNotFound`, `CommentNotFound` and `ProfileNotFound` answer an
   address whose kind is known, this one an address of no kind at all.

   WEB ONLY. The phone app has no addresses a reader can type, so it never
   draws this.

   THE ONE WAY ON IS THE ARROW, AND IT NAMES THE ROOT: `Back to CoGra`,
   `Verified`'s words for the same way. It reads true to every reader — the
   root is the landing signed out and the feed signed in (`Imprint.md`) — where
   the family's `Back to feed` would name a feed a signed-out visitor never
   came from. No bottom bar stands, so the arrow is the one way.

   IT IS `EmptyState`, NOT `TransportError`: the answer is no, and nothing about
   asking again makes the page exist.

   REGISTERED under its own prefix, `pageNotFound`: the `header` with its
   `back`, and the `absence` with its `title`. */
export const NODE = "pageNotFound";
export function Screen() {
  return (
    <>
      <PageHeader backHref="#" backLabel="Back to CoGra" node="header" />
      <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", padding: "8px 24px" }}>
        <EmptyState title="This page doesn't exist." node="absence" />
      </div>
    </>
  );
}
